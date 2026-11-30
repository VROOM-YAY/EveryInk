/* EveryInk tool kit: the frame every small tool runs in.
 *
 * A tool is a plain object registered with EIKit.add(category, [...]). The kit draws its page:
 *   type 'text'   input box -> options -> output (run(text, opts) returns text, {html}, {canvas}, {table}, {files})
 *   type 'gen'    options -> Generate -> output (run(opts) returns the same shapes)
 *   type 'image'  one or many pictures -> options -> live preview -> save one / save all as ZIP
 *                 (apply(canvas, opts, info) returns a canvas)
 *   type 'custom' mount(root, kit) builds its own page
 *   type 'panel'  one of the big tools with its own panel (shell.js EI_TOOLS); the shell opens it
 * Everything runs in this window; the few jobs a browser cannot do go to /api/kit/* on the local engine.
 */
'use strict';

const EIKit = (() => {
  const CATS = {
    all:     { title: 'All tools',              icon: 'fa-magnifying-glass',     blurb: 'Search every tool in EveryInk\'s tool kit.' },
    image:   { title: 'Edit pictures',          icon: 'fa-crop-simple',          blurb: 'Crop, resize, rotate, frame, combine, split, watermark and check pictures, one or a whole batch.' },
    effects: { title: 'Picture effects',        icon: 'fa-wand-magic-sparkles',  blurb: 'Filters and colour adjustments with a live preview, for one picture or a batch.' },
    anim:    { title: 'GIF, video & screen',    icon: 'fa-film',                 blurb: 'Edit animated GIF, WebP and PNG files, make animations from video or pictures, record the screen.' },
    text:    { title: 'Text & lists',           icon: 'fa-font',                 blurb: 'Clean up, sort, count, convert and restyle text and lists.' },
    code:    { title: 'Code & data',            icon: 'fa-code',                 blurb: 'JSON, CSV, XML and YAML, encoders, hashes, beautifiers, diff and regular expressions.' },
    numbers: { title: 'Numbers & maths',        icon: 'fa-calculator',           blurb: 'Calculators, number bases, sequences, primes, matrices and unit conversions.' },
    time:    { title: 'Date & time',            icon: 'fa-clock',                blurb: 'Date differences, timestamps, time zones, timers, calendars and clocks.' },
    colors:  { title: 'Colours',                icon: 'fa-palette',              blurb: 'Pick, mix, convert and build colour schemes and gradients.' },
    random:  { title: 'Random',                 icon: 'fa-dice',                 blurb: 'Random numbers, passwords, dice, coins, names, data and shuffles.' },
    draw:    { title: 'Draw & generate',        icon: 'fa-shapes',               blurb: 'QR codes, fractals, gradients, text art, grids, placeholders and charts.' },
    files:   { title: 'Files',                  icon: 'fa-file-zipper',          blurb: 'Split and join files, hashes, Base64, hex view, PDF pages to pictures and posters.' },
  };
  const tools = [];
  const byId = {};
  let current = { cat: 'image', tool: null };
  let cleanup = null;

  // ------------------------------------------------------------------ registry
  function add(cat, defs, first) {
    const fresh = [];
    for (const d of defs) {
      if (!d || !d.id) continue;
      if (byId[d.id]) { console.warn('EIKit: duplicate tool id', d.id); continue; }
      d.cat = cat;
      d.type = d.type || 'text';
      byId[d.id] = d;
      fresh.push(d);
    }
    if (first) tools.unshift(...fresh); else tools.push(...fresh);
  }

  // ------------------------------------------------------------------ DOM helper
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      }
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function debounce(fn, ms) {
    let t = null;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }

  // ------------------------------------------------------------------ files & saving
  function readText(file) { return file.text(); }
  async function readBytes(file) { return new Uint8Array(await file.arrayBuffer()); }
  function readDataUrl(blob) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
  }

  function pickFiles({ accept = '', multiple = false } = {}) {
    return new Promise(resolve => {
      const inp = h('input', { type: 'file', accept, multiple: multiple || null, style: { display: 'none' } });
      inp.addEventListener('change', () => { resolve(Array.from(inp.files || [])); inp.remove(); });
      document.body.append(inp);
      inp.click();
    });
  }

  async function saveBlob(blob, filename) {
    return window.ctsSaveFile({ filename, blob, mimeType: blob.type });
  }
  function saveText(text, filename, mime = 'text/plain;charset=utf-8') {
    return window.ctsSaveFile({ filename, textData: String(text), mimeType: mime });
  }
  function canvasToBlob(canvas, type = 'image/png', quality = 0.92) {
    return new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('Could not encode the picture.'))), type, quality));
  }
  function b64ToBlob(b64, mime = 'application/octet-stream') {
    const bin = atob(b64);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: mime });
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(String(text)); eiToast('Copied'); }
    catch (e) {
      const ta = h('textarea', { style: { position: 'fixed', opacity: 0 } });
      ta.value = String(text); document.body.append(ta); ta.select();
      try { document.execCommand('copy'); eiToast('Copied'); } catch (e2) { eiToast('Could not copy'); }
      ta.remove();
    }
  }

  // ---- ZIP (stored, no compression: pictures are already compressed)
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  async function makeZip(entries) {
    // entries: [{name, data: Uint8Array|Blob|string}]
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    const used = new Set();
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const e of entries) {
      let name = e.name || 'file';
      let base = name, n = 2;
      while (used.has(name.toLowerCase())) { const dot = base.lastIndexOf('.'); name = dot > 0 ? `${base.slice(0, dot)} (${n})${base.slice(dot)}` : `${base} (${n})`; n++; }
      used.add(name.toLowerCase());
      let data = e.data;
      if (data instanceof Blob) data = new Uint8Array(await data.arrayBuffer());
      else if (typeof data === 'string') data = enc.encode(data);
      const nameBytes = enc.encode(name);
      const crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
      local.setUint16(8, 0, true); local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
      local.setUint16(26, nameBytes.length, true); local.setUint16(28, 0, true);
      parts.push(new Uint8Array(local.buffer), nameBytes, data);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, 0, true); cen.setUint16(12, dosTime, true); cen.setUint16(14, dosDate, true);
      cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
      cen.setUint16(28, nameBytes.length, true); cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), nameBytes);
      offset += 30 + nameBytes.length + data.length;
    }
    const cenSize = central.reduce((s, p) => s + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }

  // ---- server calls
  async function post(url, data) {
    let opts;
    if (data instanceof FormData) opts = { method: 'POST', body: data };
    else opts = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data || {}) };
    const r = await fetch(url, opts);
    let j = null;
    try { j = await r.json(); } catch (e) { throw new Error(`The engine answered ${r.status}.`); }
    if (!r.ok || (j && j.error)) throw new Error((j && j.error) || `The engine answered ${r.status}.`);
    return j;
  }
  function fileOutToBlob(f) { return b64ToBlob(f.base64_data, f.mime_type); }

  // ---- pictures
  function newCanvas(w, hgt) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hgt));
    return c;
  }
  function cloneCanvas(src) { const c = newCanvas(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c; }
  function imgToCanvas(img) {
    const w = img.naturalWidth || img.width, hh = img.naturalHeight || img.height;
    const c = newCanvas(w, hh); c.getContext('2d').drawImage(img, 0, 0); return c;
  }
  function loadImgUrl(url) {
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('not decodable')); im.src = url; });
  }
  /** Any picture file -> canvas. Formats the window cannot read (HEIC, JXL, TIFF ...) go through the engine. */
  async function loadImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const im = await loadImgUrl(url);
      return imgToCanvas(im);
    } catch (e) {
      const fd = new FormData(); fd.append('file', file, file.name || 'picture');
      const j = await post('/api/kit/decode', fd);
      return imgToCanvas(await loadImgUrl(j.data_uri));
    } finally { setTimeout(() => URL.revokeObjectURL(url), 2000); }
  }
  function extOf(name) { const m = /\.([a-z0-9]+)$/i.exec(name || ''); return m ? m[1].toLowerCase() : ''; }
  function stemOf(name) { return String(name || 'file').replace(/\.[^.]+$/, '') || 'file'; }
  const OUT_TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
  function outFormatFor(name, wanted) {
    if (wanted && wanted !== 'same') return wanted;
    const e = extOf(name);
    if (e === 'jpg' || e === 'jpeg') return 'jpg';
    if (e === 'webp') return 'webp';
    return 'png';
  }
  async function encodeCanvas(canvas, fmt, quality = 0.92) {
    let c = canvas;
    if (fmt === 'jpg') { c = newCanvas(canvas.width, canvas.height); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(canvas, 0, 0); }
    return canvasToBlob(c, OUT_TYPES[fmt] || 'image/png', quality);
  }

  // ------------------------------------------------------------------ options form
  /**
   * defs: [{key,label,type,default,min,max,step,choices,show(o),help,placeholder,rows}]
   * types: number range select check text textarea color image file date time datetime
   * Returns { el, get(), set(key,val), values }.
   */
  function optionsForm(defs, onChange) {
    const values = {};
    const rows = [];
    const wrap = h('div', { class: 'kit-opts' });
    const fire = () => { refreshVisibility(); if (onChange) onChange(values); };
    const fireSoon = debounce(fire, 120);
    for (const d of defs || []) {
      if (d.type === 'heading') { const r = h('p', { class: 'kit-opt-heading', text: d.label }); rows.push({ d, r }); wrap.append(r); continue; }
      let v = typeof d.default === 'function' ? d.default() : d.default;
      if (v === undefined) v = d.type === 'check' ? false : d.type === 'number' || d.type === 'range' ? (d.min || 0) : d.type === 'select' ? (d.choices && d.choices.length ? (Array.isArray(d.choices[0]) ? d.choices[0][0] : d.choices[0]) : '') : '';
      values[d.key] = v;
      let input, row;
      const id = `kitopt_${d.key}_${Math.random().toString(36).slice(2, 7)}`;
      const label = h('label', { for: id, text: d.label || d.key });
      if (d.type === 'select') {
        input = h('select', { id });
        for (const c of d.choices || []) {
          const [val, lab] = Array.isArray(c) ? c : [c, c];
          const o = h('option', { value: val, text: lab }); if (String(val) === String(v)) o.selected = true; input.append(o);
        }
        input.addEventListener('change', () => { values[d.key] = coerce(d, input.value); fire(); });
      } else if (d.type === 'check') {
        input = h('input', { id, type: 'checkbox' }); input.checked = !!v;
        input.addEventListener('change', () => { values[d.key] = input.checked; fire(); });
        row = h('div', { class: 'kit-opt kit-opt-check' }, input, label);
      } else if (d.type === 'range') {
        input = h('input', { id, type: 'range', min: d.min ?? 0, max: d.max ?? 100, step: d.step ?? 1, value: v });
        const out = h('output', { text: fmtVal(d, v) });
        input.addEventListener('input', () => { values[d.key] = parseFloat(input.value); out.textContent = fmtVal(d, values[d.key]); fireSoon(); });
        row = h('div', { class: 'kit-opt kit-opt-range' }, h('div', { class: 'kit-opt-range-head' }, label, out), input);
        input._out = out;
      } else if (d.type === 'textarea') {
        input = h('textarea', { id, rows: d.rows || 3, placeholder: d.placeholder || '', spellcheck: 'false' }); input.value = v;
        input.addEventListener('input', () => { values[d.key] = input.value; fireSoon(); });
      } else if (d.type === 'color') {
        input = h('input', { id, type: 'color', value: v || '#000000' });
        input.addEventListener('input', () => { values[d.key] = input.value; fireSoon(); });
      } else if (d.type === 'image' || d.type === 'file') {
        const name = h('span', { class: 'kit-opt-filename', text: 'None chosen' });
        input = h('button', { type: 'button', id, class: 'ei-btn ei-btn-line kit-btn-sm', text: d.type === 'image' ? 'Choose picture' : 'Choose file' });
        input.addEventListener('click', async () => {
          const files = await pickFiles({ accept: d.accept || (d.type === 'image' ? 'image/*' : '') });
          if (!files.length) return;
          try {
            values[d.key] = d.type === 'image' ? await loadImage(files[0]) : files[0];
            name.textContent = files[0].name; fire();
          } catch (e) { alert(e.message); }
        });
        row = h('div', { class: 'kit-opt' }, label, h('div', { class: 'kit-opt-filepick' }, input, name));
      } else {
        const type = { number: 'number', date: 'date', time: 'time', datetime: 'datetime-local', text: 'text' }[d.type] || 'text';
        input = h('input', { id, type, value: v, placeholder: d.placeholder || '', min: d.min, max: d.max, step: d.step ?? (type === 'number' ? 'any' : null), spellcheck: 'false' });
        input.addEventListener('input', () => { values[d.key] = coerce(d, input.value); fireSoon(); });
      }
      if (!row) row = h('div', { class: 'kit-opt' + (d.wide ? ' kit-opt-wide' : '') }, label, input);
      if (d.help) row.append(h('small', { class: 'kit-opt-help', text: d.help }));
      if (d.wide || d.type === 'textarea') row.classList.add('kit-opt-wide');
      rows.push({ d, r: row, input });
      wrap.append(row);
    }
    function refreshVisibility() { for (const { d, r } of rows) if (d.show) r.hidden = !d.show(values); }
    function set(key, val, silent) {
      const row = rows.find(x => x.d.key === key); if (!row) { values[key] = val; return; }
      values[key] = val;
      const { d, input } = row;
      if (d.type === 'check') input.checked = !!val;
      else if (d.type === 'image' || d.type === 'file') { /* not settable */ }
      else { input.value = val; if (input._out) input._out.textContent = fmtVal(d, val); }
      if (!silent) fire(); else refreshVisibility();
    }
    refreshVisibility();
    if (!rows.length) wrap.hidden = true;
    return { el: wrap, get: () => ({ ...values }), set, values };
  }
  function coerce(d, raw) {
    if (d.type === 'number' || d.type === 'range') { const n = parseFloat(raw); return Number.isFinite(n) ? n : (d.default ?? 0); }
    if (d.type === 'select' && d.numeric) return parseFloat(raw);
    return raw;
  }
  function fmtVal(d, v) { return d.fmt ? d.fmt(v) : (d.unit ? `${v}${d.unit}` : String(v)); }

  // ------------------------------------------------------------------ output rendering
  function renderOutput(box, res, tool, ctx = {}) {
    box.textContent = '';
    box.classList.remove('kit-error');
    if (res == null) return { text: '' };
    if (typeof res === 'string' || typeof res === 'number') res = { text: String(res) };
    if (res.error) { box.classList.add('kit-error'); box.append(h('p', { text: res.error })); return res; }
    const actions = h('div', { class: 'kit-out-actions' });
    if (res.text != null) {
      const ta = h('textarea', { class: 'kit-io kit-out-text', readonly: true, spellcheck: 'false', rows: res.rows || 12 });
      ta.value = res.text;
      box.append(ta);
      actions.append(
        btn('fa-copy', 'Copy', () => copyText(res.text)),
        btn('fa-download', 'Save', () => saveText(res.text, res.filename || `${tool.id}.${res.ext || 'txt'}`, res.mime)),
      );
      if (ctx.useAsInput) actions.append(btn('fa-right-left', 'Use as input', () => ctx.useAsInput(res.text)));
    }
    if (res.html != null) {
      const div = h('div', { class: 'kit-out-html' }); div.innerHTML = res.html; box.append(div);
      if (res.copy != null) actions.append(btn('fa-copy', 'Copy', () => copyText(res.copy)));
    }
    if (res.table) {
      const t = h('table', { class: 'kit-table' });
      res.table.forEach((row, i) => {
        const tr = h('tr');
        row.forEach(cell => tr.append(h(i === 0 && res.header !== false ? 'th' : 'td', { text: cell })));
        t.append(tr);
      });
      box.append(h('div', { class: 'kit-table-wrap' }, t));
      const tsv = res.table.map(r => r.join('\t')).join('\n');
      actions.append(btn('fa-copy', 'Copy table', () => copyText(tsv)));
    }
    if (res.canvas) {
      const c = res.canvas;
      c.classList.add('kit-out-canvas');
      box.append(h('div', { class: 'kit-canvas-wrap bg-checkerboard' }, c));
      const name = res.filename || `${tool.id}.png`;
      actions.append(btn('fa-download', 'Save PNG', async () => saveBlob(await canvasToBlob(c), name.replace(/\.\w+$/, '.png'))));
      if (!res.noJpg) actions.append(btn('fa-download', 'Save JPG', async () => saveBlob(await encodeCanvas(c, 'jpg', 0.92), name.replace(/\.\w+$/, '.jpg'))));
      if (res.svg) actions.append(btn('fa-download', 'Save SVG', () => saveText(res.svg, name.replace(/\.\w+$/, '.svg'), 'image/svg+xml')));
      actions.append(h('span', { class: 'kit-meta', text: `${c.width} × ${c.height} px` }));
    }
    if (res.svg && !res.canvas) {
      const div = h('div', { class: 'kit-canvas-wrap' }); div.innerHTML = res.svg; box.append(div);
      actions.append(btn('fa-download', 'Save SVG', () => saveText(res.svg, res.filename || `${tool.id}.svg`, 'image/svg+xml')));
    }
    if (res.files && res.files.length) {
      const list = h('div', { class: 'kit-files' });
      for (const f of res.files) {
        const row = h('div', { class: 'kit-file-row' },
          f.preview ? h('img', { src: f.preview, alt: '' }) : h('i', { class: 'fa-solid fa-file' }),
          h('span', { class: 'kit-file-name', text: f.name }),
          h('span', { class: 'kit-meta', text: eiFormatSize(f.blob.size) }),
          btn('fa-download', 'Save', () => saveBlob(f.blob, f.name)));
        list.append(row);
      }
      box.append(list);
      if (res.files.length > 1) actions.append(btn('fa-file-zipper', `Save all (${res.files.length}) as ZIP`, async () => saveBlob(await makeZip(res.files.map(f => ({ name: f.name, data: f.blob }))), res.zipName || `${tool.id}.zip`)));
    }
    if (res.note) box.append(h('p', { class: 'kit-note', text: res.note }));
    if (actions.childNodes.length) box.append(actions);
    return res;
  }
  function btn(icon, label, fn, cls = 'ei-btn ei-btn-line kit-btn-sm') {
    return h('button', { type: 'button', class: cls, onclick: fn }, icon ? h('i', { class: `fa-solid ${icon}` }) : null, h('span', { text: label }));
  }

  // ------------------------------------------------------------------ pages
  function root() { return document.getElementById('kitRoot'); }
  function setHead(title, blurb) {
    const t = document.getElementById('eiToolTitle'); const b = document.getElementById('eiToolBlurb');
    if (t) t.textContent = title; if (b) b.textContent = blurb || '';
    document.title = `${title} · EveryInk`;
  }
  function teardown() { if (cleanup) { try { cleanup(); } catch (e) {} cleanup = null; } }

  function openCategory(cat, keepSearch) {
    teardown();
    current = { cat, tool: null };
    const meta = CATS[cat] || CATS.all;
    setHead(meta.title, meta.blurb);
    const r = root(); if (!r) return;
    r.textContent = '';
    const list = cat === 'all' ? tools : tools.filter(t => t.cat === cat);
    const search = h('input', { type: 'search', class: 'kit-search', placeholder: cat === 'all' ? `Search all ${tools.length} tools` : `Search ${list.length} tools here, or type to search everything`, 'aria-label': 'Search tools' });
    const grid = h('div', { class: 'kit-home' });
    r.append(h('div', { class: 'kit-searchbar' }, h('i', { class: 'fa-solid fa-magnifying-glass' }), search), grid);
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      grid.textContent = '';
      const pool = q ? tools : list;
      const words = q.split(/\s+/).filter(Boolean);
      const hits = pool.filter(t => !q || words.every(w => `${t.name} ${t.desc || ''} ${t.keywords || ''} ${t.group || ''} ${CATS[t.cat].title}`.toLowerCase().includes(w)));
      if (!hits.length) { grid.append(h('p', { class: 'kit-empty', text: 'No tool matches that. Try a shorter word.' })); return; }
      const groups = new Map();
      for (const t of hits) {
        const g = q || cat === 'all' ? CATS[t.cat].title + (t.group ? ` · ${t.group}` : '') : (t.group || 'Tools');
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(t);
      }
      for (const [g, ts] of groups) {
        grid.append(h('h3', { class: 'kit-group', text: g }));
        const cards = h('div', { class: 'kit-cards' });
        for (const t of ts) cards.append(h('button', { type: 'button', class: 'kit-card', 'data-tool': t.id, onclick: () => openTool(t.id) }, h('strong', { text: t.name }), h('span', { text: t.desc || '' })));
        grid.append(cards);
      }
    };
    search.addEventListener('input', draw);
    if (keepSearch) search.value = keepSearch;
    draw();
    setTimeout(() => search.focus(), 30);
  }

  function openTool(id) {
    const t = byId[id];
    if (!t) return;
    if (t.type === 'panel') { eiOpenTool(id); return; }
    teardown();
    current = { cat: t.cat, tool: id };
    try { localStorage.setItem('everyink_kit_tool', id); } catch (e) {}
    setHead(t.name, t.desc);
    if (typeof eiSetActive === 'function') eiSetActive(`t:${id}`, `kit-${t.cat}`);
    const r = root(); r.textContent = '';
    const back = h('button', { type: 'button', class: 'kit-back', onclick: () => eiOpenTool(`kit-${t.cat}`) },
      h('i', { class: 'fa-solid fa-arrow-left' }), h('span', { text: `All ${CATS[t.cat].title.toLowerCase()} tools` }));
    const body = h('div', { class: 'kit-tool' });
    r.append(back, body);
    try {
      if (t.type === 'text') mountText(body, t);
      else if (t.type === 'gen') mountGen(body, t);
      else if (t.type === 'image') mountImage(body, t);
      else if (t.type === 'custom') { const c = t.mount(body, api); if (typeof c === 'function') cleanup = c; }
    } catch (e) {
      console.error(e);
      body.append(h('p', { class: 'kit-error', text: `This tool could not start: ${e.message}` }));
    }
    const stage = document.getElementById('eiStage'); if (stage) stage.scrollTop = 0;
    setTimeout(() => initAllSliders && initAllSliders(), 20);
  }

  // ---- text tools
  function mountText(body, t) {
    const inp = h('textarea', { class: 'kit-io', rows: t.rows || 12, spellcheck: 'false', placeholder: (t.input && t.input.placeholder) || 'Type or paste here, or drop a text file' });
    if (t.sample != null) inp.value = typeof t.sample === 'function' ? t.sample() : t.sample;
    const outBox = h('div', { class: 'kit-out' });
    const run = async () => {
      let res;
      try { res = await t.run(inp.value, form.get()); }
      catch (e) { res = { error: e.message || String(e) }; }
      renderOutput(outBox, res, t, { useAsInput: txt => { inp.value = txt; run(); } });
    };
    const form = optionsForm(t.options, () => { if (t.live !== false) run(); });
    const runSoon = debounce(run, 160);
    inp.addEventListener('input', () => { if (t.live !== false) runSoon(); });
    inp.addEventListener('dragover', e => e.preventDefault());
    inp.addEventListener('drop', async e => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return; e.preventDefault(); inp.value = await readText(f); run();
    });
    const inActions = h('div', { class: 'kit-in-actions' },
      btn('fa-folder-open', 'Open file', async () => { const fs = await pickFiles({ accept: t.accept || '' }); if (fs[0]) { inp.value = await readText(fs[0]); run(); } }),
      btn('fa-paste', 'Paste', async () => { try { inp.value = await navigator.clipboard.readText(); run(); } catch (e) { eiToast('Clipboard is not available'); } }),
      t.sample != null ? btn('fa-rotate-right', 'Example', () => { inp.value = typeof t.sample === 'function' ? t.sample() : t.sample; run(); }) : null,
      btn('fa-trash-can', 'Clear', () => { inp.value = ''; run(); }),
      t.live === false ? btn('fa-play', t.runLabel || 'Run', run, 'ei-btn ei-btn-ink kit-btn-sm') : null,
    );
    const inLabel = (t.input && t.input.label) || 'Input';
    body.append(
      form.el,
      h('div', { class: 'kit-io-grid' },
        h('div', { class: 'kit-col' }, h('p', { class: 'kit-col-title', text: inLabel }), inp, inActions),
        h('div', { class: 'kit-col' }, h('p', { class: 'kit-col-title', text: t.outLabel || 'Result' }), outBox)),
    );
    run();
  }

  // ---- generators (no input)
  function mountGen(body, t) {
    const outBox = h('div', { class: 'kit-out' });
    const run = async () => {
      let res;
      try { res = await t.run(form.get(), api); }
      catch (e) { res = { error: e.message || String(e) }; }
      renderOutput(outBox, res, t);
    };
    const form = optionsForm(t.options, () => { if (t.live !== false) run(); });
    const go = btn(t.icon || 'fa-play', t.runLabel || 'Generate', run, 'ei-btn ei-btn-ink');
    body.append(form.el, h('div', { class: 'kit-gen-actions' }, go), outBox);
    if (t.auto !== false) run();
  }

  // ---- picture tools (one or many)
  const PREVIEW_MAX = 1600;
  function mountImage(body, t) {
    const items = []; // {file, name, src(canvas), work(canvas), s}
    let sel = 0;
    let busy = false;
    const drop = h('div', { class: 'kit-drop' },
      h('i', { class: 'fa-solid fa-images' }),
      h('strong', { text: t.multi === false ? 'Drop a picture here, or click to choose one' : 'Drop pictures here, or click to choose' }),
      h('span', { text: t.multi === false ? 'PNG, JPG, WebP, GIF, BMP, AVIF, HEIC, TIFF ...' : 'One picture, or many to do the same to all of them (PNG, JPG, WebP, HEIC ...)' }));
    const thumbs = h('div', { class: 'kit-thumbs' });
    const previewCanvas = h('canvas', { class: 'kit-preview-canvas' });
    const overlay = h('canvas', { class: 'kit-preview-overlay' });
    const stack = h('div', { class: 'kit-preview-stack' }, previewCanvas, overlay);
    const previewWrap = h('div', { class: 'kit-preview bg-checkerboard' }, stack);
    const meta = h('span', { class: 'kit-meta' });
    const compare = h('button', { type: 'button', class: 'ei-btn ei-btn-line kit-btn-sm', title: 'Hold to see the original' }, h('i', { class: 'fa-solid fa-eye' }), h('span', { text: 'Hold for original' }));
    const fmtSel = h('select', { class: 'kit-fmt', 'aria-label': 'Save as' },
      h('option', { value: 'same', text: 'Same type as original' }), h('option', { value: 'png', text: 'PNG' }), h('option', { value: 'jpg', text: 'JPG' }), h('option', { value: 'webp', text: 'WebP' }));
    if (t.saveAs) fmtSel.value = t.saveAs;
    const saveOne = btn('fa-download', 'Save', () => saveItems([items[sel]]), 'ei-btn ei-btn-ink kit-btn-sm');
    const saveAll = btn('fa-file-zipper', 'Save all as ZIP', () => saveItems(items, true));
    const addMore = btn('fa-plus', 'Add pictures', () => choose());
    const clearAll = btn('fa-trash-can', 'Remove all', () => { items.length = 0; sel = 0; refresh(); });
    const resultBox = h('div', { class: 'kit-image-extra' });
    const actions = h('div', { class: 'kit-out-actions' }, saveOne, saveAll, h('label', { class: 'kit-fmt-label' }, 'Save as', fmtSel), compare, addMore, clearAll, meta);
    const stage = h('div', { class: 'kit-image-stage' }, previewWrap, actions, resultBox);
    let lastResult = null;

    const form = optionsForm(t.options, () => render());
    body.append(form.el, drop, thumbs, stage);
    if (t.note) body.insertBefore(h('p', { class: 'kit-note', text: t.note }), drop);

    async function choose() {
      const fs = await pickFiles({ accept: 'image/*,.heic,.heif,.avif,.jxl,.tif,.tiff,.ico,.svg', multiple: t.multi !== false });
      if (fs.length) addFiles(fs);
    }
    drop.addEventListener('click', choose);
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('drag-active'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('drag-active'));
    drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('drag-active'); addFiles(Array.from(e.dataTransfer.files || [])); });

    async function addFiles(fs) {
      if (t.multi === false) { items.length = 0; fs = fs.slice(0, 1); }
      for (const f of fs) {
        try {
          const src = await loadImage(f);
          const s = Math.min(1, PREVIEW_MAX / Math.max(src.width, src.height));
          let work = src;
          if (s < 1) { work = newCanvas(src.width * s, src.height * s); const x = work.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, work.width, work.height); }
          items.push({ file: f, name: f.name || 'picture.png', src, work, s });
        } catch (e) { alert(`${f.name}: ${e.message}`); }
      }
      if (t.onLoad && items[sel]) t.onLoad(items[sel], form);
      refresh();
    }

    function refresh() {
      const has = items.length > 0;
      drop.hidden = has && t.multi === false;
      drop.classList.toggle('kit-drop-small', has);
      stage.hidden = !has;
      thumbs.textContent = '';
      thumbs.hidden = items.length < 2;
      items.forEach((it, i) => {
        const im = h('button', { type: 'button', class: 'kit-thumb' + (i === sel ? ' active' : ''), title: it.name, onclick: () => { sel = i; if (t.onLoad) t.onLoad(items[sel], form); refresh(); } });
        const tc = newCanvas(64, 64 * it.work.height / it.work.width);
        tc.getContext('2d').drawImage(it.work, 0, 0, tc.width, tc.height);
        im.append(tc);
        thumbs.append(im);
      });
      saveAll.hidden = items.length < 2;
      saveOne.querySelector('span').textContent = items.length > 1 ? 'Save this one' : 'Save';
      if (sel >= items.length) sel = Math.max(0, items.length - 1);
      render();
    }

    let renderToken = 0;
    async function render() {
      const it = items[sel];
      if (!it) return;
      const token = ++renderToken;
      const o = form.get();
      let out;
      try {
        out = await t.apply(cloneCanvas(it.work), o, { s: it.s, src: it.work, name: it.name, preview: true, full: it.src, form, item: it });
      } catch (e) { console.error(e); resultBox.textContent = ''; resultBox.append(h('p', { class: 'kit-error', text: e.message })); return; }
      if (token !== renderToken) return;
      resultBox.textContent = '';
      if (out && out.canvas) { if (out.extra) renderOutput(resultBox, out.extra, t); out = out.canvas; }
      else if (out && !(out instanceof HTMLCanvasElement) && typeof out === 'object') { renderOutput(resultBox, out, t); out = out.preview || it.work; }
      // Tools that pick on the picture (crop, censor ...) keep showing the original under their overlay
      lastResult = t.previewSource ? it.work : out;
      drawPreview(lastResult);
      const fullW = Math.round(out.width / it.s), fullH = Math.round(out.height / it.s);
      meta.textContent = `${it.src.width} × ${it.src.height} → ${t.keepsSize === false || out.width !== it.work.width || out.height !== it.work.height ? `${fullW} × ${fullH}` : `${it.src.width} × ${it.src.height}`} px`;
      if (t.drawOverlay) t.drawOverlay(overlay, o, it);
    }
    function drawPreview(c) {
      previewCanvas.width = c.width; previewCanvas.height = c.height;
      previewCanvas.getContext('2d').drawImage(c, 0, 0);
      overlay.width = c.width; overlay.height = c.height;
      overlay.getContext('2d').clearRect(0, 0, c.width, c.height);
    }
    compare.addEventListener('pointerdown', () => { const it = items[sel]; if (it) drawPreview(it.work); });
    const restore = () => { if (lastResult) { drawPreview(lastResult); if (t.drawOverlay && items[sel]) t.drawOverlay(overlay, form.get(), items[sel]); } };
    compare.addEventListener('pointerup', restore); compare.addEventListener('pointerleave', restore);

    // Pointer picking on the preview (crop boxes, points, colours). Coordinates handed over are in source pixels.
    if (t.pick) {
      stack.classList.add('kit-pickable');
      let start = null;
      const toSrc = e => {
        const it = items[sel]; const r = overlay.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width * overlay.width / it.s;
        const y = (e.clientY - r.top) / r.height * overlay.height / it.s;
        return { x: Math.max(0, Math.min(it.src.width, x)), y: Math.max(0, Math.min(it.src.height, y)) };
      };
      overlay.addEventListener('pointerdown', e => {
        if (!items[sel]) return;
        overlay.setPointerCapture(e.pointerId);
        start = toSrc(e);
        if (t.pick === 'point') { t.onPick(start, form, items[sel]); render(); start = null; }
      });
      const dragTo = (e, final) => {
        const p = toSrc(e);
        const rect = { x: Math.round(Math.min(start.x, p.x)), y: Math.round(Math.min(start.y, p.y)), w: Math.round(Math.abs(p.x - start.x)), h: Math.round(Math.abs(p.y - start.y)) };
        t.onPick(rect, form, items[sel], !final);
        if (t.drawOverlay) t.drawOverlay(overlay, form.get(), items[sel]);
      };
      overlay.addEventListener('pointermove', e => { if (start && t.pick === 'rect') dragTo(e, false); });
      const finish = e => { if (!start) return; if (t.pick === 'rect') { if (e && e.clientX != null) dragTo(e, true); render(); } start = null; };
      overlay.addEventListener('pointerup', finish);
      overlay.addEventListener('pointercancel', () => finish(null));
      overlay.addEventListener('lostpointercapture', () => finish(null));
    }

    async function saveItems(list, zip) {
      if (busy || !list.length || !list[0]) return;
      list = [...list]; // keep going even if the person moves on to another tool meanwhile
      busy = true;
      const o = form.get();
      try {
        const outs = [];
        for (const it of list) {
          let out = await t.apply(cloneCanvas(it.src), o, { s: 1, src: it.src, name: it.name, preview: false, full: it.src, form, item: it });
          if (out && out.canvas) out = out.canvas;
          if (!(out instanceof HTMLCanvasElement)) { if (out && out.files) { for (const f of out.files) outs.push({ name: f.name, data: f.blob }); continue; } continue; }
          const fmt = outFormatFor(it.name, t.forceFormat || fmtSel.value);
          if (t.encode) {
            const enc = await t.encode(out, o, fmt, it);
            outs.push({ name: `${stemOf(it.name)}${t.suffix || '_edited'}.${enc.ext}`, data: enc.blob });
            continue;
          }
          const blob = await encodeCanvas(out, fmt, (t.quality || 0.92));
          outs.push({ name: `${stemOf(it.name)}${t.suffix || '_edited'}.${fmt}`, data: blob });
        }
        if (!outs.length) return;
        const zipName = list.length === 1 ? `${stemOf(list[0].name)}${t.suffix || '_edited'}.zip` : `${t.id}_${list.length}_pictures.zip`;
        if (zip || outs.length > 1) await saveBlob(await makeZip(outs), zipName);
        else await saveBlob(outs[0].data, outs[0].name);
      } catch (e) { alert(e.message); }
      finally { busy = false; }
    }
    refresh();
    cleanup = () => { items.length = 0; };
  }

  // ------------------------------------------------------------------ public api (handed to custom tools too)
  const api = {
    CATS, tools, byId, add, h, esc, debounce, btn, optionsForm, renderOutput,
    readText, readBytes, readDataUrl, pickFiles, saveBlob, saveText, canvasToBlob, b64ToBlob, copyText, makeZip, crc32,
    post, fileOutToBlob, newCanvas, cloneCanvas, loadImage, loadImgUrl, imgToCanvas, encodeCanvas, extOf, stemOf,
    openCategory, openTool, current: () => current, leave: teardown,
    setCleanup(fn) { cleanup = fn; },
    dropZone(label, sub, accept, multiple, onFiles) {
      const d = h('div', { class: 'kit-drop' }, h('i', { class: 'fa-solid fa-cloud-arrow-up' }), h('strong', { text: label }), sub ? h('span', { text: sub }) : null);
      d.addEventListener('click', async () => { const fs = await pickFiles({ accept, multiple }); if (fs.length) onFiles(fs); });
      d.addEventListener('dragover', e => { e.preventDefault(); d.classList.add('drag-active'); });
      d.addEventListener('dragleave', () => d.classList.remove('drag-active'));
      d.addEventListener('drop', e => { e.preventDefault(); d.classList.remove('drag-active'); const fs = Array.from(e.dataTransfer.files || []); if (fs.length) onFiles(multiple ? fs : fs.slice(0, 1)); });
      return d;
    },
  };
  return api;
})();
window.EIKit = EIKit;
