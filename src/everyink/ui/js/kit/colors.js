/* EveryInk tool kit: Colours (picker, palettes, converter, adjust, mix, gradients, schemes). */
'use strict';

(() => {
  const K = EIKit;
  const { add, h, newCanvas, renderOutput, btn, optionsForm, loadImage, copyText, esc } = K;
  const F = EIFx;

  // ------------------------------------------------------------------ parsing and formatting
  const probe = newCanvas(1, 1).getContext('2d');
  /** Any CSS colour, or cmyk(), hsv(), "r,g,b", "#rgb" -> [r,g,b,a(0-1)] or null */
  function parseColor(str) {
    let s = String(str || '').trim(); if (!s) return null;
    let m;
    if ((m = /^cmyk\(\s*([\d.]+)%?[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?\s*\)$/i.exec(s))) { const [c, mm, y, k] = m.slice(1).map(v => Math.min(100, +v) / 100); return [255 * (1 - c) * (1 - k), 255 * (1 - mm) * (1 - k), 255 * (1 - y) * (1 - k), 1].map((v, i) => (i < 3 ? Math.round(v) : v)); }
    if ((m = /^hsv\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?\s*\)$/i.exec(s))) return [...F.hsvToRgb(+m[1], +m[2] / 100, +m[3] / 100), 1];
    if ((m = /^\(?\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*\)?$/.exec(s))) return [+m[1], +m[2], +m[3], 1].map((v, i) => (i < 3 ? Math.min(255, v) : v));
    if (/^[0-9a-f]{3,8}$/i.test(s) && [3, 4, 6, 8].includes(s.length)) s = '#' + s;
    if (/^0x[0-9a-f]{6}$/i.test(s)) s = '#' + s.slice(2);
    probe.fillStyle = '#010203'; probe.fillStyle = s; const got = probe.fillStyle;
    if (got === '#010203' && !/^#?010203$/i.test(s) && s.toLowerCase() !== 'rgb(1, 2, 3)') return null;
    if (got.startsWith('#')) return [...F.hexToRgb(got).slice(0, 3), 1];
    if ((m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(got))) return [+m[1], +m[2], +m[3], m[4] != null ? +m[4] : 1];
    probe.fillRect(0, 0, 1, 1); const d = probe.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255];
  }
  const r1 = v => Math.round(v * 10) / 10;
  function formats([r, g, b, a = 1]) {
    const [hh, s, l] = F.rgbToHsl(r, g, b); const [, sv, v] = F.rgbToHsv(r, g, b);
    const k = 1 - Math.max(r, g, b) / 255; const cm = x => (k >= 1 ? 0 : Math.round((1 - x / 255 - k) / (1 - k) * 100));
    const [L, A, B] = F.rgbToLab(r, g, b); const C = Math.hypot(A, B); let H = Math.atan2(B, A) * 180 / Math.PI; if (H < 0) H += 360;
    const hex = F.toHex(r, g, b); const alpha = a < 1 ? Math.round(a * 255).toString(16).padStart(2, '0') : '';
    const lin = x => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
    const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const web = F.toHex(Math.round(r / 51) * 51, Math.round(g / 51) * 51, Math.round(b / 51) * 51);
    return [
      ['HEX', hex + alpha], ['RGB', a < 1 ? `rgba(${r}, ${g}, ${b}, ${+a.toFixed(3)})` : `rgb(${r}, ${g}, ${b})`], ['HSL', `hsl(${Math.round(hh)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`],
      ['HSV / HSB', `hsv(${Math.round(hh)}, ${Math.round(sv * 100)}%, ${Math.round(v * 100)}%)`], ['CMYK', `cmyk(${cm(r)}%, ${cm(g)}%, ${cm(b)}%, ${Math.round(k * 100)}%)`],
      ['Lab', `lab(${r1(L)}% ${r1(A)} ${r1(B)})`], ['LCH', `lch(${r1(L)}% ${r1(C)} ${r1(H)})`], ['HWB', `hwb(${Math.round(hh)} ${Math.round(Math.min(r, g, b) / 2.55)}% ${Math.round(100 - Math.max(r, g, b) / 2.55)}%)`],
      ['Decimal', String((r << 16) + (g << 8) + b)], ['0x / Android', `0x${hex.slice(1).toUpperCase()}`], ['Unity / float', `${(r / 255).toFixed(3)}, ${(g / 255).toFixed(3)}, ${(b / 255).toFixed(3)}`],
      ['Nearest web-safe', web], ['Brightness (luminance)', `${(lum * 100).toFixed(1)}% · ${lum > 0.179 ? 'use black text' : 'use white text'} on it`],
    ];
  }
  function swatchesHtml(list, big) {
    return `<div class="kit-swatches">${list.map(c => { const hex = typeof c === 'string' ? c : c.hex; const lab = typeof c === 'string' ? c : (c.label || c.hex); return `<div class="kit-swatch" title="Click to copy ${esc(hex)}" data-copy="${esc(hex)}" style="${big ? 'width:9rem' : ''}"><div style="background:${esc(hex)}"></div><span>${esc(lab)}</span></div>`; }).join('')}</div>`;
  }
  document.addEventListener('click', e => { const sw = e.target.closest && e.target.closest('.kit-swatch[data-copy]'); if (sw) copyText(sw.dataset.copy); });
  const hexOf = rgb => F.toHex(rgb[0], rgb[1], rgb[2]);
  function adjustRgb(rgb, op, amt) {
    let [hh, s, l] = F.rgbToHsl(rgb[0], rgb[1], rgb[2]); const t = amt / 100;
    if (op === 'lighten') l = Math.min(1, l + t); else if (op === 'darken') l = Math.max(0, l - t);
    else if (op === 'saturate') s = Math.min(1, s + t); else if (op === 'desaturate') s = Math.max(0, s - t);
    else if (op === 'hue') hh += amt * 3.6; else if (op === 'grey') s = 0;
    else if (op === 'invert') return [255 - rgb[0], 255 - rgb[1], 255 - rgb[2]];
    else if (op === 'tint') return rgb.slice(0, 3).map(v => Math.round(v + (255 - v) * t));
    else if (op === 'shade') return rgb.slice(0, 3).map(v => Math.round(v * (1 - t)));
    return F.hslToRgb(hh, s, l);
  }
  function mix(a, b, t, space = 'rgb') {
    if (space === 'hsl') { const A = F.rgbToHsl(...a.slice(0, 3)), B = F.rgbToHsl(...b.slice(0, 3)); let dh = B[0] - A[0]; if (dh > 180) dh -= 360; if (dh < -180) dh += 360; return F.hslToRgb(A[0] + dh * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); }
    if (space === 'linear') { const lin = x => (x / 255) ** 2.2, del = x => Math.round(x ** (1 / 2.2) * 255); return [0, 1, 2].map(i => del(lin(a[i]) + (lin(b[i]) - lin(a[i])) * t)); }
    return [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * t));
  }
  const need = (str, label = 'a colour') => { const c = parseColor(str); if (!c) throw new Error(`"${str}" is not ${label} EveryInk knows. Try #1e90ff, rgb(30,144,255), hsl(210,100%,56%) or a name like dodgerblue.`); return c; };

  add('colors', [
    {
      id: 'color-picker', group: 'Pick', name: 'Colour picker from picture', type: 'custom',
      desc: 'Click anywhere on a picture to read its exact colour in HEX, RGB, HSL and more, with a magnifier.',
      keywords: 'color picker from image eyedropper pick color hex rgb image color picker select color in image',
      mount(root) {
        let pic = null; const picked = [];
        const readout = h('div', { class: 'kit-out-html' }); const hist = h('div', { class: 'kit-out-html' });
        const loupe = h('canvas', { width: 120, height: 120, style: { border: '1px solid var(--ink)', borderRadius: '0.5rem', imageRendering: 'pixelated', width: '120px', height: '120px' } });
        const view = h('canvas', { style: { cursor: 'crosshair', maxWidth: '100%', maxHeight: '65vh' } });
        const wrap = h('div', { class: 'kit-tool', hidden: true }, h('div', { class: 'kit-row', style: { alignItems: 'flex-start' } }, h('div', { class: 'kit-editor-wrap bg-checkerboard', style: { flex: '1 1 30rem' } }, view), h('div', { style: { flex: '0 0 16rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' } }, loupe, readout)), h('h3', { class: 'kit-group', text: 'Picked colours (click one to copy)' }), hist);
        root.append(K.dropZone('Drop a picture, or click to choose', 'Then click on it to pick colours. Move the mouse to see the magnifier.', 'image/*,.heic,.avif,.tif,.tiff', false, async fs => { pic = await loadImage(fs[0]); view.width = pic.width; view.height = pic.height; view.getContext('2d').drawImage(pic, 0, 0); wrap.hidden = false; }), wrap);
        const at = e => { const r = view.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / r.width * view.width), Math.floor((e.clientY - r.top) / r.height * view.height)]; };
        const colorAt = (x, y) => { const d = view.getContext('2d').getImageData(Math.min(view.width - 1, Math.max(0, x)), Math.min(view.height - 1, Math.max(0, y)), 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
        const show = c => { readout.innerHTML = `<div style="height:3rem;border:1px solid var(--ink);border-radius:.4rem;background:${hexOf(c)}"></div><dl>${formats(c).slice(0, 6).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`; };
        view.addEventListener('pointermove', e => {
          const [x, y] = at(e); const lx = loupe.getContext('2d'); lx.imageSmoothingEnabled = false; lx.fillStyle = '#fff'; lx.fillRect(0, 0, 120, 120); lx.drawImage(view, x - 7, y - 7, 15, 15, 0, 0, 120, 120);
          lx.strokeStyle = '#000'; lx.lineWidth = 2; lx.strokeRect(56, 56, 8, 8); lx.strokeStyle = '#fff'; lx.lineWidth = 1; lx.strokeRect(55, 55, 10, 10); show(colorAt(x, y));
        });
        view.addEventListener('click', e => { const [x, y] = at(e); const c = colorAt(x, y); picked.unshift(hexOf(c)); hist.innerHTML = swatchesHtml([...new Set(picked)].slice(0, 40)); copyText(hexOf(c)); });
      },
    },
    {
      id: 'palette-from-image', group: 'Pick', name: 'Colour palette from picture', type: 'image',
      desc: 'The main colours of a picture (or a whole batch) as swatches, HEX list, CSS, JSON or a GIMP palette.',
      keywords: 'get colors from image palette extractor dominant colors find top image colors bulk color palette generator',
      options: [
        { key: 'method', label: 'Find', type: 'select', choices: [['dominant', 'Main colours (grouped)'], ['exact', 'Most used exact colours']], default: 'dominant' },
        { key: 'n', label: 'Number of colours', type: 'range', min: 2, max: 32, default: 8 },
        { key: 'out', label: 'List as', type: 'select', choices: [['hex', 'HEX list'], ['rgb', 'RGB list'], ['css', 'CSS variables'], ['json', 'JSON'], ['gpl', 'GIMP palette (.gpl)'], ['share', 'With share of the picture']], default: 'hex' },
        { key: 'strip', label: 'Add a palette strip under the picture', type: 'check', default: true },
      ],
      suffix: '_palette',
      apply(c, o, info) {
        const list = o.method === 'exact' ? F.colorCounts(c, o.n).top.map(t => ({ rgb: t.rgb, share: t.share })) : (() => { const p = F.palette(c, o.n); const tot = p.reduce((s, x) => s + x.count, 0) || 1; return p.map(x => ({ rgb: x.rgb, share: x.count / tot })); })();
        const hexes = list.map(x => hexOf(x.rgb));
        let out = c;
        if (o.strip) { const sh = Math.round(c.height * 0.18); out = newCanvas(c.width, c.height + sh); const x = out.getContext('2d'); x.drawImage(c, 0, 0); hexes.forEach((hx, i) => { x.fillStyle = hx; x.fillRect(Math.floor(c.width * i / hexes.length), c.height, Math.ceil(c.width / hexes.length), sh); }); }
        if (!info.preview) return out;
        const text = { hex: hexes.join('\n'), rgb: list.map(x => `rgb(${x.rgb.join(', ')})`).join('\n'), css: `:root {\n${hexes.map((hx, i) => `  --color-${i + 1}: ${hx};`).join('\n')}\n}`, json: JSON.stringify(hexes, null, 2), gpl: `GIMP Palette\nName: ${K.stemOf(info.name)}\nColumns: ${Math.min(8, hexes.length)}\n#\n${list.map((x, i) => `${String(x.rgb[0]).padStart(3)} ${String(x.rgb[1]).padStart(3)} ${String(x.rgb[2]).padStart(3)}\t${hexes[i]}`).join('\n')}`, share: list.map((x, i) => `${hexes[i]}\t${(x.share * 100).toFixed(1)}%`).join('\n') }[o.out];
        return { canvas: out, extra: { html: swatchesHtml(list.map((x, i) => ({ hex: hexes[i], label: `${hexes[i]} · ${(x.share * 100).toFixed(1)}%` }))), text, filename: `${K.stemOf(info.name)}_palette.${o.out === 'gpl' ? 'gpl' : o.out === 'json' ? 'json' : o.out === 'css' ? 'css' : 'txt'}` } };
      },
    },
    {
      id: 'color-convert', group: 'Convert', name: 'Colour converter', type: 'text',
      desc: 'Type any colour (HEX, RGB, HSL, HSV, CMYK, a name) and get every other format.',
      keywords: 'color converter hex to rgb rgb to hex hsl hsv cmyk lab lch hwb decimal convert hex colors to rgb colors',
      sample: '#1e90ff', rows: 3,
      run(text) {
        const c = need(text.split('\n')[0]); const rows = formats(c);
        return { html: `<div style="display:flex;gap:1rem;align-items:center;margin-bottom:.75rem"><div style="width:6rem;height:6rem;border:1px solid var(--ink);border-radius:.6rem;background:${hexOf(c)}"></div><div class="kit-big">${hexOf(c)}</div></div>`, table: [['Format', 'Value'], ...rows] };
      },
    },
    {
      id: 'color-list-convert', group: 'Convert', name: 'Convert a list of colours', type: 'text',
      desc: 'Many colours at once, one per line, into HEX, RGB, HSL, CMYK or another format.',
      keywords: 'bulk convert colors list hex rgb hsl cmyk batch',
      sample: '#ff6347\nrgb(46, 139, 87)\nhsl(240, 100%, 50%)\ngold\n0x8A2BE2',
      options: [{ key: 'to', label: 'Convert to', type: 'select', choices: [['HEX', 'HEX'], ['RGB', 'RGB'], ['HSL', 'HSL'], ['HSV / HSB', 'HSV'], ['CMYK', 'CMYK'], ['Lab', 'Lab'], ['Decimal', 'Decimal'], ['0x / Android', '0xRRGGBB']], default: 'RGB' }],
      run(text, o) { return text.split('\n').filter(l => l.trim()).map(l => { const c = parseColor(l); return c ? formats(c).find(f => f[0] === o.to)[1] : `?? ${l}`; }).join('\n'); },
    },
    {
      id: 'color-adjust', group: 'Change a colour', name: 'Lighten, darken, saturate, invert a colour', type: 'text',
      desc: 'Lighten, darken, saturate, desaturate, grey out, invert or shift the hue of a colour, with a step-by-step scale.',
      keywords: 'lighten color darken color change color saturation greyscale desaturate a color invert a color shift hue of a color tints shades',
      sample: '#3b82f6', rows: 3,
      options: [
        { key: 'op', label: 'Do', type: 'select', choices: [['lighten', 'Lighten'], ['darken', 'Darken'], ['saturate', 'More saturated'], ['desaturate', 'Less saturated'], ['grey', 'Greyscale'], ['invert', 'Invert'], ['hue', 'Shift hue'], ['tint', 'Tint (mix with white)'], ['shade', 'Shade (mix with black)']], default: 'lighten' },
        { key: 'amt', label: 'Amount', type: 'range', min: 0, max: 100, default: 20, unit: '%' },
        { key: 'steps', label: 'Also show a scale of', type: 'range', min: 0, max: 12, default: 6, unit: ' steps' },
      ],
      run(text, o) {
        const c = need(text.split('\n')[0]); const out = adjustRgb(c, o.op, o.amt);
        const scale = []; for (let i = 0; i <= o.steps; i++) scale.push(hexOf(adjustRgb(c, o.op, o.amt * i / Math.max(1, o.steps) * (o.op === 'hue' ? 1 : 1))));
        return { html: `${swatchesHtml([{ hex: hexOf(c), label: `Before ${hexOf(c)}` }, { hex: hexOf(out), label: `After ${hexOf(out)}` }], true)}${o.steps ? `<h3 class="kit-group">Scale</h3>${swatchesHtml(scale)}` : ''}`, text: `${hexOf(out)}\n${formats([...out, 1]).slice(1, 4).map(f => f[1]).join('\n')}`, rows: 4 };
      },
    },
    {
      id: 'color-blend', group: 'Change a colour', name: 'Blend colours', type: 'text',
      desc: 'Mix two (or more) colours and get the in-between steps.',
      keywords: 'blend colors mix colors midpoint steps interpolate',
      sample: '#ff0080\n#00c8ff', rows: 4,
      input: { placeholder: 'Two or more colours, one per line' },
      options: [{ key: 'steps', label: 'Steps between', type: 'range', min: 1, max: 20, default: 5 }, { key: 'space', label: 'Mix in', type: 'select', choices: [['rgb', 'RGB (straight)'], ['hsl', 'HSL (around the wheel)'], ['linear', 'Linear light (natural)']], default: 'rgb' }],
      run(text, o) {
        const cols = text.split('\n').map(l => l.trim()).filter(Boolean).map(l => need(l)); if (cols.length < 2) return { error: 'Type at least two colours, one per line.' };
        const out = [hexOf(cols[0])];
        for (let k = 0; k < cols.length - 1; k++) { for (let i = 1; i <= o.steps; i++) out.push(hexOf(mix(cols[k], cols[k + 1], i / (o.steps + 1), o.space))); out.push(hexOf(cols[k + 1])); }
        return { html: swatchesHtml(out), text: out.join('\n') };
      },
    },
    {
      id: 'color-schemes', group: 'Schemes', name: 'Colour schemes', type: 'text',
      desc: 'Complementary, split complementary, triad, tetrad, square, analogous and monochrome schemes for any colour.',
      keywords: 'color scheme complementary split complementary triad triadic tetrad tetradic square analogous monochromatic harmony palette generator',
      sample: '#e11d48', rows: 3,
      options: [{ key: 'which', label: 'Scheme', type: 'select', choices: [['all', 'Show all schemes'], ['comp', 'Complementary'], ['split', 'Split complementary'], ['triad', 'Triad'], ['tetrad', 'Tetrad (rectangle)'], ['square', 'Square'], ['analog', 'Analogous'], ['mono', 'Monochromatic']], default: 'all' }, { key: 'spread', label: 'Analogous spread', type: 'range', min: 10, max: 60, default: 30, unit: '°' }],
      run(text, o) {
        const c = need(text.split('\n')[0]); const [hh, s, l] = F.rgbToHsl(c[0], c[1], c[2]); const rot = d => hexOf(F.hslToRgb(hh + d, s, l));
        const S = {
          comp: ['Complementary', [0, 180].map(rot)], split: ['Split complementary', [0, 150, 210].map(rot)], triad: ['Triad', [0, 120, 240].map(rot)],
          tetrad: ['Tetrad (rectangle)', [0, 60, 180, 240].map(rot)], square: ['Square', [0, 90, 180, 270].map(rot)], analog: ['Analogous', [-2, -1, 0, 1, 2].map(k => rot(k * o.spread))],
          mono: ['Monochromatic', [0.15, 0.3, 0.45, 0.6, 0.75, 0.9].map(L => hexOf(F.hslToRgb(hh, s, L)))],
        };
        const keys = o.which === 'all' ? Object.keys(S) : [o.which];
        return { html: keys.map(k => `<h3 class="kit-group">${S[k][0]}</h3>${swatchesHtml(S[k][1])}`).join(''), text: keys.map(k => `${S[k][0]}: ${S[k][1].join(', ')}`).join('\n') };
      },
    },
    {
      id: 'gradient', group: 'Schemes', name: 'Gradient generator', type: 'gen',
      desc: 'Linear, radial or conic gradients from your colours, as CSS code and as a picture.',
      keywords: 'gradient generator css linear radial conic background image gradient generator',
      options: [
        { key: 'stops', label: 'Colours (one per line, optional % position)', type: 'textarea', rows: 3, default: '#ff0080\n#7928ca 50%\n#00c8ff' },
        { key: 'type', label: 'Type', type: 'select', choices: [['linear', 'Linear'], ['radial', 'Radial'], ['conic', 'Conic']], default: 'linear' },
        { key: 'angle', label: 'Angle', type: 'range', min: 0, max: 360, default: 135, unit: '°', show: o => o.type !== 'radial' },
        { key: 'w', label: 'Picture width', type: 'number', default: 1200, min: 1 }, { key: 'h', label: 'Picture height', type: 'number', default: 630, min: 1 },
        { key: 'noise', label: 'Add fine grain (stops banding)', type: 'check', default: false },
      ],
      run(o) {
        const stops = o.stops.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const m = /^(.*?)\s+(\d+(?:\.\d+)?)%$/.exec(l); const col = m ? m[1] : l; need(col); return { col, pos: m ? +m[2] / 100 : null }; });
        if (stops.length < 2) return { error: 'Give at least two colours.' };
        stops.forEach((s, i) => { if (s.pos == null) s.pos = i / (stops.length - 1); });
        const c = newCanvas(o.w, o.h); const x = c.getContext('2d'); let g; const a = (o.angle - 90) * Math.PI / 180; const R = Math.abs(o.w * Math.cos(a)) / 2 + Math.abs(o.h * Math.sin(a)) / 2;
        if (o.type === 'linear') g = x.createLinearGradient(o.w / 2 - Math.cos(a) * R, o.h / 2 - Math.sin(a) * R, o.w / 2 + Math.cos(a) * R, o.h / 2 + Math.sin(a) * R);
        else if (o.type === 'radial') g = x.createRadialGradient(o.w / 2, o.h / 2, 0, o.w / 2, o.h / 2, Math.hypot(o.w, o.h) / 2);
        else g = x.createConicGradient((o.angle - 90) * Math.PI / 180, o.w / 2, o.h / 2);
        stops.forEach(s => g.addColorStop(Math.min(1, Math.max(0, s.pos)), s.col)); x.fillStyle = g; x.fillRect(0, 0, o.w, o.h);
        if (o.noise) F.noise(c, 4, true);
        const list = stops.map(s => `${s.col} ${Math.round(s.pos * 100)}%`).join(', ');
        const css = o.type === 'linear' ? `linear-gradient(${o.angle}deg, ${list})` : o.type === 'radial' ? `radial-gradient(circle, ${list})` : `conic-gradient(from ${o.angle}deg, ${list})`;
        return { canvas: c, filename: 'gradient.png', text: `background: ${css};`, rows: 3 };
      },
    },
    {
      id: 'visualize-colors', group: 'Schemes', name: 'Colour swatch picture', type: 'text',
      desc: 'Turn a list of colours into a swatch card or strip picture with labels.',
      keywords: 'visualize colors swatches palette image color list to image',
      sample: '#264653\n#2a9d8f\n#e9c46a\n#f4a261\n#e76f51',
      options: [{ key: 'layout', label: 'Layout', type: 'select', choices: [['strip', 'Strip'], ['cards', 'Cards with labels'], ['circles', 'Circles']], default: 'cards' }, { key: 'size', label: 'Swatch size', type: 'number', default: 160, min: 10 }, { key: 'labels', label: 'Write the codes', type: 'check', default: true }],
      run(text, o) {
        const cols = text.split(/[\n,;]+/).map(l => l.trim()).filter(Boolean).map(l => ({ l, c: parseColor(l) })).filter(x => x.c);
        if (!cols.length) return { error: 'No colours found.' };
        const S = o.size; const lab = o.layout === 'cards' && o.labels ? S * 0.32 : 0; const c = newCanvas(cols.length * S, S + lab); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
        cols.forEach(({ c: col }, i) => {
          const hx = hexOf(col); x.fillStyle = hx;
          if (o.layout === 'circles') { x.beginPath(); x.arc(i * S + S / 2, S / 2, S * 0.45, 0, Math.PI * 2); x.fill(); } else x.fillRect(i * S, 0, S, S);
          if (o.labels) { x.font = `600 ${Math.max(9, S * 0.11)}px Consolas, monospace`; x.textAlign = 'center'; x.textBaseline = 'middle';
            if (o.layout === 'cards') { x.fillStyle = '#000'; x.fillText(hx, i * S + S / 2, S + lab / 2); } else { const lum = F.luma(col[0], col[1], col[2]); x.fillStyle = lum > 140 ? '#000' : '#fff'; x.fillText(hx, i * S + S / 2, S / 2); } }
        });
        return { canvas: c, filename: 'swatches.png' };
      },
    },
  ]);

  EIKit.colorHelpers = { parseColor, formats, swatchesHtml, hexOf, mix, adjustRgb };
})();
