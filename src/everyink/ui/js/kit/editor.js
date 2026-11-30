/* EveryInk tool kit: hands-on picture tools (draw & annotate, freehand crop, perspective, measure,
 * combine pictures, EXIF viewer/editor, poster printing). */
'use strict';

(() => {
  const K = EIKit;
  const { add, h, btn, newCanvas, cloneCanvas, loadImage, saveBlob, encodeCanvas, canvasToBlob, stemOf, post, fileOutToBlob, optionsForm, renderOutput } = K;
  const F = EIFx;

  /** A picture shown on a canvas that reports pointer positions in picture pixels. */
  function stage(root, { onDown, onMove, onUp, cursor = 'crosshair' } = {}) {
    const view = h('canvas', { style: { cursor } });
    const wrap = h('div', { class: 'kit-editor-wrap bg-checkerboard' }, view);
    root.append(wrap);
    const pos = e => { const r = view.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * view.width, y: (e.clientY - r.top) / r.height * view.height }; };
    let down = false;
    view.addEventListener('pointerdown', e => { down = true; view.setPointerCapture(e.pointerId); onDown && onDown(pos(e), e); });
    view.addEventListener('pointermove', e => { onMove && onMove(pos(e), down, e); });
    view.addEventListener('pointerup', e => { if (!down) return; down = false; onUp && onUp(pos(e), e); });
    view.addEventListener('dblclick', e => { onUp && onUp(pos(e), e, true); });
    return { view, wrap, scale() { const r = view.getBoundingClientRect(); return view.width / Math.max(1, r.width); } };
  }
  function pickOne(root, label, onCanvas) {
    const status = h('p', { class: 'kit-note' });
    const dz = K.dropZone(label, 'PNG, JPG, WebP, HEIC, AVIF, TIFF, GIF (first frame) ...', 'image/*,.heic,.heif,.avif,.jxl,.tif,.tiff', false, async fs => {
      status.textContent = 'Opening ...';
      try { const c = await loadImage(fs[0]); status.textContent = ''; dz.classList.add('kit-drop-small'); onCanvas(c, fs[0]); }
      catch (e) { status.textContent = e.message; }
    });
    root.append(dz, status);
    return dz;
  }
  const seg = (choices, value, onPick) => {
    const box = h('div', { class: 'kit-seg', role: 'group' });
    for (const [v, label, title] of choices) {
      const b = h('button', { type: 'button', class: v === value ? 'active' : '', title: title || label, onclick: () => { box.querySelectorAll('button').forEach(x => x.classList.remove('active')); b.classList.add('active'); onPick(v); } }, label);
      box.append(b);
    }
    return box;
  };
  const saveRow = (getCanvas, name) => h('div', { class: 'kit-out-actions' },
    btn('fa-download', 'Save PNG', async () => saveBlob(await canvasToBlob(getCanvas()), `${name()}.png`), 'ei-btn ei-btn-ink kit-btn-sm'),
    btn('fa-download', 'Save JPG', async () => saveBlob(await encodeCanvas(getCanvas(), 'jpg'), `${name()}.jpg`)),
    btn('fa-download', 'Save WebP', async () => saveBlob(await encodeCanvas(getCanvas(), 'webp'), `${name()}.webp`)));

  function arrowHead(x, x1, y1, x2, y2, size) {
    const a = Math.atan2(y2 - y1, x2 - x1);
    x.beginPath(); x.moveTo(x2, y2); x.lineTo(x2 - size * Math.cos(a - 0.45), y2 - size * Math.sin(a - 0.45)); x.lineTo(x2 - size * Math.cos(a + 0.45), y2 - size * Math.sin(a + 0.45)); x.closePath(); x.fill();
  }
  function bubble(x, s, fill, stroke, lw, text, font, color) {
    const { x0, y0, x1, y1 } = s; const L = Math.min(x0, x1), T = Math.min(y0, y1), W = Math.abs(x1 - x0), H = Math.abs(y1 - y0);
    const bodyH = H * 0.78; const r = Math.min(W, bodyH) * 0.25;
    x.beginPath(); x.moveTo(L + r, T); x.arcTo(L + W, T, L + W, T + bodyH, r); x.arcTo(L + W, T + bodyH, L, T + bodyH, r);
    x.lineTo(L + W * 0.35, T + bodyH); x.lineTo(L + W * 0.2, T + H); x.lineTo(L + W * 0.22, T + bodyH);
    x.arcTo(L, T + bodyH, L, T, r); x.arcTo(L, T, L + W, T, r); x.closePath();
    x.fillStyle = fill; x.fill(); x.lineWidth = lw; x.strokeStyle = stroke; x.stroke();
    if (text) { const fs = Math.max(10, Math.min(bodyH * 0.32, W / Math.max(4, text.length) * 1.8)); x.font = `600 ${fs}px ${font}`; x.fillStyle = color; x.textAlign = 'center'; x.textBaseline = 'middle'; wrapText(x, text, L + W / 2, T + bodyH / 2, W * 0.86, fs * 1.15); }
  }
  function wrapText(x, text, cx, cy, maxW, lh) {
    const words = String(text).split(/\s+/); const lines = []; let cur = '';
    for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (x.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    lines.forEach((l, i) => x.fillText(l, cx, cy + (i - (lines.length - 1) / 2) * lh));
  }

  // ======================================================================= draw on picture
  add('image', [{
    id: 'annotate', group: 'Text & marks', name: 'Draw on picture', type: 'custom',
    desc: 'Arrows, boxes, circles, pen, highlighter, text, emoji, speech bubbles, numbered steps, blur and pixelate areas.',
    keywords: 'annotate add arrow to image add emoji to photo speech bubble draw markup highlight blur face pixelate region censor screenshot editor numbered steps',
    mount(root) {
      let base = null, name = 'picture';
      const shapes = []; const redo = [];
      let tool = 'arrow', cur = null, counter = 1;
      const form = optionsForm([
        { key: 'color', label: 'Colour', type: 'color', default: '#e11d48' },
        { key: 'width', label: 'Line width', type: 'range', min: 1, max: 40, default: 6 },
        { key: 'fill', label: 'Fill shapes', type: 'check', default: false },
        { key: 'fillColor', label: 'Fill colour', type: 'color', default: '#ffffff', show: o => o.fill },
        { key: 'text', label: 'Text / emoji / bubble words', type: 'text', default: 'Look here!' },
        { key: 'font', label: 'Font', type: 'select', choices: EIKit.imageHelpers.FONTS, default: 'Segoe UI, sans-serif' },
        { key: 'size', label: 'Text size', type: 'range', min: 8, max: 300, default: 48 },
        { key: 'emoji', label: 'Emoji', type: 'select', default: '😀', choices: '😀 😂 😍 😎 🤔 😮 😡 😭 👍 👎 👉 👈 👆 👇 ✅ ❌ ⚠️ ❗ ❓ ⭐ 🔥 💯 ❤️ 💡 🎉 📌 🚫 ✨ 👀 🙌'.split(' ').map(e => [e, e]) },
        { key: 'strength', label: 'Blur / pixel size', type: 'range', min: 2, max: 60, default: 14 },
      ]);
      const tools = [['arrow', '➜ Arrow'], ['line', '╱ Line'], ['rect', '▭ Box'], ['ellipse', '◯ Circle'], ['pen', '✎ Pen'], ['marker', '▬ Highlighter'], ['text', 'T Text'], ['emoji', '☺ Emoji'], ['bubble', '💬 Bubble'], ['step', '① Step'], ['blur', 'Blur'], ['pixelate', 'Pixelate'], ['redact', '█ Black out']];
      const bar = h('div', { class: 'kit-row' }, seg(tools, tool, v => { tool = v; }));
      const undoBtn = btn('fa-rotate-left', 'Undo', () => { if (shapes.length) { redo.push(shapes.pop()); paint(); } });
      const redoBtn = btn('fa-rotate-right', 'Redo', () => { if (redo.length) { shapes.push(redo.pop()); paint(); } });
      const clearBtn = btn('fa-trash-can', 'Clear all', () => { shapes.length = 0; counter = 1; paint(); });
      const edit = h('div', { class: 'kit-tool', hidden: true });
      root.append(h('p', { class: 'kit-note', text: 'Pick a tool, then drag on the picture. Text, emoji and steps go where you click.' }));
      pickOne(root, 'Drop the picture to draw on, or click to choose', (c, f) => { base = c; name = stemOf(f.name); shapes.length = 0; counter = 1; edit.hidden = false; paint(); });
      root.append(edit);
      edit.append(bar, form.el, h('div', { class: 'kit-row' }, undoBtn, redoBtn, clearBtn));
      const st = stage(edit, {
        onDown(p) {
          if (!base) return;
          const o = form.get(); redo.length = 0;
          if (['text', 'emoji', 'step'].includes(tool)) { shapes.push({ tool, x0: p.x, y0: p.y, o, n: counter }); if (tool === 'step') counter++; paint(); return; }
          cur = { tool, x0: p.x, y0: p.y, x1: p.x, y1: p.y, pts: [[p.x, p.y]], o }; shapes.push(cur);
        },
        onMove(p, down) { if (!down || !cur) return; cur.x1 = p.x; cur.y1 = p.y; if (cur.tool === 'pen' || cur.tool === 'marker') cur.pts.push([p.x, p.y]); paint(); },
        onUp(p) {
          if (cur && p) { cur.x1 = p.x; cur.y1 = p.y; if (cur.tool === 'pen' || cur.tool === 'marker') cur.pts.push([p.x, p.y]); }
          if (cur && Math.hypot(cur.x1 - cur.x0, cur.y1 - cur.y0) < 3 && cur.pts.length < 3) shapes.pop();
          cur = null; paint();
        },
      });
      edit.append(saveRow(() => render(), () => `${name}_marked`));
      function render() {
        const out = cloneCanvas(base); const x = out.getContext('2d'); x.lineCap = 'round'; x.lineJoin = 'round';
        for (const s of shapes) drawShape(x, s, out);
        return out;
      }
      function paint() { if (!base) return; const r = render(); st.view.width = r.width; st.view.height = r.height; st.view.getContext('2d').drawImage(r, 0, 0); }
      function drawShape(x, s, out) {
        const o = s.o; const sc = Math.max(1, base.width / 1200); const lw = o.width * sc;
        x.save(); x.strokeStyle = o.color; x.fillStyle = o.color; x.lineWidth = lw;
        const L = Math.min(s.x0, s.x1 ?? s.x0), T = Math.min(s.y0, s.y1 ?? s.y0), W = Math.abs((s.x1 ?? s.x0) - s.x0), H = Math.abs((s.y1 ?? s.y0) - s.y0);
        switch (s.tool) {
          case 'arrow': x.beginPath(); x.moveTo(s.x0, s.y0); x.lineTo(s.x1, s.y1); x.stroke(); arrowHead(x, s.x0, s.y0, s.x1, s.y1, lw * 3.5 + 8); break;
          case 'line': x.beginPath(); x.moveTo(s.x0, s.y0); x.lineTo(s.x1, s.y1); x.stroke(); break;
          case 'rect': if (o.fill) { x.fillStyle = o.fillColor; x.fillRect(L, T, W, H); } x.strokeRect(L, T, W, H); break;
          case 'ellipse': x.beginPath(); x.ellipse(L + W / 2, T + H / 2, W / 2, H / 2, 0, 0, Math.PI * 2); if (o.fill) { x.fillStyle = o.fillColor; x.fill(); } x.stroke(); break;
          case 'pen': case 'marker':
            if (s.tool === 'marker') { x.globalAlpha = 0.35; x.lineWidth = lw * 4; x.lineCap = 'butt'; x.globalCompositeOperation = 'multiply'; }
            x.beginPath(); s.pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.stroke(); break;
          case 'text': { const fs = o.size * sc; x.font = `700 ${fs}px ${o.font}`; x.textBaseline = 'top'; x.lineWidth = fs / 8; x.strokeStyle = o.color === '#ffffff' ? '#000' : '#fff'; x.strokeText(o.text, s.x0, s.y0); x.fillText(o.text, s.x0, s.y0); break; }
          case 'emoji': { const fs = o.size * sc * 1.4; x.font = `${fs}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(o.emoji, s.x0, s.y0); break; }
          case 'step': { const r = Math.max(14, o.size * sc * 0.45); x.beginPath(); x.arc(s.x0, s.y0, r, 0, Math.PI * 2); x.fill(); x.lineWidth = Math.max(2, r / 7); x.strokeStyle = '#fff'; x.stroke(); x.fillStyle = '#fff'; x.font = `700 ${r * 1.15}px Segoe UI, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(s.n), s.x0, s.y0 + r * 0.05); break; }
          case 'bubble': bubble(x, s, o.fill ? o.fillColor : '#ffffff', o.color, lw, o.text, o.font, '#000'); break;
          case 'blur': case 'pixelate': case 'redact':
            if (W > 1 && H > 1) {
              if (s.tool === 'redact') { x.fillStyle = '#000'; x.fillRect(L, T, W, H); }
              else { const patch = F.crop(base, L, T, W, H); x.drawImage(s.tool === 'blur' ? F.blur(patch, o.strength * sc / 2) : F.pixelate(patch, o.strength * sc), L, T); }
            }
            break;
        }
        x.restore();
      }
    },
  }]);

  // ======================================================================= freehand / lasso crop
  add('image', [{
    id: 'lasso-crop', group: 'Crop & shape', name: 'Freehand crop', type: 'custom',
    desc: 'Draw around any shape by hand, or click points for a polygon, and keep only what is inside.',
    keywords: 'freehand crop irregular shape lasso polygon cut out custom shape',
    mount(root) {
      let base = null, name = 'picture', pts = [], mode = 'free', closed = false;
      const form = optionsForm([
        { key: 'trim', label: 'Trim to the shape', type: 'check', default: true },
        { key: 'feather', label: 'Soft edge (px)', type: 'range', min: 0, max: 30, default: 0 },
        { key: 'invert', label: 'Remove the inside instead', type: 'check', default: false },
      ], () => showResult());
      const edit = h('div', { class: 'kit-tool', hidden: true });
      const result = h('div', { class: 'kit-out' });
      root.append(h('p', { class: 'kit-note', text: 'Freehand: hold and draw around the part to keep. Polygon: click corner points, double-click to close.' }));
      pickOne(root, 'Drop a picture, or click to choose', (c, f) => { base = c; name = stemOf(f.name); pts = []; closed = false; edit.hidden = false; paint(); result.textContent = ''; });
      root.append(edit);
      edit.append(h('div', { class: 'kit-row' }, seg([['free', 'Freehand'], ['poly', 'Polygon (click points)']], mode, v => { mode = v; pts = []; closed = false; paint(); }), btn('fa-rotate-left', 'Start again', () => { pts = []; closed = false; paint(); result.textContent = ''; })), form.el);
      const st = stage(edit, {
        onDown(p) { if (!base) return; if (mode === 'free') { pts = [[p.x, p.y]]; closed = false; } else { if (closed) { pts = []; closed = false; } pts.push([p.x, p.y]); } paint(); },
        onMove(p, down) { if (mode === 'free' && down && !closed) { pts.push([p.x, p.y]); paint(); } else if (mode === 'poly' && pts.length && !closed) paint([p.x, p.y]); },
        onUp(p, e, dbl) { if (mode === 'free' && !closed && p && pts.length) pts.push([p.x, p.y]); if (mode === 'free' && pts.length > 5) { closed = true; paint(); showResult(); } else if (mode === 'poly' && dbl && pts.length > 2) { closed = true; paint(); showResult(); } },
      });
      edit.append(result);
      function paint(hover) {
        if (!base) return; const v = st.view; v.width = base.width; v.height = base.height; const x = v.getContext('2d'); x.drawImage(base, 0, 0);
        if (!pts.length) return; const lw = Math.max(2, base.width / 500);
        x.beginPath(); pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); if (hover) x.lineTo(hover[0], hover[1]); if (closed) x.closePath();
        if (closed) { x.save(); x.fillStyle = 'rgba(0,0,0,0.45)'; x.beginPath(); x.rect(0, 0, v.width, v.height); pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.closePath(); x.fill('evenodd'); x.restore(); x.beginPath(); pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.closePath(); }
        x.lineWidth = lw * 2; x.strokeStyle = '#fff'; x.stroke(); x.lineWidth = lw; x.strokeStyle = '#000'; x.setLineDash([lw * 4, lw * 3]); x.stroke(); x.setLineDash([]);
        if (mode === 'poly') { x.fillStyle = '#fff'; pts.forEach(p => { x.beginPath(); x.arc(p[0], p[1], lw * 2.5, 0, Math.PI * 2); x.fill(); x.stroke(); }); }
      }
      function cut() {
        const o = form.get(); const out = newCanvas(base.width, base.height); const x = out.getContext('2d');
        const path = new Path2D(); pts.forEach((p, i) => (i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1]))); path.closePath();
        x.save(); if (o.feather) x.filter = `blur(${o.feather}px)`; x.fillStyle = '#000'; if (o.invert) { x.fillRect(0, 0, out.width, out.height); x.globalCompositeOperation = 'destination-out'; } x.fill(path); x.restore();
        x.globalCompositeOperation = 'source-in'; x.drawImage(base, 0, 0);
        if (!o.trim || o.invert) return out;
        const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); const pad = o.feather;
        const L = Math.max(0, Math.min(...xs) - pad), T = Math.max(0, Math.min(...ys) - pad);
        return F.crop(out, L, T, Math.min(base.width, Math.max(...xs) + pad) - L, Math.min(base.height, Math.max(...ys) + pad) - T);
      }
      function showResult() { if (!closed || !base) return; renderOutput(result, { canvas: cut(), filename: `${name}_cut.png`, noJpg: true }, { id: 'lasso-crop' }); }
    },
  }]);

  // ======================================================================= perspective
  add('image', [{
    id: 'perspective', group: 'Rotate & flip', name: 'Perspective correction', type: 'custom',
    desc: 'Drag four corners onto a document, screen or sign to straighten it, or tilt a flat picture into 3D.',
    keywords: 'perspective image correction keystone document scan straighten warp quad 3d tilt',
    mount(root) {
      let base = null, name = 'picture', q = [], drag = -1, mode = 'fix';
      const form = optionsForm([
        { key: 'w', label: 'Result width (px, 0 = automatic)', type: 'number', default: 0, min: 0 },
        { key: 'h', label: 'Result height (px, 0 = automatic)', type: 'number', default: 0, min: 0 },
      ], () => show());
      const edit = h('div', { class: 'kit-tool', hidden: true }); const result = h('div', { class: 'kit-out' });
      root.append(h('p', { class: 'kit-note', text: 'Straighten: drag the four dots onto the corners of the thing you want flat. Tilt: drag the dots to where the picture\'s corners should go.' }));
      pickOne(root, 'Drop a picture, or click to choose', (c, f) => { base = c; name = stemOf(f.name); reset(); edit.hidden = false; paint(); show(); });
      root.append(edit);
      edit.append(h('div', { class: 'kit-row' }, seg([['fix', 'Straighten (scan a document)'], ['tilt', 'Tilt picture into 3D']], mode, v => { mode = v; reset(); paint(); show(); }), btn('fa-rotate-left', 'Reset corners', () => { reset(); paint(); show(); })), form.el);
      function reset() { const W = base.width, H = base.height; const m = mode === 'fix' ? 0.12 : 0; q = mode === 'fix' ? [[W * m, H * m], [W * (1 - m), H * m], [W * (1 - m), H * (1 - m)], [W * m, H * (1 - m)]] : [[W * 0.1, H * 0.05], [W * 0.9, H * 0.18], [W * 0.9, H * 0.82], [W * 0.1, H * 0.95]]; }
      const st = stage(edit, {
        onDown(p) { const r = 30 * st.scale(); drag = q.findIndex(c => Math.hypot(c[0] - p.x, c[1] - p.y) < r); },
        onMove(p, down) { if (down && drag >= 0) { q[drag] = [Math.max(0, Math.min(base.width, p.x)), Math.max(0, Math.min(base.height, p.y))]; paint(); } },
        onUp(p) { if (drag >= 0) { if (p) q[drag] = [Math.max(0, Math.min(base.width, p.x)), Math.max(0, Math.min(base.height, p.y))]; paint(); show(); } drag = -1; },
      });
      edit.append(result);
      function paint() {
        const v = st.view; v.width = base.width; v.height = base.height; const x = v.getContext('2d'); x.drawImage(base, 0, 0);
        const lw = Math.max(2, base.width / 400); x.lineWidth = lw; x.strokeStyle = '#fff'; x.beginPath(); q.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.closePath(); x.stroke();
        x.setLineDash([lw * 3, lw * 3]); x.strokeStyle = '#000'; x.stroke(); x.setLineDash([]);
        q.forEach((p, i) => { x.beginPath(); x.arc(p[0], p[1], lw * 6, 0, Math.PI * 2); x.fillStyle = '#000'; x.fill(); x.strokeStyle = '#fff'; x.stroke(); x.fillStyle = '#fff'; x.font = `700 ${lw * 6}px Segoe UI`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(i + 1), p[0], p[1]); });
      }
      function show() {
        if (!base) return; const o = form.get(); let out;
        if (mode === 'fix') {
          const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
          const W = o.w || Math.round(Math.max(d(q[0], q[1]), d(q[3], q[2]))), H = o.h || Math.round(Math.max(d(q[0], q[3]), d(q[1], q[2])));
          out = F.unwarpQuad(base, q, W, H);
        } else {
          const W = base.width, H = base.height; const map = F.homography([[0, 0], [W, 0], [W, H], [0, H]], q);
          const src = F.getData(base).data; out = newCanvas(W, H); const id = out.getContext('2d').createImageData(W, H); const dd = id.data;
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [sx, sy] = map(x + 0.5, y + 0.5); const xi = Math.floor(sx), yi = Math.floor(sy); if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue; const i = (y * W + x) * 4, j = (yi * W + xi) * 4; dd[i] = src[j]; dd[i + 1] = src[j + 1]; dd[i + 2] = src[j + 2]; dd[i + 3] = src[j + 3]; }
          out.getContext('2d').putImageData(id, 0, 0);
        }
        renderOutput(result, { canvas: out, filename: `${name}_perspective.png` }, { id: 'perspective' });
      }
    },
  }]);

  // ======================================================================= measure
  add('image', [{
    id: 'measure', group: 'Check & measure', name: 'Measure picture', type: 'custom',
    desc: 'Click to measure distances, angles and areas in pixels, or in real units after setting a scale.',
    keywords: 'measure image distance ruler angle protractor area perimeter pixels scale',
    mount(root) {
      let base = null, mode = 'dist', pts = [], hover = null;
      const form = optionsForm([
        { key: 'known', label: 'Scale: the first line you draw is this long', type: 'number', default: 0, min: 0, help: '0 = measure in pixels' },
        { key: 'unit', label: 'Unit', type: 'text', default: 'cm' },
      ], () => paint());
      const edit = h('div', { class: 'kit-tool', hidden: true }); const readout = h('div', { class: 'kit-out-html' });
      let scaleLine = null;
      pickOne(root, 'Drop a picture to measure, or click to choose', c => { base = c; pts = []; scaleLine = null; edit.hidden = false; paint(); });
      root.append(edit);
      edit.append(h('div', { class: 'kit-row' }, seg([['dist', 'Distance (2 clicks)'], ['angle', 'Angle (3 clicks)'], ['area', 'Area (click points, double-click to finish)']], mode, v => { mode = v; pts = []; paint(); }), btn('fa-rotate-left', 'Clear', () => { pts = []; paint(); })), form.el, readout);
      const st = stage(edit, {
        onDown(p) { if (!base) return; const need = { dist: 2, angle: 3, area: 999 }[mode]; if (pts.length >= need || (mode === 'area' && pts.done)) pts = []; pts.push([p.x, p.y]); paint(); },
        onMove(p) { hover = [p.x, p.y]; if (pts.length) paint(); },
        onUp(p, e, dbl) { if (dbl && mode === 'area' && pts.length > 2) { pts.done = true; paint(); } },
      });
      const fmt = px => { const o = form.get(); if (o.known > 0 && scaleLine) return `${(px / scaleLine * o.known).toFixed(2)} ${o.unit}`; return `${px.toFixed(1)} px`; };
      const fmtA = px2 => { const o = form.get(); if (o.known > 0 && scaleLine) return `${(px2 * (o.known / scaleLine) ** 2).toFixed(2)} ${o.unit}²`; return `${Math.round(px2).toLocaleString()} px²`; };
      function paint() {
        if (!base) return; const v = st.view; v.width = base.width; v.height = base.height; const x = v.getContext('2d'); x.drawImage(base, 0, 0);
        const lw = Math.max(2, base.width / 500); const P = [...pts]; const live = !pts.done && hover && ((mode === 'dist' && P.length === 1) || (mode === 'angle' && P.length && P.length < 3) || (mode === 'area' && P.length));
        if (live) P.push(hover);
        x.lineWidth = lw; x.strokeStyle = '#ff1a6b'; x.fillStyle = 'rgba(255,26,107,0.18)';
        x.beginPath(); P.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); if (mode === 'area' && P.length > 2) { x.closePath(); x.fill(); } x.stroke();
        P.forEach(p => { x.beginPath(); x.arc(p[0], p[1], lw * 2.5, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill(); x.stroke(); });
        let html = '<p class="kit-note">Click on the picture to start.</p>';
        if (mode === 'dist' && P.length >= 2) {
          const dx = P[1][0] - P[0][0], dy = P[1][1] - P[0][1]; const len = Math.hypot(dx, dy);
          if (pts.length === 2 && !scaleLine) scaleLine = len;
          html = `<p class="kit-big">${fmt(len)}</p><dl><dt>Across</dt><dd>${fmt(Math.abs(dx))}</dd><dt>Up / down</dt><dd>${fmt(Math.abs(dy))}</dd><dt>Angle</dt><dd>${(-Math.atan2(dy, dx) * 180 / Math.PI).toFixed(1)}°</dd><dt>Scale</dt><dd>${scaleLine && form.get().known > 0 ? `1 ${EIKit.esc(form.get().unit)} = ${(scaleLine / form.get().known).toFixed(2)} px` : 'pixels'}</dd></dl>`;
        } else if (mode === 'angle' && P.length === 3) {
          const a1 = Math.atan2(P[0][1] - P[1][1], P[0][0] - P[1][0]), a2 = Math.atan2(P[2][1] - P[1][1], P[2][0] - P[1][0]); let ang = Math.abs(a1 - a2) * 180 / Math.PI; if (ang > 180) ang = 360 - ang;
          html = `<p class="kit-big">${ang.toFixed(1)}°</p><p class="kit-note">Angle at the middle point. The other side is ${(360 - ang).toFixed(1)}°.</p>`;
        } else if (mode === 'area' && P.length > 2) {
          let A = 0, per = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; A += a[0] * b[1] - b[0] * a[1]; per += Math.hypot(b[0] - a[0], b[1] - a[1]); }
          html = `<p class="kit-big">${fmtA(Math.abs(A) / 2)}</p><dl><dt>Perimeter</dt><dd>${fmt(per)}</dd><dt>Corners</dt><dd>${P.length}</dd></dl>`;
        }
        readout.innerHTML = html;
      }
    },
  }]);

  // ======================================================================= combine
  add('image', [{
    id: 'combine', group: 'Combine & split', name: 'Combine pictures', type: 'custom',
    desc: 'Put several pictures side by side, stacked, or in a collage grid, with gaps and borders.',
    keywords: 'combine images stitch merge join side by side collage grid vertical horizontal before after',
    mount(root) {
      const pics = [];
      const list = h('div', { class: 'kit-thumbs' }); const result = h('div', { class: 'kit-out' });
      const form = optionsForm([
        { key: 'layout', label: 'Layout', type: 'select', choices: [['row', 'Side by side'], ['col', 'Stacked'], ['grid', 'Grid']], default: 'row' },
        { key: 'cols', label: 'Columns', type: 'number', default: 2, min: 1, show: o => o.layout === 'grid' },
        { key: 'size', label: 'Make them', type: 'select', choices: [['same', 'Same height (side by side) / width (stacked)'], ['orig', 'Original sizes'], ['cell', 'Fill equal cells (crop)']], default: 'same' },
        { key: 'gap', label: 'Gap (px)', type: 'number', default: 10, min: 0 },
        { key: 'border', label: 'Outer border (px)', type: 'number', default: 0, min: 0 },
        { key: 'bg', label: 'Background', type: 'color', default: '#ffffff' },
        { key: 'transparent', label: 'Transparent background', type: 'check', default: false },
        { key: 'align', label: 'Align', type: 'select', choices: [['center', 'Centre'], ['start', 'Top / left'], ['end', 'Bottom / right']], default: 'center' },
        { key: 'radius', label: 'Round each picture (px)', type: 'number', default: 0, min: 0 },
        { key: 'max', label: 'Longest side at most (px, 0 = no limit)', type: 'number', default: 4000, min: 0 },
      ], () => draw());
      root.append(K.dropZone('Drop two or more pictures, or click to choose', 'They are joined in the order shown. Click a thumbnail to remove it.', 'image/*,.heic,.avif,.tif,.tiff', true, async fs => {
        for (const f of fs) { try { pics.push({ c: await loadImage(f), name: f.name }); } catch (e) { alert(`${f.name}: ${e.message}`); } }
        thumbs(); draw();
      }), list, form.el, result);
      function thumbs() {
        list.textContent = '';
        pics.forEach((p, i) => {
          const t = newCanvas(64, 64 * p.c.height / p.c.width); t.getContext('2d').drawImage(p.c, 0, 0, t.width, t.height);
          list.append(h('button', { type: 'button', class: 'kit-thumb', title: `${p.name} (click to remove)`, onclick: () => { pics.splice(i, 1); thumbs(); draw(); } }, t));
        });
      }
      function draw() {
        if (pics.length < 1) { result.textContent = ''; return; }
        const o = form.get(); const g = o.gap, B = o.border;
        let items = pics.map(p => p.c);
        const cols = o.layout === 'row' ? items.length : o.layout === 'col' ? 1 : Math.max(1, o.cols | 0);
        const rows = Math.ceil(items.length / cols);
        let cellW, cellH, out, x;
        if (o.layout === 'row' && o.size === 'same') { const H = Math.min(...items.map(c => c.height)); items = items.map(c => F.resize(c, c.width * H / c.height, H)); }
        if (o.layout === 'col' && o.size === 'same') { const W = Math.min(...items.map(c => c.width)); items = items.map(c => F.resize(c, W, c.height * W / c.width)); }
        if (o.size === 'cell' || o.layout === 'grid') {
          cellW = Math.min(...items.map(c => c.width)); cellH = o.size === 'cell' ? Math.min(...items.map(c => c.height)) : Math.max(...items.map(c => c.height * cellW / c.width));
          if (o.size === 'cell') items = items.map(c => { const k = Math.max(cellW / c.width, cellH / c.height); const r = F.resize(c, c.width * k, c.height * k); return F.crop(r, (r.width - cellW) / 2, (r.height - cellH) / 2, cellW, cellH); });
          else items = items.map(c => F.resize(c, cellW, c.height * cellW / c.width));
        }
        const colW = [], rowH = [];
        items.forEach((c, i) => { const ci = i % cols, ri = Math.floor(i / cols); colW[ci] = Math.max(colW[ci] || 0, c.width); rowH[ri] = Math.max(rowH[ri] || 0, c.height); });
        const W = colW.reduce((a, b) => a + b, 0) + g * (cols - 1) + 2 * B, H = rowH.reduce((a, b) => a + b, 0) + g * (rows - 1) + 2 * B;
        out = newCanvas(W, H); x = out.getContext('2d'); if (!o.transparent) { x.fillStyle = o.bg; x.fillRect(0, 0, W, H); }
        items.forEach((c, i) => {
          const ci = i % cols, ri = Math.floor(i / cols);
          const cx = B + colW.slice(0, ci).reduce((a, b) => a + b, 0) + g * ci, cy = B + rowH.slice(0, ri).reduce((a, b) => a + b, 0) + g * ri;
          const al = v => (o.align === 'start' ? 0 : o.align === 'end' ? 1 : 0.5) * v;
          const px = cx + al(colW[ci] - c.width), py = cy + al(rowH[ri] - c.height);
          if (o.radius > 0) { x.save(); F.roundedPath(x, px, py, c.width, c.height, o.radius); x.clip(); x.drawImage(c, px, py); x.restore(); } else x.drawImage(c, px, py);
        });
        if (o.max > 0 && Math.max(W, H) > o.max) { const k = o.max / Math.max(W, H); out = F.resize(out, W * k, H * k); }
        renderOutput(result, { canvas: out, filename: 'combined.png' }, { id: 'combine' });
      }
    },
  }]);

  // ======================================================================= EXIF
  add('image', [{
    id: 'exif', group: 'Check & measure', name: 'EXIF viewer, editor & remover', type: 'custom',
    desc: 'See camera, date, lens and GPS details hidden in photos, edit them, or strip them for privacy.',
    keywords: 'exif data viewer editor remove exif metadata gps location privacy camera strip',
    mount(root) {
      let file = null;
      const info = h('div', { class: 'kit-out' }); const editBox = h('div', { class: 'kit-tool', hidden: true }); const result = h('div', { class: 'kit-out' });
      root.append(K.dropZone('Drop a photo, or click to choose', 'JPG, HEIC, WebP, PNG, TIFF, AVIF', 'image/*,.heic,.heif,.avif,.tif,.tiff,.jxl', false, async fs => { file = fs[0]; await read(); }), info, editBox, result);
      const fields = ['Artist', 'Copyright', 'ImageDescription', 'Make', 'Model', 'Software', 'DateTime', 'DateTimeOriginal', 'UserComment', 'LensModel'];
      let form = null;
      async function read() {
        info.textContent = 'Reading ...'; result.textContent = '';
        const fd = new FormData(); fd.append('file', file, file.name);
        try {
          const j = await post('/api/kit/exif/read', fd);
          const rows = [['Group', 'Tag', 'Value'], ...j.tags.map(t => [t.group, t.name, typeof t.value === 'object' ? JSON.stringify(t.value) : String(t.value)])];
          const i = j.info;
          const sum = `<dl><dt>File</dt><dd>${K.esc(file.name)} · ${eiFormatSize(file.size)}</dd><dt>Format</dt><dd>${K.esc(i.format)} · ${K.esc(i.mode)} · ${i.width} × ${i.height} px${i.frames > 1 ? ` · ${i.frames} frames` : ''}</dd><dt>DPI</dt><dd>${i.dpi ? K.esc(JSON.stringify(i.dpi)) : 'not set'}</dd><dt>Colour profile</dt><dd>${i.icc_profile ? 'Yes' : 'No'}${i.has_xmp ? ' · has XMP data' : ''}</dd><dt>Location</dt><dd>${j.gps ? `${j.gps[0]}, ${j.gps[1]} <strong>(this photo shows where it was taken)</strong>` : 'No GPS location'}</dd><dt>EXIF tags</dt><dd>${j.tags.length}</dd></dl>`;
          info.textContent = '';
          renderOutput(info, { html: sum, ...(j.tags.length ? { table: rows } : { note: 'This file has no EXIF tags.' }) }, { id: 'exif' });
          const current = {}; for (const t of j.tags) if (fields.includes(t.name)) current[t.name] = String(t.value);
          editBox.textContent = ''; editBox.hidden = false;
          form = optionsForm(fields.map(k => ({ key: k, label: k.replace(/([a-z])([A-Z])/g, '$1 $2'), type: 'text', default: current[k] || '' })));
          editBox.append(h('h3', { class: 'kit-group', text: 'Edit or remove' }), form.el, h('div', { class: 'kit-out-actions' },
            btn('fa-floppy-disk', 'Save with these tags', () => write(false, false), 'ei-btn ei-btn-ink kit-btn-sm'),
            btn('fa-location-dot', 'Remove only the location', () => write(false, true)),
            btn('fa-eraser', 'Remove all metadata', () => write(true, false))));
        } catch (e) { info.textContent = ''; info.append(h('p', { class: 'kit-error', text: e.message })); }
      }
      async function write(removeAll, removeGps) {
        const fd = new FormData(); fd.append('file', file, file.name); fd.append('fields', JSON.stringify(form ? form.get() : {}));
        fd.append('remove_all', removeAll ? 'true' : 'false'); fd.append('remove_gps', removeGps ? 'true' : 'false');
        try { const j = await post('/api/kit/exif/write', fd); await saveBlob(fileOutToBlob(j.file), j.file.filename); }
        catch (e) { alert(e.message); }
      }
    },
  }]);

  // ======================================================================= poster
  add('image', [{
    id: 'poster', group: 'Print', name: 'Print picture on several pages', type: 'custom',
    desc: 'Blow a picture up into a big poster made of A4 or Letter pages, with overlap and cut marks (PDF).',
    keywords: 'print image on multiple pages poster rasterbator tile big print a4 letter pdf',
    mount(root) {
      let file = null, pic = null;
      const prev = h('div', { class: 'kit-out' }); const result = h('div', { class: 'kit-out' });
      const form = optionsForm([
        { key: 'cols', label: 'Pages across', type: 'number', default: 2, min: 1, max: 20 },
        { key: 'rows', label: 'Pages down', type: 'number', default: 2, min: 1, max: 20 },
        { key: 'paper', label: 'Paper', type: 'select', choices: [['a4', 'A4'], ['letter', 'US Letter'], ['a3', 'A3'], ['legal', 'US Legal'], ['a5', 'A5']], default: 'a4' },
        { key: 'landscape', label: 'Landscape pages', type: 'check', default: false },
        { key: 'margin', label: 'Margin (mm)', type: 'number', default: 10, min: 0 },
        { key: 'overlap', label: 'Overlap for gluing (mm)', type: 'number', default: 5, min: 0 },
        { key: 'cut_marks', label: 'Cut marks', type: 'check', default: true },
        { key: 'dpi', label: 'Print quality (dpi)', type: 'select', choices: [['150', '150 (small file)'], ['200', '200'], ['300', '300 (sharp)']], default: '200' },
      ], () => preview());
      root.append(K.dropZone('Drop the picture to print big, or click to choose', '', 'image/*,.heic,.avif,.tif,.tiff', false, async fs => { file = fs[0]; pic = await loadImage(file); preview(); }), form.el, prev,
        h('div', { class: 'kit-gen-actions' }, btn('fa-file-pdf', 'Make the PDF', make, 'ei-btn ei-btn-ink')), result);
      function preview() {
        if (!pic) return; const o = form.get(); const PW = { a4: [210, 297], letter: [215.9, 279.4], a3: [297, 420], legal: [215.9, 355.6], a5: [148, 210] }[o.paper];
        let [pw, ph] = PW; if (o.landscape) [pw, ph] = [ph, pw];
        const cw = pw - 2 * o.margin, ch = ph - 2 * o.margin; const tw = o.cols * cw - (o.cols - 1) * o.overlap, th = o.rows * ch - (o.rows - 1) * o.overlap;
        const k = Math.min(tw / pic.width, th / pic.height);
        const scale = 600 / Math.max(tw, th); const c = newCanvas(tw * scale, th * scale); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        x.drawImage(pic, (tw - pic.width * k) / 2 * scale, (th - pic.height * k) / 2 * scale, pic.width * k * scale, pic.height * k * scale);
        x.strokeStyle = '#000'; x.setLineDash([6, 4]); for (let i = 1; i < o.cols; i++) { const px = (i * (cw - o.overlap)) * scale; x.beginPath(); x.moveTo(px, 0); x.lineTo(px, c.height); x.stroke(); } for (let j = 1; j < o.rows; j++) { const py = (j * (ch - o.overlap)) * scale; x.beginPath(); x.moveTo(0, py); x.lineTo(c.width, py); x.stroke(); }
        renderOutput(prev, { canvas: c, note: `Finished poster: about ${(pic.width * k / 10).toFixed(1)} × ${(pic.height * k / 10).toFixed(1)} cm on ${o.cols * o.rows} pages.` }, { id: 'poster' });
      }
      async function make() {
        if (!file) return alert('Choose a picture first.');
        const o = form.get(); const fd = new FormData(); fd.append('file', file, file.name);
        Object.entries(o).forEach(([k, v]) => fd.append(k, String(v)));
        result.textContent = 'Making the PDF ...';
        try { const j = await post('/api/kit/poster', fd); result.textContent = ''; renderOutput(result, { files: [{ name: j.file.filename, blob: fileOutToBlob(j.file) }] }, { id: 'poster' }); }
        catch (e) { result.textContent = ''; result.append(h('p', { class: 'kit-error', text: e.message })); }
      }
    },
  }]);

  // ======================================================================= picture formats (uses Convert files' engine)
  add('image', [{
    id: 'image-convert', group: 'Convert', name: 'Picture format converter', type: 'custom',
    desc: 'HEIC (iPhone), AVIF, JPEG XL, WebP, PNG, JPG, GIF, BMP, TIFF, ICO and SVG into each other, many at once.',
    keywords: 'image converter heic to jpg heic to png avif to jpg avif to png jxl to jpg jxl to png jpg to jxl jpg to png png to jpg webp to png png to webp bmp tiff ico convert picture format',
    mount(root) {
      const files = []; const out = h('div', { class: 'kit-out' }); const info = h('div', { class: 'kit-out' });
      const form = optionsForm([
        { key: 'to', label: 'Convert to', type: 'select', choices: [['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP'], ['avif', 'AVIF'], ['jxl', 'JPEG XL (JXL)'], ['gif', 'GIF'], ['bmp', 'BMP'], ['tiff', 'TIFF'], ['ico', 'ICO (icon)'], ['pdf', 'PDF']], default: 'jpg' },
        { key: 'quality', label: 'Quality', type: 'range', min: 10, max: 100, default: 90, unit: '%', show: o => ['jpg', 'webp', 'avif', 'jxl'].includes(o.to) },
        { key: 'resize_pct', label: 'Size', type: 'range', min: 5, max: 200, default: 100, unit: '%' },
      ]);
      root.append(K.dropZone('Drop pictures, or click to choose', 'HEIC, HEIF, AVIF, JXL, WebP, PNG, JPG, GIF, BMP, TIFF, ICO, SVG', 'image/*,.heic,.heif,.avif,.jxl,.tif,.tiff,.ico,.svg', true, fs => { files.push(...fs); renderOutput(info, { table: [['File', 'Size'], ...files.map(f => [f.name, eiFormatSize(f.size)])] }, { id: 'conv' }); }), info, form.el,
        h('div', { class: 'kit-gen-actions' }, btn('fa-repeat', 'Convert', run, 'ei-btn ei-btn-ink'), btn('fa-trash-can', 'Clear', () => { files.length = 0; info.textContent = ''; out.textContent = ''; })), out);
      async function run() {
        if (!files.length) return alert('Add some pictures first.');
        const o = form.get(); const done = []; out.textContent = '';
        for (const f of files) {
          out.textContent = `Converting ${f.name} ...`;
          const fd = new FormData(); fd.append('file', f, f.name); fd.append('target_format', o.to); fd.append('options', JSON.stringify({ quality: o.quality, resize_pct: o.resize_pct }));
          try { const r = await fetch('/api/convert/file', { method: 'POST', body: fd }); const j = await r.json(); if (!r.ok || j.error) throw new Error(j.error || r.status); const blob = K.b64ToBlob(j.base64_data, j.mime_type); done.push({ name: j.filename, blob, preview: /^image\/(png|jpeg|webp|gif|avif|bmp)/.test(j.mime_type) ? URL.createObjectURL(blob) : null }); }
          catch (e) { done.push({ name: `${f.name} (failed: ${e.message})`, blob: new Blob([]) }); }
        }
        out.textContent = '';
        renderOutput(out, { files: done, zipName: `converted_${o.to}.zip` }, { id: 'conv' });
      }
    },
  }]);

  EIKit.editorHelpers = { stage, pickOne, seg, saveRow, arrowHead, wrapText };
})();
