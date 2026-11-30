// ===========================================================================
// SUB-VIEW: VIDEO TO FRAMES & CHANGE VIDEO FRAME RATE
// ===========================================================================

let videoFpsFile = null;
let videoFpsNativePath = null;
let videoFpsMetadata = null;
let videoFpsTargetFps = 12;
let videoFpsMode = 'smart';
let videoFpsFormat = 'png';
let videoFpsProcessedData = null;
let videoFpsExtractedFrames = [];

function triggerVideoFpsFileSelect(e) {
  if (e) {
    e.preventDefault();
    e.stopPropagation();
  }
  const input = document.getElementById('videoFpsFileInput');
  if (input) input.click();
}

const videoFpsInputEl = document.getElementById('videoFpsFileInput');
if (videoFpsInputEl) {
  videoFpsInputEl.addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleVideoFpsFilesSelected(e.target.files);
    }
  });
}

function handleVideoFpsDragOver(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('videoFpsDropzone');
  if (dz) dz.classList.add('drag-active');
}

function handleVideoFpsDragLeave(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('videoFpsDropzone');
  if (dz) dz.classList.remove('drag-active');
}

function handleVideoFpsDrop(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('videoFpsDropzone');
  if (dz) dz.classList.remove('drag-active');

  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
    handleVideoFpsFilesSelected(e.dataTransfer.files);
  }
}

async function handleVideoFpsFilesSelected(files) {
  if (!files || files.length === 0) return;
  const file = files[0];
  videoFpsFile = file;
  videoFpsNativePath = file.path || null;
  videoFpsProcessedData = null;
  videoFpsExtractedFrames = [];

  // Reset UI
  document.getElementById('videoFpsDownloadBanner')?.classList.add('hidden');
  document.getElementById('videoFpsViewToggleBox')?.classList.add('hidden');
  document.getElementById('videoFramesGalleryContainer')?.classList.add('hidden');

  // Load preview in player
  const player = document.getElementById('videoFpsPlayer');
  if (player) {
    try {
      player.src = URL.createObjectURL(file);
      player.load();
    } catch (err) {
      console.warn('Could not set player src directly:', err);
    }
  }

  // Probe metadata from server
  const formData = new FormData();
  if (videoFpsNativePath) {
    formData.append('native_path', videoFpsNativePath);
  } else {
    formData.append('file', file);
  }

  try {
    const res = await fetch('/api/convert/video-info', {
      method: 'POST',
      body: formData,
    });
    const info = await res.json();
    if (info.error) {
      alert('Could not inspect video: ' + info.error);
      return;
    }
    videoFpsMetadata = info;
    renderVideoFpsWorkspace(info, file);
  } catch (err) {
    console.error('Failed to probe video:', err);
    videoFpsMetadata = {
      filename: file.name,
      size_bytes: file.size,
      duration_str: '--:--',
      fps: 30.0,
      width: 1920,
      height: 1080,
    };
    renderVideoFpsWorkspace(videoFpsMetadata, file);
  }
}

