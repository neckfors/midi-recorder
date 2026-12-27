// The editor screen: notes run downwards above a keyboard. Saving always makes a new recording.
(() => {
  const $ = id => document.getElementById(id);
  const PX = 80; // pixels per second
  const isBlack = n => [1, 3, 6, 8, 10].includes(n % 12);

  let take = null, original = null, result = null, state = null, done = null;
  let history = [], dragging = false, selected = null, tab = 'timing';
  let playing = null; // { events, duration, position, next, last, original }
  let position = 0;   // where Play starts, on the result's clock
  let layout = null;  // { place(n) -> [left %, width %], keys: Map(n -> element) }

  const changed = () => history.length > 0;

  // ---------- changes and undo ----------

  function remember() {
    history.push(JSON.stringify(state));
  }

  function change(mutate) {
    stop();
    remember();
    mutate();
    refresh();
  }

  // a slider or text box counts as one step of undo however long it is dragged
  function live(input, mutate) {
    input.addEventListener('input', () => {
      stop();
      if (!dragging) remember();
      dragging = true;
      mutate(+input.value);
      refresh();
    });
    input.addEventListener('change', () => { dragging = false; refresh(); });
  }

  function undo() {
    if (!changed()) return;
    stop();
    state = JSON.parse(history.pop());
    refresh();
  }

  const fixNote = mutate => {
    if (selected === null) return;
    change(() => mutate(state.notes[selected] ||= { dp: 0, dt: 0 }));
  };
  const nudge = () => state.grid ? Edit.step(state) : 0.05;

  // ---------- drawing ----------

  // whole octaves around the notes, at least three of them
  function makeKeyboard() {
    const pitches = original.notes.map(n => n.n);
    let low = Math.floor((Math.min(...pitches) - 2) / 12) * 12;
    let high = Math.ceil((Math.max(...pitches) + 3) / 12) * 12; // first key outside
    while (high - low < 36) { low -= 12; if (high - low < 36) high += 12; }
    let whites = 0;
    const at = new Map();
    for (let n = low; n < high; n++) at.set(n, isBlack(n) ? whites : whites++);
    const place = n => {
      const i = at.get(Math.min(high - 1, Math.max(low, n))), white = 100 / whites;
      return isBlack(n) ? [i * white - white * 0.31, white * 0.62] : [i * white, white];
    };
    const keys = new Map();
    $('editKeys').replaceChildren(...[...at.keys()].map(n => {
      const key = document.createElement(isBlack(n) ? 's' : 'i');
      const [left, width] = place(n);
      key.style.left = `${left}%`;
      key.style.width = `${width}%`;
      keys.set(n, key);
      return key;
    }));
    layout = { place, keys };
  }

  function block(className, n, start, end) {
    const e = document.createElement('i'), [left, width] = layout.place(n);
    e.className = className;
    e.style.cssText = `left:calc(${left}% + 1px);width:calc(${width}% - 2px);top:${start * PX}px;height:${Math.max(3, (end - start) * PX - 1)}px`;
    return e;
  }

  function drawRoll() {
    const items = [];
    if (tab === 'timing') {
      const beat = 60 / state.bpm, speed = state.speed / 100;
      const first = Math.ceil((state.start - state.offset) / beat);
      for (let i = first; (state.offset + i * beat - state.start) / speed <= result.duration; i++) {
        const line = document.createElement('b');
        if (i % 4 === 0) line.className = 'bar';
        line.style.top = `${(state.offset + i * beat - state.start) / speed * PX}px`;
        items.push(line);
      }
    }
    const before = new Map(original.notes.map(n => [n.id, n]));
    for (const note of result.notes) {
      const old = before.get(note.id);
      const s = result.shown(old.s), e = result.shown(old.e);
      if (old.n !== note.n || Math.abs(s - note.s) > 0.01 || Math.abs(e - note.e) > 0.01) items.push(block('old', old.n, s, e));
    }
    for (const note of result.notes) {
      const e = block(note.id === selected ? 'n sel' : 'n', note.n, note.s, note.e);
      e.dataset.id = note.id;
      e.style.opacity = 0.35 + 0.65 * note.v / 127;
      items.push(e);
    }
    const head = document.createElement('u');
    head.id = 'editHead';
    items.push(head);
    $('editNotes').style.height = `${result.duration * PX + 40}px`;
    $('editNotes').replaceChildren(...items);
  }

  const clockText = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const pressed = (group, value) => {
    for (const b of $(group).querySelectorAll('button')) {
      const on = b.dataset.value === String(value);
      b.classList.toggle('main', on);
      b.setAttribute('aria-pressed', on);
    }
  };

  function refresh() {
    result = Edit.apply(original, state);
    position = Math.min(position, result.duration);
    const note = result.notes.find(n => n.id === selected);
    if (!note) selected = null;

    for (const panel of $('editor').querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== tab;
    pressed('editTabs', tab);
    pressed('gridChips', state.grid);
    pressed('speedChips', state.speed);
    const set = (id, value) => { if (document.activeElement !== $(id) || !dragging) $(id).value = value; };
    set('bpm', state.bpm);
    set('strength', state.strength);
    set('even', state.even);
    set('volume', state.volume);
    set('trimStart', Math.round(state.start / result.full * 1000) || 0);
    set('trimEnd', state.end === null ? 1000 : Math.round(state.end / result.full * 1000));
    $('strengthText').textContent = `${state.strength}%`;
    $('evenText').textContent = `${state.even}%`;
    $('volumeText').textContent = `${state.volume > 0 ? '+' : ''}${state.volume}%`;
    $('startText').textContent = clockText(state.start);
    $('endText').textContent = clockText(state.end === null ? result.full : state.end);
    $('ends').setAttribute('aria-pressed', state.ends);
    $('ends').classList.toggle('main', state.ends);
    $('chords').setAttribute('aria-pressed', state.chords);
    $('chords').classList.toggle('main', state.chords);
    const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
    $('selText').textContent = note ? `Selected: ${names[note.n % 12]}${Math.floor(note.n / 12) - 1}` : 'Click a note';
    for (const b of $('noteButtons').querySelectorAll('button')) b.disabled = !note;
    $('transposeText').textContent = `transpose ${state.transpose > 0 ? '+' : ''}${state.transpose}`;
    $('undoBtn').disabled = !changed();
    $('saveCopy').disabled = !changed() || !result.notes.length;
    $('saveCopy').textContent = `Save as ${Takes.nextTitle(Takes.title(take))}`;
    drawRoll();
    showPlayback();
  }

  // ---------- playback ----------

  function play(useOriginal) {
    const same = playing && playing.original === useOriginal;
    stop();
    if (same) return showPlayback();
    const source = useOriginal ? { events: take.events, duration: original.duration } : result;
    let at = useOriginal ? 0 : position;
    if (at >= source.duration) at = 0;
    const next = source.events.findIndex(e => e.t >= at);
    playing = { ...source, position: at, next: next < 0 ? source.events.length : next, last: performance.now(), original: useOriginal };
    showPlayback();
    requestAnimationFrame(tick);
  }

  function stop() {
    if (!playing) return;
    if (!playing.original) position = playing.position < playing.duration ? playing.position : 0;
    playing = null;
    Synth.silence('play');
    showPlayback();
  }

  function tick(time) {
    if (!playing) return;
    const p = playing;
    p.position += Math.max(0, time - p.last) / 1000;
    p.last = Math.max(p.last, time);
    while (p.next < p.events.length && p.events[p.next].t <= p.position) Synth.handle('play', p.events[p.next++].data);
    if (p.position >= p.duration + 0.5) return stop();
    showPlayback();
    requestAnimationFrame(tick);
  }

  function showPlayback() {
    if (!result) return;
    $('editPlay').textContent = playing && !playing.original ? '❚❚ Pause' : '▶ Play';
    $('editOriginal').textContent = playing?.original ? '❚❚ Stop original' : 'Hear original';
    const head = $('editHead'), mine = playing && !playing.original;
    const at = mine ? playing.position : position;
    head.style.top = `${at * PX}px`;
    head.hidden = !!playing?.original;
    for (const [n, key] of layout.keys) {
      key.classList.toggle('on', !!mine && result.notes.some(note => note.n === n && note.s <= at && note.e > at));
    }
    if (mine) $('editRoll').scrollTop = Math.max(0, at * PX - $('editRoll').clientHeight * 0.6);
  }

  // ---------- open, save and close ----------

  // onClose gets the new recording's title, or nothing
  function open(stored, onClose) {
    const events = MidiFile.read(Takes.bytes(stored).buffer);
    original = Edit.parse(events);
    if (!original.notes.length) return false;
    take = { ...stored, events };
    done = onClose;
    state = Edit.defaults();
    const found = Edit.guess(original.notes);
    state.bpm = found.bpm;
    state.offset = found.offset;
    history = [];
    selected = null;
    position = 0;
    tab = 'timing';
    $('editTitle').textContent = `Editing ${Takes.title(take)}`;
    document.body.classList.add('editing');
    $('editor').hidden = false;
    makeKeyboard();
    refresh();
    $('editRoll').scrollTop = 0;
    return true;
  }

  function close(saved) {
    stop();
    take = result = null;
    history = [];
    document.body.classList.remove('editing');
    $('editor').hidden = true;
    done(saved);
  }

  $('editClose').onclick = () => {
    if (!changed() || confirm('Close without saving your changes?')) close();
  };
  $('saveCopy').onclick = () => {
    const name = Takes.nextTitle(Takes.title(take));
    if (!Takes.add(MidiFile.write(result.events), name, result.duration)) {
      return alert('This browser could not keep the new recording. Its storage may be full.');
    }
    close(name);
  };
  $('undoBtn').onclick = undo;
  $('editPlay').onclick = () => play(false);
  $('editOriginal').onclick = () => play(true);

  // picking a note, or a place to play from
  $('editNotes').onclick = e => {
    const id = e.target.dataset.id;
    if (id !== undefined && tab === 'notes') {
      selected = +id;
      refresh();
    } else {
      stop();
      position = Math.min(result.duration, Math.max(0, (e.clientY - $('editNotes').getBoundingClientRect().top) / PX));
      showPlayback();
    }
  };

  $('editTabs').onclick = e => {
    if (!e.target.dataset.value) return;
    tab = e.target.dataset.value;
    if (tab !== 'notes') selected = null;
    refresh();
  };
  $('gridChips').onclick = e => {
    const value = e.target.dataset.value;
    if (value !== undefined && +value !== state.grid) change(() => { state.grid = +value; });
  };
  $('speedChips').onclick = e => {
    const value = e.target.dataset.value;
    if (value && +value !== state.speed) change(() => { state.speed = +value; });
  };
  live($('strength'), v => { state.strength = v; });
  live($('even'), v => { state.even = v; });
  live($('volume'), v => { state.volume = v; });
  live($('trimStart'), v => {
    state.start = Math.min(v / 1000 * result.full, (state.end ?? result.full) - 0.2);
    state.start = Math.max(0, state.start);
  });
  live($('trimEnd'), v => {
    state.end = v >= 1000 ? null : Math.max(v / 1000 * result.full, state.start + 0.2);
  });
  $('bpm').onchange = () => {
    const bpm = Math.round(+$('bpm').value);
    if (bpm >= 30 && bpm <= 300) change(() => { state.bpm = bpm; });
    else $('bpm').value = state.bpm;
  };
  $('bpm').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
  $('guessBtn').onclick = () => change(() => {
    const { bpm, offset } = Edit.guess(original.notes);
    state.bpm = bpm;
    state.offset = offset;
  });
  let taps = [];
  $('tapBtn').onclick = () => {
    const t = performance.now() / 1000;
    if (taps.length && t - taps[taps.length - 1] > 2) taps = [];
    taps = [...taps, t].slice(-6);
    if (taps.length < 2) return;
    const bpm = Math.round(60 * (taps.length - 1) / (t - taps[0]));
    if (bpm >= 30 && bpm <= 300) change(() => { state.bpm = bpm; });
  };
  $('beatUp').onclick = () => change(() => { state.offset -= 15 / state.bpm; });
  $('beatDown').onclick = () => change(() => { state.offset += 15 / state.bpm; });
  $('ends').onclick = () => change(() => { state.ends = !state.ends; });
  $('chords').onclick = () => change(() => { state.chords = !state.chords; });
  $('lower').onclick = () => fixNote(f => { f.dp--; });
  $('higher').onclick = () => fixNote(f => { f.dp++; });
  $('earlier').onclick = () => { const by = nudge(); fixNote(f => { f.dt -= by; }); };
  $('later').onclick = () => { const by = nudge(); fixNote(f => { f.dt += by; }); };
  $('deleteNote').onclick = () => fixNote(f => { f.del = true; });
  for (const b of $('transposeChips').querySelectorAll('button')) {
    b.onclick = () => change(() => { state.transpose += +b.dataset.value; });
  }

  addEventListener('keydown', e => {
    if (!take || e.target.matches('input[type=text], input[type=number]')) return;
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); undo(); }
    else if (e.key === 'Delete' && selected !== null) fixNote(f => { f.del = true; });
  });
  addEventListener('beforeunload', e => { if (take && changed()) e.preventDefault(); });

  globalThis.Editor = { open, get active() { return !!take; } };
})();
