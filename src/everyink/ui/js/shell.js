/* EveryInk shell: navigation, message dialog, sliders, saving files, saved-files list.
 * The tool scripts (bg.js, converter.js, ...) are the same ones Create Tools Studio uses;
 * this file gives them the few shared helpers they expect. */

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------
// The nine big tools have their own panels (#panel-bg, #panel-convert). They are listed in the
// tool kit like every other tool (see eiRegisterPanelTools), so the rail only shows them when
// the person puts them there.
const EI_TOOLS = {
  bg:          { panel: 'bg',      cat: 'image',   icon: 'fa-eraser',       title: 'Remove background',           blurb: 'Cut the subject out of a picture and save it as a transparent PNG.', keywords: 'cutout transparent png erase backdrop subject' },
  ocr:         { panel: 'convert', cat: 'image',   icon: 'fa-file-lines',   title: 'Image to text',               blurb: 'Read the words in screenshots, scans and photos so you can copy them.', keywords: 'ocr scan read words extract text screenshot photo' },
  pixelart:    { panel: 'convert', cat: 'effects', icon: 'fa-border-all',   title: 'Image to pixel art',          blurb: 'Turn a picture into chunky pixels, with palette and size controls.', keywords: 'pixelate 8-bit retro palette sprite' },
  spritesheet: { panel: 'convert', cat: 'anim',    icon: 'fa-table-cells',  title: 'GIF to sprite sheet',         blurb: 'Lay the frames of an animated GIF out on one sheet for games.', keywords: 'frames grid atlas game' },
  videofps:    { panel: 'convert', cat: 'anim',    icon: 'fa-clapperboard', title: 'Video frame rate and frames', blurb: 'Change how many frames per second a video has, or pull its frames out as pictures.', keywords: 'fps mp4 extract frames slow fast' },
  convert:     { panel: 'convert', cat: 'files',   icon: 'fa-repeat',       title: 'Convert files',               blurb: 'Change audio, pictures, documents, spreadsheets and archives to another format.', keywords: 'format converter mp3 wav png jpg webp pdf docx xlsx csv zip video audio' },
  compress:    { panel: 'convert', cat: 'files',   icon: 'fa-down-left-and-up-right-to-center', title: 'Compress files', blurb: 'Make pictures, audio and PDFs smaller and see how much space you saved.', keywords: 'smaller shrink reduce size optimise' },
  midi:        { panel: 'convert', cat: 'files',   icon: 'fa-music',        title: 'Audio to MIDI',               blurb: 'Turn a recording into MIDI notes, check them on a piano roll and play them back.', keywords: 'music transcribe notes melody piano roll wav mp3' },
  tools:       { panel: 'convert', cat: 'files',   icon: 'fa-toolbox',      title: 'Quick tools',                 blurb: 'One-step jobs: MIDI to WAV, PDF to text, CSV to Excel and more.', keywords: 'midi to wav pdf to text text to pdf csv to excel excel to json image to svg image to pdf' },
};
// Tool kit sections (js/kit/*.js): one rail item each, drawn inside #panel-kit.
// This file loads before the kit, so eiBoot() calls this again once EIKit exists.
function eiRegisterKitTools() {
  ['all', 'image', 'effects', 'anim', 'draw', 'colors', 'text', 'code', 'numbers', 'time', 'random', 'files'].forEach(cat => {
    const meta = (window.EIKit && EIKit.CATS[cat]) || { title: cat, blurb: '' };
    EI_TOOLS[`kit-${cat}`] = { panel: 'kit', kitCat: cat, icon: meta.icon || 'fa-toolbox', title: meta.title, blurb: meta.blurb };
  });
  // The kit's "Files" section sits in the Files category, so the rail calls it something clearer
  EI_TOOLS['kit-files'].label = 'File utilities';
}
eiRegisterKitTools();

/** List the big panel tools in the tool kit, first in their section, so search and "All tools" find them. */
function eiRegisterPanelTools() {
  if (!window.EIKit) return;
  const bySection = {};
  for (const [id, t] of Object.entries(EI_TOOLS)) {
    if (!t.cat || EIKit.byId[id]) continue;
    (bySection[t.cat] = bySection[t.cat] || []).push({ id, type: 'panel', name: t.title, desc: t.blurb, keywords: t.keywords, group: 'Main tools' });
  }
  Object.keys(bySection).reverse().forEach(cat => EIKit.add(cat, bySection[cat], true));
}