function renderVideoFpsWorkspace(meta, file) {
  document.getElementById('videoFpsDropzone')?.classList.add('hidden');
  document.getElementById('videoFpsWorkspace')?.classList.remove('hidden');

  const nameEl = document.getElementById('videoFpsMetaFilename');
  if (nameEl) nameEl.textContent = meta.filename || file?.name || 'video.mp4';

  const sizeEl = document.getElementById('videoFpsMetaSize');
  if (sizeEl) sizeEl.textContent = formatBytes(meta.size_bytes || file?.size || 0);

  const durEl = document.getElementById('videoFpsMetaDuration');
  if (durEl) durEl.textContent = meta.duration_str || '00:00:00';

  const fpsEl = document.getElementById('videoFpsMetaOriginalFps');
  if (fpsEl) fpsEl.textContent = `${meta.fps || 30.0} fps`;

  const playerFpsBadge = document.getElementById('videoFpsPlayerFpsBadge');
  if (playerFpsBadge) playerFpsBadge.textContent = `${meta.fps || 30.0} fps`;

  const resEl = document.getElementById('videoFpsMetaResolution');
  if (resEl) resEl.textContent = meta.width && meta.height ? `${meta.width}x${meta.height}` : 'Auto';

  const audioBadge = document.getElementById('videoFpsMetaAudioBadge');
  if (audioBadge) {
    if (meta.has_audio) {
      audioBadge.className = 'px-2 py-0.5 rounded text-[10px] bg-emerald-500/15 text-emerald-400 border border-emerald-500/30';
      audioBadge.textContent = 'Audio Synced';
    } else {
      audioBadge.className = 'px-2 py-0.5 rounded text-[10px] bg-slate-800 text-slate-400 border border-slate-700';
      audioBadge.textContent = 'No Audio Track';
    }
  }

  // Set slider & input max to original FPS (guaranteeing user only lowers frame rate)
  const origFps = Math.max(1, Math.round(meta.fps || 30.0));
  const slider = document.getElementById('videoFpsSlider');
  const input = document.getElementById('videoFpsTargetInput');
  if (slider) {
    slider.max = origFps;
    if (videoFpsTargetFps > origFps) {
      videoFpsTargetFps = Math.min(origFps, 12);
    }
    slider.value = videoFpsTargetFps;
  }
  if (input) {
    input.max = origFps;
    input.value = videoFpsTargetFps;
  }
  const display = document.getElementById('videoFpsTargetDisplay');
  if (display) display.textContent = videoFpsTargetFps;

  highlightActiveVideoFpsPreset(videoFpsTargetFps);
  updateVideoFpsReductionEstimate();
}

function updateVideoFpsReductionEstimate() {
  const origFps = (videoFpsMetadata && videoFpsMetadata.fps) ? Math.round(videoFpsMetadata.fps) : 30;
  const targetFps = videoFpsTargetFps;
  const label = document.getElementById('videoFpsReductionEstimate');
  if (!label) return;

  if (targetFps < origFps) {
    const pct = Math.round((1 - (targetFps / origFps)) * 100);
    label.textContent = `-${pct}% frames vs original (${targetFps} of ${origFps} FPS)`;
  } else {
    label.textContent = `Original frame rate (${origFps} FPS)`;
  }
}

function onVideoFpsSliderChanged(val) {
  let fps = parseInt(val, 10);
  const origFps = (videoFpsMetadata && videoFpsMetadata.fps) ? Math.round(videoFpsMetadata.fps) : 60;
  if (isNaN(fps) || fps < 1) fps = 1;
  if (fps > origFps) fps = origFps;
  videoFpsTargetFps = fps;

  const display = document.getElementById('videoFpsTargetDisplay');
  if (display) display.textContent = fps;

  const input = document.getElementById('videoFpsTargetInput');
  if (input) input.value = fps;

  highlightActiveVideoFpsPreset(fps);
  updateVideoFpsReductionEstimate();
}

function onVideoFpsInputChanged(val) {
  let fps = parseInt(val, 10);
  const origFps = (videoFpsMetadata && videoFpsMetadata.fps) ? Math.round(videoFpsMetadata.fps) : 60;
  if (isNaN(fps) || fps < 1) fps = 1;
  if (fps > origFps) fps = origFps;
  videoFpsTargetFps = fps;

  const display = document.getElementById('videoFpsTargetDisplay');
  if (display) display.textContent = fps;

  const slider = document.getElementById('videoFpsSlider');
  if (slider) {
    slider.value = Math.min(origFps, fps);
    updateSliderProgress(slider);
  }

  highlightActiveVideoFpsPreset(fps);
  updateVideoFpsReductionEstimate();
}

