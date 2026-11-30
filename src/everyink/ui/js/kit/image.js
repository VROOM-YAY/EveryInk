/* EveryInk tool kit: Edit pictures (crop, size, rotate, frame, combine, split, mark, check, convert). */
'use strict';

(() => {
  const { add, h, newCanvas, cloneCanvas, post, fileOutToBlob, saveBlob, makeZip, stemOf, extOf, canvasToBlob, encodeCanvas, loadImgUrl, imgToCanvas } = EIKit;
  const F = EIFx;

  const ASPECTS = [['free', 'Free'], ['1:1', '1:1 square'], ['4:3', '4:3'], ['3:4', '3:4'], ['3:2', '3:2'], ['2:3', '2:3'], ['16:9', '16:9 widescreen'], ['9:16', '9:16 phone / story'], ['4:5', '4:5 portrait post'], ['5:4', '5:4'], ['21:9', '21:9 ultrawide'], ['2:1', '2:1'], ['3:1', '3:1 banner']];
  const ratioOf = a => { if (!a || a === 'free') return 0; const [x, y] = String(a).split(':').map(Number); return x > 0 && y > 0 ? x / y : 0; };
  const BG_CHOICES = [['transparent', 'Transparent'], ['color', 'Colour']];

  // ---------- overlay drawing for picking tools
  function shadeOutside(ov, rx, ry, rw, rhh, it) {
    const x = ov.getContext('2d'); const s = it.s;
    x.clearRect(0, 0, ov.width, ov.height);
    x.fillStyle = 'rgba(0,0,0,0.45)'; x.fillRect(0, 0, ov.width, ov.height);
    x.clearRect(rx * s, ry * s, rw * s, rhh * s);
    x.strokeStyle = '#fff'; x.lineWidth = 2; x.strokeRect(rx * s + 1, ry * s + 1, rw * s - 2, rhh * s - 2);
    x.strokeStyle = '#000'; x.setLineDash([6, 4]); x.lineWidth = 1; x.strokeRect(rx * s + 0.5, ry * s + 0.5, rw * s - 1, rhh * s - 1); x.setLineDash([]);
    x.strokeStyle = 'rgba(255,255,255,0.6)';
    for (let k = 1; k < 3; k++) {
      x.beginPath(); x.moveTo((rx + rw * k / 3) * s, ry * s); x.lineTo((rx + rw * k / 3) * s, (ry + rhh) * s); x.stroke();
      x.beginPath(); x.moveTo(rx * s, (ry + rhh * k / 3) * s); x.lineTo((rx + rw) * s, (ry + rhh * k / 3) * s); x.stroke();
    }
  }
  function centeredRect(W, H, ratio) {
    if (!ratio) return { x: 0, y: 0, w: W, h: H };
    let w = W, hh = Math.round(W / ratio);
    if (hh > H) { hh = H; w = Math.round(H * ratio); }
    return { x: Math.round((W - w) / 2), y: Math.round((H - hh) / 2), w, h: hh };
  }

  // ---------- shapes for shape crop
  function shapePath(x, kind, w, hh, opt = {}) {
    const cx = w / 2, cy = hh / 2;
    x.beginPath();
    if (kind === 'ellipse') { x.ellipse(cx, cy, w / 2, hh / 2, 0, 0, Math.PI * 2); return; }
    if (kind === 'circle') { const r = Math.min(w, hh) / 2; x.arc(cx, cy, r, 0, Math.PI * 2); return; }
    if (kind === 'heart') {
      x.moveTo(cx, hh * 0.92);
      x.bezierCurveTo(w * 0.1, hh * 0.62, -w * 0.06, hh * 0.28, w * 0.25, hh * 0.1);
      x.bezierCurveTo(w * 0.4, hh * 0.02, cx, hh * 0.12, cx, hh * 0.26);
      x.bezierCurveTo(cx, hh * 0.12, w * 0.6, hh * 0.02, w * 0.75, hh * 0.1);
      x.bezierCurveTo(w * 1.06, hh * 0.28, w * 0.9, hh * 0.62, cx, hh * 0.92);
      x.closePath(); return;
    }
    if (kind === 'wavy') {
      const waves = opt.waves || 8, amp = Math.min(w, hh) * 0.035;
      const pts = [];
      const N = 400;
      for (let i = 0; i < N; i++) {
        const t = i / N; let px, py;
        const per = 2 * (w + hh); let d = t * per;
        if (d < w) { px = d; py = 0; } else if ((d -= w) < hh) { px = w; py = d; } else if ((d -= hh) < w) { px = w - d; py = hh; } else { d -= w; px = 0; py = hh - d; }
        const k = Math.sin(t * Math.PI * 2 * waves * 2) * amp;
        const nx = cx - px, ny = cy - py, len = Math.hypot(nx, ny) || 1;
        pts.push([px + nx / len * (amp + k), py + ny / len * (amp + k)]);
      }
      pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.closePath(); return;
    }
    // regular polygons and stars
    const spec = { triangle: [3, 0], diamond: [4, 0], pentagon: [5, 0], hexagon: [6, 0], octagon: [8, 0], star: [5, 0.45], star6: [6, 0.55], burst: [12, 0.75] }[kind] || [6, 0];
    const [n, inner] = spec; const pts = inner ? n * 2 : n;
    for (let i = 0; i < pts; i++) {
      const a = -Math.PI / 2 + i * Math.PI * 2 / pts; const rr = inner && i % 2 ? inner : 1;
      const px = cx + Math.cos(a) * w / 2 * rr, py = cy + Math.sin(a) * hh / 2 * rr;
      i ? x.lineTo(px, py) : x.moveTo(px, py);
    }
    x.closePath();
  }

  const POS9 = [['tl', 'Top left'], ['tc', 'Top centre'], ['tr', 'Top right'], ['ml', 'Middle left'], ['mc', 'Centre'], ['mr', 'Middle right'], ['bl', 'Bottom left'], ['bc', 'Bottom centre'], ['br', 'Bottom right']];
  function place(pos, W, H, w, hh, m) {
    const col = pos[1] === 'l' ? 0 : pos[1] === 'c' ? 1 : 2; const row = pos[0] === 't' ? 0 : pos[0] === 'm' ? 1 : 2;
    return [col === 0 ? m : col === 1 ? (W - w) / 2 : W - w - m, row === 0 ? m : row === 1 ? (H - hh) / 2 : H - hh - m];
  }
  const FONTS = [['Segoe UI, sans-serif', 'Segoe UI'], ['Bahnschrift, sans-serif', 'Bahnschrift'], ['Arial, sans-serif', 'Arial'], ['Impact, sans-serif', 'Impact'], ['Georgia, serif', 'Georgia'], ['Times New Roman, serif', 'Times New Roman'], ['Consolas, monospace', 'Consolas'], ['Comic Sans MS, cursive', 'Comic Sans'], ['Segoe Script, cursive', 'Segoe Script'], ['Verdana, sans-serif', 'Verdana'], ['Trebuchet MS, sans-serif', 'Trebuchet']];

  function dl(rows) { return `<dl>${rows.filter(Boolean).map(([k, v]) => `<dt>${EIKit.esc(k)}</dt><dd>${EIKit.esc(v)}</dd>`).join('')}</dl>`; }
  function gcd(a, b) { a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b)); while (b) [a, b] = [b, a % b]; return a || 1; }
  function niceRatio(w, hh) {
    const g = gcd(w, hh); let rw = w / g, rh = hh / g;
    const known = [[1, 1], [4, 3], [3, 4], [3, 2], [2, 3], [16, 9], [9, 16], [16, 10], [21, 9], [5, 4], [4, 5], [2, 1], [1, 2], [3, 1]];
    const r = w / hh; let best = null;
    for (const [a, b] of known) if (Math.abs(a / b - r) / r < 0.012) { best = `${a}:${b}`; break; }
    return { exact: `${rw}:${rh}`, approx: best, decimal: (w / hh).toFixed(4) };
  }

  add('image', [
    // ================================================================ crop & shape
    {
      id: 'crop', group: 'Crop & shape', name: 'Crop picture', type: 'image', pick: 'rect', previewSource: true, suffix: '_cropped',
      desc: 'Drag a box on the picture or type exact pixels. Ratio presets for 1:1, 16:9, 4:3, stories and more.',
      keywords: 'crop jpg png webp avif ico gif square 16:9 4:3 aspect bulk',
      options: [
        { key: 'aspect', label: 'Shape of the box', type: 'select', choices: ASPECTS, default: 'free' },
        { key: 'x', label: 'Left (px)', type: 'number', default: 0, min: 0 },
        { key: 'y', label: 'Top (px)', type: 'number', default: 0, min: 0 },
        { key: 'w', label: 'Width (px)', type: 'number', default: 0, min: 1 },
        { key: 'h', label: 'Height (px)', type: 'number', default: 0, min: 1 },
        { key: 'sameForAll', label: 'Use the centred box shape on every picture of a batch', type: 'check', default: true },
      ],
      onLoad(it, form) {
        const r = centeredRect(it.src.width, it.src.height, ratioOf(form.values.aspect));
        ['x', 'y', 'w', 'h'].forEach(k => form.set(k, r[k], true));
      },
      onPick(rect, form, it, dragging) {
        const ratio = ratioOf(form.values.aspect);
        if (ratio && rect.w) rect.h = Math.round(rect.w / ratio);
        if (rect.y + rect.h > it.src.height) { rect.h = it.src.height - rect.y; if (ratio) rect.w = Math.round(rect.h * ratio); }
        if (rect.w < 2 || rect.h < 2) return;
        ['x', 'y', 'w', 'h'].forEach(k => form.set(k, rect[k], true));
      },
      drawOverlay(ov, o, it) { shadeOutside(ov, o.x, o.y, o.w || it.src.width, o.h || it.src.height, it); },
      apply(c, o, info) {
        let { x, y, w, h: hh } = o;
        // In a batch, a box that does not fit another picture is re-centred with the same shape
        const W = info.full.width, H = info.full.height;
        if (o.aspect !== 'free' && o.sameForAll && (x + w > W || y + hh > H || !w)) { const r = centeredRect(W, H, ratioOf(o.aspect)); ({ x, y } = r); w = r.w; hh = r.h; }
        if (!w || !hh) { w = W; hh = H; x = 0; y = 0; }
        x = Math.min(x, W - 1); y = Math.min(y, H - 1); w = Math.min(w, W - x); hh = Math.min(hh, H - y);
        return F.crop(c, x * info.s, y * info.s, w * info.s, hh * info.s);
      },
    },
    {
      id: 'square-crop', group: 'Crop & shape', name: 'Make square', type: 'image', suffix: '_square',
      desc: 'Cut the middle square out, or keep the whole picture and fill the sides.',
      keywords: 'square crop instagram pad fit',
      options: [
        { key: 'mode', label: 'How', type: 'select', choices: [['crop', 'Crop to the middle square'], ['pad', 'Keep everything, fill the sides']], default: 'crop' },
        { key: 'anchor', label: 'Keep which part', type: 'select', choices: [['c', 'Middle'], ['s', 'Top / left'], ['e', 'Bottom / right']], default: 'c', show: o => o.mode === 'crop' },
        { key: 'fill', label: 'Fill', type: 'select', choices: [['color', 'Colour'], ['transparent', 'Transparent'], ['blur', 'Blurred copy of the picture']], default: 'color', show: o => o.mode === 'pad' },
        { key: 'color', label: 'Fill colour', type: 'color', default: '#ffffff', show: o => o.mode === 'pad' && o.fill === 'color' },
      ],
      apply(c, o) {
        const s = Math.min(c.width, c.height), S = Math.max(c.width, c.height);
        if (o.mode === 'crop') {
          const off = o.anchor === 's' ? 0 : o.anchor === 'e' ? S - s : (S - s) / 2;
          return c.width > c.height ? F.crop(c, off, 0, s, s) : F.crop(c, 0, off, s, s);
        }
        return fillTo(c, S, S, o.fill, o.color);
      },
    },
    {
      id: 'circle-crop', group: 'Crop & shape', name: 'Circle crop & avatar', type: 'image', suffix: '_circle', saveAs: 'png',
      desc: 'Round profile pictures for Discord, YouTube, X, Twitch and more, with optional ring.',
      keywords: 'avatar pfp profile picture cropper circle round',
      options: [
        { key: 'size', label: 'Output size', type: 'select', choices: [['0', 'Same as picture'], ['128', '128 px (Discord)'], ['256', '256 px'], ['400', '400 px (X / Twitter)'], ['512', '512 px'], ['800', '800 px (YouTube)'], ['1024', '1024 px']], default: '512' },
        { key: 'zoom', label: 'Zoom', type: 'range', min: 100, max: 400, default: 100, unit: '%' },
        { key: 'ox', label: 'Move left / right', type: 'range', min: -50, max: 50, default: 0, unit: '%' },
        { key: 'oy', label: 'Move up / down', type: 'range', min: -50, max: 50, default: 0, unit: '%' },
        { key: 'ring', label: 'Ring width', type: 'range', min: 0, max: 15, default: 0, unit: '%' },
        { key: 'ringColor', label: 'Ring colour', type: 'color', default: '#000000', show: o => o.ring > 0 },
        { key: 'bg', label: 'Outside the circle', type: 'select', choices: [['transparent', 'Transparent'], ['color', 'Colour']], default: 'transparent' },
        { key: 'bgColor', label: 'Outside colour', type: 'color', default: '#ffffff', show: o => o.bg === 'color' },
        { key: 'shape', label: 'Shape', type: 'select', choices: [['circle', 'Circle'], ['rounded', 'Rounded square'], ['square', 'Square']], default: 'circle' },
      ],
      apply(c, o, info) {
        const side = Math.min(c.width, c.height) / (o.zoom / 100);
        const cx = c.width / 2 + o.ox / 100 * c.width, cy = c.height / 2 + o.oy / 100 * c.height;
        let size = parseInt(o.size, 10) || Math.round(Math.min(info.full.width, info.full.height) / (o.zoom / 100));
        if (info.preview) size = Math.min(size, 900);
        const out = newCanvas(size, size); const x = out.getContext('2d');
        if (o.bg === 'color') { x.fillStyle = o.bgColor; x.fillRect(0, 0, size, size); }
        x.save();
        if (o.shape === 'circle') { x.beginPath(); x.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); x.clip(); }
        else if (o.shape === 'rounded') { F.roundedPath(x, 0, 0, size, size, size * 0.18); x.clip(); }
        x.imageSmoothingQuality = 'high';
        x.drawImage(c, cx - side / 2, cy - side / 2, side, side, 0, 0, size, size);
        x.restore();
        if (o.ring > 0) {
          const rw = size * o.ring / 100; x.strokeStyle = o.ringColor; x.lineWidth = rw;
          if (o.shape === 'circle') { x.beginPath(); x.arc(size / 2, size / 2, size / 2 - rw / 2, 0, Math.PI * 2); x.stroke(); }
          else if (o.shape === 'rounded') { F.roundedPath(x, rw / 2, rw / 2, size - rw, size - rw, size * 0.18); x.stroke(); }
          else x.strokeRect(rw / 2, rw / 2, size - rw, size - rw);
        }
        return out;
      },
    },
    {
      id: 'round-corners', group: 'Crop & shape', name: 'Round corners', type: 'image', suffix: '_rounded', saveAs: 'png',
      desc: 'Give a picture soft rounded corners, with a transparent or coloured outside.',
      keywords: 'rounded corners radius',
      options: [
        { key: 'radius', label: 'Corner size', type: 'range', min: 0, max: 50, default: 8, unit: '%' },
        { key: 'bg', label: 'Corners', type: 'select', choices: [['transparent', 'Transparent'], ['color', 'Colour']], default: 'transparent' },
        { key: 'color', label: 'Corner colour', type: 'color', default: '#ffffff', show: o => o.bg === 'color' },
      ],
      apply(c, o) {
        const r = Math.min(c.width, c.height) * o.radius / 100;
        const out = F.maskWith(c, (x, w, hh) => F.roundedPath(x, 0, 0, w, hh, r));
        if (o.bg === 'color') { const b = newCanvas(c.width, c.height); const x = b.getContext('2d'); x.fillStyle = o.color; x.fillRect(0, 0, b.width, b.height); x.drawImage(out, 0, 0); return b; }
        return out;
      },
    },
    {
      id: 'shape-crop', group: 'Crop & shape', name: 'Crop to a shape', type: 'image', suffix: '_shape', saveAs: 'png',
      desc: 'Heart, star, hexagon, triangle, diamond, ellipse or wavy edges.',
      keywords: 'shape heart star hexagon triangle diamond wavy edges mask',
      options: [
        { key: 'shape', label: 'Shape', type: 'select', choices: [['heart', 'Heart'], ['star', 'Star'], ['star6', 'Six-point star'], ['burst', 'Burst'], ['hexagon', 'Hexagon'], ['octagon', 'Octagon'], ['pentagon', 'Pentagon'], ['triangle', 'Triangle'], ['diamond', 'Diamond'], ['ellipse', 'Ellipse'], ['circle', 'Circle'], ['wavy', 'Wavy edges']], default: 'heart' },
        { key: 'square', label: 'Make it square first', type: 'check', default: true },
        { key: 'waves', label: 'Waves', type: 'range', min: 3, max: 30, default: 10, show: o => o.shape === 'wavy' },
        { key: 'outline', label: 'Outline width', type: 'range', min: 0, max: 40, default: 0, unit: ' px' },
        { key: 'outlineColor', label: 'Outline colour', type: 'color', default: '#000000', show: o => o.outline > 0 },
      ],
      apply(c, o, info) {
        if (o.square) { const s = Math.min(c.width, c.height); c = F.crop(c, (c.width - s) / 2, (c.height - s) / 2, s, s); }
        const out = newCanvas(c.width, c.height); const x = out.getContext('2d');
        shapePath(x, o.shape, c.width, c.height, { waves: o.waves }); x.save(); x.clip(); x.drawImage(c, 0, 0); x.restore();
        if (o.outline > 0) { shapePath(x, o.shape, c.width, c.height, { waves: o.waves }); x.lineWidth = o.outline * 2 * info.s; x.strokeStyle = o.outlineColor; x.save(); x.clip(); x.stroke(); x.restore(); }
        return out;
      },
    },
    {
      id: 'auto-trim', group: 'Crop & shape', name: 'Trim empty borders', type: 'image', suffix: '_trimmed',
      desc: 'Cut away plain or transparent edges around the subject automatically.',
      keywords: 'trim whitespace unpad remove border autocrop transparent',
      options: [
        { key: 'tol', label: 'Tolerance', type: 'range', min: 0, max: 80, default: 12 },
        { key: 'margin', label: 'Keep a margin (px)', type: 'number', default: 0, min: 0 },
      ],
      apply(c, o, info) {
        const r = F.autoTrim(c, o.tol); const m = o.margin * info.s;
        return F.crop(c, Math.max(0, r.x - m), Math.max(0, r.y - m), Math.min(c.width, r.w + 2 * m), Math.min(c.height, r.h + 2 * m));
      },
    },

    // ================================================================ size
    {
      id: 'resize', group: 'Size', name: 'Resize picture', type: 'image', suffix: '_resized', keepsSize: false,
      desc: 'Exact pixels, percent, fit inside a box, or presets for Discord, YouTube, Instagram, favicons.',
      keywords: 'resize scale upscale downscale enlarge shrink bulk png discord emoji sticker twitch youtube thumbnail instagram',
      options: [
        { key: 'mode', label: 'Resize by', type: 'select', choices: [['px', 'Pixels'], ['pct', 'Percent'], ['fit', 'Fit inside a box'], ['fill', 'Fill a box (crop the rest)'], ['preset', 'Preset size']], default: 'px' },
        { key: 'w', label: 'Width (px)', type: 'number', default: 800, min: 1, show: o => ['px', 'fit', 'fill'].includes(o.mode) },
        { key: 'h', label: 'Height (px)', type: 'number', default: 0, min: 0, show: o => ['px', 'fit', 'fill'].includes(o.mode), help: '0 keeps the proportions' },
        { key: 'keep', label: 'Keep proportions', type: 'check', default: true, show: o => o.mode === 'px' },
        { key: 'pct', label: 'Percent', type: 'range', min: 5, max: 800, default: 50, unit: '%', show: o => o.mode === 'pct' },
        { key: 'preset', label: 'Preset', type: 'select', default: '128x128', show: o => o.mode === 'preset', choices: [
          ['128x128', 'Discord emoji 128 × 128'], ['320x320', 'Discord sticker 320 × 320'], ['112x112', 'Twitch emote 112 × 112'], ['56x56', 'Twitch emote 56 × 56'], ['28x28', 'Twitch emote 28 × 28'],
          ['512x512', 'Telegram / WhatsApp sticker 512 × 512'], ['1080x1080', 'Instagram post 1080 × 1080'], ['1080x1350', 'Instagram portrait 1080 × 1350'], ['1080x1920', 'Story / Reel 1080 × 1920'],
          ['1280x720', 'YouTube thumbnail 1280 × 720'], ['2560x1440', 'YouTube banner 2560 × 1440'], ['1500x500', 'X / Twitter header 1500 × 500'], ['820x312', 'Facebook cover 820 × 312'],
          ['1200x630', 'Link preview 1200 × 630'], ['1584x396', 'LinkedIn banner 1584 × 396'], ['32x32', 'Favicon 32 × 32'], ['180x180', 'Apple touch icon 180 × 180'], ['1920x1080', 'Full HD 1920 × 1080'], ['3840x2160', '4K 3840 × 2160'], ['2480x3508', 'A4 at 300 dpi']] },
        { key: 'presetFit', label: 'Preset fit', type: 'select', choices: [['fill', 'Fill and crop'], ['fit', 'Fit, keep everything'], ['stretch', 'Stretch']], default: 'fill', show: o => o.mode === 'preset' },
        { key: 'smooth', label: 'Smoothing', type: 'select', choices: [['high', 'Smooth (photos)'], ['pixel', 'Sharp pixels (pixel art)']], default: 'high' },
        { key: 'noUp', label: 'Never make bigger', type: 'check', default: false },
      ],
      apply(c, o, info) {
        const W = info.full.width, H = info.full.height; let tw, th, mode = o.mode, fit = 'stretch';
        if (mode === 'pct') { tw = W * o.pct / 100; th = H * o.pct / 100; }
        else if (mode === 'px') { tw = o.w || 0; th = o.h || 0; if (o.keep || !th || !tw) { if (tw && !th) th = H * tw / W; else if (th && !tw) tw = W * th / H; else if (o.keep && tw && th) { const k = Math.min(tw / W, th / H); tw = W * k; th = H * k; } } }
        else if (mode === 'fit' || mode === 'fill') { tw = o.w || W; th = o.h || (H * tw / W); fit = mode; }
        else { [tw, th] = o.preset.split('x').map(Number); fit = o.presetFit; }
        tw = tw || W; th = th || H;
        if (o.noUp && (tw > W || th > H) && fit === 'stretch') { const k = Math.min(W / tw, H / th); tw *= k; th *= k; }
        const smooth = o.smooth !== 'pixel';
        const s = info.s;
        if (fit === 'stretch') return F.resize(c, tw * s, th * s, smooth);
        if (fit === 'fit') { const k = Math.min(tw / W, th / H, o.noUp ? 1 : Infinity); return F.resize(c, W * k * s, H * k * s, smooth); }
        // fill: cover then centre-crop
        const k = Math.max(tw / W, th / H); const big = F.resize(c, W * k * s, H * k * s, smooth);
        return F.crop(big, (big.width - tw * s) / 2, (big.height - th * s) / 2, tw * s, th * s);
      },
    },
    {
      id: 'resize-kb', group: 'Size', name: 'Shrink to a file size', type: 'image', suffix: '_small',
      desc: 'Make a picture fit under 20 KB, 100 KB, 500 KB or any size you need.',
      keywords: 'resize image to 100kb 20kb 500kb compress kb target size upload limit',
      options: [
        { key: 'kb', label: 'At most (KB)', type: 'select', choices: [['20', '20 KB'], ['50', '50 KB'], ['100', '100 KB'], ['200', '200 KB'], ['500', '500 KB'], ['1000', '1 MB'], ['2000', '2 MB'], ['custom', 'Other']], default: '100' },
        { key: 'custom', label: 'Other size (KB)', type: 'number', default: 150, min: 1, show: o => o.kb === 'custom' },
        { key: 'fmt', label: 'Save as', type: 'select', choices: [['jpg', 'JPG'], ['webp', 'WebP']], default: 'jpg' },
      ],
      note: 'The preview shows the picture as it is. When you save, EveryInk lowers the quality first and only makes it smaller in pixels if it must.',
      async apply(c, o, info) {
        if (!info.preview) return c;
        const target = (o.kb === 'custom' ? o.custom : parseFloat(o.kb)) * 1024;
        const before = info.item.file.size;
        return { canvas: c, extra: { html: `<p>Original file: <strong>${eiFormatSize(before)}</strong>. Target: <strong>${eiFormatSize(target)}</strong> or less.</p>` } };
      },
      async encode(c, o) {
        const target = (o.kb === 'custom' ? o.custom : parseFloat(o.kb)) * 1024;
        const type = o.fmt;
        let cur = c, best = null;
        for (let round = 0; round < 12; round++) {
          let lo = 0.05, hi = 0.95, found = null;
          for (let i = 0; i < 7; i++) {
            const q = (lo + hi) / 2; const b = await encodeCanvas(cur, type, q);
            if (b.size <= target) { found = b; lo = q; } else hi = q;
          }
          if (found) { best = found; break; }
          const small = await encodeCanvas(cur, type, 0.05);
          if (small.size <= target) { best = small; break; }
          cur = F.resize(cur, cur.width * 0.8, cur.height * 0.8, true);
        }
        if (!best) best = await encodeCanvas(cur, type, 0.05);
        return { blob: best, ext: type };
      },
    },
    {
      id: 'aspect-change', group: 'Size', name: 'Change aspect ratio', type: 'image', suffix: '_ratio', keepsSize: false,
      desc: 'Make a picture 16:9, 9:16, 1:1 or any ratio without cutting anything: fill with colour or blur.',
      keywords: 'aspect ratio changer horizontal vertical blurred frame background extend',
      options: [
        { key: 'ratio', label: 'New ratio', type: 'select', choices: ASPECTS.filter(a => a[0] !== 'free'), default: '1:1' },
        { key: 'fill', label: 'Fill the new space with', type: 'select', choices: [['blur', 'Blurred copy of the picture'], ['color', 'Colour'], ['transparent', 'Transparent'], ['edge', 'Stretched edge pixels']], default: 'blur' },
        { key: 'color', label: 'Colour', type: 'color', default: '#ffffff', show: o => o.fill === 'color' },
        { key: 'mode', label: 'Or instead', type: 'select', choices: [['extend', 'Extend (keep everything)'], ['crop', 'Crop to the ratio']], default: 'extend' },
      ],
      apply(c, o) {
        const r = ratioOf(o.ratio);
        if (o.mode === 'crop') { const b = centeredRect(c.width, c.height, r); return F.crop(c, b.x, b.y, b.w, b.h); }
        let W = c.width, H = Math.round(c.width / r);
        if (H < c.height) { H = c.height; W = Math.round(c.height * r); }
        return fillTo(c, W, H, o.fill, o.color);
      },
    },
    {
      id: 'border', group: 'Frame', name: 'Add border or padding', type: 'image', suffix: '_border', keepsSize: false,
      desc: 'Plain or rounded borders, extra space around the picture, double frames.',
      keywords: 'border frame padding space around pad margin outline add border jpg',
      options: [
        { key: 'size', label: 'Border width (px)', type: 'number', default: 20, min: 0 },
        { key: 'sides', label: 'Sides', type: 'select', choices: [['all', 'All sides'], ['tb', 'Top and bottom'], ['lr', 'Left and right'], ['custom', 'Each side separately']], default: 'all' },
        { key: 't', label: 'Top', type: 'number', default: 20, show: o => o.sides === 'custom' },
        { key: 'r', label: 'Right', type: 'number', default: 20, show: o => o.sides === 'custom' },
        { key: 'b', label: 'Bottom', type: 'number', default: 20, show: o => o.sides === 'custom' },
        { key: 'l', label: 'Left', type: 'number', default: 20, show: o => o.sides === 'custom' },
        { key: 'fill', label: 'Fill', type: 'select', choices: [['color', 'Colour'], ['transparent', 'Transparent (padding)'], ['blur', 'Blurred picture']], default: 'color' },
        { key: 'color', label: 'Colour', type: 'color', default: '#000000', show: o => o.fill === 'color' },
        { key: 'inner', label: 'Inner line width (px)', type: 'number', default: 0, min: 0 },
        { key: 'innerColor', label: 'Inner line colour', type: 'color', default: '#ffffff', show: o => o.inner > 0 },
        { key: 'radius', label: 'Round outer corners (px)', type: 'number', default: 0, min: 0 },
      ],
      apply(c, o, info) {
        const s = info.s; let t, r, b, l;
        if (o.sides === 'custom') [t, r, b, l] = [o.t, o.r, o.b, o.l]; else { const v = o.size; t = b = o.sides === 'lr' ? 0 : v; l = r = o.sides === 'tb' ? 0 : v; }
        [t, r, b, l] = [t, r, b, l].map(v => Math.round(Math.max(0, v) * s));
        let out = fillTo(c, c.width + l + r, c.height + t + b, o.fill, o.color, l, t);
        if (o.inner > 0) { const x = out.getContext('2d'); x.strokeStyle = o.innerColor; x.lineWidth = o.inner * s; x.strokeRect(l - o.inner * s / 2, t - o.inner * s / 2, c.width + o.inner * s, c.height + o.inner * s); }
        if (o.radius > 0) out = F.maskWith(out, (x, w, hh) => F.roundedPath(x, 0, 0, w, hh, o.radius * s));
        return out;
      },
    },
    {
      id: 'outline', group: 'Frame', name: 'Outline around a cut-out', type: 'image', suffix: '_outline', saveAs: 'png',
      desc: 'A sticker-style stroke around the visible part of a transparent picture.',
      keywords: 'stroke outline sticker cutout transparent edge glow',
      options: [
        { key: 'width', label: 'Width (px)', type: 'range', min: 1, max: 60, default: 10 },
        { key: 'color', label: 'Colour', type: 'color', default: '#ffffff' },
        { key: 'shadow', label: 'Add soft shadow', type: 'check', default: false },
      ],
      note: 'Works on pictures with transparency, for example after Remove background.',
      apply(c, o, info) {
        const wpx = Math.max(1, o.width * info.s); const pad = Math.ceil(wpx) + (o.shadow ? Math.ceil(wpx * 2) : 0);
        const base = F.pad(c, pad, pad, pad, pad);
        const sil = newCanvas(base.width, base.height); const sx = sil.getContext('2d');
        sx.drawImage(base, 0, 0); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = o.color; sx.fillRect(0, 0, sil.width, sil.height);
        const out = newCanvas(base.width, base.height); const x = out.getContext('2d');
        if (o.shadow) { x.shadowColor = 'rgba(0,0,0,0.45)'; x.shadowBlur = wpx * 2; x.shadowOffsetY = wpx / 2; }
        const steps = Math.max(16, Math.round(wpx * 3));
        for (let i = 0; i < steps; i++) { const a = i / steps * Math.PI * 2; x.drawImage(sil, Math.cos(a) * wpx, Math.sin(a) * wpx); }
        x.shadowColor = 'transparent';
        x.drawImage(base, 0, 0);
        return out;
      },
    },
    {
      id: 'polaroid', group: 'Frame', name: 'Polaroid frame', type: 'image', suffix: '_polaroid', saveAs: 'png',
      desc: 'Instant-photo frame with a caption, a slight tilt and a shadow.',
      keywords: 'polaroid instant photo frame caption',
      options: [
        { key: 'caption', label: 'Caption', type: 'text', default: '' },
        { key: 'tilt', label: 'Tilt', type: 'range', min: -15, max: 15, default: -3, unit: '°' },
        { key: 'shadow', label: 'Shadow', type: 'check', default: true },
        { key: 'paper', label: 'Paper colour', type: 'color', default: '#fbfbf8' },
        { key: 'square', label: 'Square photo', type: 'check', default: true },
      ],
      apply(c, o) {
        if (o.square) { const s = Math.min(c.width, c.height); c = F.crop(c, (c.width - s) / 2, (c.height - s) / 2, s, s); }
        const side = c.width * 0.06, bottom = c.width * 0.26;
        const f = newCanvas(c.width + side * 2, c.height + side + bottom); const x = f.getContext('2d');
        x.fillStyle = o.paper; x.fillRect(0, 0, f.width, f.height); x.drawImage(c, side, side);
        if (o.caption) { x.fillStyle = '#222'; x.font = `${Math.round(bottom * 0.32)}px "Segoe Print", "Comic Sans MS", cursive`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(o.caption, f.width / 2, c.height + side + bottom / 2, f.width - side * 2); }
        const m = Math.round(f.width * 0.08);
        const out = F.rotate(F.pad(f, m, m, m, m), o.tilt);
        if (!o.shadow) return F.crop(out, 0, 0, out.width, out.height);
        const sh = newCanvas(out.width, out.height); const y = sh.getContext('2d');
        y.shadowColor = 'rgba(0,0,0,0.35)'; y.shadowBlur = m * 0.5; y.shadowOffsetY = m * 0.15; y.drawImage(out, 0, 0);
        return sh;
      },
    },

    // ================================================================ rotate & flip
    {
      id: 'rotate', group: 'Rotate & flip', name: 'Rotate picture', type: 'image', suffix: '_rotated', keepsSize: false,
      desc: 'Turn by 90°, 180° or any angle; straighten a tilted photo.',
      keywords: 'rotate turn straighten angle orientation portrait landscape',
      options: [
        { key: 'angle', label: 'Angle', type: 'range', min: -180, max: 180, step: 0.5, default: 90, unit: '°' },
        { key: 'quick', label: 'Quick turn', type: 'select', choices: [['', 'Use the slider'], ['90', '90° right'], ['-90', '90° left'], ['180', '180°']], default: '' },
        { key: 'fit', label: 'Corners', type: 'select', choices: [['expand', 'Make the canvas bigger'], ['crop', 'Crop to fill (straighten)'], ['same', 'Keep the size']], default: 'expand' },
        { key: 'bg', label: 'Background', type: 'select', choices: BG_CHOICES, default: 'transparent' },
        { key: 'color', label: 'Background colour', type: 'color', default: '#ffffff', show: o => o.bg === 'color' },
      ],
      apply(c, o) {
        const a = o.quick ? parseFloat(o.quick) : o.angle;
        const bg = o.bg === 'color' ? o.color : null;
        if (o.fit === 'expand') return F.rotate(c, a, bg, true);
        const r = F.rotate(c, a, bg, true);
        if (o.fit === 'same') return F.crop(r, (r.width - c.width) / 2, (r.height - c.height) / 2, c.width, c.height);
        // largest axis-aligned rectangle inside the rotated picture
        const rad = Math.abs(a * Math.PI / 180) % Math.PI; const ang = rad > Math.PI / 2 ? Math.PI - rad : rad;
        const W = c.width, H = c.height; const sinA = Math.sin(ang), cosA = Math.cos(ang);
        const long = Math.max(W, H), short = Math.min(W, H);
        let wr, hr;
        if (short <= 2 * sinA * cosA * long || Math.abs(sinA - cosA) < 1e-10) { const xx = 0.5 * short; [wr, hr] = W >= H ? [xx / sinA, xx / cosA] : [xx / cosA, xx / sinA]; }
        else { const cos2 = cosA * cosA - sinA * sinA; wr = (W * cosA - H * sinA) / cos2; hr = (H * cosA - W * sinA) / cos2; }
        return F.crop(r, (r.width - wr) / 2, (r.height - hr) / 2, wr, hr);
      },
    },
    {
      id: 'flip', group: 'Rotate & flip', name: 'Flip / mirror picture', type: 'image', suffix: '_flipped',
      desc: 'Mirror left-right or upside down.',
      keywords: 'flip mirror horizontal vertical reverse',
      options: [{ key: 'dir', label: 'Flip', type: 'select', choices: [['h', 'Left ↔ right'], ['v', 'Upside down'], ['both', 'Both']], default: 'h' }],
      apply(c, o) { return F.flip(c, o.dir !== 'v', o.dir !== 'h'); },
    },
    {
      id: 'skew', group: 'Rotate & flip', name: 'Skew or shift', type: 'image', suffix: '_skewed', keepsSize: false,
      desc: 'Slant a picture sideways or up, or wrap it around so the edges meet.',
      keywords: 'skew slant shear shift offset wrap tile seamless',
      options: [
        { key: 'mode', label: 'What', type: 'select', choices: [['skew', 'Skew (slant)'], ['shift', 'Shift and wrap around']], default: 'skew' },
        { key: 'sx', label: 'Sideways', type: 'range', min: -60, max: 60, default: 15, unit: '°', show: o => o.mode === 'skew' },
        { key: 'sy', label: 'Up / down', type: 'range', min: -60, max: 60, default: 0, unit: '°', show: o => o.mode === 'skew' },
        { key: 'dx', label: 'Shift right', type: 'range', min: -100, max: 100, default: 50, unit: '%', show: o => o.mode === 'shift' },
        { key: 'dy', label: 'Shift down', type: 'range', min: -100, max: 100, default: 50, unit: '%', show: o => o.mode === 'shift' },
        { key: 'bg', label: 'Background', type: 'select', choices: BG_CHOICES, default: 'transparent', show: o => o.mode === 'skew' },
        { key: 'color', label: 'Background colour', type: 'color', default: '#ffffff', show: o => o.mode === 'skew' && o.bg === 'color' },
      ],
      apply(c, o) {
        if (o.mode === 'shift') {
          const out = newCanvas(c.width, c.height); const x = out.getContext('2d');
          const ox = ((Math.round(c.width * o.dx / 100) % c.width) + c.width) % c.width, oy = ((Math.round(c.height * o.dy / 100) % c.height) + c.height) % c.height;
          for (const ax of [ox - c.width, ox]) for (const ay of [oy - c.height, oy]) x.drawImage(c, ax, ay);
          return out;
        }
        const tx = Math.tan(o.sx * Math.PI / 180), ty = Math.tan(o.sy * Math.PI / 180);
        const W = Math.round(c.width + Math.abs(tx) * c.height), H = Math.round(c.height + Math.abs(ty) * c.width);
        const out = newCanvas(W, H); const x = out.getContext('2d');
        if (o.bg === 'color') { x.fillStyle = o.color; x.fillRect(0, 0, W, H); }
        x.setTransform(1, ty, tx, 1, tx < 0 ? -tx * c.height : 0, ty < 0 ? -ty * c.width : 0); x.drawImage(c, 0, 0);
        return out;
      },
    },

    // ================================================================ combine & split
    {
      id: 'split', group: 'Combine & split', name: 'Split into tiles', type: 'image', suffix: '_tiles',
      desc: 'Cut a picture into a grid of pieces or strips, saved together as a ZIP. Good for Instagram grids.',
      keywords: 'split image grid tiles slice cut strips pieces instagram carousel',
      options: [
        { key: 'cols', label: 'Columns', type: 'number', default: 3, min: 1, max: 50 },
        { key: 'rows', label: 'Rows', type: 'number', default: 3, min: 1, max: 50 },
        { key: 'fmt', label: 'Tile type', type: 'select', choices: [['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP']], default: 'png' },
      ],
      apply(c, o, info) {
        const cols = Math.max(1, Math.round(o.cols)), rows = Math.max(1, Math.round(o.rows));
        if (info.preview) {
          const out = cloneCanvas(c); const x = out.getContext('2d'); x.lineWidth = Math.max(1, out.width / 400);
          for (let i = 1; i < cols; i++) { const px = out.width * i / cols; x.strokeStyle = '#fff'; x.beginPath(); x.moveTo(px, 0); x.lineTo(px, out.height); x.stroke(); x.strokeStyle = '#000'; x.setLineDash([6, 6]); x.stroke(); x.setLineDash([]); }
          for (let j = 1; j < rows; j++) { const py = out.height * j / rows; x.strokeStyle = '#fff'; x.beginPath(); x.moveTo(0, py); x.lineTo(out.width, py); x.stroke(); x.strokeStyle = '#000'; x.setLineDash([6, 6]); x.stroke(); x.setLineDash([]); }
          return out;
        }
        return (async () => {
          const files = [];
          for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
            const x0 = Math.round(c.width * i / cols), y0 = Math.round(c.height * j / rows);
            const tile = F.crop(c, x0, y0, Math.round(c.width * (i + 1) / cols) - x0, Math.round(c.height * (j + 1) / rows) - y0);
            files.push({ name: `${stemOf(info.name)}_r${j + 1}_c${i + 1}.${o.fmt}`, blob: await encodeCanvas(tile, o.fmt) });
          }
          return { files };
        })();
      },
    },
    {
      id: 'overlay', group: 'Combine & split', name: 'Overlay pictures', type: 'image', suffix: '_overlay',
      desc: 'Put a second picture on top: position, size, transparency and blend mode.',
      keywords: 'overlay merge blend combine two images layer picture in picture',
      options: [
        { key: 'top', label: 'Picture on top', type: 'image' },
        { key: 'scale', label: 'Size', type: 'range', min: 5, max: 200, default: 40, unit: '%' },
        { key: 'x', label: 'Left ↔ right', type: 'range', min: 0, max: 100, default: 50, unit: '%' },
        { key: 'y', label: 'Up ↔ down', type: 'range', min: 0, max: 100, default: 50, unit: '%' },
        { key: 'opacity', label: 'Opacity', type: 'range', min: 0, max: 100, default: 100, unit: '%' },
        { key: 'rot', label: 'Rotation', type: 'range', min: -180, max: 180, default: 0, unit: '°' },
        { key: 'blend', label: 'Blend mode', type: 'select', default: 'source-over', choices: [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Colour dodge'], ['color-burn', 'Colour burn'], ['hard-light', 'Hard light'], ['soft-light', 'Soft light'], ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Colour'], ['luminosity', 'Luminosity']] },
        { key: 'stretch', label: 'Stretch over the whole picture', type: 'check', default: false },
      ],
      apply(c, o) {
        const out = cloneCanvas(c); const top = o.top; if (!top) return out;
        const x = out.getContext('2d'); x.globalAlpha = o.opacity / 100; x.globalCompositeOperation = o.blend;
        if (o.stretch) { x.drawImage(top, 0, 0, out.width, out.height); return out; }
        const w = out.width * o.scale / 100, hh = w * top.height / top.width;
        x.translate(out.width * o.x / 100, out.height * o.y / 100); x.rotate(o.rot * Math.PI / 180);
        x.drawImage(top, -w / 2, -hh / 2, w, hh);
        return out;
      },
    },
    {
      id: 'watermark', group: 'Combine & split', name: 'Watermark', type: 'image', suffix: '_watermarked',
      desc: 'Text or logo watermark in a corner, the middle, or tiled across the whole picture. Works on a batch.',
      keywords: 'watermark copyright logo protect brand tiled',
      options: [
        { key: 'kind', label: 'Watermark', type: 'select', choices: [['text', 'Text'], ['image', 'Picture / logo']], default: 'text' },
        { key: 'text', label: 'Text', type: 'text', default: '© Your name', show: o => o.kind === 'text' },
        { key: 'font', label: 'Font', type: 'select', choices: FONTS, default: 'Segoe UI, sans-serif', show: o => o.kind === 'text' },
        { key: 'logo', label: 'Logo picture', type: 'image', show: o => o.kind === 'image' },
        { key: 'size', label: 'Size', type: 'range', min: 2, max: 80, default: 6, unit: '%' },
        { key: 'color', label: 'Colour', type: 'color', default: '#ffffff', show: o => o.kind === 'text' },
        { key: 'shadow', label: 'Dark outline for contrast', type: 'check', default: true, show: o => o.kind === 'text' },
        { key: 'opacity', label: 'Opacity', type: 'range', min: 5, max: 100, default: 60, unit: '%' },
        { key: 'pos', label: 'Where', type: 'select', choices: [...POS9, ['tile', 'Tiled across the picture']], default: 'br' },
        { key: 'margin', label: 'Distance from edge', type: 'range', min: 0, max: 20, default: 3, unit: '%' },
        { key: 'rot', label: 'Rotation', type: 'range', min: -90, max: 90, default: 0, unit: '°' },
        { key: 'gap', label: 'Tile spacing', type: 'range', min: 50, max: 400, default: 150, unit: '%', show: o => o.pos === 'tile' },
      ],
      apply(c, o) {
        const out = cloneCanvas(c); const x = out.getContext('2d');
        const base = Math.min(out.width, out.height);
        let mark;
        if (o.kind === 'image') { if (!o.logo) return out; const w = out.width * o.size / 100 * 3; mark = F.resize(o.logo, w, w * o.logo.height / o.logo.width); }
        else {
          const fs = Math.max(6, base * o.size / 100); const m = newCanvas(1, 1).getContext('2d'); m.font = `600 ${fs}px ${o.font}`;
          const tw = m.measureText(o.text || ' ').width; mark = newCanvas(tw + fs * 0.6, fs * 1.6); const y = mark.getContext('2d');
          y.font = `600 ${fs}px ${o.font}`; y.textBaseline = 'middle';
          if (o.shadow) { y.lineWidth = Math.max(1, fs / 12); y.strokeStyle = 'rgba(0,0,0,0.75)'; y.strokeText(o.text, fs * 0.3, mark.height / 2); }
          y.fillStyle = o.color; y.fillText(o.text, fs * 0.3, mark.height / 2);
        }
        x.globalAlpha = o.opacity / 100;
        const drawAt = (cx, cy) => { x.save(); x.translate(cx, cy); x.rotate(o.rot * Math.PI / 180); x.drawImage(mark, -mark.width / 2, -mark.height / 2); x.restore(); };
        if (o.pos === 'tile') {
          const sx = mark.width * o.gap / 100, sy = mark.height * o.gap / 100 * 2;
          let row = 0;
          for (let yy = -sy; yy < out.height + sy; yy += sy, row++) for (let xx = -sx + (row % 2) * sx / 2; xx < out.width + sx; xx += sx) drawAt(xx, yy);
        } else {
          const m = base * o.margin / 100; const [px, py] = place(o.pos, out.width, out.height, mark.width, mark.height, m);
          drawAt(px + mark.width / 2, py + mark.height / 2);
        }
        return out;
      },
    },
    {
      id: 'tile', group: 'Combine & split', name: 'Repeat as a pattern', type: 'image', suffix: '_pattern', keepsSize: false,
      desc: 'Duplicate a picture into a grid, with gaps and mirrored copies for seamless patterns.',
      keywords: 'duplicate repeat tile pattern grid copies mirror seamless',
      options: [
        { key: 'cols', label: 'Across', type: 'number', default: 3, min: 1, max: 30 },
        { key: 'rows', label: 'Down', type: 'number', default: 2, min: 1, max: 30 },
        { key: 'gap', label: 'Gap (px)', type: 'number', default: 0, min: 0 },
        { key: 'color', label: 'Gap colour', type: 'color', default: '#ffffff' },
        { key: 'mirror', label: 'Mirror every other copy', type: 'check', default: false },
      ],
      apply(c, o, info) {
        const g = o.gap * info.s; const cols = Math.max(1, o.cols | 0), rows = Math.max(1, o.rows | 0);
        const out = newCanvas(cols * c.width + (cols - 1) * g, rows * c.height + (rows - 1) * g); const x = out.getContext('2d');
        if (g) { x.fillStyle = o.color; x.fillRect(0, 0, out.width, out.height); }
        const fh = o.mirror ? F.flip(c, true, false) : c, fv = o.mirror ? F.flip(c, false, true) : c, fb = o.mirror ? F.flip(c, true, true) : c;
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) x.drawImage(o.mirror ? (i % 2 ? (j % 2 ? fb : fh) : (j % 2 ? fv : c)) : c, i * (c.width + g), j * (c.height + g));
        return out;
      },
    },
    {
      id: 'symmetry', group: 'Combine & split', name: 'Mirror symmetry', type: 'image', suffix: '_symmetry',
      desc: 'Make a picture perfectly symmetric by mirroring one half (or quarter) onto the other.',
      keywords: 'symmetry mirror half kaleidoscope reflect',
      options: [{ key: 'mode', label: 'Keep', type: 'select', choices: [['l', 'Left half'], ['r', 'Right half'], ['t', 'Top half'], ['b', 'Bottom half'], ['q', 'Top-left quarter (4-way)']], default: 'l' }],
      apply(c, o) {
        const out = cloneCanvas(c); const x = out.getContext('2d'); const W = c.width, H = c.height;
        const half = (sx, sy, sw, sh, dx, dy, fh, fv) => { x.save(); x.translate(dx + (fh ? sw : 0), dy + (fv ? sh : 0)); x.scale(fh ? -1 : 1, fv ? -1 : 1); x.drawImage(c, sx, sy, sw, sh, 0, 0, sw, sh); x.restore(); };
        if (o.mode === 'l') half(0, 0, W / 2, H, W / 2, 0, true, false);
        else if (o.mode === 'r') half(W / 2, 0, W / 2, H, 0, 0, true, false);
        else if (o.mode === 't') half(0, 0, W, H / 2, 0, H / 2, false, true);
        else if (o.mode === 'b') half(0, H / 2, W, H / 2, 0, 0, false, true);
        else { half(0, 0, W / 2, H / 2, W / 2, 0, true, false); half(0, 0, W / 2, H / 2, 0, H / 2, false, true); half(0, 0, W / 2, H / 2, W / 2, H / 2, true, true); }
        return out;
      },
    },

    // ================================================================ mark up
    {
      id: 'add-text', group: 'Text & marks', name: 'Add text to picture', type: 'image', suffix: '_text',
      desc: 'Captions, titles and memes with any font, outline, shadow and background box.',
      keywords: 'add text caption meme title write label words font',
      options: [
        { key: 'text', label: 'Text', type: 'textarea', rows: 2, default: 'Your text here' },
        { key: 'font', label: 'Font', type: 'select', choices: FONTS, default: 'Impact, sans-serif' },
        { key: 'size', label: 'Size', type: 'range', min: 1, max: 40, step: 0.5, default: 9, unit: '%' },
        { key: 'bold', label: 'Bold', type: 'check', default: false },
        { key: 'italic', label: 'Italic', type: 'check', default: false },
        { key: 'color', label: 'Colour', type: 'color', default: '#ffffff' },
        { key: 'stroke', label: 'Outline', type: 'range', min: 0, max: 20, default: 6, unit: '%' },
        { key: 'strokeColor', label: 'Outline colour', type: 'color', default: '#000000' },
        { key: 'x', label: 'Left ↔ right', type: 'range', min: 0, max: 100, default: 50, unit: '%' },
        { key: 'y', label: 'Up ↔ down', type: 'range', min: 0, max: 100, default: 90, unit: '%' },
        { key: 'align', label: 'Alignment', type: 'select', choices: [['center', 'Centre'], ['left', 'Left'], ['right', 'Right']], default: 'center' },
        { key: 'rot', label: 'Rotation', type: 'range', min: -180, max: 180, default: 0, unit: '°' },
        { key: 'box', label: 'Background box', type: 'check', default: false },
        { key: 'boxColor', label: 'Box colour', type: 'color', default: '#000000', show: o => o.box },
        { key: 'boxOpacity', label: 'Box opacity', type: 'range', min: 0, max: 100, default: 60, unit: '%', show: o => o.box },
        { key: 'shadow', label: 'Soft shadow', type: 'check', default: false },
        { key: 'upper', label: 'ALL CAPS', type: 'check', default: false },
      ],
      apply(c, o) { const out = cloneCanvas(c); drawTextBlock(out, o); return out; },
    },
    {
      id: 'add-grid', group: 'Text & marks', name: 'Grid over picture', type: 'image', suffix: '_grid',
      desc: 'Drawing reference grid: squares or rows × columns, diagonals and cell labels.',
      keywords: 'grid maker for drawing overlay squares reference artist rule of thirds',
      options: [
        { key: 'mode', label: 'Grid by', type: 'select', choices: [['count', 'Rows and columns'], ['px', 'Square size in px'], ['thirds', 'Rule of thirds']], default: 'count' },
        { key: 'cols', label: 'Columns', type: 'number', default: 6, min: 1, show: o => o.mode === 'count' },
        { key: 'rows', label: 'Rows', type: 'number', default: 6, min: 1, show: o => o.mode === 'count' },
        { key: 'cell', label: 'Square size (px)', type: 'number', default: 100, min: 4, show: o => o.mode === 'px' },
        { key: 'width', label: 'Line width (px)', type: 'number', default: 2, min: 1 },
        { key: 'color', label: 'Line colour', type: 'color', default: '#000000' },
        { key: 'opacity', label: 'Opacity', type: 'range', min: 10, max: 100, default: 80, unit: '%' },
        { key: 'diag', label: 'Diagonals in each cell', type: 'check', default: false },
        { key: 'labels', label: 'Label cells (A1, B2 ...)', type: 'check', default: false },
        { key: 'gray', label: 'Turn the picture grey', type: 'check', default: false },
      ],
      apply(c, o, info) {
        let out = cloneCanvas(c); if (o.gray) out = F.filter(out, 'grayscale(1)');
        const x = out.getContext('2d'); const W = out.width, H = out.height; const s = info.s;
        let xs = [], ys = [];
        if (o.mode === 'thirds') { xs = [W / 3, 2 * W / 3]; ys = [H / 3, 2 * H / 3]; }
        else if (o.mode === 'px') { for (let v = o.cell * s; v < W; v += o.cell * s) xs.push(v); for (let v = o.cell * s; v < H; v += o.cell * s) ys.push(v); }
        else { for (let i = 1; i < o.cols; i++) xs.push(W * i / o.cols); for (let j = 1; j < o.rows; j++) ys.push(H * j / o.rows); }
        x.globalAlpha = o.opacity / 100; x.strokeStyle = o.color; x.lineWidth = Math.max(1, o.width * s);
        x.beginPath(); for (const v of xs) { x.moveTo(v, 0); x.lineTo(v, H); } for (const v of ys) { x.moveTo(0, v); x.lineTo(W, v); } x.stroke();
        const XS = [0, ...xs, W], YS = [0, ...ys, H];
        if (o.diag) { x.beginPath(); for (let i = 0; i < XS.length - 1; i++) for (let j = 0; j < YS.length - 1; j++) { x.moveTo(XS[i], YS[j]); x.lineTo(XS[i + 1], YS[j + 1]); x.moveTo(XS[i + 1], YS[j]); x.lineTo(XS[i], YS[j + 1]); } x.lineWidth = Math.max(1, o.width * s / 2); x.stroke(); }
        if (o.labels) {
          x.globalAlpha = 1; const fs = Math.max(9, Math.min(XS[1] - XS[0], YS[1] - YS[0]) * 0.2); x.font = `600 ${fs}px Segoe UI, sans-serif`; x.textBaseline = 'top';
          for (let i = 0; i < XS.length - 1; i++) for (let j = 0; j < YS.length - 1; j++) {
            const lab = colName(i) + (j + 1); x.fillStyle = 'rgba(255,255,255,0.8)'; const tw = x.measureText(lab).width;
            x.fillRect(XS[i] + 3, YS[j] + 3, tw + 6, fs + 4); x.fillStyle = '#000'; x.fillText(lab, XS[i] + 6, YS[j] + 5);
          }
        }
        return out;
      },
    },
    {
      id: 'censor', group: 'Text & marks', name: 'Hide part of a picture', type: 'image', pick: 'rect', previewSource: false, suffix: '_censored',
      desc: 'Drag over a face, number plate or text to blur, pixelate or black it out.',
      keywords: 'censor blur face pixelate license plate hide redact privacy black bar region',
      options: [
        { key: 'how', label: 'How', type: 'select', choices: [['pixelate', 'Pixelate'], ['blur', 'Blur'], ['black', 'Black bar'], ['white', 'White box'], ['color', 'Colour box']], default: 'pixelate' },
        { key: 'strength', label: 'Strength', type: 'range', min: 2, max: 80, default: 20, show: o => o.how === 'pixelate' || o.how === 'blur' },
        { key: 'color', label: 'Colour', type: 'color', default: '#ff00aa', show: o => o.how === 'color' },
        { key: 'shape', label: 'Shape', type: 'select', choices: [['rect', 'Rectangle'], ['ellipse', 'Oval (faces)']], default: 'rect' },
        { key: 'x', label: 'Left (px)', type: 'number', default: 0 }, { key: 'y', label: 'Top (px)', type: 'number', default: 0 },
        { key: 'w', label: 'Width (px)', type: 'number', default: 0 }, { key: 'h', label: 'Height (px)', type: 'number', default: 0 },
      ],
      note: 'Drag a box over the part to hide. For several areas, save and open the result again, or use Draw on picture.',
      onLoad(it, form) { form.set('x', Math.round(it.src.width * 0.35), true); form.set('y', Math.round(it.src.height * 0.3), true); form.set('w', Math.round(it.src.width * 0.3), true); form.set('h', Math.round(it.src.height * 0.3), true); },
      onPick(r, form) { if (r.w > 2 && r.h > 2) ['x', 'y', 'w', 'h'].forEach(k => form.set(k, r[k], true)); },
      drawOverlay(ov, o, it) { const x = ov.getContext('2d'); x.clearRect(0, 0, ov.width, ov.height); x.strokeStyle = '#fff'; x.setLineDash([5, 4]); x.lineWidth = 2; x.strokeRect(o.x * it.s, o.y * it.s, o.w * it.s, o.h * it.s); x.setLineDash([]); },
      apply(c, o, info) { return censorRegion(c, { ...o, x: o.x * info.s, y: o.y * info.s, w: o.w * info.s, h: o.h * info.s, strength: o.strength * info.s }); },
    },

    // ================================================================ check
    {
      id: 'image-info', group: 'Check & measure', name: 'Picture details', type: 'image', multi: true,
      desc: 'Size in pixels and bytes, file type, aspect ratio, megapixels, transparency, colours.',
      keywords: 'image size finder dimensions file size aspect ratio finder check if png jpg webp gif bmp transparent analyze megapixels',
      apply(c, o, info) {
        if (!info.preview) return c;
        const f = info.item.file; const W = info.full.width, H = info.full.height; const r = niceRatio(W, H);
        const counts = F.colorCounts(W * H <= 4e6 ? info.full : c, 1);
        const avg = (() => { const t = F.resize(c, 1, 1, true); const d = F.getData(t).data; return F.toHex(d[0], d[1], d[2]); })();
        const alpha = F.hasAlpha(c);
        const sig = info.item.sig || '';
        return {
          canvas: c,
          extra: {
            html: dl([['File name', f.name], ['File size', `${eiFormatSize(f.size)} (${f.size.toLocaleString()} bytes)`], ['File type', `${(extOf(f.name) || '?').toUpperCase()}${f.type ? ` · ${f.type}` : ''}`],
              ['Width × height', `${W} × ${H} px`], ['Megapixels', (W * H / 1e6).toFixed(2)], ['Aspect ratio', `${r.exact}${r.approx && r.approx !== r.exact ? ` (≈ ${r.approx})` : ''} · ${r.decimal}`],
              ['Orientation', W > H ? 'Landscape' : W < H ? 'Portrait' : 'Square'], ['Transparency', alpha ? 'Yes, has see-through pixels' : 'No'],
              ['Different colours', `${counts.unique.toLocaleString()}${W * H > 4e6 ? ' (estimated on a smaller copy)' : ''}`], ['Average colour', avg],
              ['Bytes per pixel', (f.size / (W * H)).toFixed(3)], ['Print size at 300 dpi', `${(W / 300 * 2.54).toFixed(1)} × ${(H / 300 * 2.54).toFixed(1)} cm (${(W / 300).toFixed(2)} × ${(H / 300).toFixed(2)} in)`],
              ['Last changed', f.lastModified ? new Date(f.lastModified).toLocaleString() : '']]),
          },
        };
      },
    },
    {
      id: 'histogram', group: 'Check & measure', name: 'Histogram', type: 'image',
      desc: 'See how dark, bright and colourful a picture is, with per-channel statistics.',
      keywords: 'histogram levels channels statistics brightness distribution',
      options: [{ key: 'which', label: 'Show', type: 'select', choices: [['all', 'Red, green, blue and brightness'], ['l', 'Brightness only'], ['rgb', 'Red, green, blue']], default: 'all' }],
      apply(c, o, info) {
        if (!info.preview) return c;
        const hst = F.histogram(c);
        const which = o.which === 'l' ? ['l'] : o.which === 'rgb' ? ['r', 'g', 'b'] : ['r', 'g', 'b', 'l'];
        const stats = k => { let n = 0, sum = 0; for (let i = 0; i < 256; i++) { n += hst[k][i]; sum += i * hst[k][i]; } let acc = 0, med = 0; for (let i = 0; i < 256; i++) { acc += hst[k][i]; if (acc >= n / 2) { med = i; break; } } let lo = 0; while (lo < 255 && !hst[k][lo]) lo++; let hi = 255; while (hi > 0 && !hst[k][hi]) hi--; return [(sum / Math.max(1, n)).toFixed(1), med, lo, hi]; };
        const tbl = [['Channel', 'Average', 'Median', 'Darkest', 'Brightest'], ...[['Red', 'r'], ['Green', 'g'], ['Blue', 'b'], ['Brightness', 'l']].map(([n, k]) => [n, ...stats(k)])];
        return { canvas: c, extra: { canvas: F.drawHistogram(hst, 768, 260, which), table: tbl, filename: 'histogram.png' } };
      },
    },

    // ================================================================ convert
    {
      id: 'image-to-base64', group: 'Convert', name: 'Picture to Base64', type: 'image', multi: false,
      desc: 'Data URI, raw Base64, an HTML <img> tag, CSS background or Markdown, ready to paste.',
      keywords: 'image to base64 data uri encode embed html css',
      options: [
        { key: 'fmt', label: 'Encode as', type: 'select', choices: [['original', 'Original file, untouched'], ['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP']], default: 'original' },
        { key: 'q', label: 'Quality', type: 'range', min: 10, max: 100, default: 85, unit: '%', show: o => o.fmt === 'jpg' || o.fmt === 'webp' },
        { key: 'out', label: 'Output', type: 'select', choices: [['uri', 'Data URI'], ['raw', 'Plain Base64'], ['img', 'HTML <img> tag'], ['css', 'CSS background'], ['md', 'Markdown']], default: 'uri' },
      ],
      async apply(c, o, info) {
        if (!info.preview) return c;
        const blob = o.fmt === 'original' ? info.item.file : await encodeCanvas(info.full, o.fmt, o.q / 100);
        let uri = await EIKit.readDataUrl(blob);
        if (o.fmt === 'original' && /^data:(application\/octet-stream)?;/.test(uri)) uri = uri.replace(/^data:[^;]*;/, `data:image/${extOf(info.name) || 'png'};`);
        const raw = uri.split(',')[1];
        const text = { uri, raw, img: `<img src="${uri}" alt="" width="${info.full.width}" height="${info.full.height}">`, css: `background-image: url("${uri}");`, md: `![image](${uri})` }[o.out];
        return { canvas: c, extra: { text, filename: `${stemOf(info.name)}_base64.txt`, note: `${raw.length.toLocaleString()} characters (${eiFormatSize(blob.size)} file)` } };
      },
    },
    {
      id: 'pixels-to-text', group: 'Convert', name: 'Picture to pixel values', type: 'image', multi: false,
      desc: 'Every pixel as hex codes, RGB numbers, CSV or JSON (small pictures work best).',
      keywords: 'image to rgb values hex codes pixel data csv json array bytes',
      options: [
        { key: 'max', label: 'Shrink to at most (px wide)', type: 'number', default: 32, min: 1, max: 512 },
        { key: 'fmt', label: 'Format', type: 'select', choices: [['hex', 'Hex grid (#rrggbb)'], ['rgb', 'rgb(r, g, b) grid'], ['csv', 'CSV: x,y,r,g,b,a'], ['json', 'JSON 2D array of hex'], ['c', 'C array of 0xRRGGBB']], default: 'hex' },
      ],
      apply(c, o, info) {
        if (!info.preview) return c;
        const src = info.full; const k = Math.min(1, o.max / src.width);
        const s = k < 1 ? F.resize(src, src.width * k, src.height * k, true) : src;
        const d = F.getData(s).data; const W = s.width, H = s.height; const rows = [];
        for (let y = 0; y < H; y++) { const r = []; for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; r.push([d[i], d[i + 1], d[i + 2], d[i + 3]]); } rows.push(r); }
        const hx = p => F.toHex(p[0], p[1], p[2]);
        let text;
        if (o.fmt === 'hex') text = rows.map(r => r.map(hx).join(' ')).join('\n');
        else if (o.fmt === 'rgb') text = rows.map(r => r.map(p => `rgb(${p[0]}, ${p[1]}, ${p[2]})`).join(' ')).join('\n');
        else if (o.fmt === 'csv') text = 'x,y,r,g,b,a\n' + rows.flatMap((r, y) => r.map((p, x) => `${x},${y},${p.join(',')}`)).join('\n');
        else if (o.fmt === 'json') text = JSON.stringify(rows.map(r => r.map(hx)));
        else text = `const uint32_t image[${H}][${W}] = {\n` + rows.map(r => '  { ' + r.map(p => '0x' + hx(p).slice(1).toUpperCase()).join(', ') + ' }').join(',\n') + '\n};';
        return { canvas: c, extra: { text, filename: `${stemOf(info.name)}_pixels.txt`, note: `${W} × ${H} pixels` } };
      },
    },
  ]);

  // ---- text-in, picture-out converters
  add('image', [
    {
      id: 'base64-to-image', group: 'Convert', name: 'Base64 to picture', type: 'text',
      desc: 'Paste a data URI or Base64 text and get the picture back.',
      keywords: 'base64 to image decode data uri png jpg',
      input: { placeholder: 'data:image/png;base64,iVBOR... or just the Base64 text' },
      sample: 'iVBORw0KGgoAAAANSUhEUgAAAAUAAAAFCAYAAACNbyblAAAAHElEQVQI12P4//8/w38GIAXDIBKE0DHxgljNBAAO9TXL0Y4OHwAAAABJRU5ErkJggg==',
      async run(text) {
        let t = text.trim(); if (!t) return '';
        if (!t.startsWith('data:')) {
          t = t.replace(/\s+/g, '');
          const head = atob(t.slice(0, 16));
          const mime = head.startsWith('\x89PNG') ? 'image/png' : head.startsWith('\xff\xd8') ? 'image/jpeg' : head.startsWith('GIF') ? 'image/gif' : head.startsWith('RIFF') ? 'image/webp' : head.startsWith('BM') ? 'image/bmp' : head.includes('<svg') || head.startsWith('<?xml') ? 'image/svg+xml' : 'image/png';
          t = `data:${mime};base64,${t}`;
        }
        const im = await loadImgUrl(t).catch(() => { throw new Error('That text is not a picture EveryInk can read.'); });
        return { canvas: imgToCanvas(im), filename: 'decoded.png' };
      },
    },
    {
      id: 'text-to-pixels', group: 'Convert', name: 'Pixel values to picture', type: 'text',
      desc: 'Turn rows of hex colours or rgb() values back into a picture.',
      keywords: 'rgb values to image hex codes to image pixel data create',
      sample: '#000000 #ffffff #000000\n#ffffff #ff0000 #ffffff\n#000000 #ffffff #000000',
      options: [{ key: 'scale', label: 'Pixel size', type: 'number', default: 20, min: 1, max: 200 }],
      run(text, o) {
        const rows = text.trim().split(/\n+/).map(line => {
          const out = []; const re = /#([0-9a-f]{6}|[0-9a-f]{3})\b|rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)|0x([0-9a-f]{6})/gi; let m;
          while ((m = re.exec(line))) out.push(m[1] ? F.hexToRgb(m[1]).slice(0, 3) : m[5] ? F.hexToRgb(m[5]).slice(0, 3) : [+m[2], +m[3], +m[4]]);
          return out;
        }).filter(r => r.length);
        if (!rows.length) return { error: 'No colours found. Use #rrggbb, rgb(r, g, b) or 0xRRGGBB.' };
        const W = Math.max(...rows.map(r => r.length)), H = rows.length; const s = Math.max(1, o.scale | 0);
        const c = newCanvas(W * s, H * s); const x = c.getContext('2d');
        rows.forEach((r, y) => r.forEach((p, xx) => { x.fillStyle = `rgb(${p})`; x.fillRect(xx * s, y * s, s, s); }));
        return { canvas: c, filename: 'pixels.png' };
      },
    },
    {
      id: 'svg-to-image', group: 'Convert', name: 'SVG viewer & to PNG', type: 'text',
      desc: 'Paste SVG code (or open a .svg) to see it and save it as a picture at any size.',
      keywords: 'svg viewer converter render png jpg vector rasterize',
      accept: '.svg,image/svg+xml',
      sample: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="none" stroke="black" stroke-width="8"/><path d="M30 52 l14 14 l26 -30" fill="none" stroke="black" stroke-width="8"/></svg>',
      options: [{ key: 'width', label: 'Width (px)', type: 'number', default: 512, min: 1, max: 8000 }, { key: 'bg', label: 'Background', type: 'select', choices: [['transparent', 'Transparent'], ['#ffffff', 'White'], ['#000000', 'Black']], default: 'transparent' }],
      async run(text, o) {
        if (!text.trim()) return '';
        let svg = text.trim(); if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
        const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
        try {
          const im = await loadImgUrl(url).catch(() => { throw new Error('The SVG could not be drawn. Check that it is complete.'); });
          const ratio = (im.naturalHeight || 100) / (im.naturalWidth || 100);
          const c = newCanvas(o.width, o.width * ratio); const x = c.getContext('2d');
          if (o.bg !== 'transparent') { x.fillStyle = o.bg; x.fillRect(0, 0, c.width, c.height); }
          x.drawImage(im, 0, 0, c.width, c.height);
          return { canvas: c, filename: 'drawing.png' };
        } finally { URL.revokeObjectURL(url); }
      },
    },
    {
      id: 'svg-optimize', group: 'Convert', name: 'Compress SVG', type: 'text',
      desc: 'Remove editor junk, comments and extra spaces, and round long numbers to shrink SVG files.',
      keywords: 'compress svg optimize minify svgo size',
      accept: '.svg,image/svg+xml',
      sample: '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generator: Some Editor -->\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org" width="100.000000" height="100.000000">\n  <metadata>junk</metadata>\n  <g>\n    <rect x="10.123456" y="10.987654" width="80.000001" height="80" fill="#000000" />\n  </g>\n</svg>',
      options: [{ key: 'digits', label: 'Decimal places', type: 'number', default: 2, min: 0, max: 6 }, { key: 'pretty', label: 'Keep line breaks', type: 'check', default: false }],
      run(text, o) {
        if (!text.trim()) return '';
        let s = text;
        s = s.replace(/<\?xml[^>]*\?>/g, '').replace(/<!DOCTYPE[^>]*>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
        s = s.replace(/<metadata[\s\S]*?<\/metadata>/gi, '').replace(/<title>[\s\S]*?<\/title>/gi, '').replace(/<desc>[\s\S]*?<\/desc>/gi, '');
        s = s.replace(/<(sodipodi|inkscape):[^>]*\/>/g, '').replace(/<(sodipodi|inkscape):[\s\S]*?<\/(sodipodi|inkscape):[^>]*>/g, '');
        s = s.replace(/\s(xmlns:(sodipodi|inkscape|sketch|dc|cc|rdf)|(sodipodi|inkscape|sketch):[\w-]+|data-name|xml:space)="[^"]*"/g, '');
        s = s.replace(/-?\d*\.\d+(e-?\d+)?/gi, n => { const v = parseFloat(n); return String(+v.toFixed(o.digits)); });
        s = s.replace(/#([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3\b/gi, '#$1$2$3');
        s = s.replace(/<g>\s*<\/g>/g, '').replace(/<g\s*>([\s\S]*?)<\/g>/g, (m, inner) => (/<g[\s>]/.test(inner) ? m : inner));
        s = o.pretty ? s.replace(/\n\s*\n/g, '\n').trim() : s.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
        const before = new Blob([text]).size, after = new Blob([s]).size;
        return { text: s, ext: 'svg', mime: 'image/svg+xml', filename: 'optimized.svg', note: `${eiFormatSize(before)} → ${eiFormatSize(after)} (${Math.round((1 - after / before) * 100)}% smaller)` };
      },
    },
  ]);

  // ---- helpers used above
  function fillTo(c, W, H, fill, color, ox, oy) {
    const out = newCanvas(W, H); const x = out.getContext('2d');
    const px = ox != null ? ox : Math.round((W - c.width) / 2), py = oy != null ? oy : Math.round((H - c.height) / 2);
    if (fill === 'color') { x.fillStyle = color; x.fillRect(0, 0, W, H); }
    else if (fill === 'blur') {
      const k = Math.max(W / c.width, H / c.height); const big = F.resize(c, c.width * k, c.height * k, true);
      x.drawImage(F.blur(big, Math.max(W, H) / 40), (W - big.width) / 2, (H - big.height) / 2);
      x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(0, 0, W, H);
    } else if (fill === 'edge') {
      x.drawImage(c, 0, 0, 1, c.height, 0, py, px, c.height); x.drawImage(c, c.width - 1, 0, 1, c.height, px + c.width, py, W - px - c.width, c.height);
      x.drawImage(c, 0, 0, c.width, 1, px, 0, c.width, py); x.drawImage(c, 0, c.height - 1, c.width, 1, px, py + c.height, c.width, H - py - c.height);
      x.drawImage(out, px, py, 1, 1, 0, 0, px, py);
    }
    x.drawImage(c, px, py);
    return out;
  }
  function colName(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function drawTextBlock(out, o) {
    const x = out.getContext('2d'); const base = Math.min(out.width, out.height);
    const fs = Math.max(6, out.height * o.size / 100);
    const text = o.upper ? String(o.text || '').toUpperCase() : String(o.text || '');
    const lines = text.split('\n');
    x.save();
    x.font = `${o.italic ? 'italic ' : ''}${o.bold ? '700 ' : ''}${fs}px ${o.font}`;
    x.textAlign = o.align || 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    const lh = fs * 1.15; const widths = lines.map(l => x.measureText(l).width); const bw = Math.max(...widths), bh = lh * lines.length;
    x.translate(out.width * o.x / 100, out.height * o.y / 100); x.rotate((o.rot || 0) * Math.PI / 180);
    const left = o.align === 'left' ? 0 : o.align === 'right' ? -bw : -bw / 2;
    if (o.box) { x.globalAlpha = (o.boxOpacity ?? 60) / 100; x.fillStyle = o.boxColor; const p = fs * 0.35; x.fillRect(left - p, -bh / 2 - p * 0.6, bw + 2 * p, bh + p * 1.2); x.globalAlpha = 1; }
    if (o.shadow) { x.shadowColor = 'rgba(0,0,0,0.6)'; x.shadowBlur = fs * 0.25; x.shadowOffsetY = fs * 0.06; }
    lines.forEach((l, i) => {
      const y = -bh / 2 + lh * (i + 0.5);
      if (o.stroke > 0) { x.lineWidth = fs * o.stroke / 100 * 2; x.strokeStyle = o.strokeColor; x.strokeText(l, 0, y); x.shadowColor = 'transparent'; }
      x.fillStyle = o.color; x.fillText(l, 0, y);
    });
    x.restore();
    return base;
  }
  function censorRegion(c, o) {
    const out = cloneCanvas(c); const x = out.getContext('2d');
    const rx = Math.max(0, o.x), ry = Math.max(0, o.y), rw = Math.min(out.width - rx, o.w), rh = Math.min(out.height - ry, o.h);
    if (rw < 1 || rh < 1) return out;
    let patch;
    if (o.how === 'pixelate') patch = F.pixelate(F.crop(c, rx, ry, rw, rh), Math.max(2, o.strength));
    else if (o.how === 'blur') patch = F.blur(F.crop(c, rx, ry, rw, rh), Math.max(1, o.strength / 2));
    else { patch = newCanvas(rw, rh); const p = patch.getContext('2d'); p.fillStyle = o.how === 'black' ? '#000' : o.how === 'white' ? '#fff' : o.color; p.fillRect(0, 0, rw, rh); }
    x.save();
    if (o.shape === 'ellipse') { x.beginPath(); x.ellipse(rx + rw / 2, ry + rh / 2, rw / 2, rh / 2, 0, 0, Math.PI * 2); x.clip(); }
    x.drawImage(patch, rx, ry); x.restore();
    return out;
  }
  EIKit.imageHelpers = { fillTo, drawTextBlock, censorRegion, shapePath, FONTS, POS9, place, niceRatio, gcd, ASPECTS, ratioOf, centeredRect, shadeOutside };
})();
