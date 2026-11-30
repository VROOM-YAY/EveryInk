// ---------------------------------------------------------------------------
// GIF to Sprite Sheet Converter (Ezgif-style Offline Generator)
// ---------------------------------------------------------------------------

let spriteCurrentFile = null;
let spriteCurrentNativePath = null;
let spriteLastResult = null;

async function triggerSpriteFileSelect(e) {
  if (e) e.stopPropagation();

  // PyWebView desktop native picker
  if (window.pywebview && window.pywebview.api && typeof window.pywebview.api.pick_files === 'function') {
    try {
      const res = await window.pywebview.api.pick_files();
      if (res && Array.isArray(res.files) && res.files.length > 0) {
        const nf = res.files[0];
        handleSpriteNativeFileSelected(nf.path, nf.name, nf.size);
        return;
      }
    } catch (err) {
      console.warn('Native pick_files fallback for Sprite Sheet:', err);
    }
  }

  const input = document.getElementById('spriteFileInput');
  if (input) {
    input.value = '';
    input.click();
  }
}

function handleSpriteDragOver(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('spriteDropzone');
  if (dz) dz.classList.add('drag-active');
}

function handleSpriteDragLeave(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('spriteDropzone');
  if (dz) dz.classList.remove('drag-active');
}

function handleSpriteDrop(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('spriteDropzone');
  if (dz) dz.classList.remove('drag-active');

  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
    handleSpriteFilesSelected(e.dataTransfer.files);
  }
}

function handleSpriteFilesSelected(fileList) {
  if (!fileList || fileList.length === 0) return;
  const file = fileList[0];
  spriteCurrentFile = file;
  spriteCurrentNativePath = null;
  loadSpriteFileInfo(file);
}

function handleSpriteNativeFileSelected(path, name, size) {
  spriteCurrentFile = null;
  spriteCurrentNativePath = path;
  loadSpriteFileInfo(null, path, name, size);
}

async function loadSpriteFileInfo(fileObj, nativePath = null, name = '', size = 0) {
  const formData = new FormData();
  if (nativePath) {
    formData.append('native_path', nativePath);
  } else if (fileObj) {
    formData.append('file', fileObj);
  } else {
    return;
  }

  try {
    const res = await fetch('/api/convert/gif-info', { method: 'POST', body: formData });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    const info = await res.json();
    renderSpriteLoadedState(info);
  } catch (err) {
    alert('Failed to inspect GIF: ' + err.message);
  }
}

function renderSpriteLoadedState(info) {
  const dz = document.getElementById('spriteDropzone');
  const cfg = document.getElementById('spriteConfigContainer');
  const resContainer = document.getElementById('spriteResultsContainer');

  if (dz) dz.classList.add('hidden');
  if (cfg) cfg.classList.remove('hidden');
  if (resContainer) resContainer.classList.add('hidden');

  document.getElementById('spriteMetaSize').textContent = formatBytes(info.file_size || 0);
  document.getElementById('spriteMetaWidth').textContent = (info.width || 0) + 'px';
  document.getElementById('spriteMetaHeight').textContent = (info.height || 0) + 'px';
  document.getElementById('spriteMetaFrames').textContent = info.frames || 0;
  document.getElementById('spriteMetaType').textContent = (info.format || 'gif').toLowerCase();
  document.getElementById('spriteMetaLength').textContent = info.duration_formatted || '00:00:00.00';
}

function clearSpriteFile() {
  spriteCurrentFile = null;
  spriteCurrentNativePath = null;
  spriteLastResult = null;

  const dz = document.getElementById('spriteDropzone');
  const cfg = document.getElementById('spriteConfigContainer');
  const resContainer = document.getElementById('spriteResultsContainer');

  if (dz) dz.classList.remove('hidden');
  if (cfg) cfg.classList.add('hidden');
  if (resContainer) resContainer.classList.add('hidden');
}

function onSpriteAlignmentChange(val) {
  const gridOpts = document.getElementById('spriteGridOptions');
  if (!gridOpts) return;
  if (val === 'grid') {
    gridOpts.classList.remove('hidden');
  } else {
    gridOpts.classList.add('hidden');
  }
}