function setVideoFpsPreset(fps) {
  const origFps = (videoFpsMetadata && videoFpsMetadata.fps) ? Math.round(videoFpsMetadata.fps) : 60;
  if (fps > origFps) fps = origFps;
  if (fps < 1) fps = 1;
  videoFpsTargetFps = fps;

  const display = document.getElementById('videoFpsTargetDisplay');
  if (display) display.textContent = fps;

  const slider = document.getElementById('videoFpsSlider');
  if (slider) {
    slider.value = Math.min(origFps, fps);
    updateSliderProgress(slider);
  }

  const input = document.getElementById('videoFpsTargetInput');
  if (input) input.value = fps;

  highlightActiveVideoFpsPreset(fps);
  updateVideoFpsReductionEstimate();
}

function highlightActiveVideoFpsPreset(fps) {
  const origFps = (videoFpsMetadata && videoFpsMetadata.fps) ? Math.round(videoFpsMetadata.fps) : 60;
  const btns = document.querySelectorAll('.video-fps-preset-btn');
  btns.forEach(b => {
    const presetVal = parseInt(b.getAttribute('onclick')?.match(/\d+/)?.[0] || '0', 10);
    // Disable any preset button that exceeds the video's original FPS
    if (presetVal > origFps) {
      b.disabled = true;
      b.classList.add('opacity-40', 'pointer-events-none');
    } else {
      b.disabled = false;
      b.classList.remove('opacity-40', 'pointer-events-none');
    }

    if (presetVal === fps) {
      b.className = 'video-fps-preset-btn active px-2 py-1 rounded-md text-[11px] font-semibold bg-[#5046e6]/20 text-[#818cf8] border border-[#5046e6]/50';
    } else {
      b.className = 'video-fps-preset-btn px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700/80';
    }
  });
}

function onVideoFpsStrategyChanged() {
  const sel = document.getElementById('videoFpsModeSelect');
  if (!sel) return;
  videoFpsMode = sel.value;

  const exp = document.getElementById('videoFpsModeExplanation');
  if (!exp) return;
  if (videoFpsMode === 'smart') {
    exp.textContent = 'Intelligently removes redundant duplicate frames and aligns every frame to active motion while preserving audio lip-sync.';
  } else if (videoFpsMode === 'exact') {
    exp.textContent = 'Strict uniform step at exact mathematical fractions of a second (1/FPS) — perfect for consistent timing.';
  } else if (videoFpsMode === 'scene') {
    exp.textContent = 'Detects camera transitions, scene cuts, and action keyframes so that distinct visual moments are preserved.';
  } else if (videoFpsMode === 'blend') {
    exp.textContent = 'Blends adjacent sub-frames together to simulate natural optical motion blur at lower frame rates.';
  }
}

function onVideoFrameFormatChanged(fmt) {
  videoFpsFormat = fmt;
  const labels = document.querySelectorAll('.videoSelectedFormatLabel');
  labels.forEach(l => { l.textContent = fmt.toUpperCase(); });
}

function clearVideoFpsWorkspace() {
  videoFpsFile = null;
  videoFpsNativePath = null;
  videoFpsMetadata = null;
  videoFpsProcessedData = null;
  videoFpsExtractedFrames = [];

  const player = document.getElementById('videoFpsPlayer');
  if (player) {
    player.pause();
    player.removeAttribute('src');
    player.load();
  }

  document.getElementById('videoFpsWorkspace')?.classList.add('hidden');
  document.getElementById('videoFpsDropzone')?.classList.remove('hidden');
  document.getElementById('videoFramesGalleryContainer')?.classList.add('hidden');
  document.getElementById('videoFpsDownloadBanner')?.classList.add('hidden');
  document.getElementById('videoFpsViewToggleBox')?.classList.add('hidden');
}

