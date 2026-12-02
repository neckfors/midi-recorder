// Recordings kept in this browser (localStorage), newest first.
(() => {
  const KEY = 'midi-recorder.takes';

  function list() {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
  }

  function write(takes) {
    try { localStorage.setItem(KEY, JSON.stringify(takes)); return true; } catch { return false; }
  }

  // returns the stored take, or null if the browser refused (storage full or blocked)
  function add(bytes, file, duration) {
    const takes = list(), created = Date.now();
    const number = takes.reduce((max, t) => Math.max(max, t.number), 0) + 1;
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    const take = { id: `${created}-${number}`, number, file, created, duration, data: btoa(binary) };
    return write([take, ...takes]) ? take : null;
  }

  const remove = id => write(list().filter(t => t.id !== id));
  const bytes = take => Uint8Array.from(atob(take.data), c => c.charCodeAt(0));

  globalThis.Takes = { list, add, remove, bytes };
})();
