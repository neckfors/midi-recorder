// Draws the 88-key piano and the notes rising from it.
// A note is { n: midi number, v: velocity, s: start, e: end or null while held } in seconds.
(() => {
  const FIRST = 21, LAST = 108;      // A0 to C8
  const SPEED = 130;                 // pixels per second
  const isBlack = n => [1, 3, 6, 8, 10].includes(n % 12);

  const keys = [];
  let whites = 0;
  for (let n = FIRST; n <= LAST; n++) keys[n] = { n, black: isBlack(n), at: isBlack(n) ? whites : whites++ };

  const canvas = document.getElementById('canvas');
  const g = canvas.getContext('2d');
  let width = 0, height = 0;

  new ResizeObserver(() => {
    const ratio = window.devicePixelRatio || 1;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
  }).observe(canvas);

  function box(x, y, w, h, radius, fill) {
    g.beginPath();
    g.roundRect(x, y, w, h, radius);
    g.fillStyle = fill;
    g.fill();
  }

  const keyboard = () => {
    const white = width / whites;
    const keyHeight = Math.min(130, Math.max(60, white * 5.5));
    return { white, keyHeight, top: height - keyHeight - 3 };
  };
  const place = (k, white) => k.black ? [k.at * white - white * 0.31, white * 0.62] : [k.at * white, white];

  // the key under a point on the screen, with how far down the key it is (0 to 1), or null
  function keyAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect(), { white, keyHeight, top } = keyboard();
    const x = clientX - rect.left, y = clientY - rect.top - top - 3;
    if (y < 0 || y > keyHeight) return null;
    for (const black of [true, false]) { // black keys lie on top
      const h = black ? keyHeight * 0.62 : keyHeight;
      if (y > h) continue;
      const k = keys.find(k => {
        if (!k || k.black !== black) return false;
        const [left, w] = place(k, white);
        return x >= left && x < left + w;
      });
      if (k) return { n: k.n, depth: y / h };
    }
    return null;
  }

  // where a note lies on the screen at the time now
  function rect(note, now) {
    const { white, top } = keyboard(), [x, w] = place(keys[note.n], white);
    const y = top - (now - note.s) * SPEED;
    return [x + 1, y, Math.max(2, w - 2), Math.max(4, (note.e - note.s) * SPEED)];
  }

  // the note under a point on the screen, or null
  function noteAt(clientX, clientY, notes, now) {
    const box = canvas.getBoundingClientRect(), x = clientX - box.left, y = clientY - box.top;
    if (y >= keyboard().top) return null;
    const hit = note => {
      if (!keys[note.n] || note.s > now) return false;
      const [left, up, w, h] = rect(note, now);
      return x >= left - 2 && x <= left + w + 2 && y >= up - 3 && y <= up + h + 3;
    };
    return [...notes].reverse().find(n => hit(n) && keys[n.n].black) || notes.find(hit) || null;
  }

  // seconds of playing that fit above the keyboard
  const span = () => (canvas.clientHeight - Math.min(130, Math.max(60, canvas.clientWidth / whites * 5.5))) / SPEED;

  // layers: [{ notes, now }], each with its own clock
  // edit (in the editor): { now, beats: [{ t, bar }], old: [notes], selected: id }
  function draw(layers, edit) {
    const { white, keyHeight, top } = keyboard();

    g.clearRect(0, 0, width, height);
    g.fillStyle = '#ffffff0f';
    for (let n = 24; n <= LAST; n += 12) g.fillRect(keys[n].at * white, 0, 1, top);

    const pressed = new Set();
    g.save();
    g.beginPath();
    g.rect(0, 0, width, top);
    g.clip();
    for (const { t, bar } of edit?.beats || []) {
      g.fillStyle = bar ? '#ffffff47' : '#ffffff17';
      g.fillRect(0, top - (edit.now - t) * SPEED, width, 1);
    }
    for (const { notes, now } of layers) {
      for (const note of notes) {
        const k = keys[note.n];
        if (!k || note.s > now) continue;
        const held = note.e === null || note.e > now;
        if (held) pressed.add(note.n);
        const bottom = top - (held ? 0 : (now - note.e) * SPEED);
        if (bottom < 0) continue;
        const head = top - (now - note.s) * SPEED;
        const [x, w] = place(k, white);
        const h = Math.max(4, bottom - head);
        const [dark, light] = k.black ? ['#0ea5c6', '#a5f3fc'] : ['#8b5cf6', '#e9d5ff'];
        const fill = g.createLinearGradient(0, bottom - h, 0, bottom);
        fill.addColorStop(0, held ? light : dark);
        fill.addColorStop(1, held ? dark : dark + '55');
        g.globalAlpha = 0.45 + 0.55 * note.v / 127;
        g.shadowColor = dark;
        g.shadowBlur = held ? 22 : 10;
        const picked = edit && note.id !== undefined && note.id === edit.selected;
        if (picked) g.globalAlpha = 1;
        box(x + 1, bottom - h, Math.max(2, w - 2), h, Math.min(4, w / 3), picked ? '#fbbf24' : fill);
      }
    }
    g.globalAlpha = 1;
    g.shadowBlur = 0;
    g.strokeStyle = '#ffffff66';
    for (const note of edit?.old || []) {
      if (!keys[note.n] || note.s > edit.now) continue;
      g.beginPath();
      g.roundRect(...rect(note, edit.now), 3);
      g.stroke();
    }
    g.restore();

    const fade = g.createLinearGradient(0, 0, 0, 90);
    fade.addColorStop(0, '#0e0e18');
    fade.addColorStop(1, '#0e0e1800');
    g.fillStyle = fade;
    g.fillRect(0, 0, width, 90);

    const line = g.createLinearGradient(0, 0, width, 0);
    line.addColorStop(0, '#a78bfa');
    line.addColorStop(1, '#22d3ee');
    g.fillStyle = line;
    g.fillRect(0, top, width, 3);
    g.fillStyle = '#05050a';
    g.fillRect(0, top + 3, width, keyHeight);

    for (const black of [false, true]) {
      for (const k of keys) {
        if (!k || k.black !== black) continue;
        const [x, w] = place(k, white), on = pressed.has(k.n);
        const h = black ? keyHeight * 0.62 : keyHeight;
        const fill = g.createLinearGradient(0, top + 3, 0, top + 3 + h);
        const stops = on ? (black ? ['#0e7490', '#67e8f9'] : ['#8b5cf6', '#d8b4fe'])
          : (black ? ['#08080e', '#2a2b3a'] : ['#cfd0dc', '#ffffff']);
        fill.addColorStop(0, stops[0]);
        fill.addColorStop(black ? 1 : 0.3, stops[1]);
        g.shadowColor = '#a78bfa';
        g.shadowBlur = on ? 18 : 0;
        box(x + (black ? 0 : 0.5), top + 3, w - (black ? 0 : 1), h, [0, 0, 3, 3], fill);
        g.shadowBlur = 0;
      }
    }
  }

  globalThis.Roll = { draw, keyAt, noteAt, span, SPEED };
})();
