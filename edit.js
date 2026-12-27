// The edit operations. The original is never changed: the result is always computed from it
// and the settings. Events are { t, data } as in midi-file.js.
(() => {
  // splits events into notes { id, n, v, ch, s, e } and everything else (pedal and so on)
  function parse(events) {
    const notes = [], other = [], open = new Map();
    for (const { t, data } of events) {
      const type = data[0] & 0xf0, ch = data[0] & 0x0f;
      if (type !== 0x90 && type !== 0x80) { other.push({ t, data }); continue; }
      const key = `${ch}:${data[1]}`, old = open.get(key);
      if (old) { old.e = t; open.delete(key); }
      if (type === 0x90 && data[2] > 0) {
        const note = { id: notes.length, n: data[1], v: data[2], ch, s: t, e: null };
        notes.push(note);
        open.set(key, note);
      }
    }
    const duration = events.length ? events[events.length - 1].t : 0;
    for (const note of open.values()) note.e = duration;
    return { notes, other, duration };
  }

  const defaults = () => ({
    bpm: 100, offset: 0, grid: 0, strength: 80, ends: false, chords: true,
    notes: {},            // id -> { dp: semitones, dt: seconds, del }
    transpose: 0, even: 0, volume: 0,
    start: 0, end: null,  // trim, in seconds after the timing changes
    speed: 100,
  });

  // grid is the number of steps in a beat (a quarter note); 0 is off
  const step = s => 60 / s.bpm / (s.grid || 1);
  const snap = (t, s) => s.offset + Math.round((t - s.offset) / step(s)) * step(s);
  const pull = (t, s) => t + (snap(t, s) - t) * s.strength / 100;

  // finds the tempo and the first beat whose eighth notes lie closest to the note onsets
  function guess(notes) {
    const onsets = notes.map(n => n.s);
    let best = { bpm: 100, offset: onsets[0] || 0, score: 0 };
    if (onsets.length < 4) return best;
    for (let bpm = 60; bpm <= 180; bpm++) {
      const eighth = 30 / bpm;
      let x = 0, y = 0;
      for (const t of onsets) {
        x += Math.cos(2 * Math.PI * t / eighth);
        y += Math.sin(2 * Math.PI * t / eighth);
      }
      // several tempos can fit equally well, so lean towards a moderate one
      const score = Math.hypot(x, y) * Math.exp(-0.5 * (Math.log2(bpm / 100) / 0.8) ** 2);
      if (score > best.score) {
        const phase = Math.atan2(y, x) / (2 * Math.PI) * eighth;
        const offset = phase + Math.round((onsets[0] - phase) / eighth) * eighth;
        best = { bpm, offset, score };
      }
    }
    return best;
  }

  // where each onset moves to; chords (onsets within 40 ms) move together
  function timing(notes, s) {
    const anchors = []; // [old time, new time], rising
    let first = null, move = 0;
    for (const note of [...notes].sort((a, b) => a.s - b.s)) {
      if (!first || !s.chords || note.s - first.s > 0.04) {
        first = note;
        move = s.grid ? pull(note.s, s) - note.s : 0;
      }
      anchors.push([note.s, note.s + move, note.id]);
    }
    return anchors;
  }

  // carries the other events along with the notes around them
  function warp(t, anchors) {
    if (!anchors.length) return t;
    let i = anchors.findIndex(a => a[0] >= t);
    if (i === 0) return t + anchors[0][1] - anchors[0][0];
    if (i < 0) { const a = anchors[anchors.length - 1]; return t + a[1] - a[0]; }
    const [x0, y0] = anchors[i - 1], [x1, y1] = anchors[i];
    return x1 === x0 ? y1 : y0 + (t - x0) / (x1 - x0) * (y1 - y0);
  }

  // returns { notes, events, duration, full, shown }
  // full is the length before trimming; shown(t) places an original time on the result's clock
  function apply(original, s) {
    const anchors = timing(original.notes, s);
    const moved = new Map(anchors.map(a => [a[2], a[1]]));
    const loud = original.notes;
    const mean = loud.reduce((sum, n) => sum + n.v, 0) / (loud.length || 1);
    let notes = [];
    for (const note of original.notes) {
      const fix = s.notes[note.id] || {};
      if (fix.del) continue;
      let start = moved.get(note.id), end = start + note.e - note.s;
      if (s.grid && s.ends) end = Math.max(start + step(s) * s.strength / 100, pull(note.e, s));
      const dt = fix.dt || 0;
      start = Math.max(0, start + dt);
      end = Math.max(start + 0.03, end + dt);
      const v = (note.v + (mean - note.v) * s.even / 100) * (1 + s.volume / 100);
      notes.push({
        ...note, s: start, e: end,
        n: Math.min(127, Math.max(0, note.n + s.transpose + (fix.dp || 0))),
        v: Math.min(127, Math.max(1, Math.round(v))),
      });
    }

    const full = Math.max(warp(original.duration, anchors), ...notes.map(n => n.e));
    const from = s.start, to = s.end === null ? full : s.end, speed = s.speed / 100;
    const clock = t => (t - from) / speed;
    notes = notes.filter(n => n.s >= from - 0.02 && n.s < to)
      .map(n => ({ ...n, s: Math.max(0, clock(n.s)), e: clock(Math.min(n.e, to)) }))
      .sort((a, b) => a.s - b.s);
    // one key cannot sound twice at once
    const last = new Map();
    for (const note of notes) {
      const key = `${note.ch}:${note.n}`, before = last.get(key);
      if (before && before.e > note.s) before.e = note.s;
      last.set(key, note);
    }
    notes = notes.filter(n => n.e - n.s > 0.001);

    const duration = Math.max(0, clock(to));
    const events = [], early = new Map(), pedals = new Set();
    for (const { t, data } of original.other) {
      const at = warp(t, anchors);
      if (at > to) continue;
      if ((data[0] & 0xf0) === 0xb0 && data[1] === 64) data[2] >= 64 ? pedals.add(data[0]) : pedals.delete(data[0]);
      // of what happened before the cut, only the latest state matters
      if (at < from) early.set(`${data[0]}:${(data[0] & 0xf0) === 0xb0 ? data[1] : ''}`, data);
      else events.push({ t: clock(at), data, order: 1 });
    }
    for (const data of early.values()) events.push({ t: 0, data, order: 1 });
    for (const status of pedals) events.push({ t: duration, data: [status, 64, 0], order: 1 });
    for (const n of notes) {
      events.push({ t: n.s, data: [0x90 | n.ch, n.n, n.v], order: 2 });
      events.push({ t: n.e, data: [0x80 | n.ch, n.n, 0], order: 0 });
    }
    events.sort((a, b) => a.t - b.t || a.order - b.order);

    return {
      notes, duration, full,
      events: events.map(({ t, data }) => ({ t, data })),
      shown: t => clock(warp(t, [])),
    };
  }

  globalThis.Edit = { parse, defaults, guess, step, apply };
})();