async function runGifToSpriteSheet() {
  if (!spriteCurrentFile && !spriteCurrentNativePath) {
    alert('Please choose or drop an animated GIF first.');
    return;
  }

  const runBtn = document.getElementById('spriteRunBtn');
  const runBtnText = document.getElementById('spriteRunBtnText');
  const origText = runBtnText ? runBtnText.textContent : 'Convert to Sprite Sheet!';

  if (runBtn) runBtn.disabled = true;
  if (runBtnText) runBtnText.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i>Generating Sprite Sheet';

  try {
    const formData = new FormData();
    if (spriteCurrentNativePath) {
      formData.append('native_path', spriteCurrentNativePath);
    } else if (spriteCurrentFile) {
      formData.append('file', spriteCurrentFile);
    }

    const alignVal = (document.querySelector('input[name="spriteAlignment"]:checked') || {}).value || 'grid';
    formData.append('alignment', alignVal);

    const colsVal = parseInt(document.getElementById('spriteColumns').value, 10) || 5;
    formData.append('columns', colsVal);

    const marginVal = parseInt(document.getElementById('spriteMargin').value, 10) || 0;
    formData.append('margin', marginVal);

    const marginModeVal = (document.querySelector('input[name="spriteMarginMode"]:checked') || {}).value || 'normal';
    formData.append('margin_mode', marginModeVal);

    const twVal = parseInt(document.getElementById('spriteTileWidth').value, 10);
    if (!isNaN(twVal) && twVal > 0) formData.append('tile_width', twVal);

    const thVal = parseInt(document.getElementById('spriteTileHeight').value, 10);
    if (!isNaN(thVal) && thVal > 0) formData.append('tile_height', thVal);

    const ignoreVal = (document.getElementById('spriteIgnoreFrames').value || '').trim();
    if (ignoreVal) formData.append('ignore_frames', ignoreVal);

    const outFmtVal = document.getElementById('spriteOutputFormat').value || 'PNG';
    formData.append('output_format', outFmtVal);

    const res = await fetch('/api/convert/gif-to-spritesheet', {
      method: 'POST',
      body: formData,
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Server responded with ${res.status}`);
    }

    const data = await res.json();
    spriteLastResult = data;
    renderSpriteSheetResult(data);
  } catch (err) {
    alert('Sprite sheet conversion failed: ' + err.message);
  } finally {
    if (runBtn) runBtn.disabled = false;
    if (runBtnText) runBtnText.textContent = origText;
  }
}

function renderSpriteSheetResult(data) {
  const container = document.getElementById('spriteResultsContainer');
  const imgEl = document.getElementById('spriteResultPreviewImg');
  const dimBadge = document.getElementById('spriteResultDimensionsBadge');
  const statsSub = document.getElementById('spriteResultStatsSub');

  if (!container || !imgEl) return;

  container.classList.remove('hidden');
  imgEl.src = data.data_uri;

  if (dimBadge) {
    dimBadge.textContent = `${data.width} x ${data.height} px`;
  }
  if (statsSub) {
    statsSub.textContent = `${data.frames_included} frames included (${data.columns} cols x ${data.rows} rows) • Format: ${data.output_format || 'PNG'} • Size: ${formatBytes(data.file_size || 0)}`;
  }

  container.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function downloadSpriteSheet() {
  if (!spriteLastResult || !spriteLastResult.data_uri) return;
  const filename = spriteLastResult.filename || 'spritesheet.png';
  if (typeof window.ctsSaveFile === 'function') {
    await window.ctsSaveFile({
      filename: filename,
      base64Data: spriteLastResult.data_uri,
      mimeType: 'image/png'
    });
    return;
  }
  const a = document.createElement('a');
  a.href = spriteLastResult.data_uri;
  a.download = filename;
  a.dataset.ctsHandled = 'true';
  a.setAttribute('data-cts-handled', 'true');
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (window.ctsDownloadManager) {
    window.ctsDownloadManager.trackDownload({
      filename: a.download,
      url: a.href,
      mimeType: 'image/png'
    });
  }
}

async function downloadSpriteSheetJson() {
  if (!spriteLastResult || !spriteLastResult.metadata) return;
  const jsonStr = JSON.stringify(spriteLastResult.metadata, null, 2);
  const baseName = (spriteLastResult.filename || 'spritesheet').replace(/\.[^/.]+$/, '');
  const filename = `${baseName}_frames.json`;

  if (typeof window.ctsSaveFile === 'function') {
    await window.ctsSaveFile({
      filename: filename,
      textData: jsonStr,
      mimeType: 'application/json'
    });
    return;
  }

  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.dataset.ctsHandled = 'true';
  a.setAttribute('data-cts-handled', 'true');
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (window.ctsDownloadManager) {
    window.ctsDownloadManager.trackDownload({
      filename: a.download,
      url: url,
      blob: blob,
      size: blob.size,
      mimeType: 'application/json'
    });
  }
  URL.revokeObjectURL(url);
}

async function copySpriteSheetToClipboard(btnEl) {
  if (!spriteLastResult || !spriteLastResult.base64_data) return;
  try {
    const byteChars = atob(spriteLastResult.base64_data);
    const byteArray = new Uint8Array(byteChars.length);
    for (let i = 0; i < byteChars.length; i++) byteArray[i] = byteChars.charCodeAt(i);
    const blob = new Blob([byteArray], { type: 'image/png' });
    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': blob })
    ]);
    if (btnEl) {
      const orig = btnEl.innerHTML;
      btnEl.innerHTML = '<i class="fa-solid fa-check text-emerald-400 mr-1"></i>Copied!';
      setTimeout(() => { btnEl.innerHTML = orig; }, 1800);
    }
  } catch (err) {
    alert('Could not copy image to clipboard: ' + err.message);
  }
}

// 1-Click Interactive Demo GIF loader
function loadSpriteDemoSample(type) {
  fetch(`/api/convert/gif-sample?type=${type}`)
    .then(r => r.blob())
    .then(blob => {
      const file = new File([blob], `${type}_animation.gif`, { type: 'image/gif' });
      handleSpriteFilesSelected([file]);
    })
    .catch((err) => {
      console.error('Failed to load demo animation:', err);
    });
}

