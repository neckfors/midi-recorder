// The editing tools. The notes are shown and played by the player itself; saving always makes a new recording.
(() => {
  const $ = id => document.getElementById(id);
  // host: { show(song), stop(), position(), close(savedName) }
  let take = null, original = null, result = null, state = null, host = null, comparing = false;
  let history = [], dragging = false, selected = null, tab = 'timing';

  const changed = () => history.length > 0;

  // ---------- changes and undo ----------

  function remember() {
    history.push(JSON.stringify(state));
  }

  function change(mutate) {
    remember();
    mutate();
    refresh();
  }

  // a slider or text box counts as one step of undo however long it is dragged
  function live(input, mutate) {
    input.addEventListener('input', () => {
      if (!dragging) remember();
      dragging = true;
      mutate(+input.value);
      refresh();
    });
    input.addEventListener('change', () => { dragging = false; refresh(); });
  }

  function undo() {
    if (!changed()) return;
    state = JSON.parse(history.pop());
    refresh();
  }

  const fixNote = mutate => {
    if (selected === null) return;
    change(() => mutate(state.notes[selected] ||= { dp: 0, dt: 0 }));
  };
  const nudge = () => state.grid ? Edit.step(state) : 0.05;

  // ---------- showing ----------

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
    comparing = false;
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
    show();
  }

  // hands the player either the edited notes or, to compare, the original ones
  function show() {
    const source = comparing ? { events: take.events, notes: original.notes, duration: original.duration } : result;
    $('editOriginal').classList.toggle('main', comparing);
    $('editOriginal').setAttribute('aria-pressed', comparing);
    const { events, notes, duration } = source;
    host.show({ events, notes, duration, name: Takes.title(take), id: take.id });
  }

  // what the piano view draws on top of the notes
  function overlay(now) {
    const beats = [], old = [];
    if (!comparing) {
      if (tab === 'timing') {
        const beat = 60 / state.bpm, speed = state.speed / 100;
        for (let i = Math.ceil((state.start - state.offset) / beat); ; i++) {
          const t = (state.offset + i * beat - state.start) / speed;
          if (t > Math.min(now, result.duration)) break;
          beats.push({ t, bar: i % 4 === 0 });
        }
      }
      const before = new Map(original.notes.map(n => [n.id, n]));
      for (const note of result.notes) {
        const was = before.get(note.id);
        const s = result.shown(was.s), e = result.shown(was.e);
        if (was.n !== note.n || Math.abs(s - note.s) > 0.01 || Math.abs(e - note.e) > 0.01) old.push({ n: was.n, s, e });
      }
    }
    return { now, beats, old, selected };
  }

  // a click on the notes selects one, on the Notes tab
  function pick(x, y, now) {
    if (comparing) return;
    const note = Roll.noteAt(x, y, result.notes, now);
    if (!note) return;
    if (tab !== 'notes') tab = 'notes';
    selected = note.id;
    refresh();
  }

  // ---------- open, save and close ----------

  function open(stored, player) {
    const events = MidiFile.read(Takes.bytes(stored).buffer);
    original = Edit.parse(events);
    if (!original.notes.length) return false;
    take = { ...stored, events };
    host = player;
    state = Edit.defaults();
    const found = Edit.guess(original.notes);
    state.bpm = found.bpm;
    state.offset = found.offset;
    history = [];
    selected = null;
    tab = 'timing';
    $('editTitle').textContent = `Editing ${Takes.title(take)}`;
    document.body.classList.add('editing');
    $('editor').hidden = false;
    scrollTo(0, 0);
    refresh();
    return true;
  }

  function close(saved) {
    host.stop();
    take = result = null;
    history = [];
    document.body.classList.remove('editing');
    $('editor').hidden = true;
    host.close(saved);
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
  $('editOriginal').onclick = () => {
    host.stop();
    comparing = !comparing;
    show();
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

  globalThis.Editor = { open, pick, overlay, get active() { return !!take; } };
})();
