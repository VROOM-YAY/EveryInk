// ---------------------------------------------------------------------------
// Smart File Compressor Pipeline
// ---------------------------------------------------------------------------
let compressProfile = 'balanced';

function updateCompressWarning(reductionVal) {
  const val = parseInt(reductionVal, 10);
  const warnEl = document.getElementById('compressReductionWarning');
  const iconEl = document.getElementById('compressReductionWarningIcon');
  const titleEl = document.getElementById('compressReductionWarningTitle');
  const textEl = document.getElementById('compressReductionWarningText');
  const noteEl = document.getElementById('compressApproxSizeNote');
  const valEl = document.getElementById('compressTargetReductionVal');

  if (valEl) valEl.textContent = `${val}% Smaller`;
  if (noteEl) noteEl.textContent = `Target output size ~${100 - val}% of original`;

  if (!warnEl || !textEl || !titleEl || !iconEl) return;

  if (val >= 65) {
    warnEl.className = 'p-3 rounded-xl text-xs flex items-start gap-2.5 bg-amber-950/40 border border-amber-500/40 text-slate-200 transition-all';
    iconEl.className = 'fa-solid fa-triangle-exclamation text-amber-400 mt-0.5 shrink-0 text-sm';
    titleEl.className = 'font-bold text-white';
    titleEl.textContent = 'Quality Degradation Warning:';
    textEl.className = 'text-slate-300 leading-relaxed';
    textEl.textContent = `Compressing files this small (${val}% reduction) will aggressively lower bitrates, downscale resolution, and decrease visual & acoustic quality significantly!`;
  } else if (val >= 45) {
    warnEl.className = 'p-3 rounded-xl text-xs flex items-start gap-2.5 bg-[#5046e6]/10 border border-[#5046e6]/30 text-slate-200 transition-all';
    iconEl.className = 'fa-solid fa-circle-info text-[#818cf8] mt-0.5 shrink-0 text-sm';
    titleEl.className = 'font-bold text-white';
    titleEl.textContent = 'Balanced Compression:';
    textEl.className = 'text-slate-300 leading-relaxed';
    textEl.textContent = `Noticeable size savings (~${val}% smaller) with good detail preservation for most files.`;
  } else {
    warnEl.className = 'p-3 rounded-xl text-xs flex items-start gap-2.5 bg-emerald-950/40 border border-emerald-500/40 text-slate-200 transition-all';
    iconEl.className = 'fa-solid fa-circle-check text-emerald-400 mt-0.5 shrink-0 text-sm';
    titleEl.className = 'font-bold text-white';
    titleEl.textContent = 'High Fidelity Mode:';
    textEl.className = 'text-slate-300 leading-relaxed';
    textEl.textContent = 'Minimal compression artifacts. Maintains crisp lines, rich colors, and full acoustic clarity.';
  }
}

function onCompressQualityInput(val) {
  const label = document.getElementById('compressQualityVal');
  if (label) label.textContent = val + '%';
}

function onCompressReductionInput(val) {
  setCompressProfile('custom', false);
  updateCompressWarning(val);
}

function setCompressProfile(profile, syncSliders = true) {
  compressProfile = profile;
  ['balanced', 'ultra', 'high', 'custom'].forEach(p => {
    const btn = document.getElementById(`compProfileBtn-${p}`);
    if (btn) {
      if (p === profile) {
        btn.className = 'px-3 py-1 rounded-md text-xs font-bold bg-[#5046e6] text-white shadow shadow-[#5046e6]/30';
      } else {
        btn.className = 'px-3 py-1 rounded-md text-xs font-semibold text-slate-400 hover:text-white transition-colors';
      }
    }
  });

  if (!syncSliders) return;

  const qRange = document.getElementById('compressQualityRange');
  const qLabel = document.getElementById('compressQualityVal');
  const rRange = document.getElementById('compressTargetReductionRange');

  if (profile === 'ultra') {
    if (qRange) qRange.value = 40;
    if (qLabel) qLabel.textContent = '40%';
    if (rRange) rRange.value = 75;
    updateCompressWarning(75);
  } else if (profile === 'high') {
    if (qRange) qRange.value = 85;
    if (qLabel) qLabel.textContent = '85%';
    if (rRange) rRange.value = 25;
    updateCompressWarning(25);
  } else if (profile === 'balanced') {
    if (qRange) qRange.value = 75;
    if (qLabel) qLabel.textContent = '75%';
    if (rRange) rRange.value = 50;
    updateCompressWarning(50);
  }
  if (qRange) updateSliderProgress(qRange);
  if (rRange) updateSliderProgress(rRange);
}

