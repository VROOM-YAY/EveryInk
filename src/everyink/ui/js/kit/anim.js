/* EveryInk tool kit: GIF, animated WebP / PNG / AVIF, video to animation, screen recorder. */
'use strict';

(() => {
  const K = EIKit;
  const { add, h, btn, post, fileOutToBlob, saveBlob, optionsForm, renderOutput, stemOf, loadImgUrl, imgToCanvas, newCanvas, canvasToBlob, makeZip } = K;
  const F = EIFx;
  const ANIM_ACCEPT = '.gif,.webp,.png,.apng,.avif,image/gif,image/webp,image/png,image/avif';
  const FORMATS = [['gif', 'GIF'], ['webp', 'Animated WebP'], ['apng', 'Animated PNG (APNG)'], ['avif', 'Animated AVIF']];
  const errBox = (box, e) => { box.textContent = ''; box.append(h('p', { class: 'kit-error', text: e.message || String(e) })); };
  const busy = (box, text) => { box.textContent = ''; box.append(h('p', { class: 'kit-note', text })); };

  function animPreview(blob, name, extra = {}) {
    const url = URL.createObjectURL(blob);
    const box = h('div', { class: 'kit-out' },
      h('div', { class: 'kit-canvas-wrap bg-checkerboard' }, h('img', { src: url, alt: 'Animation preview', style: { maxWidth: '100%', maxHeight: '60vh', imageRendering: extra.pixelated ? 'pixelated' : 'auto' } })),
      h('div', { class: 'kit-out-actions' }, btn('fa-download', `Save ${name}`, () => saveBlob(blob, name), 'ei-btn ei-btn-ink kit-btn-sm'), h('span', { class: 'kit-meta', text: [eiFormatSize(blob.size), extra.meta].filter(Boolean).join(' · ') })));
    return box;
  }
  async function getFrames(file) {
    const fd = new FormData(); fd.append('file', file, file.name); fd.append('ops', JSON.stringify({ format: 'frames' }));
    const j = await post('/api/kit/anim/edit', fd);
    const frames = [];
    for (const f of j.files) frames.push({ name: f.filename, canvas: imgToCanvas(await loadImgUrl(`data:image/png;base64,${f.base64_data}`)), blob: fileOutToBlob(f) });
    return { frames, durations: j.durations };
  }
  async function encodeFrames(canvases, durations, fmt, loop = 0) {
    const fd = new FormData();
    for (let i = 0; i < canvases.length; i++) fd.append('files', await canvasToBlob(canvases[i]), `f${i}.png`);
    fd.append('durations', JSON.stringify(durations)); fd.append('format', fmt); fd.append('loop', String(loop));
    fd.append('frame_ms', String(durations[0] || 100));
    return post('/api/kit/anim/from-frames', fd);
  }

  // ------------------------------------------------------------------ the animation editor (several entry points)
  const EDIT_OPTS = [
    { type: 'heading', label: 'Timing' },
    { key: 'speed', label: 'Speed', type: 'range', min: 0.1, max: 5, step: 0.05, default: 1, fmt: v => `${v}×` },
    { key: 'frame_ms', label: 'Or every frame lasts (ms, 0 = keep)', type: 'number', default: 0, min: 0 },
    { key: 'total_ms', label: 'Or whole animation lasts (ms, 0 = keep)', type: 'number', default: 0, min: 0 },
    { key: 'pause_last_ms', label: 'Pause on the last frame (ms)', type: 'number', default: 0, min: 0 },
    { key: 'reverse', label: 'Play backwards', type: 'check', default: false },
    { key: 'boomerang', label: 'Boomerang (forwards then back)', type: 'check', default: false },
    { key: 'shuffle', label: 'Shuffle frames', type: 'check', default: false },
    { key: 'loop', label: 'Plays', type: 'select', choices: [['', 'Keep as it is'], ['0', 'Forever'], ['1', 'Once, then stop'], ['2', '2 times'], ['3', '3 times'], ['5', '5 times'], ['10', '10 times']], default: '' },
    { type: 'heading', label: 'Frames' },
    { key: 'remove_frames', label: 'Remove frames (e.g. 1, 4-6)', type: 'text', default: '' },
    { key: 'keep_frames', label: 'Keep only frames (e.g. 1-20)', type: 'text', default: '' },
    { key: 'keep_every', label: 'Keep every Nth frame (smaller file)', type: 'number', default: 1, min: 1 },
    { key: 'fade_in', label: 'Fade in over frames', type: 'number', default: 0, min: 0 },
    { key: 'fade_out', label: 'Fade out over frames', type: 'number', default: 0, min: 0 },
    { key: 'fade_color', label: 'Fade colour', type: 'color', default: '#000000', show: o => o.fade_in > 0 || o.fade_out > 0 },
    { type: 'heading', label: 'Size and shape' },
    { key: 'resize_w', label: 'Width (px, 0 = keep)', type: 'number', default: 0, min: 0 },
    { key: 'resize_h', label: 'Height (px, 0 = keep)', type: 'number', default: 0, min: 0 },
    { key: 'pixelated', label: 'Sharp pixels when resizing', type: 'check', default: false },
    { key: 'crop', label: 'Crop: left, top, width, height (px)', type: 'text', default: '', placeholder: 'e.g. 10, 10, 200, 150' },
    { key: 'rotate', label: 'Rotate', type: 'select', choices: [['0', 'No'], ['90', '90° right'], ['-90', '90° left'], ['180', '180°']], default: '0' },
    { key: 'flip_h', label: 'Mirror left ↔ right', type: 'check', default: false },
    { key: 'flip_v', label: 'Upside down', type: 'check', default: false },
    { key: 'round_corners', label: 'Round corners (px)', type: 'number', default: 0, min: 0 },
    { key: 'circle', label: 'Make it round', type: 'check', default: false },
    { key: 'border', label: 'Border (px)', type: 'number', default: 0, min: 0 },
    { key: 'border_color', label: 'Border colour', type: 'color', default: '#000000', show: o => o.border > 0 },
    { type: 'heading', label: 'Colour and output' },
    { key: 'grayscale', label: 'Black and white', type: 'check', default: false },
    { key: 'invert', label: 'Invert colours', type: 'check', default: false },
    { key: 'bgOn', label: 'Fill transparent parts', type: 'check', default: false },
    { key: 'background', label: 'Fill colour', type: 'color', default: '#ffffff', show: o => o.bgOn },
    { key: 'colors', label: 'Colours (GIF, fewer = smaller)', type: 'range', min: 2, max: 256, default: 256 },
    { key: 'format', label: 'Save as', type: 'select', choices: [['same', 'Same type'], ...FORMATS], default: 'same' },
  ];
  function opsFrom(o, fileName) {
    const ext = (K.extOf(fileName) || 'gif').replace('png', 'apng');
    const ops = { speed: o.speed, frame_ms: o.frame_ms || null, total_ms: o.total_ms || null, pause_last_ms: o.pause_last_ms || null, reverse: o.reverse, boomerang: o.boomerang, shuffle: o.shuffle,
      remove_frames: o.remove_frames, keep_frames: o.keep_frames, keep_every: o.keep_every, fade_in: o.fade_in, fade_out: o.fade_out, fade_color: o.fade_color,
      rotate: parseFloat(o.rotate) || 0, flip_h: o.flip_h, flip_v: o.flip_v, round_corners: o.round_corners, circle: o.circle, border: o.border, border_color: o.border_color,
      grayscale: o.grayscale, invert: o.invert, background: o.bgOn ? o.background : null, colors: o.colors, pixelated: o.pixelated,
      format: o.format === 'same' ? (['gif', 'webp', 'apng', 'avif'].includes(ext) ? ext : 'gif') : o.format };
    if (o.loop !== '') ops.loop = parseInt(o.loop, 10);
    if (o.resize_w || o.resize_h) ops.resize = [o.resize_w || 0, o.resize_h || 0];
    const cr = String(o.crop || '').split(/[,\s]+/).map(Number).filter(n => Number.isFinite(n));
    if (cr.length === 4 && cr[2] > 0 && cr[3] > 0) ops.crop = cr;
    return ops;
  }
  function mountEditor(root, preset = {}) {
    let file = null;
    const infoBox = h('div', { class: 'kit-out' }); const result = h('div', { class: 'kit-out' });
    const opts = EDIT_OPTS.map(d => (d.key && d.key in preset ? { ...d, default: preset[d.key] } : d));
    const form = optionsForm(opts);
    const go = btn('fa-play', 'Make it', run, 'ei-btn ei-btn-ink');
    root.append(K.dropZone('Drop a GIF, animated WebP, APNG or AVIF, or click to choose', 'Still pictures work too (they become a one-frame animation).', ANIM_ACCEPT, false, async fs => { file = fs[0]; await showInfo(); if (preset.autoRun) run(); }), infoBox, form.el, h('div', { class: 'kit-gen-actions' }, go), result);
    async function showInfo() {
      busy(infoBox, 'Reading the animation ...');
      const fd = new FormData(); fd.append('file', file, file.name);
      try {
        const j = await post('/api/kit/anim/info', fd); infoBox.textContent = '';
        infoBox.append(animPreview(file, file.name, { meta: `${j.width} × ${j.height} px · ${j.frame_count} frames · ${(j.total_ms / 1000).toFixed(2)} s · ${j.fps || '?'} fps · repeats ${j.loop_text}` }));
      } catch (e) { errBox(infoBox, e); }
    }
    async function run() {
      if (!file) return alert('Choose an animation first.');
      busy(result, 'Working on every frame ...');
      const fd = new FormData(); fd.append('file', file, file.name); fd.append('ops', JSON.stringify(opsFrom(form.get(), file.name)));
      try {
        const j = await post('/api/kit/anim/edit', fd); result.textContent = '';
        result.append(animPreview(fileOutToBlob(j.file), j.file.filename, { meta: `${j.width} × ${j.height} px · ${j.frame_count} frames · ${(j.total_ms / 1000).toFixed(2)} s · was ${eiFormatSize(file.size)}` }));
      } catch (e) { errBox(result, e); }
    }
  }
  const editorEntry = (id, name, desc, keywords, preset) => ({ id, group: 'Edit animations', name, desc, keywords, type: 'custom', mount: root => mountEditor(root, preset || {}) });

  add('anim', [
    editorEntry('anim-editor', 'Animation editor', 'Every GIF / WebP / APNG / AVIF change in one place: speed, reverse, loop, crop, resize, rotate, frames, fades, colours, format.', 'gif editor edit animated webp apng optimize compress gif reduce gif file size'),
    editorEntry('gif-reverse', 'Reverse a GIF', 'Play an animation backwards.', 'reverse gif backwards rewind', { reverse: true }),
    editorEntry('gif-speed', 'Change GIF speed', 'Make an animation faster or slower, or set its total length.', 'change gif speed faster slower duration frame delay', { speed: 2 }),
    editorEntry('gif-boomerang', 'Boomerang GIF', 'Play forwards then backwards in a seamless loop.', 'boomerang ping pong loop', { boomerang: true }),
    editorEntry('gif-loop', 'GIF loop count', 'Loop forever, a few times, or stop after playing once.', 'change gif loop count stop gif loop repeat', { loop: '0' }),
    editorEntry('gif-resize', 'Crop, resize & rotate GIF', 'Change the size, crop, rotate or mirror an animation without breaking it.', 'crop gif resize gif rotate gif flip gif zoom upscale downscale canvas', { resize_w: 0 }),
    editorEntry('gif-frames-remove', 'Remove or skip GIF frames', 'Delete frames, keep a range, or keep every 2nd/3rd frame for a smaller file.', 'remove gif frames reduce frames cut gif delete frames', { keep_every: 2 }),
    editorEntry('gif-fade', 'Fade a GIF in or out', 'Fade from or to a colour at the start or end.', 'add fade in fade out gif', { fade_in: 4, fade_out: 4 }),
    editorEntry('anim-convert', 'Convert animations', 'GIF ↔ animated WebP ↔ animated PNG (APNG) ↔ animated AVIF, keeping every frame.', 'convert gif to webp webp to gif apng avif animated png', { format: 'webp' }),
    editorEntry('gif-compress', 'Make a GIF smaller', 'Fewer colours, fewer frames and a smaller size for a lighter file.', 'compress gif optimize reduce gif file size quantize', { colors: 64, keep_every: 1 }),
  ]);

  // ------------------------------------------------------------------ inspect, play, extract
  add('anim', [{
    id: 'anim-analyzer', group: 'Inspect & frames', name: 'Animation analyzer & player', type: 'custom',
    desc: 'Frame count, timing, frame rate, loop count, size and transparency, with a frame-by-frame player.',
    keywords: 'animated image analyzer gif player viewer frame count frame rate fps loop count length duration check if gif is animated transparent palette',
    mount(root) {
      const out = h('div', { class: 'kit-out' }); const player = h('div', { class: 'kit-tool' });
      let timer = null; K.setCleanup(() => clearTimeout(timer));
      root.append(K.dropZone('Drop an animation, or click to choose', 'GIF, WebP, APNG, AVIF', ANIM_ACCEPT, false, async fs => {
        const file = fs[0]; busy(out, 'Reading ...'); player.textContent = ''; clearTimeout(timer);
        try {
          const fd = new FormData(); fd.append('file', file, file.name);
          const j = await post('/api/kit/anim/info', fd);
          out.textContent = '';
          const rows = [['Frame', 'Shows for (ms)', 'Starts at (ms)']]; let t = 0; j.durations_ms.forEach((d, i) => { rows.push([String(i + 1), String(d), String(t)]); t += d; });
          renderOutput(out, { html: `<dl><dt>Format</dt><dd>${K.esc(j.format)}</dd><dt>Size</dt><dd>${j.width} × ${j.height} px · ${eiFormatSize(j.file_size)}</dd><dt>Animated</dt><dd>${j.animated ? 'Yes' : 'No, a single frame'}</dd><dt>Frames</dt><dd>${j.frame_count}</dd><dt>Length</dt><dd>${(j.total_ms / 1000).toFixed(3)} s</dd><dt>Frame rate</dt><dd>${j.fps ?? '?'} fps (average)</dd><dt>Repeats</dt><dd>${K.esc(j.loop_text)}</dd><dt>Transparency</dt><dd>${j.transparent ? 'Yes' : 'No'}</dd><dt>Colours in frame 1</dt><dd>${j.first_frame_colors ?? '?'}</dd></dl>`, table: rows }, { id: 'anim' });
          const { frames, durations } = await getFrames(file);
          const view = newCanvas(frames[0].canvas.width, frames[0].canvas.height); view.classList.add('kit-out-canvas');
          let i = 0, playing = true, speed = 1;
          const label = h('span', { class: 'kit-meta' });
          const show = () => { const x = view.getContext('2d'); x.clearRect(0, 0, view.width, view.height); x.drawImage(frames[i].canvas, 0, 0); label.textContent = `Frame ${i + 1} of ${frames.length}`; };
          const tick = () => { show(); if (!playing) return; timer = setTimeout(() => { i = (i + 1) % frames.length; tick(); }, Math.max(10, durations[i] / speed)); };
          const playBtn = btn('fa-pause', 'Pause', () => { playing = !playing; playBtn.querySelector('span').textContent = playing ? 'Pause' : 'Play'; playBtn.querySelector('i').className = `fa-solid ${playing ? 'fa-pause' : 'fa-play'}`; clearTimeout(timer); if (playing) tick(); });
          player.append(h('h3', { class: 'kit-group', text: 'Player' }), h('div', { class: 'kit-canvas-wrap bg-checkerboard' }, view),
            h('div', { class: 'kit-out-actions' }, btn('fa-backward-step', 'Back', () => { playing = true; playBtn.click(); i = (i - 1 + frames.length) % frames.length; show(); }), playBtn, btn('fa-forward-step', 'Next', () => { playing = true; playBtn.click(); i = (i + 1) % frames.length; show(); }),
              h('label', { class: 'kit-fmt-label' }, 'Speed', (() => { const s = h('select', { class: 'kit-fmt' }, ...[0.25, 0.5, 1, 1.5, 2, 4].map(v => h('option', { value: v, text: `${v}×`, selected: v === 1 || null }))); s.addEventListener('change', () => { speed = parseFloat(s.value); }); return s; })()),
              btn('fa-download', 'Save this frame', async () => saveBlob(await canvasToBlob(frames[i].canvas), `${stemOf(file.name)}_frame_${i + 1}.png`)), label));
          tick();
        } catch (e) { errBox(out, e); }
      }), out, player);
    },
  }, {
    id: 'anim-frames', group: 'Inspect & frames', name: 'Extract frames', type: 'custom',
    desc: 'Every frame of a GIF, WebP, APNG or AVIF as separate PNG pictures, in a ZIP.',
    keywords: 'gif to frames extract gif frames split gif into frames image sequence png sequence capture gif frames',
    mount(root) {
      const out = h('div', { class: 'kit-out' });
      root.append(K.dropZone('Drop an animation, or click to choose', '', ANIM_ACCEPT, false, async fs => {
        busy(out, 'Pulling the frames out ...');
        try {
          const { frames, durations } = await getFrames(fs[0]); out.textContent = '';
          renderOutput(out, { files: frames.map((f, i) => ({ name: f.name, blob: f.blob, preview: URL.createObjectURL(f.blob) })), zipName: `${stemOf(fs[0].name)}_frames.zip`, note: `${frames.length} frames, ${durations.reduce((a, b) => a + b, 0)} ms in total` }, { id: 'frames' });
        } catch (e) { errBox(out, e); }
      }), out);
    },
  }]);

  // ------------------------------------------------------------------ make animations
  add('anim', [{
    id: 'frames-to-anim', group: 'Make animations', name: 'Pictures to GIF', type: 'custom',
    desc: 'Turn a set of pictures into an animated GIF, WebP, APNG or AVIF, with the timing you choose.',
    keywords: 'images to gif make gif from pictures slideshow png to gif jpg to gif animation maker create gif',
    mount(root) {
      const files = []; const list = h('div', { class: 'kit-thumbs' }); const out = h('div', { class: 'kit-out' });
      const form = optionsForm([
        { key: 'frame_ms', label: 'Each picture shows for (ms)', type: 'number', default: 500, min: 10 },
        { key: 'format', label: 'Save as', type: 'select', choices: FORMATS, default: 'gif' },
        { key: 'loop', label: 'Plays', type: 'select', choices: [['0', 'Forever'], ['1', 'Once'], ['2', 'Twice'], ['3', '3 times']], default: '0' },
        { key: 'fit', label: 'Different sizes', type: 'select', choices: [['first', 'Fit into the first picture\'s size'], ['largest', 'Fit into the largest size']], default: 'first' },
        { key: 'sort', label: 'Sort by file name', type: 'check', default: true },
      ]);
      root.append(K.dropZone('Drop the pictures (frames), or click to choose', 'Order follows the file names, or the order you add them.', 'image/*', true, fs => { files.push(...fs); thumbs(); }), list, form.el,
        h('div', { class: 'kit-gen-actions' }, btn('fa-play', 'Make the animation', run, 'ei-btn ei-btn-ink'), btn('fa-trash-can', 'Remove all', () => { files.length = 0; thumbs(); })), out);
      function thumbs() { list.textContent = ''; files.forEach((f, i) => { const im = h('img', { src: URL.createObjectURL(f), style: { width: '64px', height: '64px', objectFit: 'contain' } }); list.append(h('button', { type: 'button', class: 'kit-thumb', title: `${f.name} (click to remove)`, onclick: () => { files.splice(i, 1); thumbs(); } }, im)); }); }
      async function run() {
        if (!files.length) return alert('Add some pictures first.');
        const o = form.get(); const ordered = o.sort ? [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) : files;
        const fd = new FormData(); ordered.forEach(f => fd.append('files', f, f.name));
        fd.append('frame_ms', String(o.frame_ms)); fd.append('format', o.format); fd.append('loop', String(o.loop)); fd.append('fit', o.fit);
        busy(out, 'Making the animation ...');
        try { const j = await post('/api/kit/anim/from-frames', fd); out.textContent = ''; out.append(animPreview(fileOutToBlob(j.file), j.file.filename, { meta: `${ordered.length} frames` })); } catch (e) { errBox(out, e); }
      }
    },
  }, {
    id: 'sheet-to-anim', group: 'Make animations', name: 'Sprite sheet to GIF', type: 'custom',
    desc: 'Cut a sprite sheet into frames and play them as an animation.',
    keywords: 'sprite sheet to gif convert sprite sheet animate bitmap sprites',
    mount(root) {
      let file = null, sheet = null; const out = h('div', { class: 'kit-out' }); const prev = h('div', { class: 'kit-out' });
      const form = optionsForm([
        { key: 'cols', label: 'Columns', type: 'number', default: 4, min: 1 }, { key: 'rows', label: 'Rows', type: 'number', default: 1, min: 1 },
        { key: 'count', label: 'Number of frames (0 = all)', type: 'number', default: 0, min: 0 },
        { key: 'frame_ms', label: 'Frame time (ms)', type: 'number', default: 100, min: 10 },
        { key: 'format', label: 'Save as', type: 'select', choices: FORMATS, default: 'gif' },
      ], () => grid());
      root.append(K.dropZone('Drop a sprite sheet, or click to choose', '', 'image/*', false, async fs => { file = fs[0]; sheet = await K.loadImage(file); grid(); }), form.el, prev, h('div', { class: 'kit-gen-actions' }, btn('fa-play', 'Make the animation', run, 'ei-btn ei-btn-ink')), out);
      function grid() {
        if (!sheet) return; const o = form.get(); const c = K.cloneCanvas(sheet); const x = c.getContext('2d'); x.strokeStyle = '#ff1a6b'; x.lineWidth = Math.max(1, c.width / 400);
        for (let i = 1; i < o.cols; i++) { x.beginPath(); x.moveTo(c.width * i / o.cols, 0); x.lineTo(c.width * i / o.cols, c.height); x.stroke(); }
        for (let j = 1; j < o.rows; j++) { x.beginPath(); x.moveTo(0, c.height * j / o.rows); x.lineTo(c.width, c.height * j / o.rows); x.stroke(); }
        renderOutput(prev, { canvas: c, note: `Each frame: ${Math.floor(sheet.width / o.cols)} × ${Math.floor(sheet.height / o.rows)} px` }, { id: 'sheet' });
      }
      async function run() {
        if (!file) return alert('Choose a sprite sheet first.');
        const fd = new FormData(); fd.append('file', file, file.name); Object.entries(form.get()).forEach(([k, v]) => fd.append(k, String(v)));
        busy(out, 'Making the animation ...');
        try { const j = await post('/api/kit/anim/from-sheet', fd); out.textContent = ''; out.append(animPreview(fileOutToBlob(j.file), j.file.filename, { pixelated: true })); } catch (e) { errBox(out, e); }
      }
    },
  }, {
    id: 'video-to-anim', group: 'Make animations', name: 'Video to GIF / WebP / AVIF', type: 'custom',
    desc: 'MP4, MOV, WebM or MKV clip to animated GIF, WebP, APNG or AVIF, with start time, length, size and frame rate.',
    keywords: 'mp4 to gif mov to gif mp4 to webp mov to webp mp4 to avif mov to avif mp4 to apng video to gif clip',
    mount(root) {
      let file = null; const out = h('div', { class: 'kit-out' }); const vid = h('video', { controls: true, style: { maxWidth: '100%', maxHeight: '45vh' }, hidden: true });
      const form = optionsForm([
        { key: 'format', label: 'Make', type: 'select', choices: FORMATS, default: 'gif' },
        { key: 'start', label: 'Start at (seconds)', type: 'number', default: 0, min: 0, step: 0.1 },
        { key: 'duration', label: 'Length (seconds, 0 = to the end)', type: 'number', default: 5, min: 0, step: 0.1 },
        { key: 'fps', label: 'Frames per second', type: 'range', min: 1, max: 30, default: 12 },
        { key: 'width', label: 'Width (px, 0 = original)', type: 'number', default: 480, min: 0 },
        { key: 'loop', label: 'Repeat forever', type: 'check', default: true },
      ]);
      const useNow = btn('fa-clock', 'Start from the video\'s current time', () => form.set('start', Math.round(vid.currentTime * 10) / 10));
      root.append(K.dropZone('Drop a video, or click to choose', 'MP4, MOV, WebM, MKV, AVI', 'video/*,.mkv,.mov,.avi', false, fs => { file = fs[0]; vid.src = URL.createObjectURL(file); vid.hidden = false; }), vid, form.el,
        h('div', { class: 'kit-gen-actions' }, btn('fa-play', 'Make the animation', run, 'ei-btn ei-btn-ink'), useNow), out);
      async function run() {
        if (!file) return alert('Choose a video first.');
        const o = form.get(); const fd = new FormData(); fd.append('file', file, file.name);
        fd.append('format', o.format); fd.append('start', String(o.start)); fd.append('duration', String(o.duration)); fd.append('fps', String(o.fps)); fd.append('width', String(o.width)); fd.append('loop', o.loop ? '0' : '1');
        busy(out, 'Reading the video and making the animation. Long clips take a while ...');
        try { const j = await post('/api/kit/anim/from-video', fd); out.textContent = ''; out.append(animPreview(fileOutToBlob(j.file), j.file.filename)); } catch (e) { errBox(out, e); }
      }
    },
  }]);

  // ------------------------------------------------------------------ any picture effect on every frame
  const FRAME_EXTRAS = [
    { id: 'frame-counter', name: 'Frame counter', options: [{ key: 'pos', label: 'Where', type: 'select', choices: [['br', 'Bottom right'], ['bl', 'Bottom left'], ['tr', 'Top right'], ['tl', 'Top left']], default: 'br' }, { key: 'color', label: 'Colour', type: 'color', default: '#ffffff' }, { key: 'size', label: 'Size', type: 'range', min: 4, max: 30, default: 10, unit: '%' }],
      apply(c, o, info) { return stamp(c, `${info.index + 1}/${info.count}`, o); } },
    { id: 'timer', name: 'Timer (seconds)', options: [{ key: 'pos', label: 'Where', type: 'select', choices: [['br', 'Bottom right'], ['bl', 'Bottom left'], ['tr', 'Top right'], ['tl', 'Top left']], default: 'br' }, { key: 'color', label: 'Colour', type: 'color', default: '#ffffff' }, { key: 'size', label: 'Size', type: 'range', min: 4, max: 30, default: 10, unit: '%' }],
      apply(c, o, info) { return stamp(c, `${(info.time / 1000).toFixed(2)} s`, o); } },
  ];
  function stamp(c, text, o) {
    const x = c.getContext('2d'); const fs = Math.max(8, Math.min(c.width, c.height) * o.size / 100); x.font = `700 ${fs}px Consolas, monospace`;
    const tw = x.measureText(text).width; const m = fs * 0.4; const px = o.pos[1] === 'l' ? m : c.width - tw - m; const py = o.pos[0] === 't' ? m + fs : c.height - m;
    x.lineWidth = fs / 6; x.strokeStyle = '#000'; x.strokeText(text, px, py); x.fillStyle = o.color; x.fillText(text, px, py); return c;
  }
  add('anim', [{
    id: 'anim-effects', group: 'Edit animations', name: 'Effects & text on every frame', type: 'custom',
    desc: 'Use any picture effect on a whole GIF: add text, watermark, blur, pixelate, sharpen, brightness, remove background colour, glitch, outline, timer, frame counter ...',
    keywords: 'add text to gif watermark gif blur gif pixelate gif sharpen gif brightness contrast gif censor gif remove gif background replace gif color glitch gif noise gif outline stroke silhouette stencil grayscale dithered gif add timer frame counter',
    mount(root) {
      let file = null, frames = null, durations = null;
      const effects = [...K.tools.filter(t => t.type === 'image' && (t.cat === 'effects' || ['add-text', 'watermark', 'censor', 'border', 'round-corners', 'outline', 'add-grid', 'polaroid', 'shape-crop', 'flip', 'rotate', 'overlay'].includes(t.id))), ...FRAME_EXTRAS];
      const sel = h('select', { class: 'kit-fmt', 'aria-label': 'Effect' }, ...effects.map(t => h('option', { value: t.id, text: t.name })));
      sel.value = 'add-text';
      const optsBox = h('div'); const prev = h('div', { class: 'kit-out' }); const out = h('div', { class: 'kit-out' });
      const fmt = h('select', { class: 'kit-fmt', 'aria-label': 'Save as' }, h('option', { value: 'same', text: 'Same type' }), ...FORMATS.map(([v, l]) => h('option', { value: v, text: l })));
      let form = null;
      const effect = () => effects.find(t => t.id === sel.value);
      const build = () => { optsBox.textContent = ''; form = optionsForm(effect().options || [], () => preview()); optsBox.append(form.el); preview(); };
      sel.addEventListener('change', build);
      root.append(K.dropZone('Drop a GIF, WebP, APNG or AVIF animation, or click to choose', '', ANIM_ACCEPT, false, async fs => {
        file = fs[0]; busy(prev, 'Reading the frames ...');
        try { ({ frames, durations } = await getFrames(file)); preview(); } catch (e) { errBox(prev, e); }
      }), h('div', { class: 'kit-row' }, h('label', { class: 'kit-fmt-label' }, 'Effect', sel), h('label', { class: 'kit-fmt-label' }, 'Save as', fmt)), optsBox, prev,
      h('div', { class: 'kit-gen-actions' }, btn('fa-play', 'Apply to every frame', run, 'ei-btn ei-btn-ink')), out);
      build();
      const infoFor = (i, c) => ({ s: 1, preview: false, full: c, src: c, name: file.name, item: { file, src: c, s: 1 }, index: i, count: frames.length, time: durations.slice(0, i).reduce((a, b) => a + b, 0) });
      async function applyTo(i) { const t = effect(); const c = K.cloneCanvas(frames[i].canvas); let r = await t.apply(c, form.get(), infoFor(i, c)); if (r && r.canvas) r = r.canvas; return r instanceof HTMLCanvasElement ? r : c; }
      async function preview() {
        if (!frames || !form) return;
        try { const r = await applyTo(0); renderOutput(prev, { canvas: r, note: `First of ${frames.length} frames` }, { id: 'frame' }); } catch (e) { errBox(prev, e); }
      }
      async function run() {
        if (!frames) return alert('Choose an animation first.');
        busy(out, `Working on ${frames.length} frames ...`);
        try {
          const done = []; for (let i = 0; i < frames.length; i++) done.push(await applyTo(i));
          const ext = (K.extOf(file.name) || 'gif').replace('png', 'apng'); const f = fmt.value === 'same' ? (['gif', 'webp', 'apng', 'avif'].includes(ext) ? ext : 'gif') : fmt.value;
          const j = await encodeFrames(done, durations, f); out.textContent = '';
          out.append(animPreview(fileOutToBlob(j.file), `${stemOf(file.name)}_${effect().id}.${j.file.filename.split('.').pop()}`));
        } catch (e) { errBox(out, e); }
      }
    },
  }]);

  // ------------------------------------------------------------------ screen recorder
  add('anim', [{
    id: 'screen-recorder', group: 'Record', name: 'Screen recorder', type: 'custom',
    desc: 'Record your screen, a window or a tab (with sound if you like) and save it as a video or GIF.',
    keywords: 'screen recorder capture record screen video webm mp4 gif screencast take a screenshot',
    mount(root) {
      let stream = null, rec = null, chunks = [], started = 0, tick = null, last = null;
      const status = h('p', { class: 'kit-big-display', text: '00:00' }); const out = h('div', { class: 'kit-out' });
      const form = optionsForm([
        { key: 'audio', label: 'Record sound too', type: 'check', default: false },
        { key: 'mic', label: 'Add microphone', type: 'check', default: false },
        { key: 'fps', label: 'Frames per second', type: 'select', choices: [['15', '15'], ['30', '30'], ['60', '60']], default: '30' },
      ]);
      const startBtn = btn('fa-circle', 'Start recording', start, 'ei-btn ei-btn-ink'); const stopBtn = btn('fa-stop', 'Stop', stop); stopBtn.disabled = true;
      const shotBtn = btn('fa-camera', 'Take a screenshot', shot);
      root.append(form.el, status, h('div', { class: 'kit-gen-actions' }, startBtn, stopBtn, shotBtn), h('p', { class: 'kit-note', text: 'Windows asks which screen, window or tab to share. Nothing leaves this computer.' }), out);
      K.setCleanup(() => { try { if (rec && rec.state !== 'inactive') rec.stop(); } catch (e) {} if (stream) stream.getTracks().forEach(t => t.stop()); clearInterval(tick); });
      async function grab(o) {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) throw new Error('Screen capture is not available in this window.');
        const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: parseInt(o.fps, 10) }, audio: o.audio });
        if (o.mic) { try { const m = await navigator.mediaDevices.getUserMedia({ audio: true }); m.getAudioTracks().forEach(t => s.addTrack(t)); } catch (e) { eiToast('Microphone not available'); } }
        return s;
      }
      async function start() {
        try {
          const o = form.get(); stream = await grab(o); chunks = [];
          const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || '';
          rec = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
          rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
          rec.onstop = done; stream.getVideoTracks()[0].addEventListener('ended', () => { if (rec && rec.state !== 'inactive') rec.stop(); });
          rec.start(1000); started = Date.now(); startBtn.disabled = true; stopBtn.disabled = false; out.textContent = '';
          tick = setInterval(() => { const s = Math.floor((Date.now() - started) / 1000); status.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }, 250);
        } catch (e) { if (e.name !== 'NotAllowedError') alert(e.message); }
      }
      function stop() { if (rec && rec.state !== 'inactive') rec.stop(); }
      function done() {
        clearInterval(tick); if (stream) stream.getTracks().forEach(t => t.stop()); startBtn.disabled = false; stopBtn.disabled = true;
        last = new Blob(chunks, { type: 'video/webm' }); const name = `screen_recording_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`;
        const v = h('video', { src: URL.createObjectURL(last), controls: true, style: { maxWidth: '100%', maxHeight: '55vh' } });
        out.textContent = '';
        out.append(v, h('div', { class: 'kit-out-actions' }, btn('fa-download', 'Save video (WebM)', () => saveBlob(last, name), 'ei-btn ei-btn-ink kit-btn-sm'),
          btn('fa-film', 'Make a GIF of it', async () => {
            const fd = new FormData(); fd.append('file', last, name); fd.append('format', 'gif'); fd.append('fps', '10'); fd.append('width', '640'); fd.append('duration', '0'); fd.append('loop', '0');
            const box = h('div', { class: 'kit-out' }); out.append(box); busy(box, 'Making the GIF ...');
            try { const j = await post('/api/kit/anim/from-video', fd); box.textContent = ''; box.append(animPreview(fileOutToBlob(j.file), j.file.filename)); } catch (e) { errBox(box, e); }
          }), h('span', { class: 'kit-meta', text: `${eiFormatSize(last.size)} · Convert files can turn it into MP4.` })));
      }
      async function shot() {
        try {
          const s = await grab({ fps: '30', audio: false }); const v = h('video', { muted: true }); v.srcObject = s; await v.play();
          await new Promise(r => setTimeout(r, 300));
          const c = newCanvas(v.videoWidth, v.videoHeight); c.getContext('2d').drawImage(v, 0, 0); s.getTracks().forEach(t => t.stop());
          renderOutput(out, { canvas: c, filename: 'screenshot.png' }, { id: 'screenshot' });
        } catch (e) { if (e.name !== 'NotAllowedError') alert(e.message); }
      }
    },
  }]);
})();
