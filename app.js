// Input (MIDI, mouse, touch and computer keyboard), recording, playback and files.
(() => {
  const $ = id => document.getElementById(id);
  const now = () => performance.now() / 1000;

  let recording = null;   // { start, events } while recording
  let countdown = null;   // { until, timer } before recording starts
  const COUNTDOWN = 5;
  let song = null;        // { events, notes, duration, name, id if kept in the browser }
  let playing = false;
  let showSong = false;   // draw the song at the playback position
  let position = 0, next = 0, lastTick = 0, speed = 1;
  let unsaved = false;
  let live = [];          // notes played live, on the performance clock

  // ---------- notes ----------

  function addNote(notes, open, data, t) {
    const type = data[0] & 0xf0;
    if (type !== 0x90 && type !== 0x80) return;
    const key = `${data[0] & 0x0f}:${data[1]}`;
    const old = open.get(key);
    if (old) { old.e = t; open.delete(key); }
    if (type === 0x90 && data[2] > 0) {
      const note = { n: data[1], v: data[2], s: t, e: null };
      notes.push(note);
      open.set(key, note);
    }
  }

  function makeSong(events, name) {
    const notes = [], open = new Map();
    for (const e of events) addNote(notes, open, e.data, e.t);
    const duration = events.length ? events[events.length - 1].t : 0;
    for (const note of open.values()) note.e = duration;
    return { events, notes, duration, name };
  }

  // ---------- live input ----------

  const liveOpen = new Map();

  function input(data, t = now()) {
    const type = data[0] & 0xf0;
    if (type < 0x80 || type > 0xe0) return; // ignore clock, sysex and so on
    Synth.handle('live', data);
    addNote(live, liveOpen, data, t);
    if (recording) recording.events.push({ t: Math.max(0, t - recording.start), data: [...data] });
  }

  // ---------- recording ----------

  // empties the screen of notes already played or played back
  function clearNotes() {
    live = [];
    liveOpen.clear();
    showSong = false;
  }

  function startRecording() {
    if (unsaved && !confirm('Your last recording could not be kept in this browser and is not saved. Record over it?')) return;
    pause();
    message('');
    clearNotes();
    countdown = { until: now() + COUNTDOWN, timer: setTimeout(beginRecording, COUNTDOWN * 1000) };
    update();
  }

  function cancelCountdown() {
    clearTimeout(countdown.timer);
    countdown = null;
    update();
  }

  function beginRecording() {
    countdown = null;
    song = null;
    clearNotes(); // also anything tried out during the countdown
    unsaved = false;
    position = 0;
    recording = { start: now(), events: [] };
    update();
  }

  function stopRecording() {
    const end = now() - recording.start;
    const events = recording.events;
    recording = null;
    if (!events.some(e => (e.data[0] & 0xf0) === 0x90 && e.data[2] > 0)) {
      message('Nothing was recorded. Play some notes while recording.');
      update();
      return;
    }
    // close anything still held, including the pedal
    const held = new Map(), pedals = new Set();
    for (const { data } of events) {
      const type = data[0] & 0xf0, channel = data[0] & 0x0f;
      if (type === 0x90 && data[2] > 0) held.set(`${channel}:${data[1]}`, [0x80 | channel, data[1], 0]);
      else if (type === 0x90 || type === 0x80) held.delete(`${channel}:${data[1]}`);
      else if (type === 0xb0 && data[1] === 64) data[2] >= 64 ? pedals.add(channel) : pedals.delete(channel);
    }
    for (const data of held.values()) events.push({ t: end, data });
    for (const channel of pedals) events.push({ t: end, data: [0xb0 | channel, 64, 0] });
    // cut the silence before the first note
    const first = events.find(e => (e.data[0] & 0xf0) === 0x90 && e.data[2] > 0).t;
    const cut = Math.max(0, first - 0.5);
    for (const e of events) e.t = Math.max(0, e.t - cut);

    const d = new Date(), two = n => String(n).padStart(2, '0');
    const name = `recording-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.mid`;
    song = makeSong(events, name);
    position = 0;
    const take = Takes.add(MidiFile.write(events), name, song.duration);
    song.id = take?.id;
    unsaved = !take;
    message(take ? 'Recording done. It is kept in your list below.'
      : 'This browser could not keep the recording. Save the .mid file now.');
    update();
  }

  // ---------- playback ----------

  function seekTo(t) {
    Synth.silence('play');
    position = Math.min(Math.max(0, t), song.duration);
    next = 0;
    // restore the pedal state at the new position
    while (next < song.events.length && song.events[next].t < position) {
      const { data } = song.events[next++];
      if ((data[0] & 0xf0) === 0xb0) Synth.handle('play', data);
    }
    showSong = true;
  }

  function play() {
    if (!song || recording || countdown) return;
    seekTo(position >= song.duration ? 0 : position);
    playing = true;
    lastTick = now();
    update();
  }

  function pause() {
    if (!playing) return;
    playing = false;
    Synth.silence('play');
    update();
  }

  function tick() {
    if (!playing) return;
    const t = now();
    position += (t - lastTick) * speed;
    lastTick = t;
    while (next < song.events.length && song.events[next].t <= position) Synth.handle('play', song.events[next++].data);
    if (position >= song.duration + 0.8) {
      position = song.duration;
      pause();
    }
  }
  setInterval(tick, 10);

  // ---------- files ----------

  function download(bytes, name) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/midi' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    message(`Saved ${name} to your downloads folder.`);
  }

  function save() {
    download(MidiFile.write(song.events), song.name);
    unsaved = false;
  }

  function load(loaded) {
    pause();
    song = loaded;
    unsaved = false;
    position = 0;
    live = [];
    message('');
    play();
  }

  async function open(file) {
    if (!file || recording || countdown) return;
    if (unsaved && !confirm('Your last recording is not saved. Open another file anyway?')) return;
    try {
      const loaded = makeSong(MidiFile.read(await file.arrayBuffer()), file.name);
      if (!loaded.notes.length) throw new Error('There are no notes in this file.');
      load(loaded);
    } catch (error) {
      message(`Could not open ${file.name}. ${error.message}`);
    }
  }

  // ---------- kept recordings ----------

  function listen(take) {
    if (song?.id === take.id) return playing ? pause() : play();
    if (unsaved && !confirm('Your last recording is not saved. Play another one anyway?')) return;
    const loaded = makeSong(MidiFile.read(Takes.bytes(take).buffer), take.file);
    loaded.id = take.id;
    load(loaded);
  }

  function remove(take) {
    if (!Takes.remove(take.id)) return message('Could not delete the recording.');
    if (song?.id === take.id) {
      pause();
      song = null;
      showSong = false;
      position = 0;
    }
    message('');
    update();
  }

  function when(time) {
    const d = new Date(time), yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const day = d.toDateString() === new Date().toDateString() ? 'Today'
      : d.toDateString() === yesterday.toDateString() ? 'Yesterday'
      : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    return `${day} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  }

  function element(tag, className, text) {
    const e = document.createElement(tag);
    e.className = className;
    if (text) e.textContent = text;
    return e;
  }

  // the first press turns the button into the confirmation; pressing elsewhere or Escape takes it back
  let armed = null; // { button, disarm }
  const disarmUnless = target => { if (armed && armed.button !== target) { armed.disarm(); armed = null; } };
  addEventListener('pointerdown', e => disarmUnless(e.target), true);
  addEventListener('focusin', e => disarmUnless(e.target));
  addEventListener('keydown', e => { if (e.key === 'Escape') disarmUnless(null); });

  function askDelete(button, take) {
    const idle = [button.textContent, button.getAttribute('aria-label')];
    const set = (text, label, armed) => {
      button.textContent = text;
      button.setAttribute('aria-label', label);
      button.classList.toggle('armed', armed);
    };
    const disarm = () => set(...idle, false);
    button.onclick = e => {
      if (!button.classList.contains('armed')) {
        set('✓ Confirm', `Confirm deleting recording ${take.number}, this cannot be undone`, true);
        armed = { button, disarm };
      } else if (e.detail < 2) remove(take); // a double-click alone does not delete
    };
    return button;
  }

  function showTakes() {
    const takes = Takes.list(), busy = !!(recording || countdown);
    $('noTakes').hidden = takes.length > 0;
    $('takeList').replaceChildren(...takes.map(take => {
      const current = song?.id === take.id, on = current && playing;
      const item = element('li', current ? 'item on' : 'item');
      const title = element('span', 'name', `Recording ${take.number}`);
      title.append(element('small', '', `${when(take.created)} · ${clockText(take.duration)}`));
      const button = (text, className, action, disabled) => {
        const b = element('button', className, text);
        b.setAttribute('aria-label', `${text.slice(2) || text} recording ${take.number}`);
        b.disabled = disabled;
        b.onclick = action;
        return b;
      };
      item.append(title,
        button(on ? '❚❚ Pause' : '▶ Listen', on ? 'btn main' : 'btn', () => listen(take), busy),
        button('↓ Download', 'btn', () => download(Takes.bytes(take), take.file), false),
        askDelete(button('✕ Delete', 'btn del', null, busy), take));
      return item;
    }));
  }
  addEventListener('storage', () => showTakes()); // changed in another tab

  // ---------- screen ----------

  const message = text => { $('message').textContent = text; };
  const clockText = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  function update() {
    $('recBtn').classList.toggle('on', !!(recording || countdown));
    $('recBtn').title = countdown ? 'Cancel countdown' : recording ? 'Stop recording' : 'Record';
    $('recBtn').setAttribute('aria-label', $('recBtn').title);
    $('playBtn').disabled = $('seek').disabled = !song || !!countdown;
    $('saveBtn').disabled = !song || !!countdown;
    $('openBtn').disabled = !!(recording || countdown);
    $('playBtn').textContent = playing ? '❚❚' : '▶';
    $('playBtn').title = playing ? 'Pause' : 'Play';
    $('playBtn').setAttribute('aria-label', $('playBtn').title);
    $('fileName').hidden = !song;
    $('fileName').textContent = song ? song.name : '';
    const app = document.querySelector('.app'); // the glowing frame
    app.classList.toggle('recording', !!recording);
    app.classList.toggle('counting', !!countdown);
    $('timeBox').classList.toggle('recording', !!recording);
    $('timeBox').classList.toggle('counting', !!countdown);
    $('mode').textContent = countdown ? 'GET READY' : recording ? '● RECORDING' : playing ? 'PLAYING' : song ? 'PAUSED' : 'READY';
    showTakes();
  }

  function frame() {
    const t = now();
    const shown = Math.min(position, song ? song.duration : 0);
    const elapsed = recording ? t - recording.start : shown;
    $('clock').textContent = countdown ? Math.max(1, Math.ceil(countdown.until - t)) : clockText(elapsed).padStart(5, '0');
    $('pos').textContent = clockText(shown);
    $('dur').textContent = clockText(song ? song.duration : 0);
    if (!seeking) $('seek').value = song && song.duration ? Math.round(shown / song.duration * 1000) : 0;

    // forget live notes that have scrolled far off the screen
    live = live.filter(n => n.e === null || (t - n.e) * Roll.SPEED < 3000);
    const layers = [{ notes: live, now: t }];
    if (song && showSong) layers.unshift({ notes: song.notes, now: position });
    Roll.draw(layers);
    requestAnimationFrame(frame);
  }

  // ---------- controls ----------

  let seeking = false;
  $('recBtn').onclick = () => countdown ? cancelCountdown() : recording ? stopRecording() : startRecording();
  $('playBtn').onclick = () => playing ? pause() : play();
  $('saveBtn').onclick = save;
  $('openBtn').onclick = () => $('fileInput').click();
  $('fileInput').onchange = e => { open(e.target.files[0]); e.target.value = ''; };
  $('seek').oninput = e => { seeking = true; seekTo(e.target.value / 1000 * song.duration); lastTick = now(); };
  $('seek').onchange = () => { seeking = false; };
  const showSpeeds = on => {
    $('speedMenu').hidden = !on;
    $('speedBtn').setAttribute('aria-expanded', on);
  };
  $('speedMenu').append(...[1.5, 1, 0.75, 0.5, 0.25].map(value => {
    const b = document.createElement('button');
    b.textContent = `${value}×`;
    b.setAttribute('aria-pressed', value === speed);
    b.onclick = () => {
      speed = value;
      $('speedBtn').textContent = b.textContent;
      for (const other of $('speedMenu').children) other.setAttribute('aria-pressed', other === b);
      showSpeeds(false);
    };
    return b;
  }));
  $('speedBtn').onclick = () => showSpeeds($('speedMenu').hidden);
  addEventListener('pointerdown', e => { if (!e.target.closest('.speed')) showSpeeds(false); }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape') showSpeeds(false); });
  $('soundBtn').onclick = () => {
    const on = $('soundBtn').getAttribute('aria-pressed') !== 'true';
    $('soundBtn').setAttribute('aria-pressed', on);
    $('soundBtn').textContent = on ? 'Sound on' : 'Sound off';
    Synth.setEnabled(on);
  };
  // browsers only start audio after a click or key press
  addEventListener('pointerdown', Synth.wake, true);
  addEventListener('keydown', Synth.wake, true);
  // keep Space free for the sustain pedal
  addEventListener('click', e => { if (e.detail) e.target.closest('button')?.blur(); });

  let dragDepth = 0;
  const hasFiles = e => e.dataTransfer.types.includes('Files');
  addEventListener('dragenter', e => { if (hasFiles(e)) { dragDepth++; $('drop').hidden = false; } });
  addEventListener('dragleave', e => { if (hasFiles(e) && --dragDepth <= 0) $('drop').hidden = true; });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => {
    e.preventDefault();
    dragDepth = 0;
    $('drop').hidden = true;
    open(e.dataTransfer.files[0]);
  });
  addEventListener('beforeunload', e => { if (unsaved || recording) e.preventDefault(); });

  // ---------- clicking the piano ----------

  const canvas = $('canvas');
  const pointers = new Map(); // pointer id -> midi note under it, or null

  // a click lower on a key plays louder; dragging slides across the keys
  function point(e) {
    const key = Roll.keyAt(e.clientX, e.clientY), note = key ? key.n : null;
    const old = pointers.get(e.pointerId);
    if (note === old) return;
    pointers.set(e.pointerId, note);
    if (old != null) input([0x80, old, 0]);
    if (key) input([0x90, note, Math.round(45 + 75 * key.depth)]);
  }

  function lift(id) {
    const note = pointers.get(id);
    pointers.delete(id);
    if (note != null) input([0x80, note, 0]);
  }

  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !Roll.keyAt(e.clientX, e.clientY)) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    point(e);
  });
  canvas.addEventListener('pointermove', e => {
    canvas.style.cursor = Roll.keyAt(e.clientX, e.clientY) ? 'pointer' : '';
    if (pointers.has(e.pointerId)) point(e);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, e => lift(e.pointerId));
  addEventListener('blur', () => [...pointers.keys()].forEach(lift));
  // a finger on the keys plays instead of scrolling the page
  canvas.addEventListener('touchstart', e => {
    if ([...e.changedTouches].some(t => Roll.keyAt(t.clientX, t.clientY))) e.preventDefault();
  }, { passive: false });

  // ---------- computer keyboard ----------

  const layout = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ',
    'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon', 'Quote'];
  const down = new Map(); // key code -> midi note
  let octave = 4;

  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const index = layout.indexOf(e.code);
    if (index < 0 && !['Space', 'KeyZ', 'KeyX'].includes(e.code)) return;
    if (e.code === 'Space' && e.target.matches('button') && e.target.matches(':focus-visible')) return;
    e.preventDefault();
    if (e.repeat || down.has(e.code)) return;
    if (e.code === 'KeyZ' || e.code === 'KeyX') {
      octave = Math.min(6, Math.max(1, octave + (e.code === 'KeyX' ? 1 : -1)));
      $('octave').textContent = `C${octave}`;
    } else if (e.code === 'Space') {
      down.set(e.code, null);
      input([0xb0, 64, 127]);
    } else {
      const note = (octave + 1) * 12 + index;
      down.set(e.code, note);
      input([0x90, note, e.shiftKey ? 120 : 85]);
    }
  });

  function keyUp(code) {
    if (!down.has(code)) return;
    const note = down.get(code);
    down.delete(code);
    input(note === null ? [0xb0, 64, 0] : [0x80, note, 0]);
  }
  addEventListener('keyup', e => keyUp(e.code));
  addEventListener('blur', () => [...down.keys()].forEach(keyUp));

  // ---------- MIDI keyboard ----------

  function status(text, ok) {
    $('statusText').textContent = text;
    $('status').classList.toggle('ok', ok);
  }

  async function connect() {
    if (!navigator.requestMIDIAccess) {
      status('No MIDI in this browser', false);
      message('This browser cannot read MIDI keyboards. Use Chrome, Edge or Firefox on a computer. Opening files still works.');
      return;
    }
    status('Waiting for permission…', false);
    try {
      const access = await navigator.requestMIDIAccess();
      const refresh = () => {
        const inputs = [...access.inputs.values()].filter(i => i.state === 'connected');
        for (const i of inputs) i.onmidimessage = e => input(e.data, e.timeStamp / 1000);
        status(inputs.length ? inputs.map(i => i.name).join(', ') : 'No MIDI keyboard found', inputs.length > 0);
      };
      access.onstatechange = refresh;
      refresh();
    } catch {
      status('MIDI permission denied', false);
      message('Allow MIDI access for this page in the browser settings, then reload.');
    }
  }

  update();
  requestAnimationFrame(frame);
  connect();
  Synth.load().then(ok => {
    if (!ok) message('Could not load the piano sound, so a simple tone is used. Check the connection and reload.');
  });
})();
