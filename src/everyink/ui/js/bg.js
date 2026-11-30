// -------------------------------------------------------------
// TAB: REMOVE BACKGROUND (SMART COLOR SCAN + RETHINKING)
// -------------------------------------------------------------
let currentBgFile = null;
let currentBgOriginalDataUrl = '';
let currentBgCutoutDataUrl = '';
let currentBgTargetHexes = [];
let currentBgHasScanned = false;
let currentBgWasForced = false;
let bgScanningInProgress = false;

function initBgRemover() {
  const bgDrop = document.getElementById('bgDropzone');
  const bgInput = document.getElementById('bgFileInput');
  if (!bgDrop || !bgInput) return;

  bgDrop.addEventListener('click', () => bgInput.click());
  bgDrop.addEventListener('dragover', e => {
    e.preventDefault();
    bgDrop.classList.add('drag-active');
  });
  bgDrop.addEventListener('dragleave', () => {
    bgDrop.classList.remove('drag-active');
  });
  bgDrop.addEventListener('drop', e => {
    e.preventDefault();
    bgDrop.classList.remove('drag-active');
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleBgFileSelected(e.dataTransfer.files[0]);
    }
  });
  bgInput.addEventListener('change', e => {
    if (e.target.files && e.target.files.length > 0) {
      handleBgFileSelected(e.target.files[0]);
    }
  });
}

function handleBgFileSelected(file) {
  if (!file || !file.type.startsWith('image/')) {
    alert('Please upload an image file (PNG, JPG, WebP).');
    return;
  }
  currentBgFile = file;
  currentBgTargetHexes = [];
  currentBgHasScanned = false;
  currentBgWasForced = false;
  currentBgCutoutDataUrl = '';

  const reader = new FileReader();
  reader.onload = ev => {
    currentBgOriginalDataUrl = ev.target.result;
    const prevImg = document.getElementById('bgPreviewImg');
    if (prevImg) prevImg.src = currentBgOriginalDataUrl;
    document.getElementById('bgFileName').textContent = file.name;
    document.getElementById('bgUploadPlaceholder').classList.add('hidden');
    document.getElementById('bgUploadPreview').classList.remove('hidden');

    // Reset previous scan cards until user clicks Scan
    document.getElementById('bgThinkingCard').classList.add('hidden');
    document.getElementById('bgPaletteCard').classList.add('hidden');
    document.getElementById('bgFailedAlert').classList.add('hidden');
    document.getElementById('bgSuccessAlert').classList.add('hidden');
    document.getElementById('bgForceOverrideBox').classList.add('hidden');
    document.getElementById('downloadBgBtn').classList.add('hidden');

    const resImg = document.getElementById('bgResultImage');
    resImg.src = currentBgOriginalDataUrl;
    resImg.classList.remove('hidden', 'opacity-40');
    document.getElementById('bgEmptyState').classList.add('hidden');
    document.getElementById('bgResBadge').textContent = 'Ready to Scan';
  };
  reader.readAsDataURL(file);
}

