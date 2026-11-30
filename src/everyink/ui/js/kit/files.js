/* EveryInk tool kit: Files (split/join, Base64, hashes, hex view, bytes ↔ picture, random & corrupt files, PDF pages, file details). */
'use strict';

(() => {
  const K = EIKit;
  const { add, h, btn, optionsForm, renderOutput, saveBlob, makeZip, readBytes, post, fileOutToBlob, newCanvas, esc, stemOf, extOf } = K;
  const errBox = (box, e) => { box.textContent = ''; box.append(h('p', { class: 'kit-error', text: e.message || String(e) })); };
  const busy = (box, t) => { box.textContent = ''; box.append(h('p', { class: 'kit-note', text: t })); };
  const SIG = [
    [[0x89, 0x50, 0x4E, 0x47], 'PNG picture', 'image/png'], [[0xFF, 0xD8, 0xFF], 'JPEG picture', 'image/jpeg'], [[0x47, 0x49, 0x46, 0x38], 'GIF picture', 'image/gif'], [[0x52, 0x49, 0x46, 0x46, null, null, null, null, 0x57, 0x45, 0x42, 0x50], 'WebP picture', 'image/webp'],
    [[0x42, 0x4D], 'BMP picture', 'image/bmp'], [[0x49, 0x49, 0x2A, 0x00], 'TIFF picture', 'image/tiff'], [[0x4D, 0x4D, 0x00, 0x2A], 'TIFF picture', 'image/tiff'], [[0x00, 0x00, 0x01, 0x00], 'Windows icon', 'image/x-icon'],
    [[null, null, null, null, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66], 'AVIF picture', 'image/avif'], [[null, null, null, null, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63], 'HEIC picture', 'image/heic'], [[0xFF, 0x0A], 'JPEG XL picture', 'image/jxl'], [[0x00, 0x00, 0x00, 0x0C, 0x4A, 0x58, 0x4C, 0x20], 'JPEG XL picture', 'image/jxl'],
    [[0x25, 0x50, 0x44, 0x46], 'PDF document', 'application/pdf'], [[0x50, 0x4B, 0x03, 0x04], 'ZIP archive (also DOCX, XLSX, PPTX, APK, JAR, EPUB)', 'application/zip'], [[0x1F, 0x8B], 'GZIP archive', 'application/gzip'], [[0x42, 0x5A, 0x68], 'BZIP2 archive', 'application/x-bzip2'],
    [[0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C], '7-Zip archive', 'application/x-7z-compressed'], [[0x52, 0x61, 0x72, 0x21], 'RAR archive', 'application/vnd.rar'], [[0x4D, 0x5A], 'Windows program (EXE/DLL)', 'application/vnd.microsoft.portable-executable'], [[0x7F, 0x45, 0x4C, 0x46], 'Linux program (ELF)', 'application/x-elf'],
    [[0x49, 0x44, 0x33], 'MP3 audio', 'audio/mpeg'], [[0xFF, 0xFB], 'MP3 audio', 'audio/mpeg'], [[0x52, 0x49, 0x46, 0x46, null, null, null, null, 0x57, 0x41, 0x56, 0x45], 'WAV audio', 'audio/wav'], [[0x4F, 0x67, 0x67, 0x53], 'OGG audio/video', 'audio/ogg'], [[0x66, 0x4C, 0x61, 0x43], 'FLAC audio', 'audio/flac'], [[0x4D, 0x54, 0x68, 0x64], 'MIDI', 'audio/midi'],
    [[null, null, null, null, 0x66, 0x74, 0x79, 0x70], 'MP4 / MOV video or M4A audio', 'video/mp4'], [[0x1A, 0x45, 0xDF, 0xA3], 'WebM / MKV video', 'video/webm'], [[0x52, 0x49, 0x46, 0x46, null, null, null, null, 0x41, 0x56, 0x49], 'AVI video', 'video/x-msvideo'],
    [[0xD0, 0xCF, 0x11, 0xE0], 'Old Office document (DOC/XLS/PPT)', 'application/msword'], [[0x53, 0x51, 0x4C, 0x69, 0x74, 0x65], 'SQLite database', 'application/x-sqlite3'], [[0x77, 0x4F, 0x46, 0x32], 'WOFF2 font', 'font/woff2'], [[0x00, 0x01, 0x00, 0x00], 'TrueType font', 'font/ttf'], [[0x4F, 0x54, 0x54, 0x4F], 'OpenType font', 'font/otf'],
  ];
  function detect(u8) {
    for (const [sig, name, mime] of SIG) if (sig.every((b, i) => b == null || u8[i] === b)) return { name, mime };
    const head = new TextDecoder().decode(u8.slice(0, 512)).trimStart();
    if (/^<svg|^<\?xml[\s\S]*<svg/i.test(head)) return { name: 'SVG drawing', mime: 'image/svg+xml' }; if (/^<!doctype html|^<html/i.test(head)) return { name: 'HTML page', mime: 'text/html' }; if (/^<\?xml/.test(head)) return { name: 'XML', mime: 'application/xml' }; if (/^[{[]/.test(head)) return { name: 'Probably JSON', mime: 'application/json' };
    const sample = u8.slice(0, 4096); const bin = sample.filter(b => b < 9 || (b > 13 && b < 32)).length; return bin < sample.length * 0.02 ? { name: 'Plain text', mime: 'text/plain' } : { name: 'Unknown binary data', mime: 'application/octet-stream' };
  }
  function entropy(u8) { const c = new Uint32Array(256); for (const b of u8) c[b]++; let e = 0; for (const n of c) if (n) { const p = n / u8.length; e -= p * Math.log2(p); } return e; }
  function hexDump(u8, start, len, cols = 16) {
    const out = []; const end = Math.min(u8.length, start + len);
    for (let off = start; off < end; off += cols) { const row = u8.subarray(off, Math.min(end, off + cols)); out.push(`${off.toString(16).padStart(8, '0')}  ${[...row].map(b => b.toString(16).padStart(2, '0')).join(' ').padEnd(cols * 3 - 1)}  |${[...row].map(b => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('')}|`); }
    return out.join('\n');
  }
  const units = [['B', 1], ['KB', 1024], ['MB', 1024 ** 2], ['GB', 1024 ** 3]];

  add('files', [
    {
      id: 'split-file', group: 'Split & join', name: 'Split a file', type: 'custom',
      desc: 'Cut any file into parts of a set size or number (name.001, name.002 …), for email limits or USB sticks.',
      keywords: 'split files file splitter chunks parts size limit',
      mount(root) {
        let file = null; const out = h('div', { class: 'kit-out' }); const info = h('p', { class: 'kit-note' });
        const form = optionsForm([{ key: 'by', label: 'Split into', type: 'select', choices: [['size', 'Parts of a set size'], ['count', 'A number of equal parts']], default: 'size' }, { key: 'size', label: 'Part size', type: 'number', default: 10, min: 0.001, show: o => o.by === 'size' }, { key: 'unit', label: 'Unit', type: 'select', choices: units.map(([u]) => [u, u]), default: 'MB', show: o => o.by === 'size' }, { key: 'count', label: 'Parts', type: 'number', default: 3, min: 1, show: o => o.by === 'count' }, { key: 'zip', label: 'Put the parts in one ZIP', type: 'check', default: false }]);
        root.append(K.dropZone('Drop any file, or click to choose', '', '', false, fs => { file = fs[0]; info.textContent = `${file.name} · ${eiFormatSize(file.size)}`; }), info, form.el, h('div', { class: 'kit-gen-actions' }, btn('fa-scissors', 'Split', run, 'ei-btn ei-btn-ink')), out);
        async function run() {
          if (!file) return alert('Choose a file first.'); const o = form.get();
          const size = o.by === 'size' ? Math.max(1, Math.round(o.size * units.find(u => u[0] === o.unit)[1])) : Math.ceil(file.size / Math.max(1, o.count));
          const n = Math.ceil(file.size / size); if (n > 5000) return alert('That would make more than 5000 parts. Choose bigger parts.');
          const w = Math.max(3, String(n).length); const parts = [];
          for (let i = 0; i < n; i++) parts.push({ name: `${file.name}.${String(i + 1).padStart(w, '0')}`, blob: file.slice(i * size, (i + 1) * size) });
          if (o.zip) return saveBlob(await makeZip(parts.map(p => ({ name: p.name, data: p.blob }))), `${file.name}_parts.zip`);
          renderOutput(out, { files: parts, zipName: `${file.name}_parts.zip`, note: `${n} parts. Join them again with Join files.` }, { id: 'split' });
        }
      },
    },
    {
      id: 'join-files', group: 'Split & join', name: 'Join files', type: 'custom',
      desc: 'Put split parts (.001, .002 …) or any files back together end to end, in name order.',
      keywords: 'join files merge files concatenate combine parts',
      mount(root) {
        const files = []; const list = h('div', { class: 'kit-out' }); const out = h('div', { class: 'kit-out' });
        const nameIn = h('input', { type: 'text', class: 'kit-fmt', placeholder: 'joined file name', style: { minWidth: '18rem' } });
        root.append(K.dropZone('Drop all the parts, or click to choose them', 'They are joined in name order (part 1, 2, 10 …).', '', true, fs => { files.push(...fs); files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); nameIn.value = files[0].name.replace(/\.\d{3,}$/, ''); draw(); }), list,
          h('div', { class: 'kit-gen-actions' }, nameIn, btn('fa-link', 'Join', async () => { if (!files.length) return alert('Add the parts first.'); await saveBlob(new Blob(files), nameIn.value || 'joined.bin'); }, 'ei-btn ei-btn-ink'), btn('fa-trash-can', 'Clear', () => { files.length = 0; draw(); })), out);
        function draw() { list.textContent = ''; if (files.length) renderOutput(list, { table: [['#', 'Part', 'Size'], ...files.map((f, i) => [String(i + 1), f.name, eiFormatSize(f.size)])], note: `Total ${eiFormatSize(files.reduce((a, f) => a + f.size, 0))}` }, { id: 'join' }); }
      },
    },
    {
      id: 'base64-file', group: 'Encode', name: 'File ↔ Base64', type: 'custom',
      desc: 'Turn any file into Base64 text (or a data URI), or Base64 text back into the file.',
      keywords: 'base64 encode file base64 decode file to base64 data uri attachment',
      mount(root) {
        const out = h('div', { class: 'kit-out' });
        const form = optionsForm([{ key: 'form', label: 'Write as', type: 'select', choices: [['raw', 'Plain Base64'], ['uri', 'Data URI'], ['wrap', 'Plain, 76 characters per line (email)']], default: 'raw' }]);
        const ta = h('textarea', { class: 'kit-io', rows: 6, placeholder: 'Or paste Base64 / a data URI here and press Decode', spellcheck: 'false' });
        const nameIn = h('input', { type: 'text', class: 'kit-fmt', value: 'decoded.bin', 'aria-label': 'File name' });
        root.append(h('h3', { class: 'kit-group', text: 'Encode a file' }), form.el, K.dropZone('Drop a file to encode, or click to choose', '', '', false, async fs => {
          const f = fs[0]; let uri = await K.readDataUrl(f); const raw = uri.split(',')[1]; const o = form.get();
          const text = o.form === 'uri' ? uri : o.form === 'wrap' ? raw.replace(/.{76}/g, '$&\n') : raw;
          renderOutput(out, { text, filename: `${f.name}.b64.txt`, note: `${eiFormatSize(f.size)} → ${text.length.toLocaleString()} characters` }, { id: 'b64' });
        }), out, h('h3', { class: 'kit-group', text: 'Decode Base64 to a file' }), ta, h('div', { class: 'kit-gen-actions' }, nameIn, btn('fa-file-arrow-down', 'Decode and save', async () => {
          let t = ta.value.trim(); let mime = 'application/octet-stream'; const m = /^data:([^;,]*)(;base64)?,/.exec(t); if (m) { mime = m[1] || mime; t = t.slice(m[0].length); }
          try { const blob = K.b64ToBlob(t.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/'), mime); const ext = (mime.split('/')[1] || 'bin').replace('jpeg', 'jpg').replace('svg+xml', 'svg'); if (nameIn.value === 'decoded.bin' && m) nameIn.value = `decoded.${ext}`; await saveBlob(blob, nameIn.value); } catch (e) { alert(`That is not valid Base64: ${e.message}`); }
        }, 'ei-btn ei-btn-ink')));
      },
    },
    {
      id: 'hash-file', group: 'Check', name: 'File checksum (MD5, SHA-256 …)', type: 'custom',
      desc: 'MD5, SHA-1, SHA-256, SHA-512, CRC-32 of any file, and check it against a checksum you were given.',
      keywords: 'file hash checksum md5 sha1 sha256 sha512 crc32 verify download integrity compare',
      mount(root) {
        const out = h('div', { class: 'kit-out' }); const expect = h('input', { type: 'text', class: 'kit-fmt', placeholder: 'Paste the expected checksum (optional)', style: { width: '100%' } });
        let rows = null;
        const check = () => { const v = expect.value.trim().toLowerCase().replace(/\s/g, ''); if (!rows || !v) return; const hit = rows.find(r => r[1] === v); eiToast(hit ? `✓ Matches ${hit[0]}` : '✗ No checksum matches'); out.querySelectorAll('td').forEach(td => { td.style.fontWeight = td.textContent === v ? '700' : ''; }); };
        expect.addEventListener('input', check);
        root.append(K.dropZone('Drop files, or click to choose', 'Each file gets every checksum.', '', true, async fs => {
          busy(out, 'Reading ...'); const all = [['File', 'Algorithm', 'Checksum']];
          try { for (const f of fs) { const b = await readBytes(f); const hs = await EIKit.hashAll(b); hs.forEach(([a, v], i) => all.push([i ? '' : `${f.name} (${eiFormatSize(f.size)})`, a, v])); } rows = all.slice(1).map(r => [r[1], r[2]]); out.textContent = ''; renderOutput(out, { table: all }, { id: 'hash' }); check(); } catch (e) { errBox(out, e); }
        }), expect, out);
      },
    },
    {
      id: 'file-info', group: 'Check', name: 'What is this file?', type: 'custom',
      desc: 'Finds the real file type from its first bytes (even with a wrong or missing extension), with size, dates and randomness.',
      keywords: 'file type detector identify file magic bytes mime extension unknown file info check if image is png jpg webp gif bmp',
      mount(root) {
        const out = h('div', { class: 'kit-out' });
        root.append(K.dropZone('Drop any files, or click to choose', '', '', true, async fs => {
          const rows = [['File', 'Real type', 'MIME', 'Extension', 'Size', 'Changed', 'Randomness']];
          for (const f of fs) { const u8 = await readBytes(f.slice(0, 1024 * 1024)); const d = detect(u8); const e = entropy(u8); rows.push([f.name, d.name, d.mime, extOf(f.name) || '(none)', eiFormatSize(f.size), f.lastModified ? new Date(f.lastModified).toLocaleString() : '', `${e.toFixed(2)} bits/byte${e > 7.5 ? ' (compressed or encrypted)' : ''}`]); }
          renderOutput(out, { table: rows }, { id: 'info' });
        }), out);
      },
    },
    {
      id: 'hex-view', group: 'Bytes', name: 'Hex viewer', type: 'custom',
      desc: 'Look at the raw bytes of any file as a hex dump with ASCII, page by page; save the dump.',
      keywords: 'hex viewer hex dump bytes print image bytes binary editor view file bytes convert ascii to bytes',
      mount(root) {
        let u8 = null, name = 'file', off = 0; const PAGE = 4096; const out = h('div', { class: 'kit-out' });
        const pre = h('pre', { style: { margin: 0, padding: '0.75rem', border: '1px solid var(--rule)', borderRadius: '0.5rem', background: 'var(--well)', overflow: 'auto', maxHeight: '60vh', fontSize: '0.82rem' } });
        const pos = h('span', { class: 'kit-meta' });
        const nav = h('div', { class: 'kit-out-actions', hidden: true }, btn('fa-backward-step', 'Previous', () => { off = Math.max(0, off - PAGE); draw(); }), btn('fa-forward-step', 'Next', () => { if (off + PAGE < u8.length) { off += PAGE; draw(); } }), btn('fa-download', 'Save full dump', () => K.saveText(hexDump(u8, 0, u8.length), `${name}.hex.txt`)), pos);
        root.append(K.dropZone('Drop any file, or click to choose', '', '', false, async fs => { u8 = await readBytes(fs[0]); name = fs[0].name; off = 0; nav.hidden = false; draw(); }), nav, pre, out);
        function draw() { pre.textContent = hexDump(u8, off, PAGE); pos.textContent = `Bytes ${off.toLocaleString()}–${Math.min(u8.length, off + PAGE).toLocaleString()} of ${u8.length.toLocaleString()}`; }
      },
    },
    {
      id: 'bytes-to-file', group: 'Bytes', name: 'Hex or bytes to file', type: 'text',
      desc: 'Paste hex (or binary, or decimal numbers) and save them as a real file.',
      keywords: 'create file from hex bytes to file hex to binary file convert bytes to file',
      sample: '89 50 4E 47 0D 0A 1A 0A',
      options: [{ key: 'as', label: 'Numbers are', type: 'select', choices: [['hex', 'Hex (00–FF)'], ['bin', 'Binary (8 bits)'], ['dec', 'Decimal (0–255)']], default: 'hex' }, { key: 'name', label: 'File name', type: 'text', default: 'bytes.bin' }],
      run(s, o) { let bytes; if (o.as === 'hex') bytes = (s.replace(/0x/gi, '').replace(/[^0-9a-f]/gi, '').match(/../g) || []).map(x => parseInt(x, 16)); else if (o.as === 'bin') bytes = (s.replace(/[^01]/g, '').match(/.{8}/g) || []).map(x => parseInt(x, 2)); else bytes = (s.match(/\d+/g) || []).map(Number).filter(n => n <= 255); const blob = new Blob([new Uint8Array(bytes)]); const d = detect(new Uint8Array(bytes)); return { files: [{ name: o.name, blob }], note: `${bytes.length} bytes · looks like: ${d.name}` }; },
    },
    {
      id: 'bytes-to-image', group: 'Bytes', name: 'Data to picture', type: 'custom',
      desc: 'See any file, hex, binary or list of numbers as pixels: a fingerprint of the data.',
      keywords: 'convert hex to image binary to image bytes to image integers to image create image from bytes visualize data file to image',
      mount(root) {
        let data = null, name = 'data'; const out = h('div', { class: 'kit-out' });
        const form = optionsForm([{ key: 'mode', label: 'Each pixel is', type: 'select', choices: [['gray', '1 byte (grey)'], ['rgb', '3 bytes (colour)'], ['bits', '1 bit (black/white)']], default: 'gray' }, { key: 'w', label: 'Width (0 = square)', type: 'number', default: 0, min: 0 }, { key: 'scale', label: 'Pixel size', type: 'number', default: 2, min: 1, max: 40 }], () => draw());
        const ta = h('textarea', { class: 'kit-io', rows: 4, placeholder: 'Or paste hex, binary or numbers here', spellcheck: 'false' });
        ta.addEventListener('input', K.debounce(() => { const t = ta.value.trim(); if (!t) return; data = /^[01\s]+$/.test(t) ? new Uint8Array((t.replace(/\s/g, '').match(/.{1,8}/g) || []).map(x => parseInt(x.padEnd(8, '0'), 2))) : /[a-f]/i.test(t) || /^[0-9a-f\s]+$/i.test(t) && !/\d{3}/.test(t) ? new Uint8Array((t.replace(/0x/gi, '').replace(/[^0-9a-f]/gi, '').match(/../g) || []).map(x => parseInt(x, 16))) : new Uint8Array((t.match(/\d+/g) || []).map(n => +n & 255)); name = 'pasted'; draw(); }, 300));
        root.append(K.dropZone('Drop any file, or click to choose', '', '', false, async fs => { data = await readBytes(fs[0].slice(0, 16 * 1024 * 1024)); name = stemOf(fs[0].name); draw(); }), ta, form.el, out);
        function draw() {
          if (!data || !data.length) return; const o = form.get(); const per = o.mode === 'rgb' ? 3 : o.mode === 'bits' ? 1 / 8 : 1;
          const px = Math.ceil(data.length / per); const W = o.w || Math.ceil(Math.sqrt(px)); const H = Math.ceil(px / W);
          const c = newCanvas(W, H); const id = c.getContext('2d').createImageData(W, H); const d = id.data;
          for (let p = 0; p < W * H; p++) { let r, g, b; if (o.mode === 'rgb') { r = data[p * 3] ?? 0; g = data[p * 3 + 1] ?? 0; b = data[p * 3 + 2] ?? 0; } else if (o.mode === 'bits') { const byte = data[p >> 3] ?? 0; r = g = b = (byte >> (7 - (p & 7))) & 1 ? 0 : 255; } else r = g = b = data[p] ?? 0; d[p * 4] = r; d[p * 4 + 1] = g; d[p * 4 + 2] = b; d[p * 4 + 3] = p < px ? 255 : 0; }
          c.getContext('2d').putImageData(id, 0, 0);
          renderOutput(out, { canvas: EIFx.resize(c, W * o.scale, H * o.scale, false), filename: `${name}_pixels.png`, note: `${data.length.toLocaleString()} bytes → ${W} × ${H} pixels` }, { id: 'pix' });
        }
      },
    },
    {
      id: 'random-file', group: 'Make files', name: 'Random or corrupt file', type: 'custom',
      desc: 'Make a file of any size (random bytes, zeros or repeated text), or damage a copy of a file on purpose to test how programs cope.',
      keywords: 'random file generator dummy file test file size corrupt a file corrupt file generator broken file damaged',
      mount(root) {
        let src = null; const out = h('div', { class: 'kit-out' }); const info = h('p', { class: 'kit-note' });
        const form = optionsForm([
          { key: 'mode', label: 'Make', type: 'select', choices: [['new', 'A new file'], ['corrupt', 'A damaged copy of my file']], default: 'new' },
          { key: 'size', label: 'Size', type: 'number', default: 1, min: 0, show: o => o.mode === 'new' }, { key: 'unit', label: 'Unit', type: 'select', choices: units.map(([u]) => [u, u]), default: 'MB', show: o => o.mode === 'new' },
          { key: 'fill', label: 'Filled with', type: 'select', choices: [['random', 'Random bytes'], ['zeros', 'Zeros'], ['text', 'Repeated text'], ['lorem', 'Lorem ipsum text']], default: 'random', show: o => o.mode === 'new' },
          { key: 'text', label: 'Text', type: 'text', default: 'EveryInk test file. ', show: o => o.mode === 'new' && o.fill === 'text' },
          { key: 'name', label: 'File name', type: 'text', default: 'test.bin', show: o => o.mode === 'new' },
          { key: 'how', label: 'Damage', type: 'select', choices: [['flip', 'Change random bytes'], ['zero', 'Zero out random bytes'], ['truncate', 'Cut off the end'], ['shuffle', 'Shuffle blocks'], ['insert', 'Insert junk']], default: 'flip', show: o => o.mode === 'corrupt' },
          { key: 'amount', label: 'Amount', type: 'range', min: 0.01, max: 50, step: 0.01, default: 1, unit: '%', show: o => o.mode === 'corrupt' },
          { key: 'keep', label: 'Keep the first bytes (header) intact', type: 'number', default: 512, min: 0, show: o => o.mode === 'corrupt' },
        ]);
        root.append(form.el, K.dropZone('For a damaged copy: drop the file here', '', '', false, fs => { src = fs[0]; info.textContent = `${src.name} · ${eiFormatSize(src.size)}`; form.set('mode', 'corrupt'); }), info, h('div', { class: 'kit-gen-actions' }, btn('fa-file-circle-plus', 'Make the file', run, 'ei-btn ei-btn-ink')), out);
        async function run() {
          const o = form.get(); const R = EIKit.random;
          if (o.mode === 'new') {
            const n = Math.round(o.size * units.find(u => u[0] === o.unit)[1]); if (n > 1024 ** 3) return alert('Up to 1 GB, please.');
            let blob;
            if (o.fill === 'zeros') blob = new Blob([new Uint8Array(n)]);
            else if (o.fill === 'random') { const parts = []; for (let i = 0; i < n; i += 65536) { const c = new Uint8Array(Math.min(65536, n - i)); crypto.getRandomValues(c); parts.push(c); } blob = new Blob(parts); }
            else { const unit = o.fill === 'lorem' ? 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. ' : (o.text || 'x'); const enc = new TextEncoder().encode(unit.repeat(Math.max(1, Math.ceil(65536 / unit.length)))); const parts = []; let left = n; while (left > 0) { const c = enc.subarray(0, Math.min(enc.length, left)); parts.push(c); left -= c.length; } blob = new Blob(parts, { type: 'text/plain' }); }
            return renderOutput(out, { files: [{ name: o.name, blob }] }, { id: 'rf' });
          }
          if (!src) return alert('Drop the file to damage first.');
          const u8 = new Uint8Array(await src.arrayBuffer()); const start = Math.min(u8.length, o.keep); const span = u8.length - start; const k = Math.max(1, Math.round(span * o.amount / 100)); let res = u8;
          if (o.how === 'flip') for (let i = 0; i < k; i++) u8[start + R.rint(0, span - 1)] = R.rint(0, 255);
          else if (o.how === 'zero') for (let i = 0; i < k; i++) u8[start + R.rint(0, span - 1)] = 0;
          else if (o.how === 'truncate') res = u8.slice(0, u8.length - k);
          else if (o.how === 'insert') { const junk = new Uint8Array(k); crypto.getRandomValues(junk); const at = start + R.rint(0, span); res = new Uint8Array(u8.length + k); res.set(u8.subarray(0, at)); res.set(junk, at); res.set(u8.subarray(at), at + k); }
          else { const B = 512; const blocks = []; for (let i = start; i < u8.length; i += B) blocks.push(u8.slice(i, i + B)); const sh = R.shuffle(blocks); res = new Uint8Array(u8.length); res.set(u8.subarray(0, start)); let p = start; sh.forEach(b => { res.set(b, p); p += b.length; }); }
          renderOutput(out, { files: [{ name: `${stemOf(src.name)}_corrupted.${extOf(src.name) || 'bin'}`, blob: new Blob([res]) }], note: 'Work only on copies: this file is broken on purpose.' }, { id: 'rf' });
        }
      },
    },
    {
      id: 'pdf-to-images', group: 'Documents', name: 'PDF to pictures', type: 'custom',
      desc: 'Every PDF page (or the pages you choose) as PNG, JPG or WebP pictures, at the quality you need.',
      keywords: 'pdf to image pdf to jpg pdf to png pdf to webp convert pdf pages extract pages render',
      mount(root) {
        let file = null; const out = h('div', { class: 'kit-out' }); const info = h('p', { class: 'kit-note' });
        const form = optionsForm([{ key: 'format', label: 'Picture type', type: 'select', choices: [['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP']], default: 'png' }, { key: 'dpi', label: 'Quality (dpi)', type: 'select', choices: [['72', '72 (screen, small)'], ['150', '150 (good)'], ['200', '200'], ['300', '300 (print)'], ['600', '600 (very large)']], default: '150' }, { key: 'pages', label: 'Pages (empty = all, e.g. 1-3, 5)', type: 'text', default: '' }, { key: 'quality', label: 'JPG / WebP quality', type: 'range', min: 30, max: 100, default: 90, show: o => o.format !== 'png' }]);
        root.append(K.dropZone('Drop a PDF, or click to choose', '', '.pdf,application/pdf', false, fs => { file = fs[0]; info.textContent = `${file.name} · ${eiFormatSize(file.size)}`; }), info, form.el, h('div', { class: 'kit-gen-actions' }, btn('fa-images', 'Make pictures', run, 'ei-btn ei-btn-ink')), out);
        async function run() {
          if (!file) return alert('Choose a PDF first.'); busy(out, 'Drawing the pages ...');
          const fd = new FormData(); fd.append('file', file, file.name); Object.entries(form.get()).forEach(([k, v]) => fd.append(k, String(v)));
          try { const j = await post('/api/kit/pdf/to-images', fd); const files = j.files.map(f => { const blob = fileOutToBlob(f); return { name: f.filename, blob, preview: URL.createObjectURL(blob) }; }); out.textContent = ''; renderOutput(out, { files, zipName: `${stemOf(file.name)}_pages.zip`, note: `${files.length} page(s)` }, { id: 'pdf' }); } catch (e) { errBox(out, e); }
        }
      },
    },
  ]);
})();
