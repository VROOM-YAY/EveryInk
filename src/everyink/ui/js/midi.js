// ---------------------------------------------------------------------------
// AUDIO TO MIDI STUDIO & PIANO ROLL VISUALIZER
// ---------------------------------------------------------------------------
function initMidiCanvas() {
  const canvas = document.getElementById('midiPianoRollCanvas');
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = (rect.width || 600) * dpr;
  canvas.height = (rect.height || 288) * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
}

let midiAudioNativePath = null;

function handleMidiNativeAudioSelected(nativeFile) {
  if (!nativeFile) return;
  midiAudioFile = null;
  midiAudioNativePath = nativeFile.path;

  const nameEl = document.getElementById('midiAudioFilename');
  const sizeEl = document.getElementById('midiAudioFilesize');
  const playerBox = document.getElementById('midiAudioPlayerBox');
  const audioEl = document.getElementById('midiSourceAudio');

  if (nameEl) nameEl.textContent = nativeFile.name;
  if (sizeEl) sizeEl.textContent = formatBytes(nativeFile.size || 0);
  if (playerBox) playerBox.classList.remove('hidden');
  if (audioEl) audioEl.src = '';
}

function handleMidiAudioSelected(fileList) {
  if (!fileList || fileList.length === 0) return;
  const file = fileList[0];
  midiAudioFile = file;
  midiAudioNativePath = null;

  const nameEl = document.getElementById('midiAudioFilename');
  const sizeEl = document.getElementById('midiAudioFilesize');
  const playerBox = document.getElementById('midiAudioPlayerBox');
  const audioEl = document.getElementById('midiSourceAudio');

  if (nameEl) nameEl.textContent = file.name;
  if (sizeEl) sizeEl.textContent = formatBytes(file.size);
  if (playerBox) playerBox.classList.remove('hidden');

  if (audioEl) {
    audioEl.src = URL.createObjectURL(file);
  }
}

function handleMidiDrop(e) {
  e.preventDefault();
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
    handleMidiAudioSelected(e.dataTransfer.files);
  }
}

function setMidiMode(mode) {
  midiMode = mode;
  const melBtn = document.getElementById('midiModeBtn-melody');
  const polyBtn = document.getElementById('midiModeBtn-polyphonic');
  if (mode === 'melody') {
    if (melBtn) melBtn.className = 'p-2 rounded-lg text-xs font-bold bg-[#5046e6]/20 text-[#818cf8] border border-[#5046e6]/40 text-center';
    if (polyBtn) polyBtn.className = 'p-2 rounded-lg text-xs font-semibold text-slate-400 hover:text-white bg-slate-950 border border-slate-800 text-center';
  } else {
    if (polyBtn) polyBtn.className = 'p-2 rounded-lg text-xs font-bold bg-[#5046e6]/20 text-[#818cf8] border border-[#5046e6]/40 text-center';
    if (melBtn) melBtn.className = 'p-2 rounded-lg text-xs font-semibold text-slate-400 hover:text-white bg-slate-950 border border-slate-800 text-center';
  }
}

function loadMidiSample(type) {
  let freqs = [];
  let name = 'demo_scale.wav';

  if (type === 'scale') {
    freqs = [261.63, 293.66, 329.63, 349.23, 392.00, 440.00, 493.88, 523.25];
    name = 'demo_c_major_scale.wav';
  } else if (type === 'arpeggio') {
    // Am -> F -> C -> G
    freqs = [220, 261.63, 329.63, 174.61, 220, 261.63, 261.63, 329.63, 392, 196, 246.94, 293.66];
    name = 'demo_chord_arpeggio.wav';
  } else if (type === 'lead') {
    freqs = [440, 493.88, 523.25, 587.33, 523.25, 493.88, 440, 392, 440];
    name = 'demo_synth_lead.wav';
  } else if (type === 'bass') {
    freqs = [82.41, 82.41, 110.00, 98.00, 82.41, 73.42, 82.41];
    name = 'demo_bass_groove.wav';
  }

  const blob = createWavSampleAudio(freqs);
  const file = new File([blob], name, { type: 'audio/wav' });
  handleMidiAudioSelected([file]);
  runAudioToMidiConversion();
}

