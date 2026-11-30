/* EveryInk tool kit: Draw & generate (QR codes, fractals, L-systems, text pictures, ASCII art,
 * placeholders, graph paper, scrolling text, emoji pictures). */
'use strict';

(() => {
  const K = EIKit;
  const { add, h, newCanvas, post, fileOutToBlob, loadImgUrl, imgToCanvas, renderOutput, btn, optionsForm, saveBlob } = K;
  const F = EIFx;

  // ------------------------------------------------------------------ 5×7 pixel font (also used by text tools)
  const FONT5x7 = {
    A: '0E11111F111111', B: '1E11111E11111E', C: '0E11101010110E', D: '1E11111111111E', E: '1F10101E10101F', F: '1F10101E101010', G: '0E1110171111 0F', H: '1111111F111111',
    I: '0E04040404040E', J: '07020202 02120C', K: '11121418141211', L: '1010101010101F', M: '111B1515111111', N: '11111915131111', O: '0E11111111110E', P: '1E11111E101010',
    Q: '0E111111151 20D', R: '1E11111E141211', S: '0F10100E01011E', T: '1F040404040404', U: '1111111111110E', V: '11111111110A04', W: '1111111515150A', X: '11110A040A1111',
    Y: '1111110A040404', Z: '1F01020408101F', 0: '0E11131519110E', 1: '040C040404040E', 2: '0E11010204081F', 3: '1F02040201110E', 4: '02060A121F0202', 5: '1F101E0101110E',
    6: '0608101E11110E', 7: '1F010204080808', 8: '0E11110E11110E', 9: '0E11110F01020C', ' ': '00000000000000', '.': '00000000000C0C', ',': '000000000C0408', '!': '04040404040004',
    '?': '0E110102040004', '-': '0000001F000000', ':': '000C0C000C0C00', "'": '0C040800000000', '"': '0A0A0A00000000', '/': '00010204081000', '+': '0004041F040400', '=': '00001F001F0000',
    '(': '02040808080402', ')': '08040202020408', '#': '0A0A1F0A1F0A0A', '*': '0004150E150400', _: '0000000000001F', '<': '02040810080402', '>': '08040201020408', '@': '0E11010D15150E',
    '&': '0C121408151 20D', '%': '18190204081303', $: '040F140E051E04', ';': '000C0C000C0408', '[': '0E08080808080E', ']': '0E02020202020E', '|': '04040404040404', '^': '040A1100000000', '~': '000008150200 00',
  };
  for (const k of Object.keys(FONT5x7)) FONT5x7[k] = FONT5x7[k].replace(/\s/g, '');
  function glyph(ch) {
    const g = FONT5x7[ch] ?? FONT5x7[String(ch).toUpperCase()] ?? FONT5x7['?'];
    const rows = []; for (let i = 0; i < 7; i++) rows.push(parseInt(g.slice(i * 2, i * 2 + 2), 16) || 0);
    return rows; // each row: 5 bits, MSB = left
  }
  /** Text -> array of rows of booleans using the 5×7 font. */
  function pixelText(text, spacing = 1) {
    const lines = String(text).split('\n');
    const out = [];
    lines.forEach((line, li) => {
      if (li) for (let s = 0; s < 2; s++) out.push([]);
      const rows = Array.from({ length: 7 }, () => []);
      for (const ch of line) { const g = glyph(ch); for (let r = 0; r < 7; r++) { for (let b = 4; b >= 0; b--) rows[r].push(!!(g[r] >> b & 1)); for (let s = 0; s < spacing; s++) rows[r].push(false); } }
      out.push(...rows);
    });
    return out;
  }
  EIKit.pixelText = pixelText;

  // ------------------------------------------------------------------ L-systems
  const LSYS = {
    dragon: { name: 'Dragon curve (Heighway)', axiom: 'FX', rules: { X: 'X+YF+', Y: '-FX-Y' }, angle: 90, iter: 12, max: 18 },
    twindragon: { name: 'Twin dragon', axiom: 'FX+FX+', rules: { X: 'X+YF', Y: 'FX-Y' }, angle: 90, iter: 11, max: 16 },
    terdragon: { name: 'Terdragon', axiom: 'F', rules: { F: 'F+F-F' }, angle: 120, iter: 7, max: 10 },
    levy: { name: 'Lévy C curve', axiom: 'F', rules: { F: '+F--F+' }, angle: 45, iter: 12, max: 16 },
    koch: { name: 'Koch snowflake', axiom: 'F--F--F', rules: { F: 'F+F--F+F' }, angle: 60, iter: 4, max: 7 },
    antikoch: { name: 'Koch anti-snowflake', axiom: 'F++F++F', rules: { F: 'F+F--F+F' }, angle: 60, iter: 4, max: 7 },
    kochcurve: { name: 'Koch curve', axiom: 'F', rules: { F: 'F+F--F+F' }, angle: 60, iter: 4, max: 7 },
    kochisland: { name: 'Quadratic Koch island', axiom: 'F+F+F+F', rules: { F: 'F+F-F-FF+F+F-F' }, angle: 90, iter: 2, max: 4 },
    cesaro: { name: 'Cesàro fractal', axiom: 'F', rules: { F: 'F+F--F+F' }, angle: 85, iter: 5, max: 7 },
    quadcross: { name: 'Quadratic cross', axiom: 'F+F+F+F', rules: { F: 'F+FF-FF-F-F+F+FF-F-F+F+FF+FF-F' }, angle: 90, iter: 2, max: 3 },
    sierpinski: { name: 'Sierpiński triangle', axiom: 'F-G-G', rules: { F: 'F-G+F+G-F', G: 'GG' }, angle: 120, iter: 6, max: 9 },
    arrowhead: { name: 'Sierpiński arrowhead', axiom: 'A', rules: { A: 'B-A-B', B: 'A+B+A' }, angle: 60, iter: 7, max: 10, draw: 'AB' },
    sierpcurve: { name: 'Sierpiński curve', axiom: 'F--XF--F--XF', rules: { X: 'XF+G+XF--F--XF+G+X' }, angle: 45, iter: 4, max: 6, draw: 'FG' },
    sierpsquare: { name: 'Sierpiński square curve', axiom: 'F+XF+F+XF', rules: { X: 'XF-F+F-XF+F+XF-F+F-X' }, angle: 90, iter: 4, max: 5 },
    hilbert: { name: 'Hilbert curve', axiom: 'A', rules: { A: '+BF-AFA-FB+', B: '-AF+BFB+FA-' }, angle: 90, iter: 5, max: 8 },
    moore: { name: 'Moore curve', axiom: 'LFL+F+LFL', rules: { L: '-RF+LFL+FR-', R: '+LF-RFR-FL+' }, angle: 90, iter: 4, max: 7 },
    peano: { name: 'Peano curve', axiom: 'X', rules: { X: 'XFYFX+F+YFXFY-F-XFYFX', Y: 'YFXFY-F-XFYFX+F+YFXFY' }, angle: 90, iter: 3, max: 5 },
    gosper: { name: 'Gosper curve (flowsnake)', axiom: 'A', rules: { A: 'A-B--B+A++AA+B-', B: '+A-BB--B-A++A+B' }, angle: 60, iter: 4, max: 6, draw: 'AB' },
    hexgosper: { name: 'Gosper island', axiom: 'X+X+X+X+X+X', rules: { X: 'X+YF++YF-FX--FXFX-YF+', Y: '-FX+YFYF++YF+FX--FX-Y' }, angle: 60, iter: 3, max: 4 },
    vicsek: { name: 'Vicsek fractal', axiom: 'F-F-F-F', rules: { F: 'F-F+F+F-F' }, angle: 90, iter: 4, max: 6 },
    tsquare: { name: 'T-square curve', axiom: 'F+F+F+F', rules: { F: 'F+F-F-F+F' }, angle: 90, iter: 4, max: 6 },
    triflake: { name: 'Triflake curve', axiom: 'F++F++F', rules: { F: 'F+F--F+F' }, angle: 60, iter: 3, max: 6 },
    pentaplexity: { name: 'Pentaplexity', axiom: 'F++F++F++F++F', rules: { F: 'F++F++F|F-F++F' }, angle: 36, iter: 3, max: 4 },
    crystal: { name: 'Crystal', axiom: 'F+F+F+F', rules: { F: 'FF+F++F+F' }, angle: 90, iter: 4, max: 5 },
    board: { name: 'Board', axiom: 'F+F+F+F', rules: { F: 'FF+F+F+F+FF' }, angle: 90, iter: 4, max: 5 },
    plant: { name: 'Fractal plant', axiom: 'X', rules: { X: 'F+[[X]-X]-F[-FX]+X', F: 'FF' }, angle: 25, iter: 5, max: 7, start: -65 },
    bush: { name: 'Bush', axiom: 'F', rules: { F: 'FF+[+F-F-F]-[-F+F+F]' }, angle: 22.5, iter: 4, max: 5, start: -90 },
    sticks: { name: 'Sticks', axiom: 'X', rules: { X: 'F[+X]F[-X]+X', F: 'FF' }, angle: 20, iter: 6, max: 8, start: -90 },
    weed: { name: 'Weed', axiom: 'F', rules: { F: 'F[+F]F[-F]F' }, angle: 25.7, iter: 4, max: 6, start: -90 },
    fibword: { name: 'Fibonacci word fractal', custom: 'fibword', iter: 16, max: 22 },
    zorder: { name: 'Z-order (Morton) curve', custom: 'zorder', iter: 4, max: 7 },
  };
  function expand(sys, n) {
    let s = sys.axiom;
    for (let i = 0; i < n; i++) { let t = ''; for (const ch of s) t += sys.rules[ch] ?? ch; s = t; if (s.length > 3e6) throw new Error('Too many steps: lower the number of iterations.'); }
    return s;
  }
  function turtle(str, angle, drawChars = 'FG', start = 0) {
    const segs = []; let x = 0, y = 0, a = start * Math.PI / 180; const st = []; const da = angle * Math.PI / 180;
    for (const ch of str) {
      if (drawChars.includes(ch)) { const nx = x + Math.cos(a), ny = y + Math.sin(a); segs.push([x, y, nx, ny]); x = nx; y = ny; }
      else if (ch === 'f') { x += Math.cos(a); y += Math.sin(a); }
      else if (ch === '+') a += da; else if (ch === '-') a -= da; else if (ch === '|') a += Math.PI;
      else if (ch === '[') st.push([x, y, a]); else if (ch === ']') [x, y, a] = st.pop() || [0, 0, 0];
    }
    return segs;
  }
  function fibWordSegs(n) {
    let a = '1', b = '0'; for (let i = 0; i < n; i++) [a, b] = [b, b + a];
    const w = b.slice(0, 200000); const segs = []; let x = 0, y = 0, dir = 0; const D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    for (let k = 0; k < w.length; k++) { const nx = x + D[dir][0], ny = y + D[dir][1]; segs.push([x, y, nx, ny]); x = nx; y = ny; if (w[k] === '0') dir = (k + 1) % 2 === 0 ? (dir + 1) % 4 : (dir + 3) % 4; }
    return segs;
  }
  function zorderSegs(n) {
    const N = 1 << n; const pts = [];
    for (let i = 0; i < N * N; i++) { let x = 0, y = 0; for (let b = 0; b < n; b++) { x |= ((i >> (2 * b)) & 1) << b; y |= ((i >> (2 * b + 1)) & 1) << b; } pts.push([x, y]); }
    return pts.slice(1).map((p, i) => [pts[i][0], pts[i][1], p[0], p[1]]);
  }
  function drawSegs(segs, o) {
    const W = o.size, H = o.size; const xs = segs.flatMap(s => [s[0], s[2]]), ys = segs.flatMap(s => [s[1], s[3]]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const pad = W * 0.05; const k = Math.min((W - 2 * pad) / Math.max(1e-9, maxX - minX), (H - 2 * pad) / Math.max(1e-9, maxY - minY));
    const ox = (W - (maxX - minX) * k) / 2 - minX * k, oy = (H - (maxY - minY) * k) / 2 - minY * k;
    const c = newCanvas(W, H); const x = c.getContext('2d');
    if (!o.transparent) { x.fillStyle = o.bg; x.fillRect(0, 0, W, H); }
    x.lineWidth = o.width; x.lineCap = 'round'; x.lineJoin = 'round';
    const n = segs.length; const grad = o.colorMode === 'gradient';
    const [r1, g1, b1] = F.hexToRgb(o.color), [r2, g2, b2] = F.hexToRgb(o.color2);
    const chunk = grad ? Math.max(1, Math.ceil(n / 256)) : n;
    let path = []; let svgPaths = [];
    for (let i = 0; i < n; i += chunk) {
      const t = i / Math.max(1, n - 1);
      const col = grad ? `rgb(${Math.round(r1 + (r2 - r1) * t)},${Math.round(g1 + (g2 - g1) * t)},${Math.round(b1 + (b2 - b1) * t)})` : o.color;
      x.strokeStyle = col; x.beginPath(); let d = '';
      for (let j = i; j < Math.min(n, i + chunk); j++) { const s = segs[j]; const a = [s[0] * k + ox, s[1] * k + oy], b = [s[2] * k + ox, s[3] * k + oy]; x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); if (n < 60000) d += `M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}`; }
      x.stroke(); if (d) svgPaths.push(`<path d="${d}" stroke="${col}"/>`);
    }
    const svg = n < 60000 ? `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${o.transparent ? '' : `<rect width="100%" height="100%" fill="${o.bg}"/>`}<g fill="none" stroke-width="${o.width}" stroke-linecap="round">${svgPaths.join('')}</g></svg>` : null;
    return { canvas: c, svg, note: `${n.toLocaleString()} line segments` };
  }
  const DRAW_OPTS = [
    { key: 'size', label: 'Picture size (px)', type: 'number', default: 900, min: 100, max: 6000 },
    { key: 'width', label: 'Line width', type: 'range', min: 0.5, max: 10, step: 0.5, default: 1.5 },
    { key: 'colorMode', label: 'Line colour', type: 'select', choices: [['solid', 'One colour'], ['gradient', 'Gradient along the line']], default: 'gradient' },
    { key: 'color', label: 'Colour', type: 'color', default: '#000000' },
    { key: 'color2', label: 'Second colour', type: 'color', default: '#2563eb', show: o => o.colorMode === 'gradient' },
    { key: 'bg', label: 'Background', type: 'color', default: '#ffffff' },
    { key: 'transparent', label: 'Transparent background', type: 'check', default: false },
  ];

  // ------------------------------------------------------------------ recursive fractals
  function recursive(kind, o) {
    const S = o.size; const c = newCanvas(S, S); const x = c.getContext('2d');
    if (!o.transparent) { x.fillStyle = o.bg; x.fillRect(0, 0, S, S); }
    x.strokeStyle = o.color; x.fillStyle = o.color; x.lineWidth = o.width; x.lineCap = 'round';
    const n = o.depth; const col = t => { const [r1, g1, b1] = F.hexToRgb(o.color), [r2, g2, b2] = F.hexToRgb(o.color2); return `rgb(${Math.round(r1 + (r2 - r1) * t)},${Math.round(g1 + (g2 - g1) * t)},${Math.round(b1 + (b2 - b1) * t)})`; };
    if (kind === 'canopy' || kind === 'vtree') {
      const branch = (px, py, len, ang, d) => {
        if (d > n) return; const nx = px + Math.cos(ang) * len, ny = py + Math.sin(ang) * len;
        x.strokeStyle = col(d / n); x.lineWidth = Math.max(0.5, o.width * (n - d + 1) / 2); x.beginPath(); x.moveTo(px, py); x.lineTo(nx, ny); x.stroke();
        const sp = (kind === 'vtree' ? 25 : o.angle) * Math.PI / 180; branch(nx, ny, len * o.ratio, ang - sp, d + 1); branch(nx, ny, len * o.ratio, ang + sp, d + 1);
      };
      branch(S / 2, S * 0.95, S * 0.27, -Math.PI / 2, 0);
    } else if (kind === 'pythagoras') {
      const sq = (px, py, side, ang, d) => {
        if (d > n) return; x.save(); x.translate(px, py); x.rotate(ang); x.fillStyle = col(d / n); x.fillRect(0, -side, side, side); x.restore();
        const a = o.angle * Math.PI / 180; const s1 = side * Math.cos(a), s2 = side * Math.sin(a);
        const tx = px + Math.cos(ang - Math.PI / 2) * side, ty = py + Math.sin(ang - Math.PI / 2) * side;
        sq(tx, ty, s1, ang - a, d + 1);
        const rx = tx + Math.cos(ang - a) * s1, ry = ty + Math.sin(ang - a) * s1; sq(rx, ry, s2, ang - a + Math.PI / 2, d + 1);
      };
      sq(S * 0.42, S * 0.97, S * 0.15, 0, 0);
    } else if (kind === 'hfractal') {
      const H = (cx, cy, len, d) => { if (d > n) return; const l = len / 2; x.strokeStyle = col(d / n); x.beginPath(); x.moveTo(cx - l, cy - l); x.lineTo(cx - l, cy + l); x.moveTo(cx + l, cy - l); x.lineTo(cx + l, cy + l); x.moveTo(cx - l, cy); x.lineTo(cx + l, cy); x.stroke(); const nl = len / Math.SQRT2; [[-l, -l], [-l, l], [l, -l], [l, l]].forEach(([dx, dy]) => H(cx + dx, cy + dy, nl, d + 1)); };
      H(S / 2, S / 2, S * 0.45, 0);
    } else if (kind === 'carpet') {
      const C = (px, py, s, d) => { if (d >= n) { x.fillRect(px, py, s, s); return; } const t = s / 3; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (!(i === 1 && j === 1)) C(px + i * t, py + j * t, t, d + 1); };
      C(S * 0.05, S * 0.05, S * 0.9, 0);
    } else if (kind === 'sieve') {
      const T = (ax, ay, bx, by, cx2, cy2, d) => { if (d >= n) { x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, by); x.lineTo(cx2, cy2); x.closePath(); x.fill(); return; } const m = (p, q) => (p + q) / 2; T(ax, ay, m(ax, bx), m(ay, by), m(ax, cx2), m(ay, cy2), d + 1); T(m(ax, bx), m(ay, by), bx, by, m(bx, cx2), m(by, cy2), d + 1); T(m(ax, cx2), m(ay, cy2), m(bx, cx2), m(by, cy2), cx2, cy2, d + 1); };
      T(S / 2, S * 0.07, S * 0.04, S * 0.93, S * 0.96, S * 0.93, 0);
    } else if (kind === 'cantor') {
      const rows = n + 1; const hh = S * 0.9 / rows;
      const L = (a, b, d) => { x.fillStyle = col(d / n); x.fillRect(a, S * 0.05 + d * hh, b - a, hh * 0.55); if (d >= n) return; const t = (b - a) / 3; L(a, a + t, d + 1); L(b - t, b, d + 1); };
      L(S * 0.03, S * 0.97, 0);
    } else if (kind === 'cantordust') {
      const D = (px, py, s, d) => { if (d >= n) { x.fillRect(px, py, s, s); return; } const t = s / 3; for (const i of [0, 2]) for (const j of [0, 2]) D(px + i * t, py + j * t, t, d + 1); };
      D(S * 0.05, S * 0.05, S * 0.9, 0);
    } else if (kind === 'vicsekbox') {
      const V = (px, py, s, d) => { if (d >= n) { x.fillRect(px, py, s, s); return; } const t = s / 3; for (const [i, j] of [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]]) V(px + i * t, py + j * t, t, d + 1); };
      V(S * 0.05, S * 0.05, S * 0.9, 0);
    } else if (kind === 'tsquarebox') {
      const T = (cx, cy, s, d) => { if (d > n) return; x.fillStyle = col(d / n); x.fillRect(cx - s / 2, cy - s / 2, s, s); for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) T(cx + dx * s / 2, cy + dy * s / 2, s / 2, d + 1); };
      T(S / 2, S / 2, S * 0.45, 0);
    } else if (kind.endsWith('flake')) {
      const k = { hexaflake: 6, pentaflake: 5, flake4: 4 }[kind] || 6; const ratio = k === 6 ? 1 / 3 : k === 5 ? 1 / (1 + 2 * Math.cos(Math.PI / 5)) : 1 / 3;
      const poly = (cx, cy, r) => { x.beginPath(); for (let i = 0; i < k; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / k; x.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } x.closePath(); x.fill(); };
      const Fl = (cx, cy, r, d) => { if (d >= n) { x.fillStyle = col((cx / S + cy / S) / 2); poly(cx, cy, r); return; } const nr = r * ratio; const dist = r - nr; for (let i = 0; i < k; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / k; Fl(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, nr, d + 1); } if (k === 6) Fl(cx, cy, nr, d + 1); };
      Fl(S / 2, S / 2, S * 0.47, 0);
    } else if (kind === 'mcworter') {
      const P = (px, py, len, ang, d) => { if (d >= n) { x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); x.stroke(); return; } const l = len / (2 + 2 * Math.cos(36 * Math.PI / 180)); let cx = px, cy = py; for (const t of [0, 36, -72, -72, 108]) { ang += t * Math.PI / 180; P(cx, cy, l, ang, d + 1); cx += Math.cos(ang) * l; cy += Math.sin(ang) * l; } };
      for (let i = 0; i < 5; i++) P(S / 2, S / 2, S * 0.46, i * 72 * Math.PI / 180 - Math.PI / 2, 0);
    }
    return { canvas: c, filename: `${kind}.png` };
  }

  // ------------------------------------------------------------------ ASCII art
  const RAMPS = { standard: '@%#*+=-:. ', detailed: '$@B%8&WM#*oahkbdpqwmZO0QLCJUYXzcvunxrjft/\\|()1{}[]?-_+~<>i!lI;:,"^`\'. ', blocks: '█▓▒░ ', simple: '#+-. ', binary: '10 ' };

  add('draw', [
    {
      id: 'qr', group: 'Codes', name: 'QR code generator', type: 'gen',
      desc: 'QR codes for links, text, Wi-Fi logins, email, phone, SMS and contact cards, as PNG or SVG.',
      keywords: 'qr code generator barcode wifi vcard link url',
      options: [
        { key: 'kind', label: 'Contents', type: 'select', choices: [['text', 'Link or text'], ['wifi', 'Wi-Fi login'], ['email', 'Email'], ['tel', 'Phone number'], ['sms', 'Text message'], ['vcard', 'Contact card'], ['geo', 'Map location']], default: 'text' },
        { key: 'text', label: 'Link or text', type: 'textarea', rows: 2, default: 'https://example.com', show: o => o.kind === 'text' },
        { key: 'ssid', label: 'Network name', type: 'text', default: '', show: o => o.kind === 'wifi' },
        { key: 'pass', label: 'Password', type: 'text', default: '', show: o => o.kind === 'wifi' },
        { key: 'sec', label: 'Security', type: 'select', choices: [['WPA', 'WPA / WPA2 / WPA3'], ['WEP', 'WEP'], ['nopass', 'None']], default: 'WPA', show: o => o.kind === 'wifi' },
        { key: 'to', label: 'Email / phone number', type: 'text', default: '', show: o => ['email', 'tel', 'sms'].includes(o.kind) },
        { key: 'subject', label: 'Subject', type: 'text', default: '', show: o => o.kind === 'email' },
        { key: 'body', label: 'Message', type: 'textarea', rows: 2, default: '', show: o => o.kind === 'email' || o.kind === 'sms' },
        { key: 'name', label: 'Name', type: 'text', default: '', show: o => o.kind === 'vcard' },
        { key: 'org', label: 'Company', type: 'text', default: '', show: o => o.kind === 'vcard' },
        { key: 'phone', label: 'Phone', type: 'text', default: '', show: o => o.kind === 'vcard' },
        { key: 'mail', label: 'Email', type: 'text', default: '', show: o => o.kind === 'vcard' },
        { key: 'url', label: 'Website', type: 'text', default: '', show: o => o.kind === 'vcard' },
        { key: 'lat', label: 'Latitude', type: 'text', default: '51.5007', show: o => o.kind === 'geo' },
        { key: 'lon', label: 'Longitude', type: 'text', default: '-0.1246', show: o => o.kind === 'geo' },
        { key: 'error', label: 'Damage tolerance', type: 'select', choices: [['l', 'Low (7%)'], ['m', 'Medium (15%)'], ['q', 'Quartile (25%)'], ['h', 'High (30%, for logos)']], default: 'm' },
        { key: 'scale', label: 'Module size (px)', type: 'range', min: 2, max: 40, default: 12 },
        { key: 'border', label: 'Quiet zone (modules)', type: 'range', min: 0, max: 8, default: 4 },
        { key: 'dark', label: 'Dark colour', type: 'color', default: '#000000' },
        { key: 'light', label: 'Light colour', type: 'color', default: '#ffffff' },
        { key: 'transparent', label: 'Transparent background', type: 'check', default: false },
      ],
      async run(o) {
        const esc = s => String(s || '').replace(/([\\;,:"])/g, '\\$1');
        const text = { text: o.text, wifi: `WIFI:T:${o.sec};S:${esc(o.ssid)};P:${esc(o.pass)};;`, email: `mailto:${o.to}?subject=${encodeURIComponent(o.subject)}&body=${encodeURIComponent(o.body)}`, tel: `tel:${o.to}`, sms: `SMSTO:${o.to}:${o.body}`, geo: `geo:${o.lat},${o.lon}`,
          vcard: `BEGIN:VCARD\nVERSION:3.0\nFN:${o.name}\nORG:${o.org}\nTEL:${o.phone}\nEMAIL:${o.mail}\nURL:${o.url}\nEND:VCARD` }[o.kind];
        if (!text || !text.trim()) return { note: 'Fill in the contents above.' };
        const base = { text, error: o.error, scale: o.scale, border: o.border, dark: o.dark, light: o.transparent ? 'transparent' : o.light };
        const png = await post('/api/kit/qr', { ...base, format: 'png' });
        const svg = await post('/api/kit/qr', { ...base, format: 'svg' });
        const c = imgToCanvas(await loadImgUrl(`data:image/png;base64,${png.file.base64_data}`));
        return { canvas: c, svg: atob(svg.file.base64_data), filename: 'qr_code.png', noJpg: o.transparent, note: `Version ${png.version}, ${png.modules} × ${png.modules} modules, error correction ${String(png.ecc).toUpperCase()}` };
      },
    },
    {
      id: 'fractal', group: 'Fractals & curves', name: 'Fractal curves', type: 'gen',
      desc: 'Dragon, Koch snowflake, Sierpiński, Hilbert, Peano, Moore, Gosper, Lévy, plants and more, as PNG or SVG.',
      keywords: 'fractal dragon curve koch snowflake sierpinski triangle arrowhead hilbert peano moore gosper flowsnake levy c curve cesaro vicsek t-square triflake terdragon twindragon quadratic koch island fibonacci word fractal z-order morton plant bush',
      options: [
        { key: 'preset', label: 'Fractal', type: 'select', choices: Object.entries(LSYS).map(([k, v]) => [k, v.name]), default: 'dragon' },
        { key: 'iter', label: 'Detail (iterations)', type: 'range', min: 0, max: 22, default: 0, help: '0 uses a good default for the chosen fractal' },
        ...DRAW_OPTS,
      ],
      run(o) {
        const sys = LSYS[o.preset]; const n = Math.min(sys.max, o.iter || sys.iter);
        const segs = sys.custom === 'fibword' ? fibWordSegs(n) : sys.custom === 'zorder' ? zorderSegs(n) : turtle(expand(sys, n), sys.angle, sys.draw || 'FG', sys.start || 0);
        const r = drawSegs(segs, o); r.filename = `${o.preset}.png`; r.note = `${sys.name}, ${n} iterations, ${r.note}`; return r;
      },
    },
    {
      id: 'fractal-shapes', group: 'Fractals & curves', name: 'Fractal trees & shapes', type: 'gen',
      desc: 'Canopy tree, Pythagoras tree, H-fractal, Sierpiński carpet and sieve, Cantor set and dust, hexaflake, pentaflake, McWorter dendrite.',
      keywords: 'fractal tree canopy pythagoras tree h fractal sierpinski carpet sieve cantor set cantor dust hexaflake pentaflake vicsek t-square mcworter dendrite v-tree',
      options: [
        { key: 'kind', label: 'Shape', type: 'select', choices: [['canopy', 'Fractal canopy tree'], ['vtree', 'V-tree'], ['pythagoras', 'Pythagoras tree'], ['hfractal', 'H-fractal'], ['carpet', 'Sierpiński carpet'], ['sieve', 'Sierpiński sieve'], ['cantor', 'Cantor set'], ['cantordust', 'Cantor dust'], ['vicsekbox', 'Vicsek box'], ['tsquarebox', 'T-square'], ['hexaflake', 'Hexaflake'], ['pentaflake', 'Pentaflake'], ['mcworter', 'McWorter dendrite']], default: 'canopy' },
        { key: 'depth', label: 'Depth', type: 'range', min: 1, max: 12, default: 9 },
        { key: 'angle', label: 'Branch angle', type: 'range', min: 5, max: 85, default: 25, unit: '°', show: o => ['canopy', 'pythagoras'].includes(o.kind) },
        { key: 'ratio', label: 'Branch shrink', type: 'range', min: 0.4, max: 0.85, step: 0.01, default: 0.72, show: o => o.kind === 'canopy' || o.kind === 'vtree' },
        ...DRAW_OPTS.map(d => (d.key === 'color2' ? { ...d, show: undefined } : d)).filter(d => d.key !== 'colorMode'),
      ],
      run(o) { const lim = { carpet: 6, cantordust: 7, vicsekbox: 6, hexaflake: 5, pentaflake: 5, sieve: 9, tsquarebox: 8, mcworter: 5, hfractal: 11 }[o.kind]; return recursive(o.kind, { ...o, depth: lim ? Math.min(lim, o.depth) : o.depth }); },
    },
    {
      id: 'lsystem', group: 'Fractals & curves', name: 'L-system generator', type: 'gen',
      desc: 'Write your own Lindenmayer system: axiom, rules and angle, drawn by a turtle.',
      keywords: 'l-system lindenmayer turtle graphics rules axiom generator visualize',
      options: [
        { key: 'axiom', label: 'Axiom (start)', type: 'text', default: 'X' },
        { key: 'rules', label: 'Rules (one per line, like X=F+[[X]-X]-F[-FX]+X)', type: 'textarea', rows: 3, default: 'X=F+[[X]-X]-F[-FX]+X\nF=FF' },
        { key: 'angle', label: 'Turn angle (°)', type: 'number', default: 25 },
        { key: 'start', label: 'Start heading (°)', type: 'number', default: -65 },
        { key: 'iter', label: 'Iterations', type: 'range', min: 0, max: 12, default: 5 },
        { key: 'drawChars', label: 'Letters that draw a line', type: 'text', default: 'FG' },
        ...DRAW_OPTS,
      ],
      run(o) {
        const rules = {}; String(o.rules).split(/\n|;/).forEach(l => { const m = /^\s*(\S)\s*(?:=|->|→)\s*(.*)$/.exec(l); if (m) rules[m[1]] = m[2].replace(/\s/g, ''); });
        const str = expand({ axiom: o.axiom.replace(/\s/g, ''), rules }, o.iter);
        const segs = turtle(str, o.angle, o.drawChars || 'F', o.start);
        if (!segs.length) return { error: 'Nothing to draw. Use F (or your drawing letters) in the axiom or rules.' };
        const r = drawSegs(segs, o); r.note = `${str.length.toLocaleString()} symbols, ${r.note}`; return r;
      },
    },

    // ---------------------------------------------------------------- text pictures
    {
      id: 'text-to-image', group: 'Text pictures', name: 'Text to picture', type: 'text',
      desc: 'Turn text into a PNG: font, size, colours, padding, alignment and line spacing.',
      keywords: 'text to image convert text to png picture render words list to image numbers to image',
      sample: 'Hello from EveryInk\nBlack ink on white paper.',
      options: [
        { key: 'font', label: 'Font', type: 'select', choices: [...EIKit.imageHelpers.FONTS, ['pixel', '5×7 pixel font']], default: 'Segoe UI, sans-serif' },
        { key: 'size', label: 'Text size (px)', type: 'number', default: 48, min: 4, max: 600 },
        { key: 'bold', label: 'Bold', type: 'check', default: false },
        { key: 'italic', label: 'Italic', type: 'check', default: false },
        { key: 'color', label: 'Text colour', type: 'color', default: '#000000' },
        { key: 'bg', label: 'Background', type: 'color', default: '#ffffff' },
        { key: 'transparent', label: 'Transparent background', type: 'check', default: false },
        { key: 'pad', label: 'Padding (px)', type: 'number', default: 40, min: 0 },
        { key: 'align', label: 'Align', type: 'select', choices: [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], default: 'left' },
        { key: 'lh', label: 'Line spacing', type: 'range', min: 0.8, max: 3, step: 0.05, default: 1.3 },
        { key: 'wrap', label: 'Wrap at width (px, 0 = no wrap)', type: 'number', default: 0, min: 0 },
        { key: 'stroke', label: 'Outline width', type: 'number', default: 0, min: 0 },
        { key: 'strokeColor', label: 'Outline colour', type: 'color', default: '#ffffff', show: o => o.stroke > 0 },
      ],
      run(text, o) {
        if (!text) return '';
        if (o.font === 'pixel') {
          const rows = pixelText(text); const s = Math.max(1, Math.round(o.size / 7)); const W = Math.max(1, ...rows.map(r => r.length)), H = rows.length;
          const c = newCanvas(W * s + o.pad * 2, H * s + o.pad * 2); const x = c.getContext('2d'); if (!o.transparent) { x.fillStyle = o.bg; x.fillRect(0, 0, c.width, c.height); }
          x.fillStyle = o.color; rows.forEach((r, y) => r.forEach((on, xx) => { if (on) x.fillRect(o.pad + xx * s, o.pad + y * s, s, s); }));
          return { canvas: c, filename: 'text.png', noJpg: o.transparent };
        }
        const m = newCanvas(1, 1).getContext('2d'); const font = `${o.italic ? 'italic ' : ''}${o.bold ? '700 ' : ''}${o.size}px ${o.font}`; m.font = font;
        let lines = text.split('\n');
        if (o.wrap > 0) lines = lines.flatMap(line => { const out = []; let cur = ''; for (const w of line.split(/(\s+)/)) { const t = cur + w; if (m.measureText(t).width > o.wrap && cur.trim()) { out.push(cur.trimEnd()); cur = w.trimStart(); } else cur = t; } out.push(cur); return out; });
        const lh = o.size * o.lh; const W = Math.ceil(Math.max(...lines.map(l => m.measureText(l).width), 1) + o.pad * 2 + o.stroke * 2); const H = Math.ceil(lines.length * lh + o.pad * 2);
        const c = newCanvas(W, H); const x = c.getContext('2d'); if (!o.transparent) { x.fillStyle = o.bg; x.fillRect(0, 0, W, H); }
        x.font = font; x.textBaseline = 'middle'; x.textAlign = o.align; x.lineJoin = 'round';
        const px = o.align === 'left' ? o.pad + o.stroke : o.align === 'right' ? W - o.pad - o.stroke : W / 2;
        lines.forEach((l, i) => { const y = o.pad + lh * (i + 0.5); if (o.stroke) { x.lineWidth = o.stroke * 2; x.strokeStyle = o.strokeColor; x.strokeText(l, px, y); } x.fillStyle = o.color; x.fillText(l, px, y); });
        return { canvas: c, filename: 'text.png', noJpg: o.transparent };
      },
    },
    {
      id: 'ascii-banner', group: 'Text pictures', name: 'Text to ASCII art', type: 'text',
      desc: 'Big banner letters made of characters, for code comments, READMEs and chat.',
      keywords: 'ascii art text banner figlet big letters convert text to ascii art',
      sample: 'EVERYINK',
      options: [
        { key: 'ch', label: 'Draw with', type: 'select', choices: [['#', '#'], ['█', '█ (solid block)'], ['*', '*'], ['@', '@'], ['letter', 'The letter itself'], ['custom', 'My own character']], default: '█' },
        { key: 'custom', label: 'Character', type: 'text', default: 'o', show: o => o.ch === 'custom' },
        { key: 'empty', label: 'Background character', type: 'select', choices: [[' ', 'Space'], ['.', '.'], ['░', '░']], default: ' ' },
        { key: 'scale', label: 'Size', type: 'range', min: 1, max: 4, default: 1, fmt: v => `${v}×` },
        { key: 'shadow', label: 'Drop shadow', type: 'check', default: false },
      ],
      run(text, o) {
        const lines = String(text).split('\n').map(l => l.slice(0, 60));
        const out = [];
        for (const line of lines) {
          if (!line) { out.push(''); continue; }
          const rows = Array.from({ length: 7 }, () => '');
          for (const chr of line) { const g = glyph(chr); const ink = o.ch === 'letter' ? (chr === ' ' ? ' ' : chr) : o.ch === 'custom' ? (o.custom || '#')[0] : o.ch; for (let r = 0; r < 7; r++) { let s = ''; for (let b = 4; b >= 0; b--) s += (g[r] >> b & 1 ? ink : o.empty).repeat(o.scale); rows[r] += s + o.empty.repeat(o.scale); } }
          let block = rows.flatMap(r => Array(o.scale).fill(r));
          if (o.shadow) { const W = block[0].length + 1; const grid = block.map(r => (r + ' ').split('')); grid.push(Array(W).fill(' ')); block.forEach((r, y) => r.split('').forEach((c, x) => { if (c !== o.empty && c !== ' ' && grid[y + 1][x + 1] !== c) grid[y + 1][x + 1] = grid[y + 1][x + 1] === o.empty || grid[y + 1][x + 1] === ' ' ? '░' : grid[y + 1][x + 1]; })); block = grid.map(r => r.join('')); }
          out.push(...block.map(r => r.replace(/\s+$/, '')), '');
        }
        return out.join('\n').replace(/\n+$/, '');
      },
    },
    {
      id: 'image-to-ascii', group: 'Text pictures', name: 'Picture to ASCII art', type: 'image', multi: false,
      desc: 'Turn a photo into text characters, plain or coloured, and save as text or a picture.',
      keywords: 'image to ascii art photo to text characters ansi',
      options: [
        { key: 'cols', label: 'Characters across', type: 'range', min: 20, max: 300, default: 100 },
        { key: 'ramp', label: 'Characters', type: 'select', choices: [['standard', 'Standard @%#*+=-:.'], ['detailed', 'Detailed (70 levels)'], ['blocks', 'Blocks █▓▒░'], ['simple', 'Simple #+-.'], ['binary', '1 and 0']], default: 'standard' },
        { key: 'invert', label: 'Light text on dark', type: 'check', default: false },
        { key: 'color', label: 'Coloured picture', type: 'check', default: false },
        { key: 'contrast', label: 'Contrast', type: 'range', min: 0.5, max: 3, step: 0.1, default: 1.2 },
      ],
      apply(c, o, info) {
        if (!info.preview) return c;
        const ramp = RAMPS[o.ramp]; const rows = Math.round(o.cols * c.height / c.width * 0.5);
        const small = F.resize(c, o.cols, rows, true); const d = F.getData(small).data; const lines = [];
        for (let y = 0; y < rows; y++) { let s = ''; for (let x = 0; x < o.cols; x++) { const i = (y * o.cols + x) * 4; let l = F.luma(d[i], d[i + 1], d[i + 2]) / 255; if (d[i + 3] < 128) l = 1; l = Math.min(1, Math.max(0, (l - 0.5) * o.contrast + 0.5)); if (o.invert) l = 1 - l; s += ramp[Math.min(ramp.length - 1, Math.floor(l * ramp.length))]; } lines.push(s); }
        const text = lines.join('\n');
        const fs = 12; const cw = fs * 0.6; const pic = newCanvas(o.cols * cw + 20, rows * fs + 20); const x = pic.getContext('2d');
        x.fillStyle = o.invert ? '#000' : '#fff'; x.fillRect(0, 0, pic.width, pic.height); x.font = `${fs}px Consolas, monospace`; x.textBaseline = 'top';
        lines.forEach((l, yy) => { for (let xx = 0; xx < l.length; xx++) { if (o.color) { const i = (yy * o.cols + xx) * 4; x.fillStyle = `rgb(${d[i]},${d[i + 1]},${d[i + 2]})`; } else x.fillStyle = o.invert ? '#fff' : '#000'; x.fillText(l[xx], 10 + xx * cw, 10 + yy * fs); } });
        return { canvas: c, extra: { text, canvas: pic, filename: `${K.stemOf(info.name)}_ascii.png` } };
      },
    },
    {
      id: 'ascii-to-image', group: 'Text pictures', name: 'ASCII art to picture', type: 'text',
      desc: 'Render ASCII art or any monospaced text as a crisp picture.',
      keywords: 'convert ascii art to image render monospace text png',
      sample: '  /\\_/\\\n ( o.o )\n  > ^ <',
      options: [
        { key: 'size', label: 'Text size (px)', type: 'number', default: 24, min: 4 },
        { key: 'color', label: 'Text colour', type: 'color', default: '#000000' },
        { key: 'bg', label: 'Background', type: 'color', default: '#ffffff' },
        { key: 'pad', label: 'Padding', type: 'number', default: 20, min: 0 },
      ],
      run(text, o) {
        if (!text) return ''; const lines = text.split('\n'); const cw = o.size * 0.6, lh = o.size * 1.2;
        const c = newCanvas(Math.max(...lines.map(l => [...l].length)) * cw + o.pad * 2, lines.length * lh + o.pad * 2); const x = c.getContext('2d');
        x.fillStyle = o.bg; x.fillRect(0, 0, c.width, c.height); x.fillStyle = o.color; x.font = `${o.size}px Consolas, "Cascadia Mono", monospace`; x.textBaseline = 'top';
        lines.forEach((l, i) => [...l].forEach((ch, j) => x.fillText(ch, o.pad + j * cw, o.pad + i * lh)));
        return { canvas: c, filename: 'ascii.png' };
      },
    },
    {
      id: 'emoji-to-image', group: 'Text pictures', name: 'Emoji to picture', type: 'text',
      desc: 'Any emoji or symbol as a transparent PNG at the size you need.',
      keywords: 'convert emoji to image png emoji picture icon unicode to image',
      sample: '🦊',
      options: [{ key: 'size', label: 'Size (px)', type: 'select', choices: [['64', '64'], ['128', '128'], ['256', '256'], ['512', '512'], ['1024', '1024']], default: '512' }, { key: 'bg', label: 'Background', type: 'select', choices: [['transparent', 'Transparent'], ['#ffffff', 'White'], ['#000000', 'Black']], default: 'transparent' }],
      run(text, o) {
        const t = [...(text.trim() || '🙂')].slice(0, 8).join(''); const S = parseInt(o.size, 10); const c = newCanvas(S * Math.max(1, [...t].length > 2 ? [...t].length / 2 : 1), S); const x = c.getContext('2d');
        if (o.bg !== 'transparent') { x.fillStyle = o.bg; x.fillRect(0, 0, c.width, c.height); }
        x.font = `${S * 0.82}px "Segoe UI Emoji", "Segoe UI Symbol", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, c.width / 2, S * 0.54);
        return { canvas: F.crop(c, 0, 0, c.width, c.height), filename: 'emoji.png', noJpg: o.bg === 'transparent' };
      },
    },
    {
      id: 'scroll-text-gif', group: 'Text pictures', name: 'Scrolling text GIF', type: 'gen', auto: false,
      desc: 'A marquee: text sliding across a banner, saved as an animated GIF or WebP.',
      keywords: 'scrolling text gif marquee text image sliding banner ticker animated text',
      options: [
        { key: 'text', label: 'Text', type: 'text', default: 'Welcome to EveryInk ★ ' },
        { key: 'w', label: 'Width (px)', type: 'number', default: 480, min: 40 }, { key: 'h', label: 'Height (px)', type: 'number', default: 80, min: 10 },
        { key: 'font', label: 'Font', type: 'select', choices: [...EIKit.imageHelpers.FONTS, ['pixel', '5×7 pixel font']], default: 'Bahnschrift, sans-serif' },
        { key: 'color', label: 'Text colour', type: 'color', default: '#ffffff' }, { key: 'bg', label: 'Background', type: 'color', default: '#000000' },
        { key: 'dir', label: 'Direction', type: 'select', choices: [['left', 'Right to left'], ['right', 'Left to right'], ['up', 'Upwards']], default: 'left' },
        { key: 'speed', label: 'Speed (px per frame)', type: 'range', min: 1, max: 30, default: 6 },
        { key: 'fps', label: 'Frames per second', type: 'range', min: 5, max: 30, default: 20 },
        { key: 'format', label: 'Save as', type: 'select', choices: [['gif', 'GIF'], ['webp', 'Animated WebP']], default: 'gif' },
      ],
      runLabel: 'Make the animation',
      async run(o) {
        const banner = (() => {
          if (o.font === 'pixel') { const rows = pixelText(o.text); const s = Math.max(1, Math.floor(o.h * 0.7 / 7)); const c = newCanvas(rows[0].length * s, o.h); const x = c.getContext('2d'); x.fillStyle = o.color; const top = (o.h - 7 * s) / 2; rows.forEach((r, y) => r.forEach((on, xx) => on && x.fillRect(xx * s, top + y * s, s, s))); return c; }
          const m = newCanvas(1, 1).getContext('2d'); const fs = o.h * 0.6; m.font = `700 ${fs}px ${o.font}`; const c = newCanvas(Math.ceil(m.measureText(o.text).width) + 4, o.h); const x = c.getContext('2d'); x.font = m.font; x.fillStyle = o.color; x.textBaseline = 'middle'; x.fillText(o.text, 2, o.h / 2); return c;
        })();
        const frames = []; const vertical = o.dir === 'up'; const travel = vertical ? o.h * 2 : banner.width + o.w; const n = Math.min(400, Math.ceil(travel / o.speed));
        for (let i = 0; i < n; i++) {
          const f = newCanvas(o.w, o.h); const x = f.getContext('2d'); x.fillStyle = o.bg; x.fillRect(0, 0, o.w, o.h);
          if (vertical) x.drawImage(banner, (o.w - banner.width) / 2, o.h - i * o.speed); else x.drawImage(banner, o.dir === 'left' ? o.w - i * o.speed : -banner.width + i * o.speed, 0);
          frames.push(f);
        }
        const fd = new FormData(); for (let i = 0; i < frames.length; i++) fd.append('files', await K.canvasToBlob(frames[i]), `f${i}.png`);
        fd.append('frame_ms', String(Math.round(1000 / o.fps))); fd.append('format', o.format); fd.append('loop', '0');
        const j = await post('/api/kit/anim/from-frames', fd); const blob = fileOutToBlob(j.file);
        return { html: `<img src="${URL.createObjectURL(blob)}" alt="Scrolling text" style="max-width:100%">`, files: [{ name: j.file.filename.replace('animation', 'scrolling_text'), blob }] };
      },
    },

    // ---------------------------------------------------------------- blank and helper pictures
    {
      id: 'placeholder', group: 'Blank & helper pictures', name: 'Placeholder & blank pictures', type: 'gen',
      desc: 'Placeholder images with their size written on them, blank or one-colour pictures, transparent PNGs, 1×1 pixels.',
      keywords: 'placeholder image generator dummy image blank empty image one color solid transparent png 1x1 pixel custom image create',
      options: [
        { key: 'w', label: 'Width (px)', type: 'number', default: 800, min: 1, max: 10000 }, { key: 'h', label: 'Height (px)', type: 'number', default: 600, min: 1, max: 10000 },
        { key: 'kind', label: 'Kind', type: 'select', choices: [['placeholder', 'Placeholder with size label'], ['solid', 'One colour'], ['transparent', 'Fully transparent'], ['checker', 'Checkerboard']], default: 'placeholder' },
        { key: 'bg', label: 'Colour', type: 'color', default: '#e5e5e5', show: o => o.kind !== 'transparent' },
        { key: 'fg', label: 'Text / second colour', type: 'color', default: '#5c5c5c', show: o => o.kind === 'placeholder' || o.kind === 'checker' },
        { key: 'label', label: 'Label (empty = the size)', type: 'text', default: '', show: o => o.kind === 'placeholder' },
        { key: 'cell', label: 'Square size', type: 'number', default: 20, min: 1, show: o => o.kind === 'checker' },
      ],
      run(o) {
        const c = newCanvas(o.w, o.h); const x = c.getContext('2d');
        if (o.kind === 'transparent') return { canvas: c, filename: `transparent_${o.w}x${o.h}.png`, noJpg: true };
        x.fillStyle = o.bg; x.fillRect(0, 0, o.w, o.h);
        if (o.kind === 'checker') { x.fillStyle = o.fg; for (let y = 0; y < o.h; y += o.cell) for (let xx = 0; xx < o.w; xx += o.cell) if (((xx / o.cell) + (y / o.cell)) % 2 === 0) x.fillRect(xx, y, o.cell, o.cell); }
        if (o.kind === 'placeholder') {
          x.strokeStyle = o.fg; x.globalAlpha = 0.35; x.lineWidth = Math.max(1, Math.min(o.w, o.h) / 200); x.beginPath(); x.moveTo(0, 0); x.lineTo(o.w, o.h); x.moveTo(o.w, 0); x.lineTo(0, o.h); x.stroke(); x.globalAlpha = 1;
          const label = o.label || `${o.w} × ${o.h}`; let fs = Math.min(o.h * 0.2, o.w / Math.max(4, label.length) * 1.6); x.font = `700 ${fs}px Bahnschrift, Segoe UI, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
          x.fillStyle = o.bg; const tw = x.measureText(label).width; x.fillRect(o.w / 2 - tw / 2 - fs * 0.3, o.h / 2 - fs * 0.65, tw + fs * 0.6, fs * 1.3); x.fillStyle = o.fg; x.fillText(label, o.w / 2, o.h / 2);
        }
        return { canvas: c, filename: `${o.kind}_${o.w}x${o.h}.png` };
      },
    },
    {
      id: 'graph-paper', group: 'Blank & helper pictures', name: 'Graph & dot paper', type: 'gen',
      desc: 'Printable square grid, dot grid, isometric or lined paper as a picture.',
      keywords: 'graph paper grid paper dot grid isometric lined paper printable grid maker',
      options: [
        { key: 'kind', label: 'Paper', type: 'select', choices: [['grid', 'Square grid'], ['dots', 'Dot grid'], ['iso', 'Isometric (triangles)'], ['lines', 'Lined'], ['hex', 'Hexagons']], default: 'grid' },
        { key: 'w', label: 'Width (px)', type: 'number', default: 2480, min: 50 }, { key: 'h', label: 'Height (px)', type: 'number', default: 3508, min: 50, help: 'A4 at 300 dpi is 2480 × 3508' },
        { key: 'cell', label: 'Spacing (px)', type: 'number', default: 59, min: 4, help: '59 px ≈ 5 mm at 300 dpi' },
        { key: 'major', label: 'Bold line every', type: 'number', default: 5, min: 0, show: o => o.kind === 'grid' },
        { key: 'color', label: 'Line colour', type: 'color', default: '#9ec5e8' }, { key: 'bg', label: 'Paper colour', type: 'color', default: '#ffffff' },
        { key: 'lw', label: 'Line width', type: 'number', default: 2, min: 1 },
      ],
      run(o) {
        const c = newCanvas(o.w, o.h); const x = c.getContext('2d'); x.fillStyle = o.bg; x.fillRect(0, 0, o.w, o.h); x.strokeStyle = o.color; x.fillStyle = o.color; const s = o.cell;
        if (o.kind === 'grid') { let i = 0; for (let v = 0; v <= o.w; v += s, i++) { x.lineWidth = o.major && i % o.major === 0 ? o.lw * 2 : o.lw; x.beginPath(); x.moveTo(v, 0); x.lineTo(v, o.h); x.stroke(); } i = 0; for (let v = 0; v <= o.h; v += s, i++) { x.lineWidth = o.major && i % o.major === 0 ? o.lw * 2 : o.lw; x.beginPath(); x.moveTo(0, v); x.lineTo(o.w, v); x.stroke(); } }
        else if (o.kind === 'dots') { for (let y = s; y < o.h; y += s) for (let xx = s; xx < o.w; xx += s) { x.beginPath(); x.arc(xx, y, o.lw * 1.2, 0, Math.PI * 2); x.fill(); } }
        else if (o.kind === 'lines') { x.lineWidth = o.lw; for (let y = s * 2; y < o.h; y += s) { x.beginPath(); x.moveTo(0, y); x.lineTo(o.w, y); x.stroke(); } x.strokeStyle = '#e8a0a0'; x.beginPath(); x.moveTo(s * 2.5, 0); x.lineTo(s * 2.5, o.h); x.stroke(); }
        else if (o.kind === 'iso') { x.lineWidth = o.lw; const hh = s * Math.sqrt(3) / 2; for (let y = 0; y <= o.h; y += hh) { x.beginPath(); x.moveTo(0, y); x.lineTo(o.w, y); x.stroke(); } const L = o.w + o.h * 2; for (let k = -L; k < L; k += s) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k + o.h / Math.tan(Math.PI / 3), o.h); x.stroke(); x.beginPath(); x.moveTo(k, 0); x.lineTo(k - o.h / Math.tan(Math.PI / 3), o.h); x.stroke(); } }
        else { x.lineWidth = o.lw; const r = s / 2, w = r * Math.sqrt(3); for (let row = 0, y = 0; y < o.h + r; row++, y += r * 1.5) for (let xx = (row % 2) * w / 2; xx < o.w + w; xx += w) { x.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; x.lineTo(xx + Math.cos(a) * r, y + Math.sin(a) * r); } x.closePath(); x.stroke(); } }
        return { canvas: c, filename: `${o.kind}_paper.png` };
      },
    },
  ]);
})();
