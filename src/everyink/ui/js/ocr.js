// Own HTML-escape helper for OCR result cards.
function ocrEscapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ---------------------------------------------------------------------------
// Convert Image To Text (Universal Offline OCR Tool)
// ---------------------------------------------------------------------------

let ocrQueue = [];
let ocrResults = [];
let ocrActivePreset = 'auto';

function setOcrPreset(preset) {
  ocrActivePreset = preset;
  const presets = ['auto', 'pixel', 'scribble', 'printed', 'inverted'];
  presets.forEach(p => {
    const btn = document.getElementById(`ocrPresetBtn-${p}`);
    if (btn) {
      if (p === preset) {
        btn.className = 'convert-nav-pill active text-xs font-semibold px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 text-white bg-teal-600/30 border border-teal-500/50 shadow-sm';
      } else {
        btn.className = 'convert-nav-pill text-xs font-semibold px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 text-slate-400 hover:text-white hover:bg-slate-800/60';
      }
    }
  });
}

async function triggerOcrFileSelect(e) {
  if (e) e.stopPropagation();

  // PyWebView desktop native picker
  if (window.pywebview && window.pywebview.api && typeof window.pywebview.api.pick_files === 'function') {
    try {
      const res = await window.pywebview.api.pick_files();
      if (res && Array.isArray(res.files) && res.files.length > 0) {
        handleOcrNativeFilesSelected(res.files);
        return;
      }
    } catch (err) {
      console.warn('Native pick_files fallback for OCR:', err);
    }
  }

  // Web input fallback
  const input = document.getElementById('ocrFileInput');
  if (input) {
    input.value = '';
    input.click();
  }
}

function handleOcrFilesSelected(fileList) {
  if (!fileList || fileList.length === 0) return;

  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i];
    if (!file.type.startsWith('image/') && !file.name.match(/\.(png|jpe?g|webp|gif|bmp|tiff?|svg|ico)$/i)) {
      continue;
    }
    // Avoid exact duplicate
    if (ocrQueue.some(item => item.name === file.name && item.size === file.size)) {
      continue;
    }

    const previewUrl = URL.createObjectURL(file);
    ocrQueue.push({
      id: 'ocrq_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7) + '_' + i,
      file: file,
      nativePath: null,
      name: file.name,
      size: file.size,
      previewUrl: previewUrl,
    });
  }

  renderOcrQueue();
}

function handleOcrNativeFilesSelected(nativeFiles) {
  if (!nativeFiles || nativeFiles.length === 0) return;

  for (let i = 0; i < nativeFiles.length; i++) {
    const nf = nativeFiles[i];
    if (ocrQueue.some(item => (item.nativePath && item.nativePath === nf.path) || (item.name === nf.name && item.size === nf.size))) {
      continue;
    }

    ocrQueue.push({
      id: 'ocrq_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7) + '_' + i,
      file: null,
      nativePath: nf.path,
      name: nf.name,
      size: nf.size || 0,
      previewUrl: null,
    });
  }

  renderOcrQueue();
}

function handleOcrDragOver(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('ocrDropzone');
  if (dz) dz.classList.add('drag-active');
}

function handleOcrDragLeave(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('ocrDropzone');
  if (dz) dz.classList.remove('drag-active');
}

function handleOcrDrop(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('ocrDropzone');
  if (dz) dz.classList.remove('drag-active');

  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
    handleOcrFilesSelected(e.dataTransfer.files);
  }
}

function removeOcrQueueItem(id) {
  const idx = ocrQueue.findIndex(item => item.id === id);
  if (idx !== -1) {
    if (ocrQueue[idx].previewUrl) {
      URL.revokeObjectURL(ocrQueue[idx].previewUrl);
    }
    ocrQueue.splice(idx, 1);
  }
  renderOcrQueue();
}

function clearOcrQueue() {
  ocrQueue.forEach(item => {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
  });
  ocrQueue = [];
  renderOcrQueue();
}