// What is open. eiActiveTool is a rail key: a section ('kit-image') or one tool ('t:crop', 't:bg').
// A tool only has a rail button when the person put it in the sidebar; otherwise its section is marked.
let eiActiveTool = 'kit-all';
let eiActiveSection = 'kit-all';
let eiOrigSetConvertSubNav = null;

function eiMarkNav() {
  const items = Array.from(document.querySelectorAll('#eiNav .ei-nav-item'));
  const want = items.some(btn => btn.dataset.tool === eiActiveTool) ? eiActiveTool : eiActiveSection;
  items.forEach(btn => {
    const on = btn.dataset.tool === want;
    btn.classList.toggle('active', on);
    if (on) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
  });
}

function eiSetActive(key, section) {
  eiActiveTool = key;
  eiActiveSection = section || key;
  eiMarkNav();
  try { localStorage.setItem('everyink_last_tool', key); } catch (e) {}
}

function eiSetHead(title, blurb) {
  const t = document.getElementById('eiToolTitle');
  const b = document.getElementById('eiToolBlurb');
  if (t) t.textContent = title;
  if (b) b.textContent = blurb || '';
  document.title = `${title} · EveryInk`;
}

/** The "All ... tools" link above a panel tool; the kit draws its own for its tools. */
function eiPanelBack(cat) {
  const back = document.getElementById('eiPanelBack');
  if (!back) return;
  const meta = cat && window.EIKit && EIKit.CATS[cat];
  back.hidden = !meta;
  if (!meta) return;
  back.querySelector('span').textContent = `All ${meta.title.toLowerCase()} tools`;
  back.onclick = () => eiOpenTool(`kit-${cat}`);
}

function eiShowPanel(panelId) {
  ['bg', 'convert', 'kit'].forEach(id => {
    const el = document.getElementById(`panel-${id}`);
    if (el) el.classList.toggle('hidden', id !== panelId);
  });
  // Leaving the converter: stop MIDI playback and any playing media
  if (panelId !== 'convert') {
    try { if (typeof midiSynth !== 'undefined' && midiSynth && typeof midiSynth.stop === 'function') midiSynth.stop(); } catch (e) {}
    try { if (typeof stopMidiPlayback === 'function') stopMidiPlayback(); } catch (e) {}
    const conv = document.getElementById('panel-convert');
    if (conv) conv.querySelectorAll('video, audio').forEach(m => { try { m.pause(); } catch (e) {} });
  }
  fetch('/api/warm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tool: panelId }),
  }).catch(() => {});
}

/** Open a section ('kit-image'), a panel tool ('bg') or any kit tool ('crop'); rail keys ('t:crop') work too. */
function eiOpenTool(toolId) {
  if (typeof toolId !== 'string') return;
  if (toolId.startsWith('t:')) toolId = toolId.slice(2);
  const tool = EI_TOOLS[toolId];
  const stage = document.getElementById('eiStage');

  if (!tool) {
    // An ordinary kit tool: the kit draws it and marks the rail itself
    if (!window.EIKit || !EIKit.byId[toolId]) return;
    eiShowPanel('kit');
    eiPanelBack(null);
    EIKit.openTool(toolId);
    return;
  }

  eiShowPanel(tool.panel);
  if (tool.panel === 'kit') {
    eiPanelBack(null);
    eiSetActive(toolId);
    if (window.EIKit) EIKit.openCategory(tool.kitCat);
  } else {
    if (window.EIKit) EIKit.leave();
    if (tool.panel === 'convert') {
      if (typeof ensureConvertLoaded === 'function') ensureConvertLoaded();
      if (eiOrigSetConvertSubNav) eiOrigSetConvertSubNav(toolId);
    }
    eiSetHead(tool.title, tool.blurb);
    eiPanelBack(tool.cat);
    eiSetActive(`t:${toolId}`, `kit-${tool.cat}`);
  }
  if (stage) stage.scrollTop = 0;
  setTimeout(() => initAllSliders(), 20);
}

// The tool scripts call switchTab('bg' | 'convert' | 'ocr') to jump between tools.
function switchTab(tabId) {
  if (tabId === 'convert') {
    const open = eiActiveTool.replace(/^t:/, '');
    return eiOpenTool(EI_TOOLS[open] && EI_TOOLS[open].panel === 'convert' ? open : 'convert');
  }
  if (EI_TOOLS[tabId]) return eiOpenTool(tabId);
}

