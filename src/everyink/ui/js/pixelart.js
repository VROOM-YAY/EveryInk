/**
 * Image to Pixel Art / Pixelated Converter Script
 *
 * Real-time 60 FPS nearest-neighbor retro pixelation engine with live
 * controls for Pixel Size (1-100), Brightness (-100 to 200), Contrast (-100 to 200),
 * and Saturation (-100 to 200), preserving full high-resolution image quality.
 */

(function() {
  'use strict';

  // Module state
  let currentPixelArtFile = null;
  let currentPixelArtImage = null;
  let currentPixelArtDataUrl = '';
  let currentPixelArtViewMode = 'pixel'; // 'pixel' | 'split' | 'original'
  let currentPixelArtSplitPercent = 0.5; // 0.0 to 1.0 (draggable comparison divider)
  let isDraggingSplit = false;
  let isHoldingOriginal = false;
  let renderDebounceTimer = null;
  let cachedPixelArtCanvas = null; // offscreen cache for 60 FPS split dragging
  let cachedPixelArtKey = '';      // cache key for pixel art settings
  let dragRafPending = false;
  let pendingDragEvent = null;

  // Retro Palettes for optional color quantization in client canvas
  const RETRO_PALETTES = {
    gameboy: [
      [15, 56, 15], [48, 98, 48], [139, 172, 15], [155, 188, 15]
    ],
    nes: [
      [0, 0, 0], [255, 255, 255], [124, 124, 124], [188, 188, 188],
      [0, 0, 252], [0, 120, 248], [60, 188, 252], [168, 228, 252],
      [68, 0, 156], [148, 0, 212], [216, 40, 216], [248, 120, 248],
      [168, 0, 32], [228, 0, 88], [248, 88, 152], [248, 164, 192],
      [168, 16, 0], [216, 40, 0], [248, 56, 0], [248, 120, 88],
      [136, 112, 0], [200, 76, 12], [252, 160, 68], [252, 224, 168],
      [0, 168, 0], [0, 228, 0], [88, 248, 152], [184, 248, 184],
      [0, 128, 136], [0, 232, 216], [0, 252, 252], [184, 248, 248]
    ],
    c64: [
      [0, 0, 0], [255, 255, 255], [136, 0, 0], [170, 255, 238],
      [204, 68, 204], [0, 204, 85], [0, 0, 170], [238, 238, 119],
      [221, 136, 85], [102, 68, 0], [255, 119, 119], [51, 51, 51],
      [119, 119, 119], [170, 255, 102], [0, 136, 255], [187, 187, 187]
    ],
    mono: [
      [0, 0, 0], [255, 255, 255]
    ]
  };

  function findClosestPaletteColor(r, g, b, palette) {
    let bestDist = Infinity;
    let bestColor = palette[0];
    for (let i = 0; i < palette.length; i++) {
      const c = palette[i];
      const dr = r - c[0];
      const dg = g - c[1];
      const db = b - c[2];
      const dist = dr * dr + dg * dg + db * db;
      if (dist < bestDist) {
        bestDist = dist;
        bestColor = c;
      }
    }
    return bestColor;
  }

  // ---------------------------------------------------------------------------
  // File Upload & Drag-and-Drop Handlers
  // ---------------------------------------------------------------------------

  window.triggerPixelArtFileSelect = function(e) {
    if (e) e.stopPropagation();
    const input = document.getElementById('pixelArtFileInput');
    if (input) input.click();
  };

  window.handlePixelArtDragOver = function(e) {
    e.preventDefault();
    e.stopPropagation();
    const dropzone = document.getElementById('pixelArtDropzone');
    if (dropzone) {
      dropzone.classList.add('border-indigo-500', 'bg-indigo-950/20');
    }
  };

  window.handlePixelArtDragLeave = function(e) {
    e.preventDefault();
    e.stopPropagation();
    const dropzone = document.getElementById('pixelArtDropzone');
    if (dropzone) {
      dropzone.classList.remove('border-indigo-500', 'bg-indigo-950/20');
    }
  };

  window.handlePixelArtDrop = function(e) {
    e.preventDefault();
    e.stopPropagation();
    const dropzone = document.getElementById('pixelArtDropzone');
    if (dropzone) {
      dropzone.classList.remove('border-indigo-500', 'bg-indigo-950/20');
    }
    const files = e.dataTransfer ? e.dataTransfer.files : null;
    if (files && files.length > 0) {
      window.loadPixelArtFile(files[0]);
    }
  };

  // ---------------------------------------------------------------------------
  // File Loading & Staged Workspace
  // ---------------------------------------------------------------------------

  window.loadPixelArtFile = function(file) {
    if (!file || !file.type.startsWith('image/')) {
      alert('Please select a valid image file (PNG, JPG, WebP, GIF, BMP, etc.).');
      return;
    }

    currentPixelArtFile = file;
    const reader = new FileReader();
    reader.onload = function(evt) {
      currentPixelArtDataUrl = evt.target.result;
      const img = new Image();
      img.onload = function() {
        currentPixelArtImage = img;
        initPixelArtWorkspace(file.name, file.size, img.naturalWidth || img.width, img.naturalHeight || img.height);
      };
      img.src = currentPixelArtDataUrl;
    };
    reader.readAsDataURL(file);
  };

  window.loadPixelArtDemoSample = async function(sampleType) {
    try {
      const dropzone = document.getElementById('pixelArtDropzone');
      if (dropzone) {
        dropzone.classList.add('opacity-50', 'pointer-events-none');
      }

      const resp = await fetch(`/api/convert/pixelart-sample?type=${encodeURIComponent(sampleType)}`);
      if (!resp.ok) throw new Error('Could not fetch demo sample');
      const blob = await resp.blob();

      const sampleNames = {
        sunset: 'retro_synthwave_landscape.png',
        character: '8bit_cyber_hero.png',
        apple: 'pixel_retro_fruit.png'
      };

      const filename = sampleNames[sampleType] || `${sampleType}_demo.png`;
      const file = new File([blob], filename, { type: 'image/png' });
      window.loadPixelArtFile(file);
    } catch (err) {
      console.error('Error loading demo pixel art sample:', err);
      alert('Error loading sample: ' + err.message);
    } finally {
      const dropzone = document.getElementById('pixelArtDropzone');
      if (dropzone) {
        dropzone.classList.remove('opacity-50', 'pointer-events-none');
      }
    }
  };

  function initPixelArtWorkspace(filename, sizeBytes, width, height) {
    // Hide dropzone, reveal workspace
    const dropzone = document.getElementById('pixelArtDropzone');
    const workspace = document.getElementById('pixelArtWorkspace');
    if (dropzone) dropzone.classList.add('hidden');
    if (workspace) workspace.classList.remove('hidden');

    // Populate top metadata bar
    const nameEl = document.getElementById('pixelArtMetaFilename');
    const resEl = document.getElementById('pixelArtMetaResolution');
    const sizeEl = document.getElementById('pixelArtMetaSize');
    const infoResEl = document.getElementById('pixelArtInfoResolution');

    if (nameEl) nameEl.textContent = filename || 'image.png';
    if (resEl) resEl.textContent = `${width}×${height} px`;
    if (infoResEl) infoResEl.textContent = `${width}×${height} px`;

    if (sizeEl) {
      const kb = sizeBytes > 0 ? (sizeBytes / 1024).toFixed(1) + ' KB' : '—';
      const mb = sizeBytes > 1048576 ? (sizeBytes / 1048576).toFixed(2) + ' MB' : kb;
      sizeEl.textContent = mb;
    }

    // Set default slider values: Pixel Size 8 for instant retro feel
    const sizeSlider = document.getElementById('pixelArtSliderSize');
    if (sizeSlider) sizeSlider.value = 8;
    const bSlider = document.getElementById('pixelArtSliderBrightness');
    if (bSlider) bSlider.value = 0;
    const cSlider = document.getElementById('pixelArtSliderContrast');
    if (cSlider) cSlider.value = 0;
    const sSlider = document.getElementById('pixelArtSliderSaturation');
    if (sSlider) sSlider.value = 0;

    const palSelect = document.getElementById('pixelArtPaletteSelect');
    if (palSelect) palSelect.value = 'none';

    cachedPixelArtCanvas = null;
    cachedPixelArtKey = '';
    currentPixelArtSplitPercent = 0.5;
    currentPixelArtViewMode = 'pixel';
    updateViewModeButtons();

    // Render high-res pixel art preview
    window.renderPixelArtPreview();
  }

  window.clearPixelArtWorkspace = function() {
    currentPixelArtFile = null;
    currentPixelArtImage = null;
    currentPixelArtDataUrl = '';
    currentPixelArtViewMode = 'pixel';
    currentPixelArtSplitPercent = 0.5;
    isHoldingOriginal = false;
    isDraggingSplit = false;
    cachedPixelArtCanvas = null;
    cachedPixelArtKey = '';

    const divider = document.getElementById('pixelArtSplitDivider');
    if (divider) divider.classList.add('hidden');

    const fileInput = document.getElementById('pixelArtFileInput');
    if (fileInput) fileInput.value = '';

    const dropzone = document.getElementById('pixelArtDropzone');
    const workspace = document.getElementById('pixelArtWorkspace');
    if (dropzone) dropzone.classList.remove('hidden');
    if (workspace) workspace.classList.add('hidden');
  };

  // ---------------------------------------------------------------------------
  // Core Real-Time 60 FPS Pixelation Rendering Engine
  // ---------------------------------------------------------------------------

  window.onPixelArtSliderChanged = function() {
    // Instant live preview
    window.renderPixelArtPreview();
  };

  window.onPixelArtPaletteChanged = function() {
    window.renderPixelArtPreview();
  };

  window.resetPixelArtSliders = function() {
    const sizeSlider = document.getElementById('pixelArtSliderSize');
    const bSlider = document.getElementById('pixelArtSliderBrightness');
    const cSlider = document.getElementById('pixelArtSliderContrast');
    const sSlider = document.getElementById('pixelArtSliderSaturation');
    const palSelect = document.getElementById('pixelArtPaletteSelect');

    if (sizeSlider) sizeSlider.value = 8;
    if (bSlider) bSlider.value = 0;
    if (cSlider) cSlider.value = 0;
    if (sSlider) sSlider.value = 0;
    if (palSelect) palSelect.value = 'none';

    window.renderPixelArtPreview();
  };

  window.applyPixelArtPreset = function(preset) {
    const sizeSlider = document.getElementById('pixelArtSliderSize');
    const bSlider = document.getElementById('pixelArtSliderBrightness');
    const cSlider = document.getElementById('pixelArtSliderContrast');
    const sSlider = document.getElementById('pixelArtSliderSaturation');
    const palSelect = document.getElementById('pixelArtPaletteSelect');

    if (preset === 'subtle') {
      if (sizeSlider) sizeSlider.value = 4;
      if (bSlider) bSlider.value = 0;
      if (cSlider) cSlider.value = 5;
      if (sSlider) sSlider.value = 10;
      if (palSelect) palSelect.value = 'none';
    } else if (preset === 'retro8bit') {
      if (sizeSlider) sizeSlider.value = 8;
      if (bSlider) bSlider.value = 5;
      if (cSlider) cSlider.value = 20;
      if (sSlider) sSlider.value = 25;
      if (palSelect) palSelect.value = 'none';
    } else if (preset === 'arcade16') {
      if (sizeSlider) sizeSlider.value = 16;
      if (bSlider) bSlider.value = 10;
      if (cSlider) cSlider.value = 30;
      if (sSlider) sSlider.value = 40;
      if (palSelect) palSelect.value = 'none';
    } else if (preset === 'giant32') {
      if (sizeSlider) sizeSlider.value = 32;
      if (bSlider) bSlider.value = 0;
      if (cSlider) cSlider.value = 15;
      if (sSlider) sSlider.value = 20;
      if (palSelect) palSelect.value = 'none';
    }

    window.renderPixelArtPreview();
  };

  window.renderPixelArtPreview = function() {
    if (!currentPixelArtImage) return;

    const sizeEl = document.getElementById('pixelArtSliderSize');
    const bEl = document.getElementById('pixelArtSliderBrightness');
    const cEl = document.getElementById('pixelArtSliderContrast');
    const sEl = document.getElementById('pixelArtSliderSaturation');
    const palEl = document.getElementById('pixelArtPaletteSelect');

    const pixelSize = sizeEl ? Math.max(1, Math.min(100, parseInt(sizeEl.value, 10) || 1)) : 8;
    const brightness = bEl ? Math.max(-100, Math.min(200, parseInt(bEl.value, 10) || 0)) : 0;
    const contrast = cEl ? Math.max(-100, Math.min(200, parseInt(cEl.value, 10) || 0)) : 0;
    const saturation = sEl ? Math.max(-100, Math.min(200, parseInt(sEl.value, 10) || 0)) : 0;
    const paletteKey = palEl ? palEl.value : 'none';

    // Update value indicator labels
    const valSize = document.getElementById('pixelArtValueSize');
    const valB = document.getElementById('pixelArtValueBrightness');
    const valC = document.getElementById('pixelArtValueContrast');
    const valS = document.getElementById('pixelArtValueSaturation');

    if (valSize) valSize.textContent = pixelSize;
    if (valB) valB.textContent = brightness;
    if (valC) valC.textContent = contrast;
    if (valS) valS.textContent = saturation;

    const origW = currentPixelArtImage.naturalWidth || currentPixelArtImage.width;
    const origH = currentPixelArtImage.naturalHeight || currentPixelArtImage.height;

    // Calculate downscaled grid dimensions
    const smallW = Math.max(1, Math.floor(origW / pixelSize));
    const smallH = Math.max(1, Math.floor(origH / pixelSize));

    // Update grid block display badges
    const gridBadge = document.getElementById('pixelArtMetaGrid');
    const blockDim = document.getElementById('pixelArtBlockDimensions');
    const canvasDim = document.getElementById('pixelArtCanvasDimensions');

    if (gridBadge) gridBadge.textContent = `${smallW}×${smallH} Blocks (${pixelSize}×${pixelSize} px)`;
    if (blockDim) blockDim.textContent = `Pixel Grid: ${smallW}×${smallH} (${Math.round((smallW * smallH))} blocks)`;
    if (canvasDim) canvasDim.textContent = `Full High-Res: ${origW}×${origH} px`;

    const canvas = document.getElementById('pixelArtCanvas');
    if (!canvas) return;
    canvas.width = origW;
    canvas.height = origH;
    const ctx = canvas.getContext('2d');

    // If viewing original or holding original button, draw unpixelated image
    if (currentPixelArtViewMode === 'original' || isHoldingOriginal) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(currentPixelArtImage, 0, 0, origW, origH);
      updateSplitDividerPosition();
      return;
    }

    // 1. Offscreen Cache for downscaled pixel grid, filters & retro palette
    const currentKey = `${pixelSize}_${brightness}_${contrast}_${saturation}_${paletteKey}_${origW}_${origH}`;
    if (!cachedPixelArtCanvas || cachedPixelArtCanvas.width !== origW || cachedPixelArtCanvas.height !== origH || cachedPixelArtKey !== currentKey) {
      if (!cachedPixelArtCanvas) {
        cachedPixelArtCanvas = document.createElement('canvas');
      }
      cachedPixelArtCanvas.width = origW;
      cachedPixelArtCanvas.height = origH;
      const cCtx = cachedPixelArtCanvas.getContext('2d');

      const offscreen = document.createElement('canvas');
      offscreen.width = smallW;
      offscreen.height = smallH;
      const offCtx = offscreen.getContext('2d', { willReadFrequently: true });

      // CSS filter conversions: 0 -> 100%, -100 -> 0%, 200 -> 300%
      const bPct = Math.max(0, 100 + brightness);
      const cPct = Math.max(0, 100 + contrast);
      const sPct = Math.max(0, 100 + saturation);

      offCtx.filter = `brightness(${bPct}%) contrast(${cPct}%) saturate(${sPct}%)`;
      offCtx.drawImage(currentPixelArtImage, 0, 0, smallW, smallH);

      // 2. Optional Color Palette Quantization
      if (paletteKey && paletteKey !== 'none' && RETRO_PALETTES[paletteKey]) {
        const pal = RETRO_PALETTES[paletteKey];
        const imgData = offCtx.getImageData(0, 0, smallW, smallH);
        const data = imgData.data;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] === 0) continue;
          const mapped = findClosestPaletteColor(data[i], data[i + 1], data[i + 2], pal);
          data[i] = mapped[0];
          data[i + 1] = mapped[1];
          data[i + 2] = mapped[2];
        }
        offCtx.putImageData(imgData, 0, 0);
      }

      // 3. Upscale onto Cached Canvas with nearest-neighbor scaling
      cCtx.imageSmoothingEnabled = false;
      cCtx.mozImageSmoothingEnabled = false;
      cCtx.webkitImageSmoothingEnabled = false;
      cCtx.msImageSmoothingEnabled = false;
      cCtx.drawImage(offscreen, 0, 0, smallW, smallH, 0, 0, origW, origH);

      cachedPixelArtKey = currentKey;
    }

    // 4. Upscale onto Main Canvas with CRITICAL nearest-neighbor scaling
    // This makes each downscaled pixel a crisp, razor-sharp block at full HD/4K!
    ctx.imageSmoothingEnabled = false;
    ctx.mozImageSmoothingEnabled = false;
    ctx.webkitImageSmoothingEnabled = false;
    ctx.msImageSmoothingEnabled = false;

    if (currentPixelArtViewMode === 'split') {
      // Draggable Split view: Left side original, right side pixel art
      const splitX = Math.max(0, Math.min(origW, Math.round(origW * currentPixelArtSplitPercent)));

      // 1. Draw full pixel art from cache
      ctx.drawImage(cachedPixelArtCanvas, 0, 0, origW, origH);

      // 2. Draw original image on left side clipped to splitX
      if (splitX > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, splitX, origH);
        ctx.clip();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(currentPixelArtImage, 0, 0, origW, origH);
        ctx.restore();
      }

      // 3. Crisp vertical split divider line
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(splitX - 1, 0, 2, origH);

      // 4. Clean side labels with adaptive font scaling
      const fontSize = Math.max(12, Math.min(22, Math.round(origW * 0.022)));
      ctx.font = `bold ${fontSize}px monospace`;
      const pad = Math.round(fontSize * 0.4);

      // Pinned top-left: ORIGINAL
      const origTextW = ctx.measureText('ORIGINAL').width;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.fillRect(16, 16, origTextW + pad * 2, fontSize + pad * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('ORIGINAL', 16 + pad, 16 + fontSize + pad / 2);

      // Pinned top-right: PIXEL ART
      const pixelTextW = ctx.measureText('PIXEL ART').width;
      const pixelX = Math.max(16 + origTextW + pad * 3, origW - pixelTextW - pad * 2 - 16);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.fillRect(pixelX, 16, pixelTextW + pad * 2, fontSize + pad * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('PIXEL ART', pixelX + pad, 16 + fontSize + pad / 2);
    } else {
      // Standard full High-Res Pixel Art
      ctx.drawImage(cachedPixelArtCanvas, 0, 0, origW, origH);
    }

    // Keep draggable split divider line & knob synchronized
    updateSplitDividerPosition();
  };

  // ---------------------------------------------------------------------------
  // View Modes & Hold to Compare
  // ---------------------------------------------------------------------------

  window.setPixelArtViewMode = function(mode) {
    currentPixelArtViewMode = mode;
    updateViewModeButtons();
    window.renderPixelArtPreview();
    requestAnimationFrame(() => {
      updateSplitDividerPosition();
    });
  };

  function updateViewModeButtons() {
    ['pixel', 'split', 'original'].forEach(m => {
      const btn = document.getElementById(`pixelArtViewBtn-${m}`);
      if (btn) {
        if (m === currentPixelArtViewMode) {
          btn.className = 'px-2.5 py-1 rounded-md text-xs font-bold bg-[#5046e6] text-white transition-all cursor-pointer';
        } else {
          btn.className = 'px-2.5 py-1 rounded-md text-xs font-bold text-slate-400 hover:text-white transition-all cursor-pointer';
        }
      }
    });
  }

  window.holdViewOriginal = function(isHeld) {
    isHoldingOriginal = !!isHeld;
    const btn = document.getElementById('pixelArtHoldOrigBtn');
    if (btn) {
      if (isHeld) {
        btn.classList.add('bg-indigo-600', 'text-white', 'border-indigo-400');
      } else {
        btn.classList.remove('bg-indigo-600', 'text-white', 'border-indigo-400');
      }
    }
    window.renderPixelArtPreview();
  };

  // ---------------------------------------------------------------------------
  // Export & Download Actions (Universal Safe File Saver)
  // ---------------------------------------------------------------------------

  function getBaseFilename() {
    const raw = (currentPixelArtFile && currentPixelArtFile.name) ? currentPixelArtFile.name : 'pixel_art';
    const lastDot = raw.lastIndexOf('.');
    return lastDot > 0 ? raw.substring(0, lastDot) : raw;
  }

  window.downloadPixelArtImage = function() {
    if (!currentPixelArtImage) return;

    const canvas = document.getElementById('pixelArtCanvas');
    if (!canvas) return;

    const fmtSelect = document.getElementById('pixelArtFormatSelect');
    const format = fmtSelect ? fmtSelect.value : 'png';
    const baseName = getBaseFilename();
    const sizeSlider = document.getElementById('pixelArtSliderSize');
    const pSize = sizeSlider ? sizeSlider.value : '8';

    const mime = format === 'jpeg' ? 'image/jpeg' : (format === 'webp' ? 'image/webp' : 'image/png');
    const ext = format === 'jpeg' ? 'jpg' : format;
    const filename = `${baseName}_pixelart_${pSize}px.${ext}`;

    // Ensure full pixel art (not split mode) is exported
    const prevMode = currentPixelArtViewMode;
    currentPixelArtViewMode = 'pixel';
    window.renderPixelArtPreview();

    canvas.toBlob(async function(blob) {
      currentPixelArtViewMode = prevMode;
      window.renderPixelArtPreview();

      if (!blob) {
        alert('Could not export image.');
        return;
      }

      if (typeof window.ctsSaveFile === 'function') {
        await window.ctsSaveFile({
          filename: filename,
          blob: blob,
          mimeType: mime
        });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    }, mime, 0.95);
  };

  window.downloadPixelArtLowResGrid = function() {
    if (!currentPixelArtImage) return;

    const sizeEl = document.getElementById('pixelArtSliderSize');
    const bEl = document.getElementById('pixelArtSliderBrightness');
    const cEl = document.getElementById('pixelArtSliderContrast');
    const sEl = document.getElementById('pixelArtSliderSaturation');
    const palEl = document.getElementById('pixelArtPaletteSelect');

    const pixelSize = sizeEl ? Math.max(1, Math.min(100, parseInt(sizeEl.value, 10) || 1)) : 8;
    const brightness = bEl ? parseInt(bEl.value, 10) || 0 : 0;
    const contrast = cEl ? parseInt(cEl.value, 10) || 0 : 0;
    const saturation = sEl ? parseInt(sEl.value, 10) || 0 : 0;
    const paletteKey = palEl ? palEl.value : 'none';

    const origW = currentPixelArtImage.naturalWidth || currentPixelArtImage.width;
    const origH = currentPixelArtImage.naturalHeight || currentPixelArtImage.height;
    const smallW = Math.max(1, Math.floor(origW / pixelSize));
    const smallH = Math.max(1, Math.floor(origH / pixelSize));

    const smallCanvas = document.createElement('canvas');
    smallCanvas.width = smallW;
    smallCanvas.height = smallH;
    const ctx = smallCanvas.getContext('2d', { willReadFrequently: true });

    const bPct = Math.max(0, 100 + brightness);
    const cPct = Math.max(0, 100 + contrast);
    const sPct = Math.max(0, 100 + saturation);

    ctx.filter = `brightness(${bPct}%) contrast(${cPct}%) saturate(${sPct}%)`;
    ctx.drawImage(currentPixelArtImage, 0, 0, smallW, smallH);

    if (paletteKey && paletteKey !== 'none' && RETRO_PALETTES[paletteKey]) {
      const pal = RETRO_PALETTES[paletteKey];
      const imgData = ctx.getImageData(0, 0, smallW, smallH);
      const data = imgData.data;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        const mapped = findClosestPaletteColor(data[i], data[i + 1], data[i + 2], pal);
        data[i] = mapped[0];
        data[i + 1] = mapped[1];
        data[i + 2] = mapped[2];
      }
      ctx.putImageData(imgData, 0, 0);
    }

    const baseName = getBaseFilename();
    const filename = `${baseName}_sprite_${smallW}x${smallH}.png`;

    smallCanvas.toBlob(async function(blob) {
      if (!blob) return;
      if (typeof window.ctsSaveFile === 'function') {
        await window.ctsSaveFile({
          filename: filename,
          blob: blob,
          mimeType: 'image/png'
        });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    }, 'image/png');
  };

  window.copyPixelArtToClipboard = async function() {
    const canvas = document.getElementById('pixelArtCanvas');
    const copyBtnText = document.getElementById('pixelArtCopyBtnText');
    if (!canvas) return;

    try {
      const prevMode = currentPixelArtViewMode;
      currentPixelArtViewMode = 'pixel';
      window.renderPixelArtPreview();

      canvas.toBlob(async function(blob) {
        currentPixelArtViewMode = prevMode;
        window.renderPixelArtPreview();

        if (!blob) throw new Error('Could not create image blob');

        if (navigator.clipboard && typeof navigator.clipboard.write === 'function') {
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': blob })
          ]);
          if (copyBtnText) {
            const old = copyBtnText.textContent;
            copyBtnText.textContent = 'Copied!';
            setTimeout(() => { copyBtnText.textContent = old; }, 2000);
          }
        } else {
          alert('Clipboard image copy is not supported in this browser environment.');
        }
      }, 'image/png');
    } catch (err) {
      console.error('Error copying pixel art to clipboard:', err);
      alert('Could not copy image to clipboard: ' + err.message);
    }
  };

  // ---------------------------------------------------------------------------
  // Interactive Draggable Split Divider Line & Knob
  // ---------------------------------------------------------------------------

  function updateSplitDividerPosition() {
    const divider = document.getElementById('pixelArtSplitDivider');
    const canvas = document.getElementById('pixelArtCanvas');
    const viewport = document.getElementById('pixelArtCanvasViewport');
    if (!divider || !canvas || !viewport) return;

    if (currentPixelArtViewMode !== 'split' || !currentPixelArtImage) {
      divider.classList.add('hidden');
      viewport.style.cursor = 'default';
      return;
    }

    divider.classList.remove('hidden');
    viewport.style.cursor = 'ew-resize';

    const cRect = canvas.getBoundingClientRect();
    const vRect = viewport.getBoundingClientRect();
    if (cRect.width === 0 || cRect.height === 0) return;

    const splitPixelX = (cRect.left - vRect.left) + (cRect.width * currentPixelArtSplitPercent);
    divider.style.left = `${splitPixelX}px`;
    divider.style.top = `${cRect.top - vRect.top}px`;
    divider.style.height = `${cRect.height}px`;
  }

  function getEventClientX(e) {
    if (e.touches && e.touches.length > 0) {
      return e.touches[0].clientX;
    }
    if (e.changedTouches && e.changedTouches.length > 0) {
      return e.changedTouches[0].clientX;
    }
    return e.clientX;
  }

  function updateSplitFromEvent(e) {
    const canvas = document.getElementById('pixelArtCanvas');
    if (!canvas || !currentPixelArtImage) return;

    const cRect = canvas.getBoundingClientRect();
    if (cRect.width === 0) return;

    const clientX = getEventClientX(e);
    const relativeX = clientX - cRect.left;
    let pct = relativeX / cRect.width;
    if (pct < 0) pct = 0;
    if (pct > 1) pct = 1;

    currentPixelArtSplitPercent = pct;
    window.renderPixelArtPreview();
  }

  function onSplitDragStart(e) {
    if (currentPixelArtViewMode !== 'split' || !currentPixelArtImage) return;
    if (e.type === 'mousedown' && e.button !== 0) return; // Left mouse button only

    isDraggingSplit = true;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'ew-resize';

    updateSplitFromEvent(e);
    if (e.cancelable) e.preventDefault();
  }

  function onSplitDragMove(e) {
    if (!isDraggingSplit) return;
    pendingDragEvent = e;
    if (!dragRafPending) {
      dragRafPending = true;
      requestAnimationFrame(() => {
        dragRafPending = false;
        if (isDraggingSplit && pendingDragEvent) {
          updateSplitFromEvent(pendingDragEvent);
        }
      });
    }
    if (e.cancelable) e.preventDefault();
  }

  function onSplitDragEnd(e) {
    if (isDraggingSplit) {
      isDraggingSplit = false;
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    }
  }

  // ---------------------------------------------------------------------------
  // Setup Event Listeners
  // ---------------------------------------------------------------------------

  function setupPixelArtListeners() {
    const fileInput = document.getElementById('pixelArtFileInput');
    if (fileInput) {
      fileInput.addEventListener('change', function(e) {
        const files = e.target.files;
        if (files && files.length > 0) {
          window.loadPixelArtFile(files[0]);
        }
      });
    }

    const viewport = document.getElementById('pixelArtCanvasViewport');
    const divider = document.getElementById('pixelArtSplitDivider');
    const knob = document.getElementById('pixelArtSplitHandleKnob');

    if (viewport) {
      viewport.addEventListener('mousedown', function(e) {
        if (currentPixelArtViewMode === 'split') {
          onSplitDragStart(e);
        }
      });
      viewport.addEventListener('touchstart', function(e) {
        if (currentPixelArtViewMode === 'split') {
          onSplitDragStart(e);
        }
      }, { passive: false });
    }

    if (divider) {
      divider.addEventListener('mousedown', onSplitDragStart);
      divider.addEventListener('touchstart', onSplitDragStart, { passive: false });
    }

    if (knob) {
      knob.addEventListener('mousedown', onSplitDragStart);
      knob.addEventListener('touchstart', onSplitDragStart, { passive: false });
    }

    window.addEventListener('mousemove', onSplitDragMove, { passive: false });
    window.addEventListener('touchmove', onSplitDragMove, { passive: false });
    window.addEventListener('mouseup', onSplitDragEnd);
    window.addEventListener('touchend', onSplitDragEnd);
    window.addEventListener('touchcancel', onSplitDragEnd);

    window.addEventListener('resize', function() {
      if (currentPixelArtViewMode === 'split') {
        updateSplitDividerPosition();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setupPixelArtListeners);
  } else {
    setupPixelArtListeners();
  }

})();