function renderBgPaletteSwatches(palette, activeHexes) {
  const container = document.getElementById('bgPaletteSwatches');
  if (!container) return;
  container.innerHTML = '';

  let activeList = [];
  if (Array.isArray(activeHexes)) {
    activeList = activeHexes.map(h => String(h).trim().toLowerCase());
  } else if (typeof activeHexes === 'string' && activeHexes.trim()) {
    activeList = activeHexes.split(',').map(h => h.trim().toLowerCase()).filter(Boolean);
  } else {
    activeList = currentBgTargetHexes.map(h => String(h).trim().toLowerCase());
  }

  // Update target count badge and clear button
  const countBadge = document.getElementById('bgTargetCountBadge');
  const clearBtn = document.getElementById('bgClearTargetsBtn');
  if (countBadge) {
    if (activeList.length > 0) {
      countBadge.textContent = `${activeList.length} color${activeList.length > 1 ? 's' : ''} targeted`;
      countBadge.classList.remove('hidden');
    } else {
      countBadge.classList.add('hidden');
    }
  }
  if (clearBtn) {
    clearBtn.classList.toggle('hidden', activeList.length === 0);
  }

  (palette || []).forEach(swatch => {
    const isTarget = activeList.includes(swatch.hex.toLowerCase());
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'group relative flex flex-col items-center p-1.5 rounded-lg border transition-all text-center ' +
      (isTarget
        ? 'border-rose-400 bg-rose-950/40 ring-2 ring-rose-500/50 scale-105 shadow-md shadow-rose-950/50'
        : 'border-slate-800 bg-slate-900 hover:border-slate-600 hover:bg-slate-800/80');
    btn.title = isTarget
      ? `Targeted: Click to untarget ${swatch.hex} (${swatch.kind})`
      : `Click to also target and remove ${swatch.hex} (${swatch.kind} • ${Math.round(swatch.share * 100)}%)`;

    btn.innerHTML = `
      <div class="relative w-full h-7 rounded border border-white/20 mb-1 overflow-hidden" style="background-color: ${swatch.hex};">
        ${isTarget ? '<span class="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-rose-500 text-white flex items-center justify-center text-[9px] shadow-sm"><i class="fa-solid fa-check"></i></span>' : ''}
      </div>
      <span class="text-[10px] font-mono font-bold ${isTarget ? 'text-rose-200' : 'text-slate-200'}">${Math.round(swatch.share * 100)}%</span>
      <span class="text-[9px] text-slate-400 truncate w-full">${swatch.kind}</span>
    `;

    btn.addEventListener('click', () => {
      toggleBgTargetColor(swatch.hex);
    });
    container.appendChild(btn);
  });

  const card = document.getElementById('bgPaletteCard');
  if (card) {
    card.classList.toggle('hidden', !(palette && palette.length));
  }
}

function toggleBgTargetColor(hex) {
  if (!hex) return;
  const targetLower = hex.trim().toLowerCase();
  const existingIdx = currentBgTargetHexes.findIndex(h => h.trim().toLowerCase() === targetLower);
  if (existingIdx >= 0) {
    currentBgTargetHexes.splice(existingIdx, 1);
  } else {
    currentBgTargetHexes.push(hex.trim());
  }
  scanAndRemoveBg(true, true, currentBgTargetHexes.join(','));
}

function clearBgTargets() {
  currentBgTargetHexes = [];
  scanAndRemoveBg(false, true, '');
}

function appendBgThoughtStep(stepObj) {
  const list = document.getElementById('bgThoughtSteps');
  if (!list || !stepObj) return;
  const li = document.createElement('li');
  li.className = 'p-2.5 rounded-lg bg-slate-900/90 border border-slate-800/80 space-y-0.5';
  li.innerHTML = `
    <span class="block text-[10px] font-bold uppercase tracking-wider text-rose-400">${stepObj.phase}</span>
    <span class="block text-xs text-slate-300 leading-relaxed">${stepObj.thought}</span>
  `;
  list.appendChild(li);
}

