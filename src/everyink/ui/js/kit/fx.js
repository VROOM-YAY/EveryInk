/* EveryInk tool kit: picture maths shared by the picture, effect, animation and drawing tools.
 * All functions take and return <canvas> elements; nothing leaves the window. */
'use strict';

const EIFx = (() => {
  const { newCanvas, cloneCanvas } = EIKit;
  const clamp = (v, lo = 0, hi = 255) => (v < lo ? lo : v > hi ? hi : v);

  function ctxOf(c) { return c.getContext('2d', { willReadFrequently: true }); }
  function getData(c) { return ctxOf(c).getImageData(0, 0, c.width, c.height); }
  function putData(c, id) { ctxOf(c).putImageData(id, 0, 0); return c; }

  /** Run fn(d, i) over every pixel (d is the RGBA byte array, i the index of R). */
  function eachPixel(c, fn) {
    const id = getData(c); const d = id.data; const w = c.width;
    for (let i = 0, p = 0; i < d.length; i += 4, p++) fn(d, i, p % w, (p / w) | 0);
    return putData(c, id);
  }
  /** Per-channel lookup table (fast for brightness, contrast, gamma, curves ...). */
  function lut(c, fR, fG = fR, fB = fR) {
    const tr = new Uint8ClampedArray(256), tg = new Uint8ClampedArray(256), tb = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) { tr[v] = fR(v); tg[v] = fG(v); tb[v] = fB(v); }
    return eachPixel(c, (d, i) => { d[i] = tr[d[i]]; d[i + 1] = tg[d[i + 1]]; d[i + 2] = tb[d[i + 2]]; });
  }

  // ---- colour spaces
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b); const l = (max + min) / 2;
    let hh = 0, s = 0;
    if (max !== min) {
      const dd = max - min; s = l > 0.5 ? dd / (2 - max - min) : dd / (max + min);
      hh = max === r ? (g - b) / dd + (g < b ? 6 : 0) : max === g ? (b - r) / dd + 2 : (r - g) / dd + 4; hh *= 60;
    }
    return [hh, s, l];
  }
  function hslToRgb(hh, s, l) {
    hh = ((hh % 360) + 360) % 360 / 360;
    if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s; const p = 2 * l - q;
    const f = t => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
    return [Math.round(f(hh + 1 / 3) * 255), Math.round(f(hh) * 255), Math.round(f(hh - 1 / 3) * 255)];
  }
  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), dd = max - min;
    let hh = 0; const s = max === 0 ? 0 : dd / max;
    if (dd) { hh = max === r ? (g - b) / dd + (g < b ? 6 : 0) : max === g ? (b - r) / dd + 2 : (r - g) / dd + 4; hh *= 60; }
    return [hh, s, max];
  }
  function hsvToRgb(hh, s, v) {
    hh = ((hh % 360) + 360) % 360 / 60; const i = Math.floor(hh), f = hh - i;
    const p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
    const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
  }
  const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
  function hexToRgb(hex) {
    let c = String(hex || '#000').trim().replace('#', '');
    if (c.length === 3 || c.length === 4) c = c.split('').map(x => x + x).join('');
    const n = parseInt(c.slice(0, 6), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, c.length >= 8 ? parseInt(c.slice(6, 8), 16) : 255];
  }
  const toHex = (r, g, b) => '#' + [r, g, b].map(v => clamp(Math.round(v)).toString(16).padStart(2, '0')).join('');

  // ---- canvas filter shortcut (uses the GPU path in WebView2)
  function filter(c, f) {
    const out = newCanvas(c.width, c.height); const x = out.getContext('2d');
    x.filter = f; x.drawImage(c, 0, 0); x.filter = 'none';
    return out;
  }
  function blur(c, radius, edgeClamp = true) {
    if (radius <= 0) return c;
    if (!edgeClamp) return filter(c, `blur(${radius}px)`);
    // pad with the edge pixels so the borders do not fade to transparent
    const pad = Math.ceil(radius * 2.5);
    const big = newCanvas(c.width + pad * 2, c.height + pad * 2); const x = big.getContext('2d');
    x.drawImage(c, pad, pad);
    x.drawImage(c, 0, 0, c.width, 1, pad, 0, c.width, pad);
    x.drawImage(c, 0, c.height - 1, c.width, 1, pad, c.height + pad, c.width, pad);
    x.drawImage(big, pad, 0, 1, big.height, 0, 0, pad, big.height);
    x.drawImage(big, c.width + pad - 1, 0, 1, big.height, c.width + pad, 0, pad, big.height);
    const bl = filter(big, `blur(${radius}px)`);
    const out = newCanvas(c.width, c.height); out.getContext('2d').drawImage(bl, -pad, -pad);
    // keep the original transparency
    if (hasAlpha(c)) { const o = out.getContext('2d'); o.globalCompositeOperation = 'destination-in'; o.drawImage(filter(c, `blur(${radius}px)`), 0, 0); }
    return out;
  }
  function hasAlpha(c) { const d = getData(c).data; for (let i = 3; i < d.length; i += 4 * 7) if (d[i] < 255) return true; return false; }

  function convolve(c, kernel, { divisor, bias = 0, alpha = false } = {}) {
    const side = Math.round(Math.sqrt(kernel.length)); const half = side >> 1;
    const w = c.width, hh = c.height;
    const src = getData(c).data; const outId = ctxOf(c).createImageData(w, hh); const o = outId.data;
    const div = divisor || kernel.reduce((a, b) => a + b, 0) || 1;
    for (let y = 0; y < hh; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0, a = 0;
        for (let ky = 0; ky < side; ky++) {
          const yy = Math.min(hh - 1, Math.max(0, y + ky - half));
          for (let kx = 0; kx < side; kx++) {
            const xx = Math.min(w - 1, Math.max(0, x + kx - half));
            const k = kernel[ky * side + kx]; if (!k) continue;
            const j = (yy * w + xx) * 4;
            r += src[j] * k; g += src[j + 1] * k; b += src[j + 2] * k; if (alpha) a += src[j + 3] * k;
          }
        }
        const i = (y * w + x) * 4;
        o[i] = r / div + bias; o[i + 1] = g / div + bias; o[i + 2] = b / div + bias; o[i + 3] = alpha ? a / div : src[i + 3];
      }
    }
    const out = newCanvas(w, hh); putData(out, outId); return out;
  }
  function grayscaleData(c) {
    const d = getData(c).data; const g = new Float32Array(c.width * c.height);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) g[p] = luma(d[i], d[i + 1], d[i + 2]);
    return g;
  }
  function sobel(c) {
    const w = c.width, hh = c.height; const g = grayscaleData(c);
    const mag = new Float32Array(w * hh); const dir = new Float32Array(w * hh);
    const at = (x, y) => g[Math.min(hh - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      const gx = -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1) + at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1);
      const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
      mag[y * w + x] = Math.hypot(gx, gy); dir[y * w + x] = Math.atan2(gy, gx);
    }
    return { mag, dir };
  }

  // ---- geometry
  function resize(c, w, hh, smooth = true) {
    w = Math.max(1, Math.round(w)); hh = Math.max(1, Math.round(hh));
    if (!smooth) { const o = newCanvas(w, hh); const x = o.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(c, 0, 0, w, hh); return o; }
    // halve step by step for clean downscaling
    let cur = c;
    while (cur.width / 2 >= w && cur.height / 2 >= hh) {
      const t = newCanvas(cur.width / 2, cur.height / 2); const x = t.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, t.width, t.height); cur = t;
    }
    const o = newCanvas(w, hh); const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, w, hh); return o;
  }
  function crop(c, x, y, w, hh) {
    x = Math.round(x); y = Math.round(y); w = Math.max(1, Math.round(w)); hh = Math.max(1, Math.round(hh));
    const o = newCanvas(w, hh); o.getContext('2d').drawImage(c, x, y, w, hh, 0, 0, w, hh); return o;
  }
  function rotate(c, deg, bg = null, expand = true) {
    const rad = deg * Math.PI / 180; const cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
    const w = expand ? Math.round(c.width * cos + c.height * sin) : c.width;
    const hh = expand ? Math.round(c.width * sin + c.height * cos) : c.height;
    const o = newCanvas(w, hh); const x = o.getContext('2d');
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, hh); }
    x.translate(w / 2, hh / 2); x.rotate(rad); x.imageSmoothingQuality = 'high'; x.drawImage(c, -c.width / 2, -c.height / 2);
    return o;
  }
  function flip(c, horizontal = true, vertical = false) {
    const o = newCanvas(c.width, c.height); const x = o.getContext('2d');
    x.translate(horizontal ? c.width : 0, vertical ? c.height : 0); x.scale(horizontal ? -1 : 1, vertical ? -1 : 1); x.drawImage(c, 0, 0);
    return o;
  }
  function pad(c, top, right, bottom, left, color = null) {
    const o = newCanvas(c.width + left + right, c.height + top + bottom); const x = o.getContext('2d');
    if (color) { x.fillStyle = color; x.fillRect(0, 0, o.width, o.height); }
    x.drawImage(c, left, top); return o;
  }
  function roundedPath(x, px, py, w, hh, r) {
    r = Math.max(0, Math.min(r, w / 2, hh / 2));
    x.beginPath(); x.moveTo(px + r, py); x.arcTo(px + w, py, px + w, py + hh, r); x.arcTo(px + w, py + hh, px, py + hh, r);
    x.arcTo(px, py + hh, px, py, r); x.arcTo(px, py, px + w, py, r); x.closePath();
  }
  function maskWith(c, drawShape) {
    const o = newCanvas(c.width, c.height); const x = o.getContext('2d');
    drawShape(x, c.width, c.height); x.fillStyle = '#000'; x.fill(); x.globalCompositeOperation = 'source-in'; x.drawImage(c, 0, 0); return o;
  }
  /** Trim borders that match the corner colour (or transparency). */
  function autoTrim(c, tolerance = 10) {
    const d = getData(c).data; const w = c.width, hh = c.height;
    const r0 = d[0], g0 = d[1], b0 = d[2], a0 = d[3];
    const same = i => (a0 < 10 && d[i + 3] < 10) || (Math.abs(d[i] - r0) <= tolerance && Math.abs(d[i + 1] - g0) <= tolerance && Math.abs(d[i + 2] - b0) <= tolerance && Math.abs(d[i + 3] - a0) <= tolerance);
    let top = 0, bottom = hh - 1, left = 0, right = w - 1;
    const rowSame = y => { for (let x = 0; x < w; x++) if (!same((y * w + x) * 4)) return false; return true; };
    const colSame = x => { for (let y = top; y <= bottom; y++) if (!same((y * w + x) * 4)) return false; return true; };
    while (top < bottom && rowSame(top)) top++;
    while (bottom > top && rowSame(bottom)) bottom--;
    while (left < right && colSame(left)) left++;
    while (right > left && colSame(right)) right--;
    return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
  }

  // ---- colours of a picture
  /** Median-cut palette: returns [{rgb:[r,g,b], count}] sorted by count. */
  function palette(c, n = 8, sampleMax = 160000) {
    const d = getData(c).data; const step = Math.max(1, Math.floor(d.length / 4 / sampleMax));
    const px = [];
    for (let i = 0; i < d.length; i += 4 * step) if (d[i + 3] > 127) px.push([d[i], d[i + 1], d[i + 2]]);
    if (!px.length) return [];
    let boxes = [px];
    while (boxes.length < n) {
      let bi = -1, bestRange = -1, bestCh = 0;
      boxes.forEach((b, i) => {
        if (b.length < 2) return;
        for (let ch = 0; ch < 3; ch++) {
          let lo = 255, hi = 0; for (const p of b) { if (p[ch] < lo) lo = p[ch]; if (p[ch] > hi) hi = p[ch]; }
          if (hi - lo > bestRange) { bestRange = hi - lo; bi = i; bestCh = ch; }
        }
      });
      if (bi < 0 || bestRange <= 0) break;
      const b = boxes[bi].sort((p, q) => p[bestCh] - q[bestCh]); const mid = b.length >> 1;
      boxes.splice(bi, 1, b.slice(0, mid), b.slice(mid));
    }
    return boxes.map(b => {
      const s = [0, 0, 0]; for (const p of b) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; }
      return { rgb: s.map(v => Math.round(v / b.length)), count: b.length };
    }).sort((p, q) => q.count - p.count);
  }
  /** Exact colour counts (most used first). */
  function colorCounts(c, limit = 50) {
    const d = getData(c).data; const m = new Map();
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; m.set(k, (m.get(k) || 0) + 1); }
    const total = [...m.values()].reduce((a, b) => a + b, 0) || 1;
    return { unique: m.size, top: [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k, n]) => ({ rgb: [(k >> 16) & 255, (k >> 8) & 255, k & 255], count: n, share: n / total })) };
  }
  function nearest(pal, r, g, b) {
    let best = pal[0], bd = Infinity;
    for (const p of pal) { const dd = (p[0] - r) ** 2 * 0.3 + (p[1] - g) ** 2 * 0.59 + (p[2] - b) ** 2 * 0.11; if (dd < bd) { bd = dd; best = p; } }
    return best;
  }
  const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  /** Map every pixel to the palette with the chosen dithering: none, floyd, atkinson, bayer. */
  function quantize(c, pal, method = 'floyd', strength = 1) {
    const w = c.width, hh = c.height; const id = getData(c); const d = id.data;
    const err = new Float32Array(w * hh * 3);
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x, i = p * 4;
      let r = d[i], g = d[i + 1], b = d[i + 2];
      if (method === 'bayer') { const t = (BAYER4[(y % 4) * 4 + (x % 4)] / 16 - 0.5) * 64 * strength; r += t; g += t; b += t; }
      else if (method !== 'none') { r += err[p * 3]; g += err[p * 3 + 1]; b += err[p * 3 + 2]; }
      const q = nearest(pal, r, g, b);
      d[i] = q[0]; d[i + 1] = q[1]; d[i + 2] = q[2];
      if (method === 'floyd' || method === 'atkinson') {
        const er = (r - q[0]) * strength, eg = (g - q[1]) * strength, eb = (b - q[2]) * strength;
        const spread = method === 'floyd' ? [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]] : [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]];
        for (const [dx, dy, f] of spread) {
          const xx = x + dx, yy = y + dy; if (xx < 0 || xx >= w || yy >= hh) continue;
          const j = (yy * w + xx) * 3; err[j] += er * f; err[j + 1] += eg * f; err[j + 2] += eb * f;
        }
      }
    }
    return putData(c, id);
  }
  function histogram(c) {
    const d = getData(c).data; const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), l = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] === 0) continue; r[d[i]]++; g[d[i + 1]]++; b[d[i + 2]]++; l[Math.round(luma(d[i], d[i + 1], d[i + 2]))]++; }
    return { r, g, b, l };
  }
  function drawHistogram(hist, w = 512, hh = 200, which = ['r', 'g', 'b', 'l']) {
    const c = newCanvas(w, hh); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, hh);
    const colors = { r: 'rgba(220,40,40,0.55)', g: 'rgba(40,160,60,0.55)', b: 'rgba(40,80,220,0.55)', l: 'rgba(0,0,0,0.75)' };
    let max = 1; for (const k of which) for (let i = 0; i < 256; i++) max = Math.max(max, hist[k][i]);
    for (const k of which) {
      x.fillStyle = colors[k]; x.beginPath(); x.moveTo(0, hh);
      for (let i = 0; i < 256; i++) x.lineTo(i / 255 * w, hh - Math.sqrt(hist[k][i] / max) * (hh - 4));
      x.lineTo(w, hh); x.closePath(); x.fill();
    }
    x.strokeStyle = '#000'; x.strokeRect(0.5, 0.5, w - 1, hh - 1);
    return c;
  }
  function equalize(c, perChannel = false) {
    const hst = histogram(c); const total = c.width * c.height;
    const cdfMap = arr => { const m = new Uint8ClampedArray(256); let acc = 0, min = 0; for (let i = 0; i < 256; i++) if (arr[i]) { min = arr[i]; break; } for (let i = 0; i < 256; i++) { acc += arr[i]; m[i] = Math.round((acc - min) / Math.max(1, total - min) * 255); } return m; };
    if (perChannel) { const mr = cdfMap(hst.r), mg = cdfMap(hst.g), mb = cdfMap(hst.b); return eachPixel(c, (d, i) => { d[i] = mr[d[i]]; d[i + 1] = mg[d[i + 1]]; d[i + 2] = mb[d[i + 2]]; }); }
    const ml = cdfMap(hst.l);
    return eachPixel(c, (d, i) => { const L = luma(d[i], d[i + 1], d[i + 2]); const k = L > 0 ? ml[Math.round(L)] / L : 1; d[i] = clamp(d[i] * k); d[i + 1] = clamp(d[i + 1] * k); d[i + 2] = clamp(d[i + 2] * k); });
  }
  /** Displacement warp: fn(x, y) -> [srcX, srcY] (bilinear sampling). */
  function warp(c, fn) {
    const w = c.width, hh = c.height; const src = getData(c).data; const outId = ctxOf(c).createImageData(w, hh); const o = outId.data;
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      const [sx, sy] = fn(x, y); const i = (y * w + x) * 4;
      if (sx < 0 || sy < 0 || sx > w - 1 || sy > hh - 1) { o[i + 3] = 0; continue; }
      const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(hh - 1, y0 + 1); const fx = sx - x0, fy = sy - y0;
      for (let ch = 0; ch < 4; ch++) {
        const a = src[(y0 * w + x0) * 4 + ch], b = src[(y0 * w + x1) * 4 + ch], cc = src[(y1 * w + x0) * 4 + ch], dd = src[(y1 * w + x1) * 4 + ch];
        o[i + ch] = (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + dd * fx) * fy;
      }
    }
    const out = newCanvas(w, hh); putData(out, outId); return out;
  }
  /** Perspective: map the source onto the quad [tl,tr,br,bl] (output size w x h). */
  function homography(src, dst) {
    // solve for H mapping dst -> src (8 unknowns)
    const A = [], B = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = dst[i], [u, v] = src[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
    }
    const n = 8; const M = A.map((r, i) => [...r, B[i]]);
    for (let col = 0; col < n; col++) {
      let piv = col; for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
      [M[col], M[piv]] = [M[piv], M[col]];
      const div = M[col][col] || 1e-12;
      for (let k = col; k <= n; k++) M[col][k] /= div;
      for (let r = 0; r < n; r++) if (r !== col) { const f = M[r][col]; for (let k = col; k <= n; k++) M[r][k] -= f * M[col][k]; }
    }
    const hv = M.map(r => r[n]);
    return (x, y) => { const z = hv[6] * x + hv[7] * y + 1; return [(hv[0] * x + hv[1] * y + hv[2]) / z, (hv[3] * x + hv[4] * y + hv[5]) / z]; };
  }
  function unwarpQuad(c, quad, outW, outH) {
    const map = homography(quad, [[0, 0], [outW, 0], [outW, outH], [0, outH]]);
    const tmp = newCanvas(outW, outH);
    const big = c; const w = big.width, hh = big.height; const src = getData(big).data;
    const outId = ctxOf(tmp).createImageData(outW, outH); const o = outId.data;
    for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) {
      const [sx, sy] = map(x + 0.5, y + 0.5); const i = (y * outW + x) * 4;
      const xi = Math.floor(sx), yi = Math.floor(sy);
      if (xi < 0 || yi < 0 || xi >= w || yi >= hh) continue;
      const j = (yi * w + xi) * 4; o[i] = src[j]; o[i + 1] = src[j + 1]; o[i + 2] = src[j + 2]; o[i + 3] = src[j + 3];
    }
    return putData(tmp, outId);
  }

  function noise(c, amount, mono = true, seed = null) {
    let s = seed || 1234567;
    const rnd = seed == null ? Math.random : () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
    return eachPixel(c, (d, i) => {
      if (mono) { const n = (rnd() - 0.5) * 2 * amount; d[i] = clamp(d[i] + n); d[i + 1] = clamp(d[i + 1] + n); d[i + 2] = clamp(d[i + 2] + n); }
      else { d[i] = clamp(d[i] + (rnd() - 0.5) * 2 * amount); d[i + 1] = clamp(d[i + 1] + (rnd() - 0.5) * 2 * amount); d[i + 2] = clamp(d[i + 2] + (rnd() - 0.5) * 2 * amount); }
    });
  }
  function median(c, radius = 1) {
    const w = c.width, hh = c.height; const src = getData(c).data; const outId = ctxOf(c).createImageData(w, hh); const o = outId.data;
    const R = [], G = [], B = [];
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      R.length = G.length = B.length = 0;
      for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        const xx = Math.min(w - 1, Math.max(0, x + dx)), yy = Math.min(hh - 1, Math.max(0, y + dy)); const j = (yy * w + xx) * 4;
        R.push(src[j]); G.push(src[j + 1]); B.push(src[j + 2]);
      }
      R.sort((a, b) => a - b); G.sort((a, b) => a - b); B.sort((a, b) => a - b);
      const m = R.length >> 1; const i = (y * w + x) * 4;
      o[i] = R[m]; o[i + 1] = G[m]; o[i + 2] = B[m]; o[i + 3] = src[i + 3];
    }
    const out = newCanvas(w, hh); putData(out, outId); return out;
  }
  function pixelate(c, size) {
    size = Math.max(1, Math.round(size)); if (size <= 1) return c;
    const small = resize(c, Math.max(1, c.width / size), Math.max(1, c.height / size), true);
    return resize(small, c.width, c.height, false);
  }
  /** Simple seeded RNG for repeatable random effects */
  function rng(seed = 1) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

  return {
    clamp, ctxOf, getData, putData, eachPixel, lut, rgbToHsl, hslToRgb, rgbToHsv, hsvToRgb, luma, hexToRgb, toHex,
    filter, blur, hasAlpha, convolve, grayscaleData, sobel, resize, crop, rotate, flip, pad, roundedPath, maskWith, autoTrim,
    palette, colorCounts, nearest, quantize, histogram, drawHistogram, equalize, warp, homography, unwarpQuad, noise, median, pixelate, rng,
  };
})();
window.EIFx = EIFx;