// 1-Click Interactive Demo Video Loader
function loadVideoFpsDemoSample(type) {
  const spinner = document.getElementById('videoFpsProcessingSpinner');
  const text = document.getElementById('videoFpsProcessingText');
  if (spinner && text) {
    text.textContent = `Generating Demo Video (${type})...`;
    spinner.classList.remove('hidden');
  }

  fetch(`/api/convert/video-sample?type=${type}`)
    .then(r => r.blob())
    .then(blob => {
      const file = new File([blob], `demo_${type}_video.mp4`, { type: 'video/mp4' });
      handleVideoFpsFilesSelected([file]);
    })
    .catch(err => {
      console.error('Failed to load demo video:', err);
      alert('Could not load demo video: ' + err.message);
    })
    .finally(() => {
      if (spinner) spinner.classList.add('hidden');
    });
}

// Action 1: Change Video Frame Rate
async function runVideoChangeFps() {
  if (!videoFpsFile && !videoFpsNativePath) {
    alert('Please choose or drop a video file first!');
    return;
  }

  const btn = document.getElementById('videoRenderFpsBtn');
  const spinner = document.getElementById('videoFpsProcessingSpinner');
  const text = document.getElementById('videoFpsProcessingText');

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i>Rendering Video at New FPS...';
  }
  if (spinner && text) {
    text.textContent = `Rendering video at ${videoFpsTargetFps} FPS (${videoFpsMode} mode)...`;
    spinner.classList.remove('hidden');
  }

  const formData = new FormData();
  if (videoFpsNativePath) {
    formData.append('native_path', videoFpsNativePath);
  } else {
    formData.append('file', videoFpsFile);
  }
  formData.append('target_fps', videoFpsTargetFps);
  formData.append('mode', videoFpsMode);
  formData.append('output_format', 'mp4');

  try {
    const res = await fetch('/api/convert/video-change-fps', {
      method: 'POST',
      body: formData,
    });
    const data = await res.json();
    if (data.error) {
      alert('Error rendering video: ' + data.error);
      return;
    }

    videoFpsProcessedData = data;

    // Show toggle buttons
    const toggleBox = document.getElementById('videoFpsViewToggleBox');
    if (toggleBox) toggleBox.classList.remove('hidden');

    const processedLabel = document.getElementById('videoToggleProcessedFpsLabel');
    if (processedLabel) processedLabel.textContent = videoFpsTargetFps;

    // Set processed video in player
    toggleVideoFpsPlayerView('processed');

    // Show download banner
    const banner = document.getElementById('videoFpsDownloadBanner');
    if (banner) banner.classList.remove('hidden');

    const stats = document.getElementById('videoFpsOutputStats');
    if (stats) stats.textContent = `Encoded at ${videoFpsTargetFps} FPS • ${formatBytes(data.file_size)} • ${data.meta?.duration_str || ''}`;

    const link = document.getElementById('videoFpsDownloadLink');
    if (link) {
      link.href = data.data_uri;
      link.download = data.filename || `video_${videoFpsTargetFps}fps.mp4`;
    }
  } catch (err) {
    console.error('Failed to change video frame rate:', err);
    alert('Failed to change frame rate: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-film"></i><span>Change Video Frame Rate</span>';
    }
    if (spinner) spinner.classList.add('hidden');
  }
}

