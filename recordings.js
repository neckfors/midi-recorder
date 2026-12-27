// Recordings kept in this browser (localStorage), newest first.
(() => {
  const KEY = 'midi-recorder.takes';

  function list() {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
  }

  function write(takes) {
    try { localStorage.setItem(KEY, JSON.stringify(takes)); return true; } catch { return false; }
  }

  // takes kept before names existed only have a number
  const title = take => take.title || `Recording #${take.number}`;

  // one above the highest number used for this name in the list; gaps stay empty
  function nextTitle(name) {
    const base = name.replace(/\s*#\d+\s*$/, '').trim() || 'Recording';
    const same = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} #(\\d+)$`, 'i');
    return `${base} #${list().reduce((max, t) => Math.max(max, Number(same.exec(title(t))?.[1]) || 0), 0) + 1}`;
  }

  // returns the stored take, or null if the browser refused (storage full or blocked)
  function add(bytes, name, duration) {
    const takes = list(), created = Date.now();
    const number = takes.reduce((max, t) => Math.max(max, t.number), 0) + 1;
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    const take = { id: `${created}-${number}`, number, title: name, created, duration, data: btoa(binary) };
    return write([take, ...takes]) ? take : null;
  }

  const rename = (id, name) => write(list().map(t => t.id === id ? { ...t, title: name } : t));
  const remove = id => write(list().filter(t => t.id !== id));
  const bytes = take => Uint8Array.from(atob(take.data), c => c.charCodeAt(0));

  globalThis.Takes = { list, add, rename, remove, bytes, title, nextTitle };
})();