function eiBoot() {
  // Route the converter's own sub-navigation through the rail, so title and highlight stay in step
  if (typeof setConvertSubNav === 'function') {
    eiOrigSetConvertSubNav = setConvertSubNav;
    window.setConvertSubNav = function (navId) {
      if (EI_TOOLS[navId]) eiOpenTool(navId); else eiOrigSetConvertSubNav(navId);
    };
  }
  try { if (typeof initBgRemover === 'function') initBgRemover(); } catch (e) { console.warn('Remove background failed to start:', e); }
  try { if (typeof initConvertAnything === 'function') initConvertAnything(); } catch (e) { console.warn('Converter failed to start:', e); }

  eiRegisterKitTools();
  eiRegisterPanelTools();
  if (window.eiRail) eiRail.init();

  let first = 'kit-all';
  try {
    const last = (localStorage.getItem('everyink_last_tool') || '').replace(/^t:/, '');
    if (last && (EI_TOOLS[last] || (window.EIKit && EIKit.byId[last]))) first = last;
  } catch (e) {}
  eiOpenTool(first);
  ctsDownloadManager.init();
  initAllSliders();
}

// Dropping a file outside a drop area must not navigate the window away to that file
['dragover', 'drop'].forEach(type => {
  window.addEventListener(type, e => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
  });
});

// ---------------------------------------------------------------------------
// Range sliders: keep the inked part of the track in step with the value
// ---------------------------------------------------------------------------
function updateSliderProgress(slider) {
  if (!slider) return;
  const min = parseFloat(slider.min !== '' && slider.min != null ? slider.min : 0);
  const max = parseFloat(slider.max !== '' && slider.max != null ? slider.max : 100);
  const val = parseFloat(slider.value !== '' && slider.value != null ? slider.value : min);
  const range = max - min;
  const ratio = range > 0 ? Math.min(1, Math.max(0, (val - min) / range)) : 0;
  let fillPos = '0%';
  if (ratio >= 1) fillPos = '100%';
  else if (ratio > 0) fillPos = `calc(8px + ${ratio} * (100% - 16px))`;
  slider.style.setProperty('--slider-fill-pos', fillPos);
}

function initAllSliders() {
  document.querySelectorAll('input[type="range"]').forEach(updateSliderProgress);
}

// Scripts set slider.value directly; re-sync the fill when they do
try {
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  if (desc && desc.set) {
    Object.defineProperty(HTMLInputElement.prototype, 'value', {
      configurable: true,
      enumerable: desc.enumerable,
      get() { return desc.get.call(this); },
      set(v) { desc.set.call(this, v); if (this.type === 'range') updateSliderProgress(this); },
    });
  }
} catch (e) {}
['input', 'change'].forEach(type => {
  document.addEventListener(type, e => {
    if (e.target && e.target.type === 'range') updateSliderProgress(e.target);
  });
});

// ---------------------------------------------------------------------------
// Message dialog (alert / confirm)
// ---------------------------------------------------------------------------
const eiDialog = {
  _resolve: null,
  _lastFocus: null,
  open({ message = '', title = 'EveryInk', confirm = false, okText = 'OK', cancelText = 'Cancel' } = {}) {
    const veil = document.getElementById('eiDialogVeil');
    if (!veil) return Promise.resolve(true);
    if (this._resolve) this.close(false);
    document.getElementById('eiDialogTitle').textContent = title;
    document.getElementById('eiDialogMessage').textContent = String(message == null ? '' : message);
    const ok = document.getElementById('eiDialogOk');
    const cancel = document.getElementById('eiDialogCancel');
    ok.textContent = okText;
    cancel.textContent = cancelText;
    cancel.hidden = !confirm;
    this._lastFocus = document.activeElement;
    veil.hidden = false;
    setTimeout(() => ok.focus(), 0);
    return new Promise(resolve => { this._resolve = resolve; });
  },
  close(result) {
    const veil = document.getElementById('eiDialogVeil');
    if (veil) veil.hidden = true;
    const resolve = this._resolve;
    this._resolve = null;
    try { if (this._lastFocus && this._lastFocus.focus) this._lastFocus.focus(); } catch (e) {}
    if (resolve) resolve(result);
  },
  get isOpen() { return !!this._resolve; },
};

window.alert = function (message) { return eiDialog.open({ message }); };
window.eiConfirm = function (message, okText = 'OK') { return eiDialog.open({ message, confirm: true, okText }); };