function toggleVideoFpsPlayerView(mode) {
  const player = document.getElementById('videoFpsPlayer');
  const sourceBtn = document.getElementById('videoToggleSourceBtn');
  const procBtn = document.getElementById('videoToggleProcessedBtn');
  const badge = document.getElementById('videoPlayerModeBadge');
  const fpsBadge = document.getElementById('videoFpsPlayerFpsBadge');

  if (!player) return;

  if (mode === 'processed' && videoFpsProcessedData) {
    player.src = videoFpsProcessedData.data_uri;
    player.load();
    if (sourceBtn) sourceBtn.className = 'px-2.5 py-1 rounded text-xs font-semibold text-slate-400 hover:text-white cursor-pointer';
    if (procBtn) procBtn.className = 'px-2.5 py-1 rounded text-xs font-bold bg-[#5046e6] text-white cursor-pointer';
    if (badge) badge.innerHTML = '<i class="fa-solid fa-film text-[#818cf8]"></i> <span>Processed Video</span>';
    if (fpsBadge) fpsBadge.textContent = `${videoFpsTargetFps} fps`;
  } else {
    if (videoFpsFile) {
      player.src = URL.createObjectURL(videoFpsFile);
      player.load();
    }
    if (sourceBtn) sourceBtn.className = 'px-2.5 py-1 rounded text-xs font-bold bg-[#5046e6] text-white cursor-pointer';
    if (procBtn) procBtn.className = 'px-2.5 py-1 rounded text-xs font-semibold text-slate-400 hover:text-white cursor-pointer';
    if (badge) badge.innerHTML = '<i class="fa-solid fa-play text-[#818cf8]"></i> <span>Original Video Player</span>';
    if (fpsBadge && videoFpsMetadata) fpsBadge.textContent = `${videoFpsMetadata.fps || 30.0} fps`;
  }
}

// Action 2: Extract All Frames
async function runVideoExtractFrames() {
  if (!videoFpsFile && !videoFpsNativePath) {
    alert('Please choose or drop a video file first!');
    return;
  }

  const btn = document.getElementById('videoExtractFramesBtn');
  const spinner = document.getElementById('videoFpsProcessingSpinner');
  const text = document.getElementById('videoFpsProcessingText');

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i>Extracting Frames...';
  }
  if (spinner && text) {
    text.textContent = `Extracting frames at ${videoFpsTargetFps} FPS (${videoFpsFormat.toUpperCase()})...`;
    spinner.classList.remove('hidden');
  }

  const formData = new FormData();
  if (videoFpsNativePath) {
    formData.append('native_path', videoFpsNativePath);
  } else {
    formData.append('file', videoFpsFile);
  }
  formData.append('target_fps', videoFpsTargetFps);
  formData.append('mode', videoFpsMode);
  formData.append('image_format', videoFpsFormat);
  formData.append('max_frames', 300);

  try {
    const res = await fetch('/api/convert/video-extract-frames', {
      method: 'POST',
      body: formData,
    });
    const data = await res.json();
    if (data.error) {
      alert('Error extracting frames: ' + data.error);
      return;
    }

    videoFpsExtractedFrames = data.frames || [];
    renderVideoFramesGallery(data);
  } catch (err) {
    console.error('Failed to extract video frames:', err);
    alert('Failed to extract frames: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `<i class="fa-solid fa-photo-film"></i><span>Extract All Frames (<span class="videoSelectedFormatLabel">${videoFpsFormat.toUpperCase()}</span>)</span>`;
    }
    if (spinner) spinner.classList.add('hidden');
  }
}