function handleCompressDragOver(e) {
  e.preventDefault();
  const dz = document.getElementById('compressDropzone');
  if (dz) dz.classList.add('drag-active');
}

function handleCompressDragLeave(e) {
  e.preventDefault();
  const dz = document.getElementById('compressDropzone');
  if (dz) dz.classList.remove('drag-active');
}

function handleCompressDrop(e) {
  e.preventDefault();
  const dz = document.getElementById('compressDropzone');
  if (dz) dz.classList.remove('drag-active');
  if (e.dataTransfer && e.dataTransfer.files) {
    handleCompressFilesSelected(e.dataTransfer.files);
  }
}

function handleCompressNativeFilesSelected(nativeFiles) {
  if (!nativeFiles || nativeFiles.length === 0) return;

  for (let i = 0; i < nativeFiles.length; i++) {
    const f = nativeFiles[i];
    // Prevent duplicate entries if already in queue
    if (compressQueue.some(item => (item.nativePath && item.nativePath === f.path) || (item.name === f.name && item.size === f.size))) {
      continue;
    }
    compressQueue.push({
      id: 'cmp_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7) + '_' + i,
      file: null,
      nativePath: f.path,
      name: f.name,
      size: f.size || 0,
      status: 'ready',
      result: null,
      error: null
    });
  }

  renderCompressQueue();
}

function handleCompressFilesSelected(fileList) {
  if (!fileList || fileList.length === 0) return;

  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i];
    // Prevent duplicate entries if already in queue
    if (compressQueue.some(item => item.name === file.name && item.size === file.size)) {
      continue;
    }
    compressQueue.push({
      id: 'cmp_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7) + '_' + i,
      file: file,
      nativePath: null,
      name: file.name,
      size: file.size,
      status: 'ready',
      result: null,
      error: null
    });
  }

  renderCompressQueue();
}