async function scanAndRemoveBg(force = false, skipThinkingDelay = false, customHex = '') {
  if (!currentBgFile) {
    alert('Please upload an image first!');
    return;
  }
  if (bgScanningInProgress) return;
  bgScanningInProgress = true;

  const btn = document.getElementById('scanBgBtn');
  const origBtnHtml = btn.innerHTML;
  btn.disabled = true;

  const thinkCard = document.getElementById('bgThinkingCard');
  const thinkIcon = document.getElementById('bgThinkIcon');
  const thinkHeadline = document.getElementById('bgThinkHeadline');
  const liveBanner = document.getElementById('bgLiveStepBanner');
  const liveText = document.getElementById('bgLiveStepText');
  const stepsList = document.getElementById('bgThoughtSteps');
  const detBadge = document.getElementById('bgDetectedBadge');

  document.getElementById('bgFailedAlert').classList.add('hidden');
  document.getElementById('bgSuccessAlert').classList.add('hidden');
  stepsList.innerHTML = '';
  thinkCard.classList.remove('hidden');
  liveBanner.classList.remove('hidden');
  thinkIcon.className = 'fa-solid fa-brain fa-bounce';
  thinkHeadline.textContent = skipThinkingDelay ? 'Updating Cutout...' : 'Scanning & Thinking...';

  try {
    const targetHexParam = customHex !== '' ? customHex : currentBgTargetHexes.join(',');

    const formData = new FormData();
    formData.append('file', currentBgFile);
    formData.append('tolerance', document.getElementById('bgTolerance').value);
    formData.append('mode', document.getElementById('bgModeSelect').value);
    formData.append('force', force ? 'true' : 'false');
    formData.append('custom_hex', targetHexParam || '');

    const fetchPromise = fetch('/api/bg/remove', {
      method: 'POST',
      body: formData,
    }).then(async res => {
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Failed to analyze image');
      return payload;
    });

    if (!skipThinkingDelay) {
      // Phase 1: Pixel & Palette scan (~1.2s)
      btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>Scanning pixel palette...</span>`;
      liveText.textContent = 'Scanning every pixel & extracting color palette...';
      await new Promise(r => setTimeout(r, 1200));
    }

    const data = await fetchPromise;
    const steps = data.steps || [];
    const targetColor = data.detected_color || {};
    const returnedTargets = data.target_hexes || (targetHexParam ? targetHexParam.split(',').filter(Boolean) : []);

    if (returnedTargets.length > 0) {
      currentBgTargetHexes = returnedTargets;
    } else if (targetColor.hex) {
      currentBgTargetHexes = [targetColor.hex];
    }

    if (currentBgTargetHexes.length > 1) {
      detBadge.textContent = `${currentBgTargetHexes.length} targets (${currentBgTargetHexes.join(', ')})`;
      detBadge.classList.remove('hidden');
    } else if (targetColor.hex) {
      detBadge.textContent = `${targetColor.hex} (${targetColor.kind || 'Color'})`;
      detBadge.classList.remove('hidden');
    } else {
      detBadge.classList.add('hidden');
    }

    renderBgPaletteSwatches(data.palette || [], currentBgTargetHexes);

    if (!skipThinkingDelay) {
      if (steps[0]) appendBgThoughtStep(steps[0]);

      // Phase 2: Checking White/Black/Grey/Green & Middle Object Contrast (~1.3s)
      btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>Checking middle object contrast...</span>`;
      liveText.textContent = 'Checking White/Black/Grey/Green backdrop & middle object contrast...';
      await new Promise(r => setTimeout(r, 1300));
      if (steps[1]) appendBgThoughtStep(steps[1]);

      // Phase 3: Rethinking ("Is it done like that on purpose or not?") (~1.5s)
      thinkHeadline.textContent = 'Rethinking...';
      btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><span>Rethinking: Is it done like that on purpose?...</span>`;
      liveText.textContent = 'Hmm, wait — rethinking: Is this done like that on purpose or is it a background?...';
      await new Promise(r => setTimeout(r, 1500));
      for (let i = 2; i < steps.length; i++) {
        appendBgThoughtStep(steps[i]);
      }
    } else {
      steps.forEach(s => appendBgThoughtStep(s));
    }

    liveBanner.classList.add('hidden');
    currentBgHasScanned = true;
    currentBgWasForced = force;

    const resImg = document.getElementById('bgResultImage');
    document.getElementById('bgEmptyState').classList.add('hidden');

    if (data.status === 'failed') {
      thinkIcon.className = 'fa-solid fa-triangle-exclamation text-red-400';
      thinkHeadline.textContent = 'Background detection failed';
      document.getElementById('bgFailedTitle').textContent = data.title || 'Background detection failed';
      document.getElementById('bgFailedReason').textContent = data.reason || 'Image is too confusing to detect a clear background.';
      document.getElementById('bgFailedAlert').classList.remove('hidden');
      document.getElementById('bgForceOverrideBox').classList.remove('hidden');
      document.getElementById('downloadBgBtn').classList.add('hidden');
      document.getElementById('bgResBadge').textContent = 'Detection Failed';

      resImg.src = currentBgOriginalDataUrl;
      resImg.classList.remove('hidden');
      resImg.classList.add('opacity-40');
    } else {
      currentBgCutoutDataUrl = data.image_base64;
      thinkIcon.className = 'fa-solid fa-circle-check text-emerald-400';
      thinkHeadline.textContent = 'Rethink Complete • Background Removed';

      document.getElementById('bgSuccessTitle').textContent = data.title || 'Background Removed';
      document.getElementById('bgSuccessReason').textContent = data.reason || '';
      document.getElementById('bgSuccessAlert').classList.remove('hidden');
      document.getElementById('bgForceOverrideBox').classList.add('hidden');

      resImg.src = currentBgCutoutDataUrl;
      resImg.classList.remove('hidden', 'opacity-40');

      const pctRemoved = Math.round((data.removed_share || 0) * 100);
      document.getElementById('bgResBadge').textContent = `${data.width} x ${data.height} (${pctRemoved}% removed)`;
      document.getElementById('downloadBgBtn').classList.remove('hidden');
    }
  } catch (err) {
    liveBanner.classList.add('hidden');
    if (err.message && err.message.includes('fetch')) {
      alert('The EveryInk engine is not answering. Close EveryInk and open it again.');
    } else {
      alert('Error scanning background: ' + err.message);
    }
  } finally {
    btn.innerHTML = origBtnHtml;
    btn.disabled = false;
    bgScanningInProgress = false;
  }
}

function onBgSettingsChanged() {
  if (!currentBgFile || !currentBgHasScanned) return;
  scanAndRemoveBg(currentBgWasForced, true, currentBgTargetHexes.join(','));
}

function toggleBgOriginalPreview(showOriginal) {
  const resImg = document.getElementById('bgResultImage');
  if (!resImg || !currentBgCutoutDataUrl) return;
  resImg.src = showOriginal ? currentBgOriginalDataUrl : currentBgCutoutDataUrl;
}

function setBgPreviewBackdrop(kind) {
  const box = document.getElementById('bgPreviewContainer');
  if (!box) return;
  box.classList.remove('bg-checkerboard');
  box.style.backgroundColor = '';

  ['bgViewChecker', 'bgViewDark', 'bgViewLight'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.className = 'px-2.5 py-1 rounded-md text-slate-400';
  });

  if (kind === 'dark') {
    box.style.backgroundColor = '#000000';
    document.getElementById('bgViewDark').className = 'px-2.5 py-1 rounded-md font-semibold bg-slate-800 text-white';
  } else if (kind === 'light') {
    box.style.backgroundColor = '#ffffff';
    document.getElementById('bgViewLight').className = 'px-2.5 py-1 rounded-md font-semibold bg-slate-800 text-white';
  } else {
    box.classList.add('bg-checkerboard');
    document.getElementById('bgViewChecker').className = 'px-2.5 py-1 rounded-md font-semibold bg-slate-800 text-white';
  }
}

async function prepareBgDownload(anchor, event) {
  if (event) event.preventDefault();
  if (!currentBgCutoutDataUrl) return false;
  const baseName = currentBgFile ? currentBgFile.name.replace(/\.[^/.]+$/, '') : 'image';
  const outName = `${baseName}-no-bg.png`;

  if (typeof window.ctsSaveFile === 'function') {
    await window.ctsSaveFile({
      filename: outName,
      base64Data: currentBgCutoutDataUrl,
      mimeType: 'image/png'
    });
    return false;
  }

  anchor.download = outName;
  anchor.href = currentBgCutoutDataUrl;
  return true;
}