function renderVideoFramesGallery(data) {
  const gallery = document.getElementById('videoFramesGalleryContainer');
  const grid = document.getElementById('videoFramesGrid');
  const countEl = document.getElementById('videoFramesTotalCount');
  const subEl = document.getElementById('videoFramesSummarySub');

  if (!gallery || !grid) return;

  gallery.classList.remove('hidden');
  if (countEl) countEl.textContent = data.total_extracted || 0;
  if (subEl) {
    subEl.textContent = `Captured at ${data.target_fps} FPS • Format: ${data.format.toUpperCase()} ${data.truncated ? '• Displaying first ' + data.total_extracted + ' frames' : ''}`;
  }

  grid.innerHTML = (data.frames || []).map((f, idx) => `
    <div class="group relative rounded-xl bg-slate-900 border border-slate-800 p-2 overflow-hidden hover:border-[#5046e6]/60 transition-all">
      <div class="aspect-video rounded-lg overflow-hidden bg-slate-950 flex items-center justify-center border border-slate-800/60">
        <img src="${f.data_url}" alt="Frame ${f.frame_number}" class="w-full h-full object-contain" loading="lazy">
      </div>
      
      <div class="mt-2 flex items-center justify-between text-[11px] font-mono">
        <span class="font-bold text-white">#${String(f.frame_number).padStart(3, '0')}</span>
        <span class="text-slate-400">${f.time_str}</span>
      </div>

      <!-- Quick Action Overlay on Hover -->
      <div class="absolute inset-0 bg-slate-950/85 backdrop-blur-xs opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1.5 p-2">
        <button type="button" onclick="downloadSingleVideoFrame(${idx})"
                class="w-full py-1.5 px-2 rounded-lg text-[11px] font-bold bg-[#5046e6] hover:bg-[#4338ca] text-white flex items-center justify-center gap-1 shadow cursor-pointer">
          <i class="fa-solid fa-download"></i>
          <span>Download ${f.filename.split('.').pop().toUpperCase()}</span>
        </button>
        <button type="button" onclick="sendFrameToRemoveBgStudio(${idx})"
                class="w-full py-1 px-2 rounded-lg text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-rose-300 flex items-center justify-center gap-1 border border-rose-500/30 cursor-pointer">
          <i class="fa-solid fa-eraser"></i>
          <span>To Cutout</span>
        </button>
      </div>
    </div>
  `).join('');

  // Scroll to gallery
  gallery.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function downloadSingleVideoFrame(idx) {
  const f = videoFpsExtractedFrames[idx];
  if (!f) return;
  const filename = f.filename || `frame_${f.frame_number}.${videoFpsFormat}`;

  if (typeof window.ctsSaveFile === 'function') {
    await window.ctsSaveFile({
      filename: filename,
      base64Data: f.data_url,
      mimeType: `image/${videoFpsFormat}`
    });
    return;
  }

  const a = document.createElement('a');
  a.href = f.data_url;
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
      mimeType: `image/${videoFpsFormat}`
    });
  }
}


function sendFrameToRemoveBgStudio(idx) {
  const f = videoFpsExtractedFrames[idx];
  if (!f || !f.data_url) return;
  fetch(f.data_url)
    .then(r => r.blob())
    .then(blob => {
      const file = new File([blob], f.filename, { type: `image/${videoFpsFormat}` });
      if (typeof handleBgFileSelected === 'function') {
        handleBgFileSelected(file);
      }
      switchTab('bg');
    });
}

async function downloadAllVideoFramesZip() {
  if (!videoFpsExtractedFrames || videoFpsExtractedFrames.length === 0) {
    alert('No frames to package. Please click Extract All Frames first!');
    return;
  }

  const btn = document.getElementById('videoDownloadAllZipBtn');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i>Generating .ZIP Archive...';
  }

  try {
    const baseName = (videoFpsFile ? videoFpsFile.name : 'video').replace(/\.[^/.]+$/, '');
    const res = await fetch('/api/convert/video-frames-zip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        frames: videoFpsExtractedFrames,
        target_fps: videoFpsTargetFps,
        image_format: videoFpsFormat,
        base_filename: baseName,
      }),
    });

    if (!res.ok) {
      alert('Failed to generate ZIP archive.');
      return;
    }

    const blob = await res.blob();
    const filename = `${baseName}_${videoFpsTargetFps}fps_${videoFpsFormat}.zip`;

    if (typeof window.ctsSaveFile === 'function') {
      await window.ctsSaveFile({
        filename: filename,
        blob: blob,
        mimeType: 'application/zip'
      });
      return;
    }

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
        mimeType: 'application/zip'
      });
    }
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error('Failed to download ZIP:', err);
    alert('ZIP download error: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-file-zipper"></i><span>Download All Frames (.ZIP)</span>';
    }
  }
}

function clearExtractedFrames() {
  videoFpsExtractedFrames = [];
  document.getElementById('videoFramesGalleryContainer')?.classList.add('hidden');
  const grid = document.getElementById('videoFramesGrid');
  if (grid) grid.innerHTML = '';
}