function renderCompressQueue() {
  const container = document.getElementById('compressQueueContainer');
  const list = document.getElementById('compressQueueList');
  if (!container || !list) return;

  if (compressQueue.length === 0) {
    container.classList.add('hidden');
    list.innerHTML = '';
    return;
  }

  container.classList.remove('hidden');

  list.innerHTML = compressQueue.map(item => {
    let statusBadge = '';
    let actionBtn = '';

    if (item.status === 'ready') {
      statusBadge = '<span class="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400">Ready</span>';
      actionBtn = `
        <button type="button" onclick="compressQueueItem('${item.id}')" class="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#5046e6] hover:bg-[#4338ca] text-white shadow shadow-[#5046e6]/30">
          Compress
        </button>
      `;
    } else if (item.status === 'compressing') {
      statusBadge = '<span class="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/40 animate-pulse">Compressing...</span>';
    } else if (item.status === 'done' && item.result) {
      statusBadge = `
        <div class="flex items-center gap-2">
          <span class="text-xs text-slate-400 font-mono">${formatBytes(item.size)} &rarr; <strong class="text-white">${formatBytes(item.result.output_size)}</strong></span>
          <span class="text-xs font-mono font-bold px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-500/40">Saved ${item.result.saved_pct}%</span>
        </div>
      `;
      const isDl = !!item.downloaded;
      actionBtn = `
        <button type="button" onclick="downloadCompressResult('${item.id}')" class="px-3 py-1.5 rounded-lg text-xs font-bold ${isDl ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-blue-600 hover:bg-blue-500'} text-white shadow inline-flex items-center gap-1.5 cursor-pointer" title="${isDl ? 'Downloaded (click to download again)' : 'Download compressed file'}">
          <i class="fa-solid ${isDl ? 'fa-check' : 'fa-download'} mr-1"></i>${isDl ? 'Downloaded' : 'Download'}
        </button>
      `;
    } else if (item.status === 'error') {
      const errNote = escapeHtmlStr(item.error || 'Failed');
      statusBadge = `<span class="text-[11px] font-mono px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-500/40" title="${errNote}"><i class="fa-solid fa-triangle-exclamation mr-1 text-rose-400"></i>${errNote.length > 30 ? errNote.substring(0, 27) + '...' : errNote}</span>`;
      actionBtn = `<button type="button" onclick="compressQueueItem('${item.id}')" class="px-3 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer">Retry</button>`;
    }

    return `
      <div class="p-3.5 bg-slate-950/70 border border-slate-800 rounded-xl flex items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <i class="fa-solid fa-file-zipper text-[#818cf8] text-lg"></i>
          <div class="min-w-0">
            <h5 class="text-xs font-bold text-white truncate">${item.name}</h5>
            <p class="text-[10px] text-slate-400 font-mono">${formatBytes(item.size)}</p>
          </div>
        </div>
        <div class="flex items-center gap-3">
          ${statusBadge}
          ${actionBtn}
          <button type="button" onclick="removeCompressItem('${item.id}')" class="p-1 text-slate-500 hover:text-rose-400 text-xs">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function removeCompressItem(id) {
  compressQueue = compressQueue.filter(item => item.id !== id);
  renderCompressQueue();
}

function clearCompressQueue() {
  compressQueue = [];
  renderCompressQueue();
}

async function compressQueueItem(id) {
  const item = compressQueue.find(q => q.id === id);
  if (!item) return;

  item.status = 'compressing';
  renderCompressQueue();

  const quality = parseInt(document.getElementById('compressQualityRange')?.value || '75', 10);
  const targetReduction = parseInt(document.getElementById('compressTargetReductionRange')?.value || '50', 10);

  try {
    const formData = new FormData();
    if (item.nativePath) {
      formData.append('native_path', item.nativePath);
    } else if (item.file) {
      formData.append('file', item.file);
    } else {
      throw new Error('No file data available for compression');
    }
    formData.append('options', JSON.stringify({
      quality: quality,
      quality_preset: compressProfile,
      target_reduction_pct: compressProfile === 'custom' ? targetReduction : (compressProfile === 'ultra' ? 75 : (compressProfile === 'high' ? 25 : 50))
    }));

    const res = await fetch('/api/convert/compress', {
      method: 'POST',
      body: formData
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${res.status}`);
    }

    const data = await res.json();
    item.status = 'done';
    item.result = data;
  } catch (err) {
    item.status = 'error';
    item.error = err.message;
  }

  renderCompressQueue();
}

async function compressAllQueuedFiles() {
  const readyItems = compressQueue.filter(item => item.status === 'ready' || item.status === 'error');
  if (readyItems.length === 0) return;

  const btn = document.getElementById('compressAllBtn');
  const originalHtml = btn ? btn.innerHTML : '<i class="fa-solid fa-play mr-1"></i>Compress All';

  if (btn) btn.disabled = true;

  try {
    for (let i = 0; i < readyItems.length; i++) {
      if (btn) btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-1"></i>Compressing (${i + 1}/${readyItems.length})...`;
      await compressQueueItem(readyItems[i].id);
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = originalHtml;
    }
  }
}

async function downloadCompressResult(id) {
  const item = compressQueue.find(q => q.id === id);
  if (!item || !item.result || !item.result.base64_data) return;

  const filename = item.result.filename || 'compressed_file';
  const mimeType = item.result.mime_type || 'application/octet-stream';

  if (typeof window.ctsSaveFile === 'function') {
    await window.ctsSaveFile({
      filename: filename,
      base64Data: item.result.base64_data,
      mimeType: mimeType,
      onSaved: () => {
        item.downloaded = true;
        renderCompressQueue();
      }
    });
    return;
  }

  const byteChars = atob(item.result.base64_data);
  const byteArray = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++) byteArray[i] = byteChars.charCodeAt(i);
  const blob = new Blob([byteArray], { type: mimeType });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.dataset.ctsHandled = 'true';
  a.setAttribute('data-cts-handled', 'true');
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  item.downloaded = true;
  renderCompressQueue();
  if (window.ctsDownloadManager) {
    window.ctsDownloadManager.trackDownload({
      filename: a.download || 'compressed_file',
      url: url,
      blob: blob,
      size: blob.size,
      mimeType: mimeType,
      nativePath: item.nativePath || ''
    });
  }
}