async function runAudioToMidiConversion() {
  if (!midiAudioFile && !midiAudioNativePath) {
    alert('Please choose or drop an audio file first, or click a demo sample!');
    return;
  }

  const btn = document.getElementById('midiTranscribeBtn');
  const badge = document.getElementById('midiDetectedBadge');
  const notice = document.getElementById('midiPlaceholderNotice');

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i>Analyzing Pitch & Generating MIDI...';
  }
  if (badge) {
    badge.textContent = 'Transcribing...';
    badge.className = 'text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#5046e6]/20 text-[#818cf8] border border-[#5046e6]/40 animate-pulse';
  }

  const bpm = parseInt(document.getElementById('midiBpmRange').value || '120', 10);
  const sens = parseFloat(document.getElementById('midiSensRange').value || '50') / 100.0;

  try {
    const formData = new FormData();
    if (midiAudioNativePath) {
      formData.append('native_path', midiAudioNativePath);
    } else if (midiAudioFile) {
      formData.append('file', midiAudioFile);
    }
    formData.append('bpm', bpm);
    formData.append('sensitivity', sens);
    formData.append('mode', midiMode);
    formData.append('min_note_dur_ms', 35);

    const res = await fetch('/api/convert/audio-to-midi', {
      method: 'POST',
      body: formData
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${res.status}`);
    }

    const data = await res.json();
    midiCurrentData = data;

    // Update UI Stats
    document.getElementById('midiStatNotes').textContent = data.stats.total_notes;
    document.getElementById('midiStatDuration').textContent = data.stats.duration_sec + 's';
    document.getElementById('midiStatRange').textContent = data.stats.pitch_range || '-';
    document.getElementById('midiStatBpm').textContent = data.stats.bpm;

    // Enable Buttons
    ['midiPlayBtn', 'midiStopBtn', 'midiCopyBtn', 'midiExportWavBtn', 'midiDownloadMidBtn'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = false;
    });

    if (notice) notice.classList.add('hidden');
    if (badge) {
      badge.textContent = `${data.stats.total_notes} Notes Found`;
      badge.className = 'text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-500/40';
    }

    initMidiCanvas();
    drawPianoRoll(data.notes, 0.0);
  } catch (err) {
    alert('Audio to MIDI failed: ' + err.message);
    if (badge) {
      badge.textContent = 'Error';
      badge.className = 'text-[10px] font-mono px-2 py-0.5 rounded-full bg-rose-950 text-rose-300';
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles mr-2"></i>Transcribe to MIDI (.mid)';
    }
  }
}

// ---------------------------------------------------------------------------
// Interactive Piano Roll Canvas Drawing
// ---------------------------------------------------------------------------
function drawPianoRoll(notes, currentTime = 0.0) {
  const canvas = document.getElementById('midiPianoRollCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.width / dpr;
  const height = canvas.height / dpr;

  ctx.clearRect(0, 0, width, height);

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  if (!notes || notes.length === 0) return;

  const keyWidth = 44; // Left piano key width
  const rollWidth = width - keyWidth;

  const minPitch = Math.max(24, Math.min(...notes.map(n => n.pitch)) - 2);
  const maxPitch = Math.min(108, Math.max(...notes.map(n => n.pitch)) + 2);
  const pitchCount = Math.max(12, maxPitch - minPitch + 1);
  const rowHeight = height / pitchCount;

  const maxTime = Math.max(2.0, Math.max(...notes.map(n => n.start + n.duration)) + 0.5);

  const NOTE_NAMES_SHORT = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const isBlackKey = p => [1, 3, 6, 8, 10].includes(p % 12);

  // 1. Draw horizontal pitch rows & left piano keys
  for (let p = minPitch; p <= maxPitch; p++) {
    const y = height - (p - minPitch + 1) * rowHeight;
    const isBlack = isBlackKey(p);

    // Row background
    ctx.fillStyle = isBlack ? '#f0f0f0' : '#ffffff';
    ctx.fillRect(keyWidth, y, rollWidth, rowHeight);

    // Grid row border
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.07)';
    ctx.lineWidth = 1;
    ctx.strokeRect(keyWidth, y, rollWidth, rowHeight);

    // Left Piano Key
    ctx.fillStyle = isBlack ? '#000000' : '#ffffff';
    ctx.fillRect(0, y, keyWidth - 2, rowHeight);
    ctx.strokeStyle = '#9a9a9a';
    ctx.strokeRect(0, y, keyWidth - 2, rowHeight);

    // Key Label for C notes or high contrast
    if (p % 12 === 0 || rowHeight > 14) {
      ctx.fillStyle = isBlack ? '#ffffff' : '#000000';
      ctx.font = 'bold 9px monospace';
      const octave = Math.floor(p / 12) - 1;
      ctx.fillText(`${NOTE_NAMES_SHORT[p % 12]}${octave}`, 6, y + rowHeight * 0.75);
    }
  }

  // 2. Draw vertical time grid lines
  const timeStep = 0.5; // seconds
  for (let t = 0; t <= maxTime; t += timeStep) {
    const x = keyWidth + (t / maxTime) * rollWidth;
    ctx.strokeStyle = (t % 1.0 === 0) ? 'rgba(0, 0, 0, 0.22)' : 'rgba(0, 0, 0, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();

    if (t % 1.0 === 0) {
      ctx.fillStyle = '#767676';
      ctx.font = '9px monospace';
      ctx.fillText(t.toFixed(0) + 's', x + 3, height - 4);
    }
  }

  // 3. Draw Note Blocks
  notes.forEach(n => {
    const nx = keyWidth + (n.start / maxTime) * rollWidth;
    const nw = Math.max(4, (n.duration / maxTime) * rollWidth);
    const ny = height - (n.pitch - minPitch + 1) * rowHeight;
    const nh = Math.max(3, rowHeight - 2);

    // Highlight note if active at currentTime
    const isActive = currentTime >= n.start && currentTime <= (n.start + n.duration);

    if (isActive) {
      // The note being played is drawn as an outline, every other note is solid ink
      ctx.fillStyle = '#ffffff';
    } else {
      ctx.fillStyle = '#000000';
    }
    ctx.shadowBlur = 0;

    // Rounded rectangle block
    const radius = Math.min(4, nh / 2);
    ctx.beginPath();
    ctx.roundRect(nx, ny + 1, nw, nh, radius);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Border
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = isActive ? 2 : 1;
    ctx.stroke();

    // Text label if space allows
    if (nw > 22 && nh > 10) {
      ctx.fillStyle = isActive ? '#000000' : '#ffffff';
      ctx.font = 'bold 9px sans-serif';
      ctx.fillText(n.name, nx + 4, ny + nh * 0.75);
    }
  });

  // 4. Draw Animated Playhead Line
  if (currentTime > 0 && currentTime <= maxTime) {
    const playX = keyWidth + (currentTime / maxTime) * rollWidth;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(playX, 0);
    ctx.lineTo(playX, height);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
}

// ---------------------------------------------------------------------------
// In-Browser Web Audio Synthesizer for Immediate MIDI Playback
// ---------------------------------------------------------------------------
function midiNoteToFreq(note) {
  return 440.0 * Math.pow(2.0, (note - 69.0) / 12.0);
}

function toggleMidiPlayback() {
  if (midiIsPlaying) {
    stopMidiPlayback();
  } else {
    startMidiPlayback();
  }
}

function startMidiPlayback() {
  if (!midiCurrentData || !midiCurrentData.notes || midiCurrentData.notes.length === 0) return;

  const notes = midiCurrentData.notes;
  const maxDur = midiCurrentData.stats.duration_sec || 5.0;

  if (!midiAudioCtx) {
    midiAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (midiAudioCtx.state === 'suspended') {
    midiAudioCtx.resume();
  }

  stopMidiPlayback();
  midiIsPlaying = true;
  midiPlaybackStartTime = midiAudioCtx.currentTime;

  const playBtn = document.getElementById('midiPlayBtn');
  const playIcon = document.getElementById('midiPlayIcon');
  const playLabel = document.getElementById('midiPlayLabel');
  if (playIcon) playIcon.className = 'fa-solid fa-pause';
  if (playLabel) playLabel.textContent = 'Pause';
  if (playBtn) playBtn.classList.replace('bg-[#5046e6]', 'bg-[#4338ca]');

  const patch = document.getElementById('midiInstrumentSelect').value || 'piano';

  // Schedule all note events
  notes.forEach(n => {
    const freq = midiNoteToFreq(n.pitch);
    const startT = midiPlaybackStartTime + n.start;
    const durT = Math.max(0.08, n.duration);

    const osc = midiAudioCtx.createOscillator();
    const gain = midiAudioCtx.createGain();

    if (patch === 'piano') {
      osc.type = 'triangle';
      gain.gain.setValueAtTime(0.001, startT);
      gain.gain.linearRampToValueAtTime((n.velocity / 127.0) * 0.35, startT + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, startT + durT + 0.25);
    } else if (patch === 'bell') {
      osc.type = 'sine';
      gain.gain.setValueAtTime(0.001, startT);
      gain.gain.linearRampToValueAtTime((n.velocity / 127.0) * 0.4, startT + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, startT + durT + 0.5);
    } else { // synth
      osc.type = 'sawtooth';
      gain.gain.setValueAtTime(0.001, startT);
      gain.gain.linearRampToValueAtTime((n.velocity / 127.0) * 0.2, startT + 0.02);
      gain.gain.linearRampToValueAtTime(0.0001, startT + durT + 0.1);
    }

    osc.frequency.setValueAtTime(freq, startT);
    osc.connect(gain);
    gain.connect(midiAudioCtx.destination);

    osc.start(startT);
    osc.stop(startT + durT + 0.6);

    midiActiveOscs.push(osc);
  });

  // Animation frame loop
  function animStep() {
    if (!midiIsPlaying) return;
    const elapsed = midiAudioCtx.currentTime - midiPlaybackStartTime;
    const timeDisplay = document.getElementById('midiTimeCounter');
    if (timeDisplay) {
      timeDisplay.textContent = `${elapsed.toFixed(1)}s / ${maxDur.toFixed(1)}s`;
    }

    drawPianoRoll(notes, elapsed);

    if (elapsed >= maxDur + 0.5) {
      stopMidiPlayback();
    } else {
      midiAnimReq = requestAnimationFrame(animStep);
    }
  }
  midiAnimReq = requestAnimationFrame(animStep);
}

function stopMidiPlayback() {
  midiIsPlaying = false;
  if (midiAnimReq) {
    cancelAnimationFrame(midiAnimReq);
    midiAnimReq = null;
  }
  midiActiveOscs.forEach(o => {
    try { o.stop(); } catch (e) {}
  });
  midiActiveOscs = [];

  const playIcon = document.getElementById('midiPlayIcon');
  const playLabel = document.getElementById('midiPlayLabel');
  const playBtn = document.getElementById('midiPlayBtn');
  if (playIcon) playIcon.className = 'fa-solid fa-play';
  if (playLabel) playLabel.textContent = 'Play MIDI';
  if (playBtn) playBtn.classList.replace('bg-[#4338ca]', 'bg-[#5046e6]');

  const timeDisplay = document.getElementById('midiTimeCounter');
  if (timeDisplay && midiCurrentData && midiCurrentData.stats) {
    timeDisplay.textContent = `0.0s / ${midiCurrentData.stats.duration_sec}s`;
  }

  if (midiCurrentData && midiCurrentData.notes) {
    drawPianoRoll(midiCurrentData.notes, 0.0);
  }
}

async function downloadCurrentMidiFile() {
  if (!midiCurrentData || !midiCurrentData.midi_base64) return;
  const stem = midiAudioFile ? midiAudioFile.name.split('.')[0] : 'melody';
  const filename = `${stem}.mid`;

  if (typeof window.ctsSaveFile === 'function') {
    await window.ctsSaveFile({
      filename: filename,
      base64Data: midiCurrentData.midi_base64,
      mimeType: 'audio/midi'
    });
    return;
  }

  const byteChars = atob(midiCurrentData.midi_base64);
  const byteArray = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++) byteArray[i] = byteChars.charCodeAt(i);
  const blob = new Blob([byteArray], { type: 'audio/midi' });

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
      mimeType: 'audio/midi'
    });
  }
}

async function exportMidiToWavAudio() {
  if (!midiCurrentData || !midiCurrentData.midi_base64) return;

  const btn = document.getElementById('midiExportWavBtn');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Rendering WAV...';
  }

  try {
    const byteChars = atob(midiCurrentData.midi_base64);
    const byteArray = new Uint8Array(byteChars.length);
    for (let i = 0; i < byteChars.length; i++) byteArray[i] = byteChars.charCodeAt(i);
    const blob = new Blob([byteArray], { type: 'audio/midi' });

    const formData = new FormData();
    formData.append('file', blob, 'melody.mid');
    formData.append('sound_type', document.getElementById('midiInstrumentSelect').value || 'piano');
    formData.append('out_format', 'wav');

    const res = await fetch('/api/convert/midi-to-audio', {
      method: 'POST',
      body: formData
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    if (typeof window.ctsSaveFile === 'function') {
      await window.ctsSaveFile({
        filename: 'synthesized_midi.wav',
        base64Data: data.audio_base64,
        mimeType: 'audio/wav'
      });
      return;
    }

    const wavChars = atob(data.audio_base64);
    const wavBytes = new Uint8Array(wavChars.length);
    for (let i = 0; i < wavChars.length; i++) wavBytes[i] = wavChars.charCodeAt(i);
    const wavBlob = new Blob([wavBytes], { type: 'audio/wav' });

    const url = URL.createObjectURL(wavBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'synthesized_midi.wav';
    a.dataset.ctsHandled = 'true';
    a.setAttribute('data-cts-handled', 'true');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    if (window.ctsDownloadManager) {
      window.ctsDownloadManager.trackDownload({
        filename: a.download,
        url: url,
        blob: wavBlob,
        size: wavBlob.size,
        mimeType: 'audio/wav'
      });
    }
  } catch (err) {
    alert('Failed to synthesize WAV: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-file-audio mr-1"></i>Synthesize WAV';
    }
  }
}

function copyMidiNotesJson() {
  if (!midiCurrentData || !midiCurrentData.notes) return;
  const jsonStr = JSON.stringify(midiCurrentData.notes, null, 2);
  navigator.clipboard.writeText(jsonStr).then(() => {
    const btn = document.getElementById('midiCopyBtn');
    if (btn) {
      btn.innerHTML = '<i class="fa-solid fa-check mr-1 text-emerald-400"></i>Copied!';
      setTimeout(() => {
        btn.innerHTML = '<i class="fa-solid fa-copy mr-1"></i>Copy JSON';
      }, 1800);
    }
  });
}

function loadMidiResultToStudio(id) {
  const item = convertQueue.find(q => q.id === id);
  if (!item || !item.result || !item.result.notes) return;

  midiCurrentData = {
    notes: item.result.notes,
    stats: item.result.stats || { total_notes: item.result.notes.length, duration_sec: 4.0, bpm: 120 },
    midi_base64: item.result.midi_base64 || item.result.base64_data
  };

  setConvertSubNav('midi');

  document.getElementById('midiStatNotes').textContent = midiCurrentData.stats.total_notes;
  document.getElementById('midiStatDuration').textContent = midiCurrentData.stats.duration_sec + 's';
  document.getElementById('midiStatRange').textContent = midiCurrentData.stats.pitch_range || '-';
  document.getElementById('midiStatBpm').textContent = midiCurrentData.stats.bpm || 120;

  ['midiPlayBtn', 'midiStopBtn', 'midiCopyBtn', 'midiExportWavBtn', 'midiDownloadMidBtn'].forEach(btnId => {
    const el = document.getElementById(btnId);
    if (el) el.disabled = false;
  });

  const notice = document.getElementById('midiPlaceholderNotice');
  if (notice) notice.classList.add('hidden');

  initMidiCanvas();
  drawPianoRoll(midiCurrentData.notes, 0.0);
}

// ---------------------------------------------------------------------------
// Quick Tools Dispatcher
// ---------------------------------------------------------------------------
async function openQuickTool(toolId) {
  if (toolId === 'ocr' || toolId === 'image-to-text') {
    setConvertSubNav('ocr');
    return;
  }
  if (toolId === 'spritesheet' || toolId === 'gif-to-spritesheet') {
    setConvertSubNav('spritesheet');
    return;
  }
  if (toolId === 'midi-to-wav') {
    const processMidiFile = async (fileObj, nativePath = null) => {
      const formData = new FormData();
      if (nativePath) {
        formData.append('native_path', nativePath);
      } else if (fileObj) {
        formData.append('file', fileObj);
      } else {
        return;
      }
      formData.append('sound_type', 'piano');
      formData.append('out_format', 'wav');

      try {
        const res = await fetch('/api/convert/midi-to-audio', { method: 'POST', body: formData });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `Server responded with ${res.status}`);
        }
        const data = await res.json();
        if (data.audio_base64) {
          const byteChars = atob(data.audio_base64);
          const byteArray = new Uint8Array(byteChars.length);
          for (let i = 0; i < byteChars.length; i++) byteArray[i] = byteChars.charCodeAt(i);
          const blob = new Blob([byteArray], { type: 'audio/wav' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          const origName = (fileObj && fileObj.name) || (nativePath ? nativePath.split(/[/\\]/).pop() : 'synthesized.mid');
          a.download = origName.replace(/\.[^/.]+$/, "") + ".wav";
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }
      } catch (err) {
        alert('Failed to synthesize MIDI to WAV: ' + err.message);
      }
    };

    if (window.pywebview && window.pywebview.api && typeof window.pywebview.api.pick_files === 'function') {
      try {
        const res = await window.pywebview.api.pick_files();
        if (res && Array.isArray(res.files) && res.files.length > 0) {
          await processMidiFile(null, res.files[0].path);
          return;
        }
      } catch (err) {
        console.warn('Native pick_files fallback to browser file input:', err);
      }
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.mid,.midi';
    input.onchange = async () => {
      if (input.files && input.files.length > 0) {
        await processMidiFile(input.files[0]);
      }
    };
    input.click();
    return;
  }

  const toolConfigs = {
    'pdf-to-txt': { accept: '.pdf', targetFmt: 'txt' },
    'txt-to-pdf': { accept: '.txt,.md', targetFmt: 'pdf' },
    'csv-to-xlsx': { accept: '.csv', targetFmt: 'xlsx' },
    'xlsx-to-json': { accept: '.xlsx', targetFmt: 'json' },
    'img-to-pdf': { accept: 'image/*', targetFmt: 'pdf' }
  };

  const config = toolConfigs[toolId];
  if (!config) return;

  if (window.pywebview && window.pywebview.api && typeof window.pywebview.api.pick_files === 'function') {
    try {
      const res = await window.pywebview.api.pick_files();
      if (res && Array.isArray(res.files) && res.files.length > 0) {
        const added = handleConvertNativeFilesSelected(res.files, config.targetFmt);
        if (added && added.length > 0) {
          setConvertSubNav('convert');
          renderConvertQueue();
        }
        return;
      }
    } catch (err) {
      console.warn('Native pick_files fallback to browser file input:', err);
    }
  }

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = config.accept;
  input.multiple = true;
  input.onchange = () => {
    if (input.files && input.files.length > 0) {
      const added = handleConvertFilesSelected(input.files, config.targetFmt);
      if (added && added.length > 0) {
        setConvertSubNav('convert');
        renderConvertQueue();
      }
    }
  };
  input.click();
}

