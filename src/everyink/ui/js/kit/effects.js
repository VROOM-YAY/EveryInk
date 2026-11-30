/* EveryInk tool kit: Picture effects (adjustments, filters, blur & detail, distort, colours, transparency). */
'use strict';

(() => {
  const { add, newCanvas, cloneCanvas } = EIKit;
  const F = EIFx;
  const { clamp } = F;

  // Small factory: an effect is an image tool whose apply works on a copy
  const fx = (id, group, name, desc, options, apply, extra = {}) => ({ id, group, name, desc, type: 'image', options, apply, suffix: `_${id.replace(/-/g, '_')}`, ...extra });

  const PALETTES = {
    bw: [[0, 0, 0], [255, 255, 255]],
    gray4: [[0, 0, 0], [85, 85, 85], [170, 170, 170], [255, 255, 255]],
    gameboy: [[15, 56, 15], [48, 98, 48], [139, 172, 15], [155, 188, 15]],
    cga: [[0, 0, 0], [85, 255, 255], [255, 85, 255], [255, 255, 255]],
    pico8: ['000000', '1D2B53', '7E2553', '008751', 'AB5236', '5F574F', 'C2C3C7', 'FFF1E8', 'FF004D', 'FFA300', 'FFEC27', '00E436', '29ADFF', '83769C', 'FF77A8', 'FFCCAA'].map(h => F.hexToRgb(h).slice(0, 3)),
    console16: ['000000', '800000', '008000', '808000', '000080', '800080', '008080', 'C0C0C0', '808080', 'FF0000', '00FF00', 'FFFF00', '0000FF', 'FF00FF', '00FFFF', 'FFFFFF'].map(h => F.hexToRgb(h).slice(0, 3)),
    c64: ['000000', 'FFFFFF', '880000', 'AAFFEE', 'CC44CC', '00CC55', '0000AA', 'EEEE77', 'DD8855', '664400', 'FF7777', '333333', '777777', 'AAFF66', '0088FF', 'BBBBBB'].map(h => F.hexToRgb(h).slice(0, 3)),
    nes: ['7C7C7C', '0000FC', '0000BC', '4428BC', '940084', 'A80020', 'A81000', '881400', '503000', '007800', '006800', '005800', '004058', '000000', 'BCBCBC', '0078F8', '0058F8', '6844FC', 'D800CC', 'E40058', 'F83800', 'E45C10', 'AC7C00', '00B800', '00A800', '00A844', '008888', 'F8F8F8', '3CBCFC', '6888FC', '9878F8', 'F878F8', 'F85898', 'F87858', 'FCA044', 'F8B800', 'B8F818', '58D854', '58F898', '00E8D8', '787878', 'FCFCFC', 'A4E4FC', 'B8B8F8', 'D8B8F8', 'F8B8F8', 'F8A4C0', 'F0D0B0', 'FCE0A8', 'F8D878', 'D8F878', 'B8F8B8', 'B8F8D8', '00FCFC', 'F8D8F8'].map(h => F.hexToRgb(h).slice(0, 3)),
    websafe: (() => { const p = []; for (const r of [0, 51, 102, 153, 204, 255]) for (const g of [0, 51, 102, 153, 204, 255]) for (const b of [0, 51, 102, 153, 204, 255]) p.push([r, g, b]); return p; })(),
  };

  function presetFilter(c, name) {
    const steps = {
      vintage: 'sepia(0.45) contrast(1.1) saturate(0.85) brightness(1.05)',
      lomo: 'contrast(1.35) saturate(1.35)',
      clarity: 'contrast(1.25) saturate(1.1)',
      sincity: 'grayscale(1) contrast(1.8) brightness(0.9)',
      sunrise: 'sepia(0.3) saturate(1.4) hue-rotate(-12deg) brightness(1.08)',
      crossprocess: 'contrast(1.2) saturate(1.5) hue-rotate(-18deg)',
      orangepeel: 'sepia(0.25) saturate(1.6) hue-rotate(-20deg) contrast(1.1)',
      love: 'sepia(0.2) saturate(1.3) hue-rotate(-30deg) brightness(1.1)',
      grungy: 'grayscale(0.5) contrast(1.4) brightness(0.85)',
      hazy: 'contrast(0.8) brightness(1.15) saturate(0.85)',
      nostalgia: 'sepia(0.6) contrast(0.9) brightness(1.08)',
      hemingway: 'grayscale(0.7) contrast(1.15) sepia(0.15)',
      concentrate: 'contrast(1.5) saturate(0.6)',
      cool: 'hue-rotate(15deg) saturate(1.1) brightness(1.03)',
      warm: 'sepia(0.25) saturate(1.25) brightness(1.04)',
      fade: 'contrast(0.75) brightness(1.12) saturate(0.8)',
      noir: 'grayscale(1) contrast(1.3)',
      vivid: 'saturate(1.8) contrast(1.1)',
    }[name] || 'none';
    let out = F.filter(c, steps);
    if (['vintage', 'lomo', 'nostalgia', 'grungy', 'sincity', 'hemingway'].includes(name)) out = vignette(out, name === 'lomo' ? 0.75 : 0.5, 0.55, '#000000');
    if (['vintage', 'grungy', 'nostalgia'].includes(name)) F.noise(out, 14, true);
    if (name === 'hazy' || name === 'fade') { const x = out.getContext('2d'); x.fillStyle = 'rgba(255,240,220,0.12)'; x.fillRect(0, 0, out.width, out.height); }
    return out;
  }
  function vignette(c, strength, size, color) {
    const out = cloneCanvas(c); const x = out.getContext('2d');
    const r = Math.hypot(out.width, out.height) / 2;
    const g = x.createRadialGradient(out.width / 2, out.height / 2, r * (1 - strength) * size * 1.6, out.width / 2, out.height / 2, r);
    const [cr, cg, cb] = F.hexToRgb(color);
    g.addColorStop(0, `rgba(${cr},${cg},${cb},0)`); g.addColorStop(1, `rgba(${cr},${cg},${cb},${Math.min(1, strength * 1.2)})`);
    x.globalCompositeOperation = 'source-atop'; x.fillStyle = g; x.fillRect(0, 0, out.width, out.height);
    return out;
  }
  function colorDistance(a, b) { return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2); }
  function pickPointOpts(defColor = '#00ff00') {
    return [{ key: 'color', label: 'Colour (click the picture to pick)', type: 'color', default: defColor }];
  }
  function pickFromPicture(p, form, it) {
    const x = Math.min(it.src.width - 1, Math.floor(p.x)), y = Math.min(it.src.height - 1, Math.floor(p.y));
    const d = it.src.getContext('2d').getImageData(x, y, 1, 1).data;
    form.set('color', F.toHex(d[0], d[1], d[2]));
  }

  add('effects', [
    // =============================================================== light & colour
    fx('brightness-contrast', 'Light & colour', 'Brightness & contrast', 'Lighten, darken, brighten dim photos or add punch.', [
      { key: 'b', label: 'Brightness', type: 'range', min: -100, max: 100, default: 15 },
      { key: 'c', label: 'Contrast', type: 'range', min: -100, max: 100, default: 10 },
    ], (c, o) => F.filter(c, `brightness(${1 + o.b / 100}) contrast(${1 + o.c / 100})`), { keywords: 'brighten lighten darken image brightener darken image dark light contrast' }),
    fx('exposure', 'Light & colour', 'Exposure & gamma', 'Fix under- or over-exposed photos in photographic stops, with gamma and shadow lift.', [
      { key: 'ev', label: 'Exposure', type: 'range', min: -3, max: 3, step: 0.05, default: 0.5, unit: ' EV' },
      { key: 'gamma', label: 'Gamma', type: 'range', min: 0.2, max: 3, step: 0.05, default: 1 },
      { key: 'shadows', label: 'Lift shadows', type: 'range', min: 0, max: 100, default: 0 },
      { key: 'highlights', label: 'Recover highlights', type: 'range', min: 0, max: 100, default: 0 },
    ], (c, o) => F.lut(c, v => {
      let x = v / 255 * Math.pow(2, o.ev); x = Math.pow(Math.min(1, x), 1 / o.gamma);
      x += (o.shadows / 100) * 0.5 * Math.pow(1 - x, 3) ; x -= (o.highlights / 100) * 0.5 * Math.pow(x, 3);
      return clamp(x * 255);
    }), { keywords: 'exposure gamma shadows highlights underexposed' }),
    fx('saturation', 'Light & colour', 'Saturation & vibrance', 'More or less colour. Vibrance boosts dull colours and protects skin tones.', [
      { key: 'sat', label: 'Saturation', type: 'range', min: -100, max: 200, default: 30 },
      { key: 'vib', label: 'Vibrance', type: 'range', min: -100, max: 100, default: 0 },
    ], (c, o) => {
      let out = F.filter(c, `saturate(${1 + o.sat / 100})`);
      if (o.vib) F.eachPixel(out, (d, i) => {
        const mx = Math.max(d[i], d[i + 1], d[i + 2]); const avg = (d[i] + d[i + 1] + d[i + 2]) / 3;
        const amt = ((Math.abs(mx - avg) * 2 / 255) * -o.vib / 100 * 3 + o.vib / 100) * 1;
        if (d[i] !== mx) d[i] += (mx - d[i]) * amt; if (d[i + 1] !== mx) d[i + 1] += (mx - d[i + 1]) * amt; if (d[i + 2] !== mx) d[i + 2] += (mx - d[i + 2]) * amt;
      });
      return out;
    }, { keywords: 'saturation vibrance colorful dull vivid' }),
    fx('hue', 'Light & colour', 'Change hue / recolour', 'Shift every colour around the colour wheel, or only one colour range.', [
      { key: 'deg', label: 'Hue shift', type: 'range', min: -180, max: 180, default: 90, unit: '°' },
      { key: 'only', label: 'Only shift', type: 'select', choices: [['all', 'All colours'], ['red', 'Reds'], ['yellow', 'Yellows'], ['green', 'Greens'], ['cyan', 'Cyans'], ['blue', 'Blues'], ['magenta', 'Magentas']], default: 'all' },
    ], (c, o) => {
      if (o.only === 'all') return F.filter(c, `hue-rotate(${o.deg}deg)`);
      const centre = { red: 0, yellow: 60, green: 120, cyan: 180, blue: 240, magenta: 300 }[o.only];
      return F.eachPixel(c, (d, i) => {
        const [hh, s, l] = F.rgbToHsl(d[i], d[i + 1], d[i + 2]); let dist = Math.abs(((hh - centre + 540) % 360) - 180);
        const w = Math.max(0, 1 - dist / 40); if (!w || s < 0.08) return;
        const [r, g, b] = F.hslToRgb(hh + o.deg * w, s, l); d[i] = r; d[i + 1] = g; d[i + 2] = b;
      });
    }, { keywords: 'hue changer shift recolor colour wheel' }),
    fx('hsl', 'Light & colour', 'Adjust HSL', 'Hue, saturation and lightness sliders in one place.', [
      { key: 'hh', label: 'Hue', type: 'range', min: -180, max: 180, default: 0, unit: '°' },
      { key: 's', label: 'Saturation', type: 'range', min: -100, max: 100, default: 0 },
      { key: 'l', label: 'Lightness', type: 'range', min: -100, max: 100, default: 0 },
    ], (c, o) => F.eachPixel(c, (d, i) => {
      let [hh, s, l] = F.rgbToHsl(d[i], d[i + 1], d[i + 2]);
      hh += o.hh; s = Math.min(1, Math.max(0, s * (1 + o.s / 100))); l = o.l >= 0 ? l + (1 - l) * o.l / 100 : l * (1 + o.l / 100);
      const [r, g, b] = F.hslToRgb(hh, s, l); d[i] = r; d[i + 1] = g; d[i + 2] = b;
    }), { keywords: 'hsl lightness adjust' }),
    fx('temperature', 'Light & colour', 'Warmth & tint', 'Make a photo warmer or cooler and fix green or magenta casts.', [
      { key: 't', label: 'Warm ↔ cool', type: 'range', min: -100, max: 100, default: 25 },
      { key: 'tint', label: 'Green ↔ magenta', type: 'range', min: -100, max: 100, default: 0 },
    ], (c, o) => F.lut(c, v => clamp(v + o.t * 0.45), v => clamp(v - o.tint * 0.35), v => clamp(v - o.t * 0.45)), { keywords: 'white balance temperature warm cool tint color cast' }),
    fx('levels', 'Light & colour', 'Levels & auto contrast', 'Set the black and white points, or stretch the contrast automatically.', [
      { key: 'auto', label: 'Automatic', type: 'check', default: true },
      { key: 'black', label: 'Black point', type: 'range', min: 0, max: 254, default: 0, show: o => !o.auto },
      { key: 'white', label: 'White point', type: 'range', min: 1, max: 255, default: 255, show: o => !o.auto },
      { key: 'mid', label: 'Midtones', type: 'range', min: 0.2, max: 3, step: 0.05, default: 1 },
      { key: 'per', label: 'Per colour channel (removes casts)', type: 'check', default: false, show: o => o.auto },
    ], (c, o) => {
      const mk = (lo, hi) => v => clamp(Math.pow(Math.min(1, Math.max(0, (v - lo) / Math.max(1, hi - lo))), 1 / o.mid) * 255);
      if (!o.auto) return F.lut(c, mk(o.black, o.white));
      const hst = F.histogram(c); const n = c.width * c.height;
      const bounds = arr => { let a = 0, lo = 0, hi = 255; for (let i = 0; i < 256; i++) { a += arr[i]; if (a > n * 0.005) { lo = i; break; } } a = 0; for (let i = 255; i >= 0; i--) { a += arr[i]; if (a > n * 0.005) { hi = i; break; } } return [lo, hi]; };
      if (o.per) { const [r0, r1] = bounds(hst.r), [g0, g1] = bounds(hst.g), [b0, b1] = bounds(hst.b); return F.lut(c, mk(r0, r1), mk(g0, g1), mk(b0, b1)); }
      const [l0, l1] = bounds(hst.l); return F.lut(c, mk(l0, l1));
    }, { keywords: 'levels auto contrast stretch normalize black point white point' }),
    fx('equalize', 'Light & colour', 'Equalize', 'Spread the brightness evenly to bring out detail in flat pictures.', [
      { key: 'per', label: 'Each colour channel separately', type: 'check', default: false },
      { key: 'mix', label: 'Strength', type: 'range', min: 0, max: 100, default: 100, unit: '%' },
    ], (c, o) => { const orig = cloneCanvas(c); const eq = F.equalize(c, o.per); if (o.mix >= 100) return eq; const x = orig.getContext('2d'); x.globalAlpha = o.mix / 100; x.drawImage(eq, 0, 0); return orig; }, { keywords: 'equalize histogram equalization area' }),
    fx('channels', 'Light & colour', 'Adjust colour channels', 'Turn the red, green and blue channels up or down, or swap them around.', [
      { key: 'r', label: 'Red', type: 'range', min: -100, max: 100, default: 0 },
      { key: 'g', label: 'Green', type: 'range', min: -100, max: 100, default: 0 },
      { key: 'b', label: 'Blue', type: 'range', min: -100, max: 100, default: 0 },
      { key: 'order', label: 'Channel order', type: 'select', choices: [['rgb', 'RGB (as is)'], ['bgr', 'BGR (swap red and blue)'], ['grb', 'GRB'], ['rbg', 'RBG'], ['gbr', 'GBR'], ['brg', 'BRG']], default: 'rgb' },
      { key: 'only', label: 'Show only', type: 'select', choices: [['', 'All channels'], ['r', 'Red channel'], ['g', 'Green channel'], ['b', 'Blue channel']], default: '' },
    ], (c, o) => F.eachPixel(c, (d, i) => {
      let r = clamp(d[i] * (1 + o.r / 100)), g = clamp(d[i + 1] * (1 + o.g / 100)), b = clamp(d[i + 2] * (1 + o.b / 100));
      const m = { r, g, b }; [r, g, b] = o.order.split('').map(k => m[k]);
      if (o.only) { r = o.only === 'r' ? r : 0; g = o.only === 'g' ? g : 0; b = o.only === 'b' ? b : 0; }
      d[i] = r; d[i + 1] = g; d[i + 2] = b;
    }), { keywords: 'rgb channels adjust reorder bgr swap red green blue separate' }),
    fx('channel-split', 'Light & colour', 'Split into colour channels', 'Show each channel of RGB, HSL, HSV, CMYK, Lab or YCbCr as its own grey picture.', [
      { key: 'model', label: 'Colour model', type: 'select', choices: [['rgb', 'RGB'], ['hsl', 'HSL'], ['hsv', 'HSV'], ['cmyk', 'CMYK'], ['lab', 'Lab'], ['ycbcr', 'YCbCr'], ['yiq', 'YIQ']], default: 'rgb' },
      { key: 'labels', label: 'Label the channels', type: 'check', default: true },
    ], (c, o) => {
      const W = c.width, H = c.height; const d = F.getData(c).data;
      const conv = {
        rgb: (r, g, b) => [r, g, b],
        hsl: (r, g, b) => { const [hh, s, l] = F.rgbToHsl(r, g, b); return [hh / 360 * 255, s * 255, l * 255]; },
        hsv: (r, g, b) => { const [hh, s, v] = F.rgbToHsv(r, g, b); return [hh / 360 * 255, s * 255, v * 255]; },
        cmyk: (r, g, b) => { const k = 1 - Math.max(r, g, b) / 255; const f = v => k >= 1 ? 0 : (1 - v / 255 - k) / (1 - k) * 255; return [f(r), f(g), f(b), k * 255]; },
        lab: (r, g, b) => { const [L, A, B] = rgbToLab(r, g, b); return [L * 2.55, A + 128, B + 128]; },
        ycbcr: (r, g, b) => [0.299 * r + 0.587 * g + 0.114 * b, 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, 128 + 0.5 * r - 0.418688 * g - 0.081312 * b],
        yiq: (r, g, b) => [0.299 * r + 0.587 * g + 0.114 * b, (0.596 * r - 0.274 * g - 0.322 * b) / 1.19 + 128, (0.211 * r - 0.523 * g + 0.312 * b) / 1.05 + 128],
      }[o.model];
      const names = { rgb: ['Red', 'Green', 'Blue'], hsl: ['Hue', 'Saturation', 'Lightness'], hsv: ['Hue', 'Saturation', 'Value'], cmyk: ['Cyan', 'Magenta', 'Yellow', 'Black'], lab: ['L (lightness)', 'a (green–red)', 'b (blue–yellow)'], ycbcr: ['Y (luma)', 'Cb', 'Cr'], yiq: ['Y', 'I', 'Q'] }[o.model];
      const outs = names.map(() => { const cv = newCanvas(W, H); return { cv, id: cv.getContext('2d').createImageData(W, H) }; });
      for (let i = 0; i < d.length; i += 4) { const v = conv(d[i], d[i + 1], d[i + 2]); outs.forEach((t, k) => { const g = clamp(v[k]); t.id.data[i] = t.id.data[i + 1] = t.id.data[i + 2] = g; t.id.data[i + 3] = 255; }); }
      const gap = Math.round(W * 0.02); const all = newCanvas(W * names.length + gap * (names.length - 1), H); const x = all.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, all.width, H);
      outs.forEach((t, k) => { t.cv.getContext('2d').putImageData(t.id, 0, 0); x.drawImage(t.cv, k * (W + gap), 0); if (o.labels) { const fs = Math.max(10, W / 14); x.font = `700 ${fs}px Segoe UI, sans-serif`; x.fillStyle = '#000'; x.fillRect(k * (W + gap), 0, x.measureText(names[k]).width + fs, fs * 1.5); x.fillStyle = '#fff'; x.fillText(names[k], k * (W + gap) + fs / 2, fs * 1.1); } });
      return all;
    }, { keywords: 'show rgb hsl hsv hsi cmyk lab yiq ycbcr hcl image colors channels separate', keepsSize: false }),

    // =============================================================== black & white and tones
    fx('grayscale', 'Black & white', 'Black and white (greyscale)', 'Classic greyscale with a choice of how colours turn into greys.', [
      { key: 'method', label: 'Method', type: 'select', choices: [['luma', 'Natural (luminance)'], ['avg', 'Average'], ['light', 'Lightness'], ['r', 'Red filter (dramatic skies)'], ['g', 'Green filter'], ['b', 'Blue filter']], default: 'luma' },
      { key: 'contrast', label: 'Contrast', type: 'range', min: -50, max: 100, default: 0 },
    ], (c, o) => { const out = F.eachPixel(c, (d, i) => { const r = d[i], g = d[i + 1], b = d[i + 2]; const v = o.method === 'avg' ? (r + g + b) / 3 : o.method === 'light' ? (Math.max(r, g, b) + Math.min(r, g, b)) / 2 : o.method === 'r' ? r : o.method === 'g' ? g : o.method === 'b' ? b : F.luma(r, g, b); d[i] = d[i + 1] = d[i + 2] = v; }); return o.contrast ? F.filter(out, `contrast(${1 + o.contrast / 100})`) : out; }, { keywords: 'grayscale greyscale black and white monochrome desaturate converter' }),
    fx('threshold', 'Black & white', 'Threshold (pure black and white)', 'Every pixel becomes black or white, optionally with dithering.', [
      { key: 't', label: 'Threshold', type: 'range', min: 0, max: 255, default: 128 },
      { key: 'dither', label: 'Dithering', type: 'select', choices: [['none', 'None'], ['floyd', 'Floyd–Steinberg'], ['atkinson', 'Atkinson (classic Mac)'], ['bayer', 'Ordered (Bayer)']], default: 'none' },
      { key: 'dark', label: 'Dark colour', type: 'color', default: '#000000' },
      { key: 'light', label: 'Light colour', type: 'color', default: '#ffffff' },
    ], (c, o) => {
      const dk = F.hexToRgb(o.dark).slice(0, 3), lt = F.hexToRgb(o.light).slice(0, 3);
      if (o.dither === 'none') return F.eachPixel(c, (d, i) => { const p = F.luma(d[i], d[i + 1], d[i + 2]) >= o.t ? lt : dk; d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; });
      F.lut(c, v => clamp(v + (128 - o.t)));
      F.eachPixel(c, (d, i) => { d[i] = d[i + 1] = d[i + 2] = F.luma(d[i], d[i + 1], d[i + 2]); });
      F.quantize(c, [[0, 0, 0], [255, 255, 255]], o.dither);
      return F.eachPixel(c, (d, i) => { const p = d[i] > 127 ? lt : dk; d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; });
    }, { keywords: 'threshold black and white two color binary art 1-bit create two-color image' }),
    fx('sepia', 'Black & white', 'Sepia', 'Warm brown old-photo tone.', [
      { key: 'amount', label: 'Amount', type: 'range', min: 0, max: 100, default: 90, unit: '%' },
    ], (c, o) => F.filter(c, `sepia(${o.amount / 100})`), { keywords: 'sepia old photo brown vintage filter' }),
    fx('duotone', 'Black & white', 'Duotone', 'Two-colour poster look, like Spotify covers.', [
      { key: 'dark', label: 'Shadows colour', type: 'color', default: '#1e1b4b' },
      { key: 'light', label: 'Highlights colour', type: 'color', default: '#f472b6' },
      { key: 'contrast', label: 'Contrast', type: 'range', min: -50, max: 100, default: 20 },
    ], (c, o) => {
      const a = F.hexToRgb(o.dark), b = F.hexToRgb(o.light); const k = 1 + o.contrast / 100;
      return F.eachPixel(c, (d, i) => { let t = F.luma(d[i], d[i + 1], d[i + 2]) / 255; t = Math.min(1, Math.max(0, (t - 0.5) * k + 0.5)); d[i] = a[0] + (b[0] - a[0]) * t; d[i + 1] = a[1] + (b[1] - a[1]) * t; d[i + 2] = a[2] + (b[2] - a[2]) * t; });
    }, { keywords: 'duotone spotify two tone gradient map' }),
    fx('colorize', 'Black & white', 'Colorize / tint', 'Wash the whole picture with one colour.', [
      { key: 'color', label: 'Colour', type: 'color', default: '#2b6cb0' },
      { key: 'amount', label: 'Strength', type: 'range', min: 0, max: 100, default: 60, unit: '%' },
      { key: 'mode', label: 'Mode', type: 'select', choices: [['color', 'Keep brightness (colourize)'], ['multiply', 'Multiply'], ['overlay', 'Overlay'], ['screen', 'Screen'], ['source-over', 'Simple tint']], default: 'color' },
    ], (c, o) => { const out = cloneCanvas(c); const x = out.getContext('2d'); x.globalAlpha = o.amount / 100; x.globalCompositeOperation = o.mode; x.fillStyle = o.color; x.fillRect(0, 0, out.width, out.height); x.globalCompositeOperation = 'destination-in'; x.globalAlpha = 1; x.drawImage(c, 0, 0); return out; }, { keywords: 'colorize tint color wash change base color' }),
    fx('invert', 'Black & white', 'Invert colours', 'Negative: dark becomes light and every colour flips.', [
      { key: 'amount', label: 'Amount', type: 'range', min: 0, max: 100, default: 100, unit: '%' },
      { key: 'keepLight', label: 'Keep brightness (invert colours only)', type: 'check', default: false },
    ], (c, o) => {
      if (!o.keepLight) return F.filter(c, `invert(${o.amount / 100})`);
      return F.filter(F.filter(c, 'invert(1)'), 'hue-rotate(180deg)');
    }, { keywords: 'invert negative colors reverse black and white color inverter' }),
    fx('posterize', 'Black & white', 'Posterize', 'Fewer shades per channel for a flat, poster or low bit-depth look.', [
      { key: 'levels', label: 'Shades per channel', type: 'range', min: 2, max: 32, default: 4 },
    ], (c, o) => { const n = o.levels - 1; return F.lut(c, v => Math.round(Math.round(v / 255 * n) / n * 255)); }, { keywords: 'posterize bit depth flat poster levels' }),
    fx('solarize', 'Black & white', 'Solarize', 'Invert only the brightest tones, like an over-exposed darkroom print.', [
      { key: 't', label: 'From brightness', type: 'range', min: 0, max: 255, default: 128 },
    ], (c, o) => F.lut(c, v => (v > o.t ? 255 - v : v)), { keywords: 'solarize darkroom' }),

    // =============================================================== looks
    fx('photo-filters', 'Looks', 'Photo filters', 'One-click looks: vintage, lomo, clarity, sin city, warm, cool, fade and more.', [
      { key: 'name', label: 'Filter', type: 'select', choices: [['vintage', 'Vintage'], ['lomo', 'Lomo'], ['clarity', 'Clarity'], ['sincity', 'Sin City'], ['sunrise', 'Sunrise'], ['crossprocess', 'Cross process'], ['orangepeel', 'Orange peel'], ['love', 'Love'], ['grungy', 'Grungy'], ['hazy', 'Hazy days'], ['nostalgia', 'Nostalgia'], ['hemingway', 'Hemingway'], ['concentrate', 'Concentrate'], ['cool', 'Cool'], ['warm', 'Warm'], ['fade', 'Fade'], ['noir', 'Noir'], ['vivid', 'Vivid']], default: 'vintage' },
      { key: 'mix', label: 'Strength', type: 'range', min: 0, max: 100, default: 100, unit: '%' },
    ], (c, o) => { const f = presetFilter(c, o.name); if (o.mix >= 100) return f; const out = cloneCanvas(c); const x = out.getContext('2d'); x.globalAlpha = o.mix / 100; x.drawImage(f, 0, 0); return out; }, { keywords: 'special filters instagram presets look vintage lomo' }),
    fx('vignette', 'Looks', 'Vignette', 'Darken (or lighten) the edges to pull the eye to the middle.', [
      { key: 'strength', label: 'Strength', type: 'range', min: 0, max: 100, default: 55, unit: '%' },
      { key: 'size', label: 'Clear middle', type: 'range', min: 0, max: 100, default: 50, unit: '%' },
      { key: 'color', label: 'Edge colour', type: 'color', default: '#000000' },
    ], (c, o) => vignette(c, o.strength / 100, o.size / 100, o.color), { keywords: 'vignette edges dark corners' }),
    fx('glow', 'Looks', 'Glow / bloom', 'Soft dreamy glow around the bright parts.', [
      { key: 'radius', label: 'Glow size', type: 'range', min: 1, max: 60, default: 14 },
      { key: 'amount', label: 'Strength', type: 'range', min: 0, max: 100, default: 55, unit: '%' },
      { key: 'threshold', label: 'Only above brightness', type: 'range', min: 0, max: 250, default: 120 },
    ], (c, o, info) => {
      const bright = F.lut(cloneCanvas(c), v => (v > o.threshold ? v : 0));
      const bl = F.blur(bright, o.radius * info.s, false); const out = cloneCanvas(c); const x = out.getContext('2d');
      x.globalCompositeOperation = 'screen'; x.globalAlpha = o.amount / 100; x.drawImage(bl, 0, 0); x.drawImage(bl, 0, 0); return out;
    }, { keywords: 'glow effect bloom dreamy soft light' }),
    fx('grain', 'Looks', 'Film grain / noise', 'Add film-style grain or colour noise.', [
      { key: 'amount', label: 'Amount', type: 'range', min: 0, max: 120, default: 28 },
      { key: 'mono', label: 'Grey grain (not coloured)', type: 'check', default: true },
      { key: 'size', label: 'Grain size', type: 'range', min: 1, max: 4, default: 1 },
    ], (c, o, info) => {
      if (o.size <= 1) return F.noise(c, o.amount, o.mono);
      const g = newCanvas(Math.ceil(c.width / o.size), Math.ceil(c.height / o.size)); const gx = g.getContext('2d'); gx.fillStyle = '#808080'; gx.fillRect(0, 0, g.width, g.height); F.noise(g, o.amount, o.mono);
      const out = cloneCanvas(c); const x = out.getContext('2d'); x.globalCompositeOperation = 'overlay'; x.imageSmoothingEnabled = true; x.drawImage(g, 0, 0, c.width, c.height); x.globalCompositeOperation = 'destination-in'; x.drawImage(c, 0, 0); return out;
    }, { keywords: 'grain filter film noise add noise white noise' }),
    fx('crt', 'Looks', 'CRT / retro TV', 'Scanlines, colour fringing, curved glass and glow like an old tube TV.', [
      { key: 'lines', label: 'Scanline spacing', type: 'range', min: 2, max: 12, default: 3 },
      { key: 'shift', label: 'Colour fringe', type: 'range', min: 0, max: 12, default: 3 },
      { key: 'curve', label: 'Screen curve', type: 'range', min: 0, max: 100, default: 35 },
      { key: 'vig', label: 'Dark edges', type: 'range', min: 0, max: 100, default: 45 },
    ], (c, o, info) => {
      const W = c.width, H = c.height; const sh = o.shift * info.s;
      const src = F.getData(c).data; const out = newCanvas(W, H); const id = out.getContext('2d').createImageData(W, H); const d = id.data;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; const xr = Math.min(W - 1, Math.round(x + sh)), xb = Math.max(0, Math.round(x - sh)); d[i] = src[(y * W + xr) * 4]; d[i + 1] = src[i + 1]; d[i + 2] = src[(y * W + xb) * 4 + 2]; d[i + 3] = 255; }
      out.getContext('2d').putImageData(id, 0, 0);
      const x = out.getContext('2d'); const sp = Math.max(2, o.lines * info.s); x.fillStyle = 'rgba(0,0,0,0.32)';
      for (let y = 0; y < H; y += sp) x.fillRect(0, y, W, Math.max(1, sp / 2));
      let res = out;
      if (o.curve > 0) { const k = o.curve / 100 * 0.25; res = F.warp(out, (px, py) => { const nx = px / W * 2 - 1, ny = py / H * 2 - 1; const r2 = nx * nx + ny * ny; const f = 1 + k * r2; return [((nx * f) + 1) / 2 * W, ((ny * f) + 1) / 2 * H]; }); const bg = newCanvas(W, H); const b = bg.getContext('2d'); b.fillStyle = '#000'; b.fillRect(0, 0, W, H); b.drawImage(res, 0, 0); res = bg; }
      return vignette(F.filter(res, 'contrast(1.15) saturate(1.2) brightness(1.08)'), o.vig / 100, 0.6, '#000000');
    }, { keywords: 'crt effect retro tv scanlines vhs old monitor' }),
    fx('glitch', 'Looks', 'Glitch', 'Shifted slices and split colour channels like a broken signal.', [
      { key: 'amount', label: 'Amount', type: 'range', min: 0, max: 100, default: 45 },
      { key: 'slices', label: 'Slices', type: 'range', min: 2, max: 60, default: 18 },
      { key: 'rgb', label: 'Channel split', type: 'range', min: 0, max: 40, default: 8 },
      { key: 'seed', label: 'Variation', type: 'number', default: 7 },
    ], (c, o, info) => {
      const rnd = F.rng(o.seed * 9973 + 1); const W = c.width, H = c.height; const out = newCanvas(W, H); const x = out.getContext('2d'); x.drawImage(c, 0, 0);
      for (let k = 0; k < o.slices; k++) { const y = rnd() * H, hh = rnd() * H / o.slices * 2 + 1; const dx = (rnd() - 0.5) * W * o.amount / 100 * 0.5; x.drawImage(c, 0, y, W, hh, dx, y, W, hh); }
      const sh = o.rgb * info.s; if (!sh) return out;
      const src = F.getData(out).data; const id = x.createImageData(W, H); const d = id.data;
      for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) { const i = (yy * W + xx) * 4; const xr = Math.min(W - 1, Math.max(0, Math.round(xx - sh))), xb = Math.min(W - 1, Math.max(0, Math.round(xx + sh))); d[i] = src[(yy * W + xr) * 4]; d[i + 1] = src[i + 1]; d[i + 2] = src[(yy * W + xb) * 4 + 2]; d[i + 3] = src[i + 3]; }
      x.putImageData(id, 0, 0); return out;
    }, { keywords: 'glitch image maker broken signal vhs distortion datamosh' }),
    fx('low-quality', 'Looks', 'Low quality / JPEG artefacts', 'Deep-fried, crunchy, over-compressed look on purpose.', [
      { key: 'q', label: 'Quality', type: 'range', min: 1, max: 40, default: 6 },
      { key: 'passes', label: 'Times re-compressed', type: 'range', min: 1, max: 20, default: 4 },
      { key: 'shrink', label: 'Shrink and blow up', type: 'range', min: 1, max: 10, default: 2 },
      { key: 'fry', label: 'Deep-fry colours', type: 'check', default: false },
    ], async (c, o) => {
      let cur = o.shrink > 1 ? F.resize(c, c.width / o.shrink, c.height / o.shrink, true) : c;
      if (o.fry) cur = F.filter(cur, 'saturate(3) contrast(1.8) brightness(1.1)');
      for (let p = 0; p < o.passes; p++) { const b = await EIKit.encodeCanvas(cur, 'jpg', o.q / 100); cur = EIKit.imgToCanvas(await EIKit.loadImgUrl(URL.createObjectURL(b))); }
      return F.resize(cur, c.width, c.height, false);
    }, { keywords: 'low quality image maker jpeg artifacts compression effect deep fried crunchy recompress' }),
    fx('halftone', 'Looks', 'Halftone / comic dots', 'Print-style dot pattern in black or CMYK colours.', [
      { key: 'size', label: 'Dot spacing', type: 'range', min: 3, max: 40, default: 8 },
      { key: 'mode', label: 'Colours', type: 'select', choices: [['bw', 'Black dots'], ['cmyk', 'CMYK colour dots'], ['orig', 'Dots in the original colours']], default: 'bw' },
      { key: 'angle', label: 'Angle', type: 'range', min: 0, max: 90, default: 45, unit: '°' },
    ], (c, o, info) => {
      const sp = Math.max(2, o.size * info.s); const W = c.width, H = c.height; const d = F.getData(c).data;
      const out = newCanvas(W, H); const x = out.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
      const at = (px, py) => { const xi = Math.min(W - 1, Math.max(0, px | 0)), yi = Math.min(H - 1, Math.max(0, py | 0)); const i = (yi * W + xi) * 4; return [d[i], d[i + 1], d[i + 2]]; };
      const layer = (ang, pick, color, op) => {
        const a = ang * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a); const R = Math.hypot(W, H);
        x.fillStyle = color; x.globalCompositeOperation = op;
        for (let u = -R; u < R; u += sp) for (let v = -R; v < R; v += sp) {
          const px = W / 2 + u * ca - v * sa, py = H / 2 + u * sa + v * ca; if (px < -sp || py < -sp || px > W + sp || py > H + sp) continue;
          const val = pick(at(px, py)); if (val <= 0.02) continue;
          if (o.mode === 'orig') { const p = at(px, py); x.fillStyle = `rgb(${p})`; }
          x.beginPath(); x.arc(px, py, Math.sqrt(val) * sp * 0.62, 0, Math.PI * 2); x.fill();
        }
      };
      if (o.mode === 'cmyk') {
        const k = p => 1 - Math.max(...p) / 255; const ch = n => p => { const kk = k(p); return kk >= 1 ? 0 : (1 - p[n] / 255 - kk) / (1 - kk); };
        layer(o.angle + 15, ch(0), 'rgb(0,174,239)', 'multiply'); layer(o.angle + 75, ch(1), 'rgb(236,0,140)', 'multiply'); layer(o.angle, ch(2), 'rgb(255,242,0)', 'multiply'); layer(o.angle + 45, k, '#000', 'multiply');
      } else if (o.mode === 'orig') layer(o.angle, p => 1 - F.luma(...p) / 255 * 0.85, '#000', 'source-over');
      else layer(o.angle, p => 1 - F.luma(...p) / 255, '#000', 'source-over');
      return out;
    }, { keywords: 'halftone comic dots pop art print newspaper' }),
    fx('sketch', 'Looks', 'Pencil sketch', 'Turn a photo into a pencil drawing.', [
      { key: 'radius', label: 'Line softness', type: 'range', min: 1, max: 30, default: 8 },
      { key: 'darken', label: 'Darker lines', type: 'range', min: 0, max: 100, default: 30 },
      { key: 'color', label: 'Keep some colour', type: 'check', default: false },
    ], (c, o, info) => {
      const gray = F.filter(c, 'grayscale(1)'); const inv = F.blur(F.filter(gray, 'invert(1)'), o.radius * info.s);
      const gd = F.getData(gray).data; const id = F.getData(inv); const bd = id.data;
      for (let i = 0; i < gd.length; i += 4) { const base = gd[i], bl = bd[i]; let v = bl >= 255 ? 255 : Math.min(255, base * 255 / (255 - bl)); v = 255 - (255 - v) * (1 + o.darken / 50); bd[i] = bd[i + 1] = bd[i + 2] = clamp(v); bd[i + 3] = gd[i + 3]; }
      const out = newCanvas(c.width, c.height); F.putData(out, id);
      if (o.color) { const x = out.getContext('2d'); x.globalCompositeOperation = 'multiply'; x.globalAlpha = 0.45; x.drawImage(F.filter(c, 'saturate(1.3)'), 0, 0); }
      return out;
    }, { keywords: 'pencil sketch drawing line art' }),
    fx('cartoon', 'Looks', 'Cartoon / oil paint', 'Flatten colours into painted areas with optional ink outlines.', [
      { key: 'levels', label: 'Colour bands', type: 'range', min: 3, max: 16, default: 7 },
      { key: 'smooth', label: 'Smoothness', type: 'range', min: 1, max: 4, default: 2 },
      { key: 'edges', label: 'Ink outlines', type: 'check', default: true },
    ], (c, o, info) => {
      let base = c; for (let k = 0; k < o.smooth; k++) base = F.median(base, 1);
      const n = o.levels - 1; base = F.lut(base, v => Math.round(Math.round(v / 255 * n) / n * 255));
      if (!o.edges) return base;
      const { mag } = F.sobel(F.blur(c, 1 * info.s, false)); const d = F.getData(base); const dd = d.data;
      for (let p = 0; p < mag.length; p++) if (mag[p] > 120) { dd[p * 4] = dd[p * 4 + 1] = dd[p * 4 + 2] = 20; }
      return F.putData(base, d);
    }, { keywords: 'cartoon oil paint painting comic flat' }),
    fx('mosaic', 'Looks', 'Colour mosaic', 'Tiles, circles or hexagons in the picture\'s own colours.', [
      { key: 'size', label: 'Tile size', type: 'range', min: 4, max: 80, default: 18 },
      { key: 'shape', label: 'Tile shape', type: 'select', choices: [['square', 'Squares'], ['circle', 'Circles'], ['hex', 'Hexagons'], ['lego', 'Bricks']], default: 'square' },
      { key: 'gap', label: 'Gap', type: 'range', min: 0, max: 40, default: 10, unit: '%' },
      { key: 'bg', label: 'Gap colour', type: 'color', default: '#ffffff' },
    ], (c, o, info) => {
      const s = Math.max(2, o.size * info.s); const W = c.width, H = c.height; const small = F.resize(c, Math.ceil(W / s), Math.ceil(H / s), true); const sd = F.getData(small).data;
      const out = newCanvas(W, H); const x = out.getContext('2d'); x.fillStyle = o.bg; x.fillRect(0, 0, W, H); const g = s * o.gap / 100;
      const col = (i, j) => { const k = (Math.min(small.height - 1, j) * small.width + Math.min(small.width - 1, i)) * 4; return `rgb(${sd[k]},${sd[k + 1]},${sd[k + 2]})`; };
      if (o.shape === 'hex') {
        const r = s / Math.sqrt(3); const dx = s, dy = r * 1.5;
        for (let j = 0, y = 0; y < H + r; j++, y += dy) for (let i = 0, xx = (j % 2) * dx / 2; xx < W + dx; i++, xx += dx) {
          x.fillStyle = col(Math.floor(xx / s), Math.floor(y / s)); x.beginPath();
          for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; x.lineTo(xx + Math.cos(a) * (r - g / 2), y + Math.sin(a) * (r - g / 2)); }
          x.fill();
        }
        return out;
      }
      for (let j = 0; j < small.height; j++) for (let i = 0; i < small.width; i++) {
        x.fillStyle = col(i, j); const px = i * s, py = j * s;
        if (o.shape === 'circle') { x.beginPath(); x.arc(px + s / 2, py + s / 2, s / 2 - g / 2, 0, Math.PI * 2); x.fill(); }
        else if (o.shape === 'lego') { x.fillRect(px + g / 2, py + g / 2, s - g, s - g); x.beginPath(); x.arc(px + s / 2, py + s / 2, s * 0.3, 0, Math.PI * 2); x.fillStyle = 'rgba(255,255,255,0.18)'; x.fill(); x.strokeStyle = 'rgba(0,0,0,0.25)'; x.lineWidth = Math.max(1, s / 16); x.stroke(); }
        else x.fillRect(px + g / 2, py + g / 2, s - g, s - g);
      }
      return out;
    }, { keywords: 'mosaic tiles color mosaic lego hexagon circles' }),
    fx('pixel-sort', 'Looks', 'Pixel sort', 'Glitch-art streaks: pixels in each row or column sorted by brightness.', [
      { key: 'dir', label: 'Direction', type: 'select', choices: [['h', 'Rows'], ['v', 'Columns']], default: 'h' },
      { key: 'lo', label: 'Sort pixels brighter than', type: 'range', min: 0, max: 255, default: 60 },
      { key: 'hi', label: 'and darker than', type: 'range', min: 0, max: 255, default: 220 },
      { key: 'by', label: 'Sort by', type: 'select', choices: [['l', 'Brightness'], ['h', 'Hue'], ['s', 'Saturation']], default: 'l' },
    ], (c, o) => {
      const W = c.width, H = c.height; const id = F.getData(c); const d = id.data;
      const key = (r, g, b) => o.by === 'l' ? F.luma(r, g, b) : o.by === 'h' ? F.rgbToHsl(r, g, b)[0] : F.rgbToHsl(r, g, b)[1];
      const lines = o.dir === 'h' ? H : W, len = o.dir === 'h' ? W : H;
      const idx = (a, b) => (o.dir === 'h' ? (a * W + b) : (b * W + a)) * 4;
      for (let a = 0; a < lines; a++) {
        let b = 0;
        while (b < len) {
          while (b < len) { const i = idx(a, b); const l = F.luma(d[i], d[i + 1], d[i + 2]); if (l > o.lo && l < o.hi) break; b++; }
          const start = b; const run = [];
          while (b < len) { const i = idx(a, b); const l = F.luma(d[i], d[i + 1], d[i + 2]); if (!(l > o.lo && l < o.hi)) break; run.push([d[i], d[i + 1], d[i + 2], d[i + 3]]); b++; }
          run.sort((p, q) => key(p[0], p[1], p[2]) - key(q[0], q[1], q[2]));
          run.forEach((p, k) => { const i = idx(a, start + k); d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; d[i + 3] = p[3]; });
        }
      }
      return F.putData(c, id);
    }, { keywords: 'sort pixels pixel sorting glitch art streaks' }),
    fx('rainbow', 'Looks', 'Rainbow / gradient overlay', 'Lay a rainbow or two-colour gradient over the picture.', [
      { key: 'kind', label: 'Gradient', type: 'select', choices: [['rainbow', 'Rainbow'], ['two', 'Two colours']], default: 'rainbow' },
      { key: 'a', label: 'From', type: 'color', default: '#ff0080', show: o => o.kind === 'two' },
      { key: 'b', label: 'To', type: 'color', default: '#00c8ff', show: o => o.kind === 'two' },
      { key: 'angle', label: 'Angle', type: 'range', min: 0, max: 360, default: 45, unit: '°' },
      { key: 'opacity', label: 'Strength', type: 'range', min: 0, max: 100, default: 45, unit: '%' },
      { key: 'mode', label: 'Blend', type: 'select', choices: [['overlay', 'Overlay'], ['soft-light', 'Soft light'], ['color', 'Colour'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['source-over', 'Normal']], default: 'overlay' },
    ], (c, o) => {
      const out = cloneCanvas(c); const x = out.getContext('2d'); const W = out.width, H = out.height; const a = o.angle * Math.PI / 180; const R = Math.hypot(W, H) / 2;
      const g = x.createLinearGradient(W / 2 - Math.cos(a) * R, H / 2 - Math.sin(a) * R, W / 2 + Math.cos(a) * R, H / 2 + Math.sin(a) * R);
      if (o.kind === 'rainbow') ['#ff0000', '#ff8000', '#ffff00', '#00ff00', '#00c0ff', '#4000ff', '#c000ff'].forEach((col, i, arr) => g.addColorStop(i / (arr.length - 1), col)); else { g.addColorStop(0, o.a); g.addColorStop(1, o.b); }
      x.globalAlpha = o.opacity / 100; x.globalCompositeOperation = o.mode; x.fillStyle = g; x.fillRect(0, 0, W, H); x.globalCompositeOperation = 'destination-in'; x.globalAlpha = 1; x.drawImage(c, 0, 0); return out;
    }, { keywords: 'rainbow filter gradient overlay color' }),

    // =============================================================== blur & detail
    fx('blur', 'Blur & detail', 'Blur', 'Soft Gaussian blur over the whole picture.', [
      { key: 'r', label: 'Blur amount', type: 'range', min: 0, max: 80, step: 0.5, default: 6 },
    ], (c, o, info) => F.blur(c, o.r * info.s), { keywords: 'blur gaussian soften bulk blur image' }),
    fx('motion-blur', 'Blur & detail', 'Motion blur', 'Directional streaks as if the camera or subject moved.', [
      { key: 'len', label: 'Length', type: 'range', min: 1, max: 150, default: 30 },
      { key: 'angle', label: 'Direction', type: 'range', min: 0, max: 180, default: 0, unit: '°' },
    ], (c, o, info) => {
      const L = o.len * info.s; const steps = Math.min(60, Math.max(4, Math.round(L))); const a = o.angle * Math.PI / 180;
      const out = newCanvas(c.width, c.height); const x = out.getContext('2d'); x.globalAlpha = 1;
      for (let i = 0; i < steps; i++) { const t = i / (steps - 1) - 0.5; x.globalAlpha = 1 / (i + 1); x.drawImage(c, Math.cos(a) * L * t, Math.sin(a) * L * t); }
      return out;
    }, { keywords: 'motion blur speed directional streak' }),
    fx('zoom-blur', 'Blur & detail', 'Zoom / spin blur', 'Rushing-forward zoom streaks or spinning blur from a centre point.', [
      { key: 'kind', label: 'Kind', type: 'select', choices: [['zoom', 'Zoom'], ['spin', 'Spin']], default: 'zoom' },
      { key: 'amount', label: 'Amount', type: 'range', min: 1, max: 60, default: 15 },
      { key: 'cx', label: 'Centre left ↔ right', type: 'range', min: 0, max: 100, default: 50, unit: '%' },
      { key: 'cy', label: 'Centre up ↔ down', type: 'range', min: 0, max: 100, default: 50, unit: '%' },
    ], (c, o) => {
      const out = newCanvas(c.width, c.height); const x = out.getContext('2d'); const steps = 24; const cx = c.width * o.cx / 100, cy = c.height * o.cy / 100;
      for (let i = 0; i < steps; i++) { const t = i / (steps - 1); x.save(); x.globalAlpha = 1 / (i + 1); x.translate(cx, cy);
        if (o.kind === 'zoom') { const s = 1 + t * o.amount / 100; x.scale(s, s); } else x.rotate((t - 0.5) * o.amount / 100);
        x.drawImage(c, -cx, -cy); x.restore(); }
      return out;
    }, { keywords: 'zoom blur radial spin blur' }),
    fx('tilt-shift', 'Blur & detail', 'Tilt-shift (miniature)', 'Blur the top and bottom so real scenes look like tiny models.', [
      { key: 'pos', label: 'Sharp band position', type: 'range', min: 0, max: 100, default: 55, unit: '%' },
      { key: 'band', label: 'Sharp band height', type: 'range', min: 2, max: 80, default: 18, unit: '%' },
      { key: 'r', label: 'Blur', type: 'range', min: 1, max: 40, default: 10 },
      { key: 'sat', label: 'Boost colour', type: 'check', default: true },
    ], (c, o, info) => {
      const base = o.sat ? F.filter(c, 'saturate(1.35) contrast(1.08)') : c; const bl = F.blur(base, o.r * info.s);
      const out = cloneCanvas(base); const H = c.height; const mid = H * o.pos / 100, half = H * o.band / 200;
      const m = newCanvas(c.width, H); const mx = m.getContext('2d'); const g = mx.createLinearGradient(0, 0, 0, H);
      const p = v => Math.min(1, Math.max(0, v / H));
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(p(mid - half * 2.5), 'rgba(0,0,0,1)'); g.addColorStop(p(mid - half), 'rgba(0,0,0,0)'); g.addColorStop(p(mid + half), 'rgba(0,0,0,0)'); g.addColorStop(p(mid + half * 2.5), 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,1)');
      mx.fillStyle = g; mx.fillRect(0, 0, c.width, H); mx.globalCompositeOperation = 'source-in'; mx.drawImage(bl, 0, 0);
      out.getContext('2d').drawImage(m, 0, 0); return out;
    }, { keywords: 'tilt shift miniature fake model' }),
    fx('sharpen', 'Blur & detail', 'Sharpen', 'Crisper edges and detail (unsharp mask).', [
      { key: 'amount', label: 'Amount', type: 'range', min: 0, max: 300, default: 80, unit: '%' },
      { key: 'r', label: 'Radius', type: 'range', min: 0.5, max: 10, step: 0.5, default: 1.5 },
      { key: 't', label: 'Ignore small differences', type: 'range', min: 0, max: 40, default: 2 },
    ], (c, o, info) => {
      const bl = F.getData(F.blur(c, o.r * info.s)).data; const k = o.amount / 100;
      return F.eachPixel(c, (d, i) => { for (let ch = 0; ch < 3; ch++) { const diff = d[i + ch] - bl[i + ch]; if (Math.abs(diff) >= o.t) d[i + ch] = clamp(d[i + ch] + diff * k); } });
    }, { keywords: 'sharpen unsharp mask crisp detail clarity edge enhancement' }),
    fx('denoise', 'Blur & detail', 'Remove noise', 'Smooth away grain and speckles while keeping edges.', [
      { key: 'r', label: 'Strength', type: 'range', min: 1, max: 3, default: 1 },
      { key: 'passes', label: 'Passes', type: 'range', min: 1, max: 3, default: 1 },
    ], (c, o) => { let out = c; for (let p = 0; p < o.passes; p++) out = F.median(out, o.r); return out; }, { keywords: 'remove noise denoise median despeckle grain' }),
    fx('pixelate', 'Blur & detail', 'Pixelate', 'Big blocky pixels over the whole picture.', [
      { key: 'size', label: 'Block size', type: 'range', min: 2, max: 120, default: 14 },
    ], (c, o, info) => F.pixelate(c, Math.max(2, o.size * info.s)), { keywords: 'pixelate blocky mosaic 8-bit pixel effect' }),
    fx('emboss', 'Blur & detail', 'Emboss', 'Raised-metal or colour emboss relief.', [
      { key: 'color', label: 'Keep colours', type: 'check', default: false },
      { key: 'strength', label: 'Strength', type: 'range', min: 1, max: 5, default: 1 },
    ], (c, o) => {
      const k = o.strength; const e = F.convolve(c, [-2 * k, -k, 0, -k, 1, k, 0, k, 2 * k], { divisor: 1, bias: o.color ? 0 : 128 });
      if (o.color) return e; return F.filter(e, 'grayscale(1)');
    }, { keywords: 'emboss color emboss relief metal' }),
    fx('edges', 'Blur & detail', 'Edge detection', 'Outlines only: white lines on black, black on white, or coloured edges.', [
      { key: 'style', label: 'Style', type: 'select', choices: [['wb', 'White on black'], ['bw', 'Black on white (line art)'], ['color', 'Coloured edges']], default: 'wb' },
      { key: 'gain', label: 'Strength', type: 'range', min: 0.2, max: 4, step: 0.1, default: 1 },
      { key: 'blur', label: 'Smooth first', type: 'range', min: 0, max: 5, step: 0.5, default: 1 },
    ], (c, o, info) => {
      const src = o.blur ? F.blur(c, o.blur * info.s, false) : c; const { mag } = F.sobel(src); const id = F.getData(c); const d = id.data;
      for (let p = 0; p < mag.length; p++) { const v = clamp(mag[p] * o.gain / 4); const i = p * 4;
        if (o.style === 'color') { const k = v / 255; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; } else { const g = o.style === 'wb' ? v : 255 - v; d[i] = d[i + 1] = d[i + 2] = g; } d[i + 3] = 255; }
      return F.putData(c, id);
    }, { keywords: 'edge detection sobel outline line art' }),

    // =============================================================== distort
    fx('distort', 'Distort', 'Swirl, wave, bulge & fisheye', 'Warp a picture: twirl, ripple, pinch, bulge, fisheye or waves.', [
      { key: 'kind', label: 'Effect', type: 'select', choices: [['swirl', 'Swirl / twist'], ['bulge', 'Bulge'], ['pinch', 'Pinch'], ['fisheye', 'Fisheye'], ['wave', 'Waves'], ['ripple', 'Ripple'], ['polar', 'Little planet (polar)']], default: 'swirl' },
      { key: 'amount', label: 'Amount', type: 'range', min: -100, max: 100, default: 60 },
      { key: 'radius', label: 'Size', type: 'range', min: 5, max: 100, default: 60, unit: '%' },
      { key: 'freq', label: 'Waves', type: 'range', min: 1, max: 40, default: 8, show: o => o.kind === 'wave' || o.kind === 'ripple' },
      { key: 'cx', label: 'Centre left ↔ right', type: 'range', min: 0, max: 100, default: 50, unit: '%' },
      { key: 'cy', label: 'Centre up ↔ down', type: 'range', min: 0, max: 100, default: 50, unit: '%' },
    ], (c, o) => {
      const W = c.width, H = c.height; const cx = W * o.cx / 100, cy = H * o.cy / 100; const R = Math.min(W, H) / 2 * o.radius / 100 * 1.4; const a = o.amount / 100;
      const fns = {
        swirl: (x, y) => { const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy); if (r >= R) return [x, y]; const t = (1 - r / R) ** 2 * a * Math.PI * 2; const ca = Math.cos(t), sa = Math.sin(t); return [cx + dx * ca - dy * sa, cy + dx * sa + dy * ca]; },
        bulge: (x, y) => { const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy); if (r >= R || !r) return [x, y]; const k = Math.pow(r / R, a > 0 ? 1 + a : 1 / (1 - a)) * R / r; return [cx + dx * k, cy + dy * k]; },
        pinch: (x, y) => { const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy); if (r >= R || !r) return [x, y]; const k = Math.pow(Math.sin(Math.PI / 2 * r / R), -a); return [cx + dx * k, cy + dy * k]; },
        fisheye: (x, y) => { const nx = (x - cx) / R, ny = (y - cy) / R, r = Math.hypot(nx, ny); if (r >= 1 || !r) return [x, y]; const nr = (r + (1 - Math.sqrt(1 - r * r))) / 2; const k = 1 + (nr / r - 1) * a; return [cx + nx * k * R, cy + ny * k * R]; },
        wave: (x, y) => [x + Math.sin(y / H * Math.PI * 2 * o.freq) * W * 0.03 * a, y + Math.sin(x / W * Math.PI * 2 * o.freq) * H * 0.03 * a],
        ripple: (x, y) => { const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy); if (!r) return [x, y]; const off = Math.sin(r / R * Math.PI * 2 * o.freq / 4) * R * 0.04 * a; return [x + dx / r * off, y + dy / r * off]; },
        polar: (x, y) => { const s = Math.min(W, H); const nx = (x - W / 2) / (s / 2), ny = (y - H / 2) / (s / 2); const r = Math.hypot(nx, ny); const th = Math.atan2(ny, nx); return [((th / (2 * Math.PI)) + 0.5) * W, (1 - Math.min(1, r)) * (H - 1)]; },
      };
      return F.warp(c, fns[o.kind]);
    }, { keywords: 'image distorter swirl twist twirl bulge pinch fisheye wave ripple polar little planet warp' }),
    fx('scatter', 'Distort', 'Scatter / mix pixels', 'Jiggle pixels around for a frosted-glass or dissolve look.', [
      { key: 'dist', label: 'Distance', type: 'range', min: 1, max: 40, default: 6 },
      { key: 'seed', label: 'Variation', type: 'number', default: 3 },
    ], (c, o, info) => { const rnd = F.rng(o.seed * 7919 + 3); const D = o.dist * info.s; return F.warp(c, (x, y) => [Math.min(c.width - 1, Math.max(0, x + (rnd() - 0.5) * 2 * D)), Math.min(c.height - 1, Math.max(0, y + (rnd() - 0.5) * 2 * D))]); }, { keywords: 'scatter mix pixels frosted glass dissolve jitter' }),
    fx('explode', 'Distort', 'Explode into pieces', 'Break the picture into flying tiles.', [
      { key: 'pieces', label: 'Pieces across', type: 'range', min: 2, max: 30, default: 8 },
      { key: 'force', label: 'Spread', type: 'range', min: 0, max: 100, default: 35 },
      { key: 'seed', label: 'Variation', type: 'number', default: 5 },
    ], (c, o) => {
      const rnd = F.rng(o.seed * 104729 + 11); const n = o.pieces; const tw = c.width / n, th = tw; const rows = Math.ceil(c.height / th);
      const pad = Math.round(Math.max(c.width, c.height) * o.force / 200); const out = newCanvas(c.width + pad * 2, c.height + pad * 2); const x = out.getContext('2d');
      for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
        const px = i * tw, py = j * th; const dx = (px + tw / 2 - c.width / 2) / c.width, dy = (py + th / 2 - c.height / 2) / c.height;
        x.save(); x.translate(pad + px + tw / 2 + dx * pad * 1.6 * (0.6 + rnd() * 0.8), pad + py + th / 2 + dy * pad * 1.6 * (0.6 + rnd() * 0.8)); x.rotate((rnd() - 0.5) * o.force / 100 * 1.2);
        x.drawImage(c, px, py, tw, th, -tw / 2, -th / 2, tw, th); x.restore();
      }
      return out;
    }, { keywords: 'explode image into pieces shatter tiles', keepsSize: false }),

    // =============================================================== fewer colours
    fx('reduce-colors', 'Fewer colours', 'Reduce colours / dither', 'Limit a picture to a few colours: its own best palette, 1-bit, Game Boy, NES, PICO-8, web-safe and more.', [
      { key: 'pal', label: 'Palette', type: 'select', choices: [['auto', 'Best colours from the picture'], ['bw', 'Black and white (1-bit)'], ['gray4', '4 greys'], ['gameboy', 'Game Boy (4 greens)'], ['cga', 'CGA (4 colours)'], ['pico8', 'PICO-8 (16)'], ['c64', 'Commodore 64 (16)'], ['console16', 'Console / Windows 16 colours'], ['nes', 'NES (54)'], ['websafe', 'Web-safe (216)'], ['custom', 'My own colours']], default: 'auto' },
      { key: 'n', label: 'Number of colours', type: 'range', min: 2, max: 64, default: 8, show: o => o.pal === 'auto' },
      { key: 'custom', label: 'My colours (hex, one per line or comma)', type: 'textarea', default: '#000000, #ffffff, #e63946, #457b9d', show: o => o.pal === 'custom' },
      { key: 'dither', label: 'Dithering', type: 'select', choices: [['none', 'None (flat areas)'], ['floyd', 'Floyd–Steinberg'], ['atkinson', 'Atkinson'], ['bayer', 'Ordered (Bayer)']], default: 'floyd' },
      { key: 'strength', label: 'Dither strength', type: 'range', min: 0, max: 100, default: 100, unit: '%', show: o => o.dither !== 'none' },
    ], (c, o) => {
      let pal = o.pal === 'auto' ? F.palette(c, o.n).map(p => p.rgb) : o.pal === 'custom' ? (String(o.custom).match(/#?[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) || []).map(h => F.hexToRgb(h).slice(0, 3)) : PALETTES[o.pal];
      if (!pal || pal.length < 2) pal = PALETTES.bw;
      return F.quantize(c, pal, o.dither, o.strength / 100);
    }, { keywords: 'reduce number of colors quantize dithering apply dithering web safe retro colors console colors simplify image colors palette 8-bit gif bit depth' }),

    // =============================================================== transparency
    fx('remove-color', 'Transparency', 'Remove a colour', 'Click a colour in the picture to make it see-through (white backgrounds, green screens, chroma key).', [
      ...pickPointOpts('#ffffff'),
      { key: 'tol', label: 'Tolerance', type: 'range', min: 0, max: 200, default: 40 },
      { key: 'feather', label: 'Soft edge', type: 'range', min: 0, max: 100, default: 20 },
      { key: 'connected', label: 'Only the area touching the edges', type: 'check', default: false },
      { key: 'spill', label: 'Remove colour spill (green screens)', type: 'check', default: false },
    ], (c, o) => {
      const t = F.hexToRgb(o.color); const W = c.width, H = c.height; const id = F.getData(c); const d = id.data;
      const alphaFor = i => { const dist = colorDistance([d[i], d[i + 1], d[i + 2]], t); if (dist <= o.tol) return 0; if (dist <= o.tol + o.feather) return (dist - o.tol) / Math.max(1, o.feather); return 1; };
      if (!o.connected) { for (let i = 0; i < d.length; i += 4) d[i + 3] *= alphaFor(i); }
      else {
        const seen = new Uint8Array(W * H); const stack = [];
        for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x); for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
        while (stack.length) { const p = stack.pop(); if (seen[p]) continue; seen[p] = 1; const a = alphaFor(p * 4); if (a >= 1) continue; d[p * 4 + 3] *= a; const x = p % W, y = (p / W) | 0; if (x > 0) stack.push(p - 1); if (x < W - 1) stack.push(p + 1); if (y > 0) stack.push(p - W); if (y < H - 1) stack.push(p + W); }
      }
      if (o.spill) { const dom = t[1] >= t[0] && t[1] >= t[2] ? 1 : t[2] >= t[0] ? 2 : 0; for (let i = 0; i < d.length; i += 4) { const others = [0, 1, 2].filter(k => k !== dom).map(k => d[i + k]); const lim = Math.max(...others); if (d[i + dom] > lim) d[i + dom] = lim; } }
      return F.putData(c, id);
    }, { pick: 'point', onPick: pickFromPicture, saveAs: 'png', keywords: 'remove specific color from image transparent background green screen chroma key white background make transparent jpg extract object by color' }),
    fx('replace-color', 'Transparency', 'Replace a colour', 'Swap one colour for another; click the picture to choose which.', [
      ...pickPointOpts('#ff0000'),
      { key: 'to', label: 'New colour', type: 'color', default: '#0066ff' },
      { key: 'tol', label: 'Tolerance', type: 'range', min: 0, max: 200, default: 50 },
      { key: 'keepShade', label: 'Keep light and shadow', type: 'check', default: true },
    ], (c, o) => {
      const t = F.hexToRgb(o.color), n = F.hexToRgb(o.to); const [nh, ns] = F.rgbToHsl(n[0], n[1], n[2]); const [, , tl] = F.rgbToHsl(t[0], t[1], t[2]);
      return F.eachPixel(c, (d, i) => {
        const dist = colorDistance([d[i], d[i + 1], d[i + 2]], t); if (dist > o.tol) return; const k = 1 - dist / Math.max(1, o.tol) * 0.5;
        let r = n[0], g = n[1], b = n[2];
        if (o.keepShade) { const [, , l] = F.rgbToHsl(d[i], d[i + 1], d[i + 2]); const [nl] = [F.rgbToHsl(n[0], n[1], n[2])[2]]; [r, g, b] = F.hslToRgb(nh, ns, Math.min(1, Math.max(0, nl + (l - tl)))); }
        d[i] += (r - d[i]) * k; d[i + 1] += (g - d[i + 1]) * k; d[i + 2] += (b - d[i + 2]) * k;
      });
    }, { pick: 'point', onPick: pickFromPicture, keywords: 'replace color change png color swap recolor' }),
    fx('opacity', 'Transparency', 'Make see-through', 'Lower the opacity of the whole picture (semi-transparent PNG).', [
      { key: 'a', label: 'Opacity', type: 'range', min: 0, max: 100, default: 50, unit: '%' },
    ], (c, o) => { const out = newCanvas(c.width, c.height); const x = out.getContext('2d'); x.globalAlpha = o.a / 100; x.drawImage(c, 0, 0); return out; }, { saveAs: 'png', keywords: 'opacity semi transparent see through fade create transparent png' }),
    fx('add-background', 'Transparency', 'Fill transparent areas', 'Put a colour, gradient or picture behind the see-through parts.', [
      { key: 'kind', label: 'Fill with', type: 'select', choices: [['color', 'Colour'], ['gradient', 'Gradient'], ['image', 'Picture']], default: 'color' },
      { key: 'a', label: 'Colour', type: 'color', default: '#ffffff', show: o => o.kind !== 'image' },
      { key: 'b', label: 'Second colour', type: 'color', default: '#cbd5e1', show: o => o.kind === 'gradient' },
      { key: 'img', label: 'Background picture', type: 'image', show: o => o.kind === 'image' },
    ], (c, o) => {
      const out = newCanvas(c.width, c.height); const x = out.getContext('2d');
      if (o.kind === 'image' && o.img) { const k = Math.max(c.width / o.img.width, c.height / o.img.height); x.drawImage(o.img, (c.width - o.img.width * k) / 2, (c.height - o.img.height * k) / 2, o.img.width * k, o.img.height * k); }
      else if (o.kind === 'gradient') { const g = x.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, o.a); g.addColorStop(1, o.b); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); }
      else { x.fillStyle = o.a; x.fillRect(0, 0, c.width, c.height); }
      x.drawImage(c, 0, 0); return out;
    }, { keywords: 'add image background fill transparent png background color change gif background' }),
    fx('alpha-view', 'Transparency', 'Show transparency', 'See exactly which pixels are see-through: as a mask, highlighted, or on different backgrounds.', [
      { key: 'mode', label: 'Show', type: 'select', choices: [['mask', 'Alpha mask (white = solid)'], ['highlight', 'Highlight see-through parts'], ['black', 'On black'], ['white', 'On white'], ['magenta', 'On magenta']], default: 'mask' },
    ], (c, o, info) => {
      if (o.mode === 'mask') return F.eachPixel(c, (d, i) => { d[i] = d[i + 1] = d[i + 2] = d[i + 3]; d[i + 3] = 255; });
      if (o.mode === 'highlight') return F.eachPixel(c, (d, i) => { if (d[i + 3] < 255) { const a = d[i + 3] / 255; d[i] = d[i] * a + 255 * (1 - a); d[i + 1] = d[i + 1] * a; d[i + 2] = d[i + 2] * a + 160 * (1 - a); d[i + 3] = 255; } });
      const out = newCanvas(c.width, c.height); const x = out.getContext('2d'); x.fillStyle = { black: '#000', white: '#fff', magenta: '#ff00ff' }[o.mode]; x.fillRect(0, 0, c.width, c.height); x.drawImage(c, 0, 0);
      if (info.preview) { const pct = (() => { const d = F.getData(c).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 255) n++; return n / (d.length / 4) * 100; })(); return { canvas: out, extra: { html: `<p><strong>${pct.toFixed(1)}%</strong> of the pixels are at least partly see-through.</p>` } }; }
      return out;
    }, { keywords: 'check image transparency view transparent regions alpha mask find transparent pixels see how looks on various backgrounds' }),
    fx('silhouette', 'Transparency', 'Silhouette & stencil', 'Fill the solid shape with one colour, or cut a stencil out of a sheet.', [
      { key: 'mode', label: 'Make', type: 'select', choices: [['sil', 'Silhouette'], ['stencil', 'Stencil (shape cut out of a sheet)']], default: 'sil' },
      { key: 'color', label: 'Colour', type: 'color', default: '#000000' },
      { key: 'useLight', label: 'Picture has no transparency: use dark parts as the shape', type: 'check', default: false },
      { key: 't', label: 'Darkness threshold', type: 'range', min: 0, max: 255, default: 128, show: o => o.useLight },
    ], (c, o) => {
      const [r, g, b] = F.hexToRgb(o.color);
      return F.eachPixel(c, (d, i) => {
        let solid = d[i + 3] / 255; if (o.useLight) solid = F.luma(d[i], d[i + 1], d[i + 2]) < o.t ? 1 : 0;
        const a = o.mode === 'stencil' ? 1 - solid : solid; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a * 255;
      });
    }, { saveAs: 'png', keywords: 'silhouette stencil shape shadow cutout' }),
    fx('refine-edges', 'Transparency', 'Clean up cut-out edges', 'Shrink, soften or harden the edge of a transparent cut-out to remove halos.', [
      { key: 'shrink', label: 'Shrink edge (px)', type: 'range', min: 0, max: 10, default: 1 },
      { key: 'feather', label: 'Soften edge (px)', type: 'range', min: 0, max: 10, step: 0.5, default: 1 },
      { key: 'harden', label: 'Remove faint pixels below', type: 'range', min: 0, max: 254, default: 10 },
    ], (c, o, info) => {
      const W = c.width, H = c.height; const id = F.getData(c); const d = id.data; let a = new Uint8ClampedArray(W * H);
      for (let p = 0; p < a.length; p++) a[p] = d[p * 4 + 3] < o.harden ? 0 : d[p * 4 + 3];
      for (let k = 0; k < Math.round(o.shrink * info.s); k++) { const b = new Uint8ClampedArray(a); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x; b[p] = Math.min(a[p], x > 0 ? a[p - 1] : 0, x < W - 1 ? a[p + 1] : 0, y > 0 ? a[p - W] : 0, y < H - 1 ? a[p + W] : 0); } a = b; }
      for (let p = 0; p < a.length; p++) d[p * 4 + 3] = a[p];
      F.putData(c, id);
      if (o.feather > 0) { const m = F.blur(c, o.feather * info.s, false); const md = F.getData(m).data; const id2 = F.getData(c); for (let i = 3; i < md.length; i += 4) id2.data[i] = Math.min(id2.data[i], md[i] * 1.0); F.putData(c, id2); }
      return c;
    }, { saveAs: 'png', keywords: 'refine edges feather clean halo fringe erode cutout' }),
  ]);

  function rgbToLab(r, g, b) {
    const f = v => { v /= 255; return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92; };
    const R = f(r), G = f(g), B = f(b);
    let X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
    const t = v => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116); X = t(X); Y = t(Y); Z = t(Z);
    return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
  }
  EIFx.rgbToLab = rgbToLab;
  EIFx.PALETTES = PALETTES;
  EIFx.vignette = vignette;
  EIFx.presetFilter = presetFilter;
})();
