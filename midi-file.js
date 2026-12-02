// Standard MIDI File reading and writing.
// An event is { t: seconds, data: [status, d1, d2?] } (channel messages only).
(() => {
  const PPQ = 480;
  const TEMPO = 500000; // microseconds per quarter note (120 bpm)
  const TICKS_PER_SEC = PPQ * 1e6 / TEMPO;

  const dataLength = status => ((status & 0xf0) === 0xc0 || (status & 0xf0) === 0xd0) ? 1 : 2;

  function varLen(n) {
    const out = [n & 0x7f];
    while ((n >>>= 7)) out.unshift((n & 0x7f) | 0x80);
    return out;
  }

  const u32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

  function write(events) {
    const track = [0, 0xff, 0x51, 3, (TEMPO >> 16) & 255, (TEMPO >> 8) & 255, TEMPO & 255];
    let last = 0;
    for (const e of events) {
      const tick = Math.max(last, Math.round(e.t * TICKS_PER_SEC));
      track.push(...varLen(tick - last), ...e.data);
      last = tick;
    }
    track.push(0, 0xff, 0x2f, 0);
    const head = [0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 0, 0, 1, PPQ >> 8, PPQ & 255];
    const bytes = new Uint8Array(head.length + 8 + track.length);
    bytes.set(head);
    bytes.set([0x4d, 0x54, 0x72, 0x6b, ...u32(track.length)], head.length);
    bytes.set(track, head.length + 8);
    return bytes;
  }

  function read(buffer) {
    const b = new Uint8Array(buffer);
    let p = 0;
    const byte = () => {
      if (p >= b.length) throw new Error('The file is cut off.');
      return b[p++];
    };
    const num = n => { let v = 0; while (n--) v = v * 256 + byte(); return v; };
    const vlq = () => { let v = 0, c; do { c = byte(); v = v * 128 + (c & 0x7f); } while (c & 0x80); return v; };
    const tag = () => String.fromCharCode(byte(), byte(), byte(), byte());

    if (b.length < 14 || tag() !== 'MThd') throw new Error('This is not a MIDI file.');
    const headLength = num(4);
    num(2); // format
    const trackCount = num(2);
    const division = num(2);
    p = 8 + headLength;

    const events = [], tempos = [];
    for (let i = 0; i < trackCount && p + 8 <= b.length;) {
      const name = tag(), length = num(4), end = Math.min(p + length, b.length);
      if (name !== 'MTrk') { p = end; continue; }
      i++;
      let tick = 0, running = 0;
      while (p < end) {
        tick += vlq();
        let status = b[p];
        if (status & 0x80) p++; else status = running;
        if (status === 0xff) {
          const type = byte(), n = vlq();
          if (type === 0x51 && n === 3) tempos.push({ tick, tempo: num(3) });
          else p += n;
          if (type === 0x2f) break;
        } else if (status === 0xf0 || status === 0xf7) {
          const n = vlq();
          p += n;
        } else if (status >= 0x80 && status < 0xf0) {
          running = status;
          const data = [status, byte()];
          if (dataLength(status) === 2) data.push(byte());
          events.push({ tick, data });
        } else {
          throw new Error('The MIDI file is damaged.');
        }
      }
      p = end;
    }

    events.sort((x, y) => x.tick - y.tick);
    tempos.sort((x, y) => x.tick - y.tick);

    let toSeconds;
    if (division & 0x8000) { // SMPTE time code
      const perSecond = (256 - (division >> 8)) * (division & 255);
      toSeconds = tick => tick / perSecond;
    } else {
      let ti = 0, fromTick = 0, fromSec = 0, tempo = TEMPO;
      const at = tick => fromSec + (tick - fromTick) * tempo / 1e6 / division;
      toSeconds = tick => { // ticks must be asked for in rising order
        while (ti < tempos.length && tempos[ti].tick <= tick) {
          fromSec = at(tempos[ti].tick);
          fromTick = tempos[ti].tick;
          tempo = tempos[ti++].tempo;
        }
        return at(tick);
      };
    }
    return events.map(e => ({ t: toSeconds(e.tick), data: e.data }));
  }

  globalThis.MidiFile = { read, write };
})();
