// A small piano-like synth with sustain pedal support.
// "source" keeps live playing and file playback apart.
(() => {
  let ctx = null, out = null, enabled = true;
  const voices = new Map(); // "source:channel:note" -> voice
  const pedals = new Set(); // "source:channel"

  function wake() {
    if (!ctx) {
      ctx = new AudioContext();
      const limiter = ctx.createDynamicsCompressor();
      out = ctx.createGain();
      out.gain.value = 0.35;
      out.connect(limiter).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  function release(key, fast) {
    const v = voices.get(key);
    if (!v) return;
    voices.delete(key);
    const now = ctx.currentTime;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setTargetAtTime(0, now, fast ? 0.015 : 0.09);
    v.oscillators.forEach(o => o.stop(now + (fast ? 0.1 : 0.7)));
  }

  function noteOn(source, channel, note, velocity) {
    if (!enabled || !ctx || ctx.state !== 'running' || channel === 9) return; // 9 = drums
    const key = `${source}:${channel}:${note}`;
    release(key, true);
    const now = ctx.currentTime, freq = 440 * 2 ** ((note - 69) / 12);
    const level = (velocity / 127) ** 1.6;
    const gain = ctx.createGain(), filter = ctx.createBiquadFilter();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.006);
    gain.gain.setTargetAtTime(0, now + 0.006, note > 72 ? 0.7 : 1.4);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(12000, freq * (3 + level * 8)), now);
    filter.frequency.setTargetAtTime(freq * 2, now, 0.4);
    const oscillators = [['triangle', 1, 1], ['sine', 2, 0.35], ['sine', 3, 0.12]].map(([type, ratio, amount]) => {
      const o = ctx.createOscillator(), a = ctx.createGain();
      o.type = type;
      o.frequency.value = freq * ratio;
      a.gain.value = amount;
      o.connect(a).connect(filter);
      o.start(now);
      return o;
    });
    filter.connect(gain).connect(out);
    voices.set(key, { gain, oscillators, held: true });
  }

  function handle(source, data) {
    const type = data[0] & 0xf0, channel = data[0] & 0x0f, pedal = `${source}:${channel}`;
    if (type === 0x90 && data[2] > 0) {
      noteOn(source, channel, data[1], data[2]);
    } else if (type === 0x80 || type === 0x90) {
      const key = `${pedal}:${data[1]}`, v = voices.get(key);
      if (!v) return;
      v.held = false;
      if (!pedals.has(pedal)) release(key);
    } else if (type === 0xb0 && data[1] === 64) {
      if (data[2] >= 64) { pedals.add(pedal); return; }
      pedals.delete(pedal);
      for (const [key, v] of voices) if (!v.held && key.startsWith(pedal + ':')) release(key);
    }
  }

  function silence(source) {
    for (const key of [...voices.keys()]) if (!source || key.startsWith(source + ':')) release(key, true);
    for (const p of [...pedals]) if (!source || p.startsWith(source + ':')) pedals.delete(p);
  }

  globalThis.Synth = {
    wake,
    handle,
    silence,
    setEnabled(on) { enabled = on; if (!on && ctx) silence(); },
  };
})();