document.addEventListener('click', e => {
  if (!eiDialog.isOpen) return;
  if (e.target.id === 'eiDialogOk') eiDialog.close(true);
  else if (e.target.id === 'eiDialogCancel' || e.target.id === 'eiDialogVeil') eiDialog.close(false);
});
document.addEventListener('keydown', e => {
  // The message dialog can sit on top of Settings, so it gets the key first
  if (eiDialog.isOpen) {
    if (e.key === 'Escape') { e.preventDefault(); eiDialog.close(false); }
    else if (e.key === 'Enter') { e.preventDefault(); eiDialog.close(true); }
    return;
  }
  if (eiSettings.isOpen && e.key === 'Escape') { e.preventDefault(); eiSettings.close(); return; }
  if (e.key === 'Escape' && window.ctsDownloadManager && ctsDownloadManager.isOpen) ctsDownloadManager.close();
});

// ---------------------------------------------------------------------------
// Fullscreen: Settings switch, Alt+Enter or F11, remembered for the next start
// ---------------------------------------------------------------------------
window.eiFullscreen = {
  api() { return (window.pywebview && window.pywebview.api) ? window.pywebview.api : null; },
  async get() {
    const api = this.api();
    if (api && api.get_app_settings) {
      try { const r = await api.get_app_settings(); return !!(r && r.fullscreen); } catch (e) { return false; }
    }
    return !!document.fullscreenElement;
  },
  async set(on) {
    const api = this.api();
    if (api && api.set_fullscreen) {
      try { const r = await api.set_fullscreen(!!on); this.changed(r); return r && !r.error ? !!r.fullscreen : null; } catch (e) { return null; }
    }
    // Opened outside the app window (browser fallback): use the page's own fullscreen
    try {
      if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen();
      if (!on && document.fullscreenElement) await document.exitFullscreen();
      this.changed({ fullscreen: !!on });
      return !!on;
    } catch (e) { return null; }
  },
  async toggle() {
    const api = this.api();
    if (api && api.toggle_fullscreen) {
      try { const r = await api.toggle_fullscreen(); this.changed(r); return r && !r.error ? !!r.fullscreen : null; } catch (e) { return null; }
    }
    return this.set(!document.fullscreenElement);
  },
  changed(r) {
    if (!r || r.error) return;
    this.mark(!!r.fullscreen);
    window.dispatchEvent(new CustomEvent('ei-fullscreen', { detail: { fullscreen: !!r.fullscreen } }));
  },
  mark(on) {
    document.documentElement.classList.toggle('ei-fullscreen', !!on);
    const box = document.getElementById('eiFullscreenToggle');
    if (box) box.checked = !!on;
  },
};

function eiCloseApp() {
  const api = eiNativeApi();
  if (api && api.close_app) api.close_app(); else window.close();
}

window.addEventListener('pywebviewready', () => { eiFullscreen.get().then(on => eiFullscreen.mark(on)); });
if (window.pywebview && window.pywebview.api) eiFullscreen.get().then(on => eiFullscreen.mark(on));

window.addEventListener('ei-fullscreen', e => {
  eiToast(e.detail.fullscreen ? 'Fullscreen on. Press Alt+Enter to leave.' : 'Fullscreen off');
});

// Capture phase, so Enter never also presses a button or starts a conversion
window.addEventListener('keydown', e => {
  const altEnter = e.key === 'Enter' && e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey;
  const f11 = e.key === 'F11' && !e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey;
  if (!altEnter && !f11) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (!e.repeat) eiFullscreen.toggle();
}, true);

// ---------------------------------------------------------------------------
// Settings dialog
// ---------------------------------------------------------------------------
const eiSettings = {
  _lastFocus: null,
  get isOpen() { const v = document.getElementById('eiSettingsVeil'); return !!(v && !v.hidden); },
  async open() {
    const veil = document.getElementById('eiSettingsVeil');
    if (!veil) return;
    this._lastFocus = document.activeElement;
    veil.hidden = false;
    const box = document.getElementById('eiFullscreenToggle');
    if (box) {
      box.checked = document.documentElement.classList.contains('ei-fullscreen');
      setTimeout(() => box.focus(), 0);
      box.checked = await eiFullscreen.get();
    }
  },
  close() {
    const veil = document.getElementById('eiSettingsVeil');
    if (veil) veil.hidden = true;
    try { if (this._lastFocus && this._lastFocus.focus) this._lastFocus.focus(); } catch (e) {}
  },
};

