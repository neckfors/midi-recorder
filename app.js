// Input (MIDI, mouse, touch and computer keyboard), recording, playback and files.
(() => {
  const $ = id => document.getElementById(id);
  const now = () => performance.now() / 1000;

  let recording = null;   // { start, events } while recording
  let countdown = null;   // { until, timer } before recording starts
  const COUNTDOWN = 5;
  let song = null;        // { events, notes, duration, name, id if kept in the browser, else bytes }
  let playing = false;
  let showSong = false;   // draw the song at the playback position
  let position = 0, next = 0, lastTick = 0, speed = 1;
  let unsaved = false;
  let live = [];          // notes played live, on the performance clock
  let editing = null;     // { id, value, focus } while a recording is being renamed
  let peeking = false;    // the editor moved ahead to show notes; Play still starts from the beginning
  const NAME_KEY = 'midi-recorder.name';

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

    const name = Takes.nextTitle($('nameInput').value);
    song = makeSong(events, name);
    position = 0;
    const bytes = MidiFile.write(events);
    const take = Takes.add(bytes, name, song.duration);
    song.id = take?.id;
    song.bytes = bytes;
    unsaved = !take;
    message(take ? 'Recording done. It is kept in your list below.'
      : 'This browser could not keep the recording. Download it from the list now.');
    update();
  }

  // ---------- playback ----------

  function seekTo(t) {
    peeking = false;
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
    seekTo(peeking || position >= song.duration ? 0 : position);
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

  const fileName = name => `${name.replace(/[\\/:*?"<>|]/g, '-')}.mid`;

  // the loaded song when it is not in the list: an opened file, or a take the browser refused
  function keep() {
    const take = Takes.add(song.bytes, song.name, song.duration);
    if (!take) return message('This browser could not keep it in the list.');
    song.id = take.id;
    unsaved = false;
    message('Kept in your list.');
    update();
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
    if (!file || recording || countdown || Editor.active) return;
    if (unsaved && !confirm('Your last recording is not saved. Open another file anyway?')) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const loaded = makeSong(MidiFile.read(bytes.buffer), file.name.replace(/\.midi?$/i, ''));
      loaded.bytes = bytes;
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
    const loaded = makeSong(MidiFile.read(Takes.bytes(take).buffer), Takes.title(take));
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

  function edit(take) {
    pause();
    message('');
    live = [];
    let fresh = true;
    const opened = Editor.open(take, {
      show(edited) {
        pause();
        song = edited;
        showSong = true;
        // start a screenful in, so there are notes to see and click
        if (fresh) {
          position = Math.min(song.duration, Roll.span() * 0.9);
          peeking = true;
          fresh = false;
        }
        position = Math.min(position, song.duration);
        update();
      },
      stop: pause,
      close(saved) {
        // load the new recording, or go back to the one that was edited
        const next = saved ? Takes.list()[0] : take;
        song = makeSong(MidiFile.read(Takes.bytes(next).buffer), Takes.title(next));
        song.id = next.id;
        position = 0;
        peeking = false;
        unsaved = false;
        message(saved ? `Saved as ${saved}.` : '');
        update();
      },
    });
    if (!opened) message('There are no notes to edit in this recording.');
  }

  function startRename(take) {
    editing = { id: take.id, value: Takes.title(take), focus: true };
    showTakes();
  }

  function endRename(save) {
    const name = editing.value.trim();
    if (save && name) {
      if (!Takes.rename(editing.id, name)) return message('Could not rename the recording.');
      if (song?.id === editing.id) song.name = name;
    }
    editing = null;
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
        set('✓ Confirm', `Confirm deleting ${Takes.title(take)}, this cannot be undone`, true);
        armed = { button, disarm };
      } else if (e.detail < 2) remove(take); // a double-click alone does not delete
    };
    return button;
  }

  function button(text, className, label, action, disabled = false) {
    const b = element('button', className, text);
    b.setAttribute('aria-label', label);
    b.disabled = disabled;
    b.onclick = action;
    return b;
  }

  function row(className, title, details, ...controls) {
    const item = element('li', className);
    const name = element('span', 'name', title);
    name.append(element('small', '', details));
    item.append(name, ...controls);
    return item;
  }

  function renameRow() {
    const item = element('li', 'item on');
    const field = element('input', 'field');
    field.id = 'renameInput';
    field.maxLength = 60;
    field.value = editing.value;
    field.setAttribute('aria-label', 'New name');
    field.oninput = () => { editing.value = field.value; };
    field.onkeydown = e => {
      if (e.key === 'Enter') endRename(true);
      else if (e.key === 'Escape') endRename(false);
    };
    item.append(field,
      button('✓ Save', 'btn main', 'Save the name', () => endRename(true)),
      button('Cancel', 'btn', 'Cancel renaming', () => endRename(false)));
    return item;
  }

  function showTakes() {
    const takes = Takes.list(), busy = !!(recording || countdown || Editor.active);
    const typing = document.activeElement?.id === 'renameInput';
    const listenButton = (current, name, action) => {
      const on = current && playing;
      return button(on ? '❚❚ Pause' : '▶ Listen', on ? 'btn main' : 'btn', `${on ? 'Pause' : 'Listen to'} ${name}`, action, busy);
    };
    const rows = takes.map(take => {
      if (editing?.id === take.id) return renameRow();
      const current = song?.id === take.id, name = Takes.title(take);
      return row(current ? 'item on' : 'item', name, `${when(take.created)} · ${clockText(take.duration)}`,
        listenButton(current, name, () => listen(take)),
        button('✂ Edit', 'btn', `Edit ${name}`, () => edit(take), busy),
        button('✎ Rename', 'btn', `Rename ${name}`, () => startRename(take), busy),
        button('↓ Download', 'btn', `Download ${name}`, () => download(Takes.bytes(take), fileName(name))),
        askDelete(button('✕ Delete', 'btn del', `Delete ${name}`, null, busy), take));
    });
    if (song && !song.id) {
      const controls = [
        listenButton(true, song.name, () => playing ? pause() : play()),
        button('+ Keep in list', 'btn main', `Keep ${song.name} in the list`, keep, busy),
      ];
      // a take the browser refused exists nowhere else
      if (unsaved) controls.push(button('↓ Download', 'btn', `Download ${song.name}`, () => {
        download(song.bytes, fileName(song.name));
        unsaved = false;
      }));
      rows.unshift(row('item on new', song.name, `${unsaved ? 'Recording' : 'Opened file'} · ${clockText(song.duration)} · not kept`, ...controls));
    }
    $('noTakes').hidden = rows.length > 0;
    $('takeList').replaceChildren(...rows);
    if (editing && (editing.focus || typing)) {
      editing.focus = false;
      $('renameInput')?.focus();
    }
    $('nextName').textContent = `next: ${Takes.nextTitle($('nameInput').value)}`;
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
    $('openBtn').disabled = !!(recording || countdown || Editor.active);
    $('recBtn').disabled = Editor.active;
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
    $('mode').textContent = countdown ? 'GET READY' : recording ? '● RECORDING' : playing ? 'PLAYING' : Editor.active ? 'EDITING' : song ? 'PAUSED' : 'READY';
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
    Roll.draw(layers, Editor.active ? Editor.overlay(position) : null);
    requestAnimationFrame(frame);
  }

  // ---------- controls ----------

  let seeking = false;
  $('recBtn').onclick = () => countdown ? cancelCountdown() : recording ? stopRecording() : startRecording();
  $('playBtn').onclick = () => playing ? pause() : play();
  try { $('nameInput').value = localStorage.getItem(NAME_KEY) || ''; } catch { /* storage blocked */ }
  $('nameInput').oninput = () => {
    try { localStorage.setItem(NAME_KEY, $('nameInput').value); } catch { /* storage blocked */ }
    $('nextName').textContent = `next: ${Takes.nextTitle($('nameInput').value)}`;
  };
  $('nameInput').onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') e.target.blur(); };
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
    if (e.button === 0 && Editor.active && !Roll.keyAt(e.clientX, e.clientY)) Editor.pick(e.clientX, e.clientY, position);
    if (e.button !== 0 || !Roll.keyAt(e.clientX, e.clientY)) return;
    e.preventDefault();
    document.activeElement?.blur(); // so the computer keyboard plays again
    canvas.setPointerCapture(e.pointerId);
    point(e);
  });
  canvas.addEventListener('pointermove', e => {
    canvas.style.cursor = Roll.keyAt(e.clientX, e.clientY) ? 'pointer' : '';
    if (pointers.has(e.pointerId)) point(e);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, e => lift(e.pointerId));
  addEventListener('blur', () => [...pointers.keys()].forEach(lift));
  // in the editor the wheel moves through the recording
  canvas.addEventListener('wheel', e => {
    if (!Editor.active) return;
    e.preventDefault();
    seekTo(position + e.deltaY / Roll.SPEED);
  }, { passive: false });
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
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input[type=text], #renameInput')) return;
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