function renderOcrQueue() {
  const section = document.getElementById('ocrQueueSection');
  const grid = document.getElementById('ocrStagedGrid');
  const countBadge = document.getElementById('ocrQueueCountBadge');
  const scanBtnText = document.getElementById('ocrScanBtnText');

  if (!section || !grid) return;

  if (ocrQueue.length === 0) {
    section.classList.add('hidden');
    return;
  }

  section.classList.remove('hidden');
  if (countBadge) countBadge.textContent = `${ocrQueue.length} ${ocrQueue.length === 1 ? 'image' : 'images'}`;
  if (scanBtnText) scanBtnText.textContent = `Scan ${ocrQueue.length} ${ocrQueue.length === 1 ? 'Image' : 'Images'} to Text`;

  grid.innerHTML = ocrQueue.map(item => `
    <div class="relative group bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex flex-col items-center text-center shadow">
      <button type="button" onclick="removeOcrQueueItem('${item.id}')" class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-800 hover:bg-rose-600 text-slate-300 hover:text-white text-[10px] flex items-center justify-center transition-colors shadow z-10">
        <i class="fa-solid fa-xmark"></i>
      </button>
      <div class="w-full h-20 rounded-lg bg-slate-900 flex items-center justify-center overflow-hidden mb-2 border border-slate-800/80">
        ${item.previewUrl 
          ? `<img src="${item.previewUrl}" alt="${item.name}" class="w-full h-full object-contain">`
          : `<i class="fa-solid fa-file-image text-2xl text-[#818cf8]"></i>`
        }
      </div>
      <p class="text-[11px] font-semibold text-white break-words whitespace-normal leading-snug w-full" title="${item.name}">${item.name}</p>
      <span class="text-[9px] font-mono text-slate-400">${item.size ? formatBytes(item.size) : 'Ready'}</span>
    </div>
  `).join('');
}