document.addEventListener('change', async e => {
  if (!e.target || e.target.id !== 'eiFullscreenToggle') return;
  const want = e.target.checked;
  const on = await eiFullscreen.set(want);
  if (on === null) { e.target.checked = !want; eiToast('Could not change fullscreen'); }
});
document.addEventListener('click', e => {
  if (e.target && e.target.id === 'eiSettingsVeil') eiSettings.close();
});

// ---------------------------------------------------------------------------
// Toast
// ---------------------------------------------------------------------------
let eiToastTimer = null;
function eiToast(text, action) {
  const el = document.getElementById('eiToast');
  if (!el) return;
  el.textContent = '';
  const span = document.createElement('span');
  span.textContent = text;
  el.appendChild(span);
  if (action && action.label && typeof action.run === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = action.label;
    btn.addEventListener('click', () => { action.run(); el.hidden = true; });
    el.appendChild(btn);
  }
  el.hidden = false;
  clearTimeout(eiToastTimer);
  eiToastTimer = setTimeout(() => { el.hidden = true; }, 5200);
}

// ---------------------------------------------------------------------------
// Saving files
// ---------------------------------------------------------------------------
function eiNativeApi() {
  return (window.pywebview && window.pywebview.api) ? window.pywebview.api : null;
}

function eiFormatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1048576).toFixed(1)} MB`;
  return `${(n / 1073741824).toFixed(2)} GB`;
}

function eiBlobToBase64(blob) {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      resolve(res.includes(',') ? res.split(',')[1] : res);
    };
    reader.readAsDataURL(blob);
  });
}

/**
 * Save a file the tools produced.
 * In the app window this opens the Windows Save dialog and only records the file when the
 * person actually saves; cancelling leaves everything untouched.
 */
window.ctsSaveFile = async function ({ filename, base64Data = '', textData = '', blob = null, mimeType = '', onSaved, onCancelled }) {
  const api = eiNativeApi();
  if (api && typeof api.save_file === 'function') {
    try {
      let payload = base64Data;
      let isB64 = true;
      if (!payload && textData) { payload = textData; isB64 = false; }
      else if (!payload && blob) { payload = await eiBlobToBase64(blob); }
      if (payload) {
        const res = await api.save_file(payload, filename, isB64);
        if (res && res.saved && res.path) {
          const item = ctsDownloadManager.trackDownload({
            filename: res.filename || filename,
            nativePath: res.path,
            size: res.size || (blob ? blob.size : 0),
            mimeType,
          });
          if (typeof onSaved === 'function') onSaved(item, res);
          return { success: true, path: res.path, filename: res.filename || filename };
        }
        if (res && res.error) alert(`Could not save ${filename}: ${res.error}`);
        if (typeof onCancelled === 'function') onCancelled();
        return { success: false, cancelled: true };
      }
    } catch (err) {
      console.warn('Native save failed, using the window download instead:', err);
    }
  }

  let fileBlob = blob;
  if (!fileBlob) {
    if (textData) {
      fileBlob = new Blob([textData], { type: mimeType || 'text/plain;charset=utf-8' });
    } else if (base64Data) {
      const raw = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
      const bin = atob(raw);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      fileBlob = new Blob([bytes], { type: mimeType || 'application/octet-stream' });
    }
  }
  if (!fileBlob) return { success: false };

  if (typeof window.showSaveFilePicker === 'function') {
    try {
      const ext = (filename && filename.includes('.')) ? '.' + filename.split('.').pop() : '';
      const opts = { suggestedName: filename };
      if (ext) {
        opts.types = [{
          description: `${ext.slice(1).toUpperCase()} file`,
          accept: { [(mimeType || fileBlob.type || 'application/octet-stream').split(';')[0]]: [ext] },
        }];
      }
      const handle = await window.showSaveFilePicker(opts);
      const writable = await handle.createWritable();
      await writable.write(fileBlob);
      await writable.close();
      const item = ctsDownloadManager.trackDownload({ filename: handle.name || filename, size: fileBlob.size, mimeType: mimeType || fileBlob.type });
      if (typeof onSaved === 'function') onSaved(item);
      return { success: true, filename: handle.name || filename };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        if (typeof onCancelled === 'function') onCancelled();
        return { success: false, cancelled: true };
      }
      console.warn('Save picker failed, using a plain download instead:', err);
    }
  }

  const url = URL.createObjectURL(fileBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  const item = ctsDownloadManager.trackDownload({ filename, size: fileBlob.size, mimeType });
  if (typeof onSaved === 'function') onSaved(item);
  return { success: true };
};

// ---------------------------------------------------------------------------
// Saved files list (kept under the name the tool scripts already call)
// ---------------------------------------------------------------------------
window.ctsDownloadManager = {
  KEY: 'everyink_saved_files',
  downloads: [],
  isOpen: false,

  init() {
    try {
      const raw = JSON.parse(localStorage.getItem(this.KEY) || '[]');
      this.downloads = Array.isArray(raw) ? raw.filter(it => it && it.filename) : [];
    } catch (e) {
      this.downloads = [];
    }
    this.render();
  },

  persist() {
    try { localStorage.setItem(this.KEY, JSON.stringify(this.downloads.slice(0, 200))); } catch (e) {}
  },

  trackDownload({ filename, nativePath = '', size = 0, mimeType = '', url = '' } = {}) {
    if (!filename) return null;
    const keyOf = it => (it.nativePath || it.filename || '').toLowerCase();
    const item = {
      id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      filename,
      nativePath: nativePath || '',
      size: Number(size) || 0,
      sizeStr: eiFormatSize(size),
      mimeType: mimeType || '',
      timestamp: Date.now(),
    };
    this.downloads = [item, ...this.downloads.filter(it => keyOf(it) !== keyOf(item))];
    this.persist();
    this.render();
    eiToast(`Saved ${item.filename}`, item.nativePath ? { label: 'Show in folder', run: () => this.showInFolder(item.id) } : null);
    return item;
  },

  find(id) { return this.downloads.find(it => it.id === id); },

  async openFile(id) {
    const item = this.find(id);
    const api = eiNativeApi();
    if (!item || !item.nativePath || !api) return;
    const res = await api.open_path(item.nativePath);
    if (!res || !res.success) alert((res && res.error) || 'That file could not be opened.');
  },

  async showInFolder(id) {
    const item = this.find(id);
    const api = eiNativeApi();
    if (!item || !item.nativePath || !api) return;
    const res = await api.show_in_folder(item.nativePath);
    if (!res || !res.success) alert((res && res.error) || 'That folder could not be opened.');
  },

  removeItem(id) {
    this.downloads = this.downloads.filter(it => it.id !== id);
    this.persist();
    this.render();
  },

  clearAll() {
    this.downloads = [];
    this.persist();
    this.render();
  },

  toggle() { if (this.isOpen) this.close(); else this.open(); },
  open() {
    this.isOpen = true;
    document.getElementById('eiSavedDrawer').hidden = false;
    document.getElementById('eiDrawerVeil').hidden = false;
    this.render();
  },
  close() {
    this.isOpen = false;
    document.getElementById('eiSavedDrawer').hidden = true;
    document.getElementById('eiDrawerVeil').hidden = true;
  },

  render() {
    const count = document.getElementById('eiSavedCount');
    if (count) {
      count.textContent = String(this.downloads.length);
      count.hidden = this.downloads.length === 0;
    }
    const clearBtn = document.getElementById('eiSavedClearBtn');
    if (clearBtn) clearBtn.disabled = this.downloads.length === 0;
    const list = document.getElementById('eiSavedList');
    if (!list) return;
    list.textContent = '';
    if (this.downloads.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'ei-drawer-empty';
      empty.textContent = 'Files you save from any tool are listed here, so you can open them again.';
      list.appendChild(empty);
      return;
    }
    const canOpen = !!eiNativeApi();
    this.downloads.forEach(item => {
      const row = document.createElement('div');
      row.className = 'ei-saved-row';
      const info = document.createElement('div');
      info.className = 'ei-saved-info';
      const name = document.createElement('strong');
      name.textContent = item.filename;
      name.title = item.nativePath || item.filename;
      const meta = document.createElement('span');
      const when = new Date(item.timestamp || Date.now());
      meta.textContent = [item.sizeStr, when.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(', ');
      info.append(name, meta);
      const actions = document.createElement('div');
      actions.className = 'ei-saved-actions';
      const mk = (label, fn) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.addEventListener('click', fn);
        return b;
      };
      if (item.nativePath && canOpen) {
        actions.append(mk('Open', () => this.openFile(item.id)), mk('Show in folder', () => this.showInFolder(item.id)));
      }
      actions.append(mk('Remove from list', () => this.removeItem(item.id)));
      row.append(info, actions);
      list.appendChild(row);
    });
  },
};
