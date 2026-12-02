// Sampled grand piano with sustain pedal support. A simple synth tone is used until
// the samples have loaded, or if they cannot be fetched.
// "source" keeps live playing and file playback apart.
(() => {
  let ctx = null, out = null, enabled = true, waking = false;
  const voices = new Map(); // "source:channel:note" -> voice
  const pedals = new Set(); // "source:channel"

  // Salamander Grand Piano by Alexander Holm (CC BY 3.0), one sample every third semitone from A0 to C8
  const SAMPLES = 'samples/';
  const samples = new Map(); // midi note -> AudioBuffer
  const sampleName = n => ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'][n % 12] + (Math.floor(n / 12) - 1);

  function init() {
    if (ctx) return;
    ctx = new AudioContext();
    const limiter = ctx.createDynamicsCompressor();
    out = ctx.createGain();
    out.gain.value = 0.6;
    out.connect(limiter).connect(ctx.destination);
  }

  function wake() {
    init();
    if (ctx.state === 'suspended') {
      waking = true; // so the very first click or key press is heard too
      ctx.resume().finally(() => { waking = false; });
    }
  }

  // resolves to true when every sample is ready
  async function load() {
    init();
    const notes = Array.from({ length: 30 }, (_, i) => 21 + i * 3);
    const results = await Promise.allSettled(notes.map(async n => {
      const response = await fetch(`${SAMPLES}${sampleName(n)}.mp3`);
      if (!response.ok) throw new Error(response.status);
      samples.set(n, await ctx.decodeAudioData(await response.arrayBuffer()));
    }));
    return results.every(r => r.status === 'fulfilled');
  }

  // returns the sound sources, already started and connected to gain
  function piano(buffer, root, note, level, gain) {
    const now = ctx.currentTime, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
    source.buffer = buffer;
    source.playbackRate.value = 2 ** ((note - root) / 12);
    filter.type = 'lowpass'; // soft notes sound darker
    filter.frequency.value = 900 + level * 15000;
    gain.gain.setValueAtTime(level * 1.6, now);
    source.connect(filter).connect(gain);
    source.start(now);
    return [source];
  }

  function tone(note, level, gain) {
    const now = ctx.currentTime, freq = 440 * 2 ** ((note - 69) / 12), filter = ctx.createBiquadFilter();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(level * 0.6, now + 0.006);
    gain.gain.setTargetAtTime(0, now + 0.006, note > 72 ? 0.7 : 1.4);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(12000, freq * (3 + level * 8)), now);
    filter.frequency.setTargetAtTime(freq * 2, now, 0.4);
    filter.connect(gain);
    return [['triangle', 1, 1], ['sine', 2, 0.35], ['sine', 3, 0.12]].map(([type, ratio, amount]) => {
      const o = ctx.createOscillator(), a = ctx.createGain();
      o.type = type;
      o.frequency.value = freq * ratio;
      a.gain.value = amount;
      o.connect(a).connect(filter);
      o.start(now);
      return o;
    });
  }

  function release(key, fast) {
    const v = voices.get(key);
    if (!v) return;
    voices.delete(key);
    const now = ctx.currentTime;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setTargetAtTime(0, now, fast ? 0.015 : 0.09);
    v.sources.forEach(o => o.stop(now + (fast ? 0.1 : 0.7)));
  }

  function noteOn(source, channel, note, velocity) {
    if (!enabled || !ctx || (ctx.state !== 'running' && !waking) || channel === 9) return; // 9 = drums
    const key = `${source}:${channel}:${note}`;
    release(key, true);
    const level = (velocity / 127) ** 1.6;
    const gain = ctx.createGain();
    const root = 21 + Math.round((Math.min(108, Math.max(21, note)) - 21) / 3) * 3;
    const buffer = samples.get(root);
    const sources = buffer ? piano(buffer, root, note, level, gain) : tone(note, level, gain);
    gain.connect(out);
    voices.set(key, { gain, sources, held: true });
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
    load,
    handle,
    silence,
    setEnabled(on) { enabled = on; if (!on && ctx) silence(); },
  };
})();