// ---------------------------------------------------------------------------
// 1-Click Interactive Demo Samples
// ---------------------------------------------------------------------------
function loadOcrDemoSample(type) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  let filename = 'sample.png';

  if (type === 'pixel') {
    canvas.width = 460;
    canvas.height = 130;
    filename = 'retro_pixel_font.png';
    // Dark arcade background
    ctx.fillStyle = '#0a0a14';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Draw pixel grid border
    ctx.strokeStyle = '#2d2d48';
    ctx.lineWidth = 2;
    ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);
    // Pixelated typography
    ctx.fillStyle = '#00ff88';
    ctx.font = 'bold 22px monospace';
    ctx.fillText('SCORE: 98500   BONUS x4', 24, 46);
    ctx.fillStyle = '#ffbb00';
    ctx.font = 'bold 18px monospace';
    ctx.fillText('STAGE 4-2 : THE CYBER CORRIDOR', 24, 82);
    ctx.fillStyle = '#00e5ff';
    ctx.font = '14px monospace';
    ctx.fillText('LIVES: 3   AMMO: 99   SHIELD: 100%', 24, 110);

  } else if (type === 'scribble') {
    canvas.width = 520;
    canvas.height = 150;
    filename = 'handwritten_scribble.png';
    // Warm notebook paper background
    ctx.fillStyle = '#fcfbf7';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Faint ruled line
    ctx.strokeStyle = '#e2dfd5';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(20, 65);
    ctx.lineTo(500, 65);
    ctx.moveTo(20, 115);
    ctx.lineTo(500, 115);
    ctx.stroke();
    // Informal handwriting font / cursive style
    ctx.fillStyle = '#1a2238';
    ctx.font = 'italic bold 23px "Comic Sans MS", "Segoe Print", "Segoe Script", cursive, sans-serif';
    ctx.fillText('Doctor Note: Take 2 pills daily,', 30, 52);
    ctx.fillText('drink warm water & rest well!', 30, 102);
    ctx.font = 'italic 17px "Comic Sans MS", cursive, sans-serif';
    ctx.fillStyle = '#3a4b6e';
    ctx.fillText('- Dr. Alex Smith, MD (Clinic 4B)', 240, 138);

  } else if (type === 'darkmode') {
    canvas.width = 540;
    canvas.height = 140;
    filename = 'dark_ide_terminal.png';
    // Deep dark IDE slate
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Title bar dots
    ctx.fillStyle = '#ff5f56';
    ctx.beginPath(); ctx.arc(20, 20, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffbd2e';
    ctx.beginPath(); ctx.arc(36, 20, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#27c93f';
    ctx.beginPath(); ctx.arc(52, 20, 5, 0, Math.PI * 2); ctx.fill();
    // Syntax code text
    ctx.font = '16px "Fira Code", "Courier New", monospace';
    ctx.fillStyle = '#ff7b72';
    ctx.fillText('async function', 25, 55);
    ctx.fillStyle = '#79c0ff';
    ctx.fillText('extractCleanText', 145, 55);
    ctx.fillStyle = '#c9d1d9';
    ctx.fillText('(image) {', 285, 55);
    ctx.fillStyle = '#7ee787';
    ctx.fillText('  const text = await ocrEngine.scan(image);', 25, 85);
    ctx.fillStyle = '#ff7b72';
    ctx.fillText('  return', 25, 115);
    ctx.fillStyle = '#c9d1d9';
    ctx.fillText(' text.trim();', 80, 115);
    ctx.fillStyle = '#8b949e';
    ctx.fillText(' // 100% offline local', 200, 115);

  } else {
    // Standard printed invoice / document
    canvas.width = 540;
    canvas.height = 145;
    filename = 'invoice_document.png';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 22px Arial, Helvetica, sans-serif';
    ctx.fillText('INVOICE #CTS-2026-9982', 30, 42);
    ctx.font = '14px Arial, Helvetica, sans-serif';
    ctx.fillStyle = '#475569';
    ctx.fillText('Customer: Universal File Engine Corp | Date: Oct 24, 2026', 30, 72);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(30, 86); ctx.lineTo(510, 86); ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 16px Arial, Helvetica, sans-serif';
    ctx.fillText('Item 1: Offline OCR License (1x)', 30, 114);
    ctx.fillText('$480.00', 440, 114);
    ctx.font = '13px Arial, Helvetica, sans-serif';
    ctx.fillStyle = '#16a34a';
    ctx.fillText('STATUS: PAID IN FULL', 30, 134);
  }

  canvas.toBlob(blob => {
    if (!blob) return;
    const file = new File([blob], filename, { type: 'image/png' });
    handleOcrFilesSelected([file]);
  }, 'image/png');
}

// ---------------------------------------------------------------------------
// OCR Scan Execution & Results Rendering
// ---------------------------------------------------------------------------
async function runOcrScan() {
  if (ocrQueue.length === 0) {
    alert('Please choose or drop at least one image to scan.');
    return;
  }

  const scanBtn = document.getElementById('ocrScanBtn');
  const scanBtnText = document.getElementById('ocrScanBtnText');
  const origText = scanBtnText ? scanBtnText.textContent : 'Scan Text';

  if (scanBtn) scanBtn.disabled = true;
  if (scanBtnText) {
    scanBtnText.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i>Scanning...';
  }

  try {
    const formData = new FormData();
    formData.append('preset', ocrActivePreset);
    const isParagraphSpacing = document.getElementById('ocrParagraphSpacingToggle') ? document.getElementById('ocrParagraphSpacingToggle').checked : true;
    formData.append('paragraph_spacing', isParagraphSpacing ? 'true' : 'false');

    const nativePaths = [];
    ocrQueue.forEach(item => {
      if (item.nativePath) {
        nativePaths.push(item.nativePath);
      } else if (item.file) {
        formData.append('files', item.file);
      }
    });

    if (nativePaths.length > 0) {
      formData.append('native_paths', JSON.stringify(nativePaths));
    }

    const res = await fetch('/api/ocr/scan', {
      method: 'POST',
      body: formData,
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Server responded with ${res.status}`);
    }

    const data = await res.json();
    ocrResults = data.results || [];
    renderOcrResults();

    // Scroll smoothly to results
    const resultsContainer = document.getElementById('ocrResultsContainer');
    if (resultsContainer) {
      resultsContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  } catch (err) {
    alert('Failed to scan images: ' + err.message);
  } finally {
    if (scanBtn) scanBtn.disabled = false;
    if (scanBtnText) scanBtnText.textContent = origText;
  }
}

async function rescanOcrCard(id) {
  const cardEl = document.getElementById(`ocrCard-${id}`);
  const statusEl = document.getElementById(`ocrCardStatus-${id}`);

  if (statusEl) {
    statusEl.innerHTML = `<i class="fa-solid fa-spinner fa-spin text-[#818cf8] mr-1"></i>Scanning...`;
  }

  const queueItem = ocrQueue.find(q => q.id === id);
  if (!queueItem) {
    alert('Source image not found in active session.');
    return;
  }

  try {
    const formData = new FormData();
    formData.append('preset', 'auto');
    const isParagraphSpacing = document.getElementById('ocrParagraphSpacingToggle') ? document.getElementById('ocrParagraphSpacingToggle').checked : true;
    formData.append('paragraph_spacing', isParagraphSpacing ? 'true' : 'false');
    if (queueItem.nativePath) {
      formData.append('native_paths', JSON.stringify([queueItem.nativePath]));
    } else if (queueItem.file) {
      formData.append('files', queueItem.file);
    }

    const res = await fetch('/api/ocr/scan', { method: 'POST', body: formData });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data.results && data.results.length > 0) {
      const updated = data.results[0];
      const targetIdx = ocrResults.findIndex(r => r.id === id || r.filename === queueItem.name);
      if (targetIdx !== -1) {
        ocrResults[targetIdx] = updated;
      }
      renderOcrResults();
    }
  } catch (err) {
    alert('Re-scan failed: ' + err.message);
  }
}

function renderOcrResults() {
  const container = document.getElementById('ocrResultsContainer');
  const cardsList = document.getElementById('ocrCardsList');
  const titleEl = document.getElementById('ocrResultsSummaryTitle');
  const subEl = document.getElementById('ocrResultsSummarySub');

  if (!container || !cardsList) return;

  if (ocrResults.length === 0) {
    container.classList.add('hidden');
    return;
  }

  container.classList.remove('hidden');

  const totalWords = ocrResults.reduce((acc, r) => acc + (r.word_count || 0), 0);
  const totalChars = ocrResults.reduce((acc, r) => acc + (r.char_count || 0), 0);

  if (titleEl) {
    titleEl.textContent = `Extracted Text (${ocrResults.length} ${ocrResults.length === 1 ? 'Image' : 'Images'})`;
  }
  if (subEl) {
    subEl.textContent = `${totalWords} words · ${totalChars} characters extracted`;
  }

  cardsList.innerHTML = ocrResults.map((r, idx) => {
    const cardId = r.id || `ocr_${idx}`;
    const currentDisplayText = r.text || '';
    const textEscaped = currentDisplayText
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    return `
      <!-- Category Card for Image #${idx + 1} -->
      <div id="ocrCard-${cardId}" class="bg-slate-900 border border-slate-800 hover:border-slate-700/80 rounded-2xl p-6 shadow-xl space-y-4 transition-all">
        
        <!-- Category Card Header -->
        <div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div class="flex items-center gap-3 min-w-0">
            <!-- Thumbnail -->
            <div class="w-14 h-14 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center overflow-hidden shrink-0 shadow-inner">
              ${r.preview_b64 
                ? `<img src="${r.preview_b64}" alt="${r.filename}" class="w-full h-full object-contain">`
                : `<i class="fa-solid fa-file-image text-[#818cf8] text-xl"></i>`
              }
            </div>
            
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="text-xs font-bold text-indigo-400 uppercase tracking-wider">Image ${idx + 1} of ${ocrResults.length}</span>
                <span class="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-[#5046e6]/15 text-[#818cf8] border border-[#5046e6]/30">
                  <i class="fa-solid fa-check mr-1 text-indigo-400"></i>${r.preset_applied || 'Standard'}
                </span>
                <span class="text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30 flex items-center gap-1 shadow-sm" title="Text read and formatted strictly from top to bottom with natural paragraph spacing">
                  <i class="fa-solid fa-arrows-up-down text-blue-400"></i>Top-to-Bottom
                </span>
              </div>
              <h4 class="text-base font-bold text-white break-words whitespace-normal leading-snug mt-0.5" title="${r.filename}">${r.filename}</h4>
              <p id="ocrCardStatus-${cardId}" class="text-xs text-slate-400 flex items-center gap-2 mt-0.5 flex-wrap">
                <span>${r.word_count || 0} words</span>
                <span>•</span>
                <span>${r.char_count || 0} characters</span>
                ${r.angle ? `<span>• Skew: ${Math.round(r.angle)}°</span>` : ''}
                
              </p>
            </div>
          </div>

          <!-- Card Header Actions -->
          <div class="flex items-center gap-2 shrink-0 self-end sm:self-center flex-wrap">

            <!-- Re-scan Button -->
            <button type="button" onclick="rescanOcrCard('${cardId}')" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 flex items-center gap-1.5 transition-colors cursor-pointer" title="Re-run Auto Cascade Scanner">
              <i class="fa-solid fa-arrows-rotate text-[#818cf8]"></i>
              <span>Re-scan</span>
            </button>

            <!-- Copy Text Button -->
            <button type="button" onclick="copyCardText('${cardId}', this)" class="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#5046e6] hover:bg-[#4338ca] text-white shadow-sm flex items-center gap-1.5 transition-all cursor-pointer">
              <i class="fa-solid fa-copy"></i>
              <span>Copy Text</span>
            </button>

            <!-- Download Text Button -->
            <button type="button" onclick="downloadCardText('${cardId}')" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 flex items-center gap-1 cursor-pointer">
              <i class="fa-solid fa-download"></i>
              <span>TXT</span>
            </button>
          </div>
        </div>

        <!-- Extracted Text Display & Copy Box -->
        <div class="relative">
          ${currentDisplayText && currentDisplayText.trim()
            ? `
              <textarea id="ocrText-${cardId}" readonly rows="${Math.min(14, Math.max(4, (r.lines || []).length + 2))}" 
                        class="w-full bg-slate-950 text-slate-200 border border-slate-800 rounded-xl p-4 text-xs font-mono leading-relaxed focus:outline-none focus:border-[#5046e6]/60 resize-y shadow-inner cursor-text select-all whitespace-pre-wrap"
              >${textEscaped}</textarea>
            `
            : `
              <div class="convert-dropzone rounded-xl p-8 text-center text-slate-400 text-xs">
                <i class="fa-solid fa-triangle-exclamation text-amber-400 text-xl mb-2"></i>
                <p class="font-medium text-slate-300">No readable text detected in this image.</p>
                <p class="text-[11px] text-slate-500 mt-1">Make sure the image is clear and contains text or scribbles.</p>
              </div>
            `
          }
        </div>
      </div>
    `;
  }).join('');
}

function copyCardText(id, btnEl) {
  const textarea = document.getElementById(`ocrText-${id}`);
  const text = textarea ? textarea.value : '';
  if (!text) return;

  navigator.clipboard.writeText(text).then(() => {
    if (btnEl) {
      const origHtml = btnEl.innerHTML;
      btnEl.className = 'px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 text-white shadow-sm flex items-center gap-1.5 transition-all';
      btnEl.innerHTML = '<i class="fa-solid fa-check"></i><span>Copied!</span>';
      setTimeout(() => {
        btnEl.className = 'px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#5046e6] hover:bg-[#4338ca] text-white shadow-sm flex items-center gap-1.5 transition-all';
        btnEl.innerHTML = origHtml;
      }, 1800);
    }
  }).catch(() => {
    alert('Failed to copy text to clipboard.');
  });
}

async function downloadCardText(id) {
  const item = ocrResults.find(r => r.id === id);
  const textarea = document.getElementById(`ocrText-${id}`);
  const text = textarea ? textarea.value : (item ? item.text : '');
  if (!text) return;

  const fname = item ? item.filename.replace(/\.[^/.]+$/, '') + '_text.txt' : 'extracted_text.txt';

  if (typeof window.ctsSaveFile === 'function') {
    await window.ctsSaveFile({
      filename: fname,
      textData: text,
      mimeType: 'text/plain;charset=utf-8'
    });
    return;
  }

  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fname;
  a.dataset.ctsHandled = 'true';
  a.setAttribute('data-cts-handled', 'true');
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (window.ctsDownloadManager) {
    window.ctsDownloadManager.trackDownload({
      filename: a.download || fname,
      url: url,
      blob: blob,
      size: blob.size,
      mimeType: 'text/plain'
    });
  }
}

function copyAllOcrText() {
  if (ocrResults.length === 0) return;

  const combined = ocrResults.map((r, idx) => {
    const separator = '='.repeat(50);
    return `${separator}\nFILE [${idx + 1}/${ocrResults.length}]: ${r.filename}\n${separator}\n${r.text || '(No text detected)'}\n`;
  }).join('\n');

  navigator.clipboard.writeText(combined).then(() => {
    const btnText = document.getElementById('ocrCopyAllBtnText');
    if (btnText) {
      const orig = btnText.textContent;
      btnText.textContent = 'All Copied!';
      setTimeout(() => { btnText.textContent = orig; }, 2000);
    }
  }).catch(() => {
    alert('Failed to copy all text to clipboard.');
  });
}

async function downloadAllOcrText() {
  if (ocrResults.length === 0) return;

  const combined = ocrResults.map((r, idx) => {
    const separator = '='.repeat(50);
    return `${separator}\nFILE [${idx + 1}/${ocrResults.length}]: ${r.filename}\n${separator}\n${r.text || '(No text detected)'}\n`;
  }).join('\n');

  if (typeof window.ctsSaveFile === 'function') {
    await window.ctsSaveFile({
      filename: 'all_extracted_texts.txt',
      textData: combined,
      mimeType: 'text/plain;charset=utf-8'
    });
    return;
  }

  const blob = new Blob([combined], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'all_extracted_texts.txt';
  a.dataset.ctsHandled = 'true';
  a.setAttribute('data-cts-handled', 'true');
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (window.ctsDownloadManager) {
    window.ctsDownloadManager.trackDownload({
      filename: a.download || 'all_extracted_texts.txt',
      url: url,
      blob: blob,
      size: blob.size,
      mimeType: 'text/plain'
    });
  }
}

function clearOcrResults() {
  ocrResults = [];
  renderOcrResults();
}

// Global Clipboard Paste Listener (Ctrl+V)
window.addEventListener('paste', (e) => {
  const ocrView = document.getElementById('convertSubView-ocr');
  const convertPanel = document.getElementById('panel-convert');
  // Check if OCR sub-view in Convert & Compress is currently visible
  if (!ocrView || ocrView.classList.contains('hidden') || !convertPanel || convertPanel.classList.contains('hidden')) return;

  if (e.clipboardData && e.clipboardData.items) {
    const items = e.clipboardData.items;
    const imageFiles = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const file = items[i].getAsFile();
        if (file) {
          const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(11, 19);
          const namedFile = new File([file], `clipboard_screenshot_${timestamp}.png`, { type: file.type });
          imageFiles.push(namedFile);
        }
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      handleOcrFilesSelected(imageFiles);
    }
  }
});

// File input change listener
document.addEventListener('DOMContentLoaded', () => {
  const ocrInput = document.getElementById('ocrFileInput');
  if (ocrInput) {
    ocrInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleOcrFilesSelected(e.target.files);
      }
    });
  }

  const spriteInput = document.getElementById('spriteFileInput');
  if (spriteInput) {
    spriteInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleSpriteFilesSelected(e.target.files);
      }
    });
  }
});



