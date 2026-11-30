// ===========================================================================
// CONVERT ANYTHING: UNIVERSAL CONVERTER, COMPRESSOR & AUDIO TO MIDI STUDIO
// ===========================================================================

const CONVERT_FORMATS = {
  audio: [
    { ext: 'mp3', label: 'MP3', desc: 'MPEG Audio Layer III' },
    { ext: 'wav', label: 'WAV', desc: 'Lossless Waveform Audio' },
    { ext: 'midi', label: 'MIDI', desc: 'Musical Instrument Digital Interface (.mid)' },
    { ext: 'ogg', label: 'OGG', desc: 'Ogg Vorbis Audio' },
    { ext: 'flac', label: 'FLAC', desc: 'Free Lossless Audio Codec' },
    { ext: 'aiff', label: 'AIFF', desc: 'Apple Audio Interchange File' },
    { ext: 'm4a', label: 'M4A', desc: 'MPEG-4 Audio' },
    { ext: 'aac', label: 'AAC', desc: 'Advanced Audio Coding' }
  ],
  image: [
    { ext: 'png', label: 'PNG', desc: 'Lossless Portable Network Graphics' },
    { ext: 'jpg', label: 'JPG', desc: 'Joint Photographic Experts Group' },
    { ext: 'webp', label: 'WEBP', desc: 'Modern High-Efficiency Web Image' },
    { ext: 'gif', label: 'GIF', desc: 'Graphics Interchange Format' },
    { ext: 'bmp', label: 'BMP', desc: 'Windows Bitmap' },
    { ext: 'tiff', label: 'TIFF', desc: 'Tagged Image File Format' },
    { ext: 'avif', label: 'AVIF', desc: 'AV1 Image File (small, modern)' },
    { ext: 'jxl', label: 'JXL', desc: 'JPEG XL' },
    { ext: 'ico', label: 'ICO', desc: 'Windows Icon (Multi-size)' },
    { ext: 'svg', label: 'SVG', desc: 'Scalable Vector Graphics' },
    { ext: 'pdf', label: 'PDF', desc: 'Single-page Image PDF' }
  ],
  document: [
    { ext: 'pdf', label: 'PDF', desc: 'Adobe Portable Document' },
    { ext: 'docx', label: 'DOCX', desc: 'Microsoft Word Document' },
    { ext: 'txt', label: 'TXT', desc: 'Plain UTF-8 Text' },
    { ext: 'md', label: 'MD', desc: 'Markdown Document' },
    { ext: 'html', label: 'HTML', desc: 'HyperText Markup Language' }
  ],
  data: [
    { ext: 'csv', label: 'CSV', desc: 'Comma-Separated Values' },
    { ext: 'xlsx', label: 'XLSX', desc: 'Microsoft Excel Spreadsheet' },
    { ext: 'json', label: 'JSON', desc: 'JavaScript Object Notation' },
    { ext: 'xml', label: 'XML', desc: 'Extensible Markup Language' }
  ],
  archive: [
    { ext: 'zip', label: 'ZIP', desc: 'Standard ZIP Archive' },
    { ext: 'tar.gz', label: 'TAR.GZ', desc: 'Gzip Compressed Tarball' },
    { ext: 'tar.bz2', label: 'TAR.BZ2', desc: 'Bzip2 Compressed Tarball' },
    { ext: 'tar', label: 'TAR', desc: 'Tape Archive' }
  ],
  video: [
    { ext: 'mp4', label: 'MP4', desc: 'MPEG-4 Part 14 Video' },
    { ext: 'webm', label: 'WEBM', desc: 'HTML5 WebM Video (VP9/Opus)' },
    { ext: 'gif', label: 'GIF', desc: 'High-Quality Animated GIF' },
    { ext: 'mkv', label: 'MKV', desc: 'Matroska Video Container' },
    { ext: 'avi', label: 'AVI', desc: 'Audio Video Interleave' },
    { ext: 'mov', label: 'MOV', desc: 'Apple QuickTime Movie' },
    { ext: 'flv', label: 'FLV', desc: 'Flash Video Container' },
    { ext: 'wmv', label: 'WMV', desc: 'Windows Media Video' },
    { ext: 'mp3', label: 'MP3', desc: 'Extract Soundtrack as MP3' },
    { ext: 'wav', label: 'WAV', desc: 'Extract Lossless Soundtrack' }
  ]
};

let convertInitialized = false;
let convertSubNavActive = 'convert';
let convertQueue = []; // [{ id, file, name, size, inExt, targetFmt, status, result, error }]
let compressQueue = []; // [{ id, file, name, size, inExt, status, result, error }]
let modalTargetQueueId = null;
let modalSelectedCategory = 'audio';
let modalSelectedFormat = 'mp3';

// MIDI Studio State
let midiAudioFile = null;
let midiAudioBuffer = null;
let midiCurrentData = null; // { notes, stats, midi_base64 }
let midiIsPlaying = false;
let midiAudioCtx = null;
let midiActiveOscs = [];
let midiPlaybackStartTime = 0;
let midiPlaybackOffset = 0;
let midiAnimReq = null;
let midiMode = 'melody';

function ensureConvertLoaded() {
  if (!convertInitialized) {
    initConvertAnything();
  }
}

function initConvertAnything() {
  convertInitialized = true;
  initConvertModal();
  renderConvertQueue();
  renderCompressQueue();
  initMidiCanvas();
  initAllSliders();

  // Listeners for standard browser fallback input change events
  const cInput = document.getElementById('convertFileInput');
  if (cInput) {
    cInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleConvertFilesSelected(e.target.files);
        e.target.value = '';
      }
    });
  }

  const addMoreInput = document.getElementById('convertAddMoreInput');
  if (addMoreInput) {
    addMoreInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleConvertFilesSelected(e.target.files);
        e.target.value = '';
      }
    });
  }

  const cmpInput = document.getElementById('compressFileInput');
  if (cmpInput) {
    cmpInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleCompressFilesSelected(e.target.files);
        e.target.value = '';
      }
    });
  }

  const midiInput = document.getElementById('midiFileInput');
  if (midiInput) {
    midiInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleMidiAudioSelected(e.target.files);
        e.target.value = '';
      }
    });
  }

  const mDz = document.getElementById('midiDropzone');
  const mInput = document.getElementById('midiFileInput');
  if (mDz && mInput) {
    mDz.addEventListener('click', (e) => {
      if (e.target.closest('#midiSelectFileBtn') || e.target.closest('button')) return;
      mInput.value = '';
      mInput.click();
    });
    mInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleMidiAudioSelected(e.target.files);
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Sub-Navigation (Convert | Compress | Audio to MIDI | Quick Tools)
// ---------------------------------------------------------------------------
function setConvertSubNav(navId) {
  convertSubNavActive = navId;
  const navIds = ['convert', 'compress', 'ocr', 'spritesheet', 'videofps', 'pixelart', 'midi', 'tools'];
  navIds.forEach(id => {
    const btn = document.getElementById(`convertNavBtn-${id}`);
    const view = document.getElementById(`convertSubView-${id}`);
    if (btn) {
      if (id === navId) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    }
    if (view) {
      if (id === navId) {
        view.classList.remove('hidden');
      } else {
        view.classList.add('hidden');
      }
    }
  });

  if (navId === 'midi') {
    setTimeout(() => {
      initMidiCanvas();
      if (midiCurrentData && midiCurrentData.notes) {
        drawPianoRoll(midiCurrentData.notes, midiPlaybackOffset);
      }
    }, 50);
  }
  setTimeout(() => initAllSliders(), 20);
}

// ---------------------------------------------------------------------------
// Format Selector Modal (Screenshot 1 Replica)
// ---------------------------------------------------------------------------
function initConvertModal() {
  selectModalCategory('audio');
}

// ---------------------------------------------------------------------------
// Format Compatibility & Educational Incompatibility Detection
// ---------------------------------------------------------------------------
function getFileDomain(ext) {
  const e = (ext || '').toLowerCase().trim();
  if (e.endsWith('.tar.gz') || e === 'tar.gz' || e.endsWith('.tar.bz2') || e === 'tar.bz2') return 'archive';
  const clean = e.replace(/^\./, '');
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tiff', 'tif', 'ico', 'svg', 'avif', 'heic', 'heif', 'jxl'].includes(clean)) return 'image';
  if (['mp3', 'wav', 'ogg', 'flac', 'aiff', 'm4a', 'aac', 'wma', 'opus'].includes(clean)) return 'audio';
  if (['mid', 'midi'].includes(clean)) return 'midi';
  if (['mp4', 'webm', 'mkv', 'avi', 'mov', 'flv', 'wmv', 'm4v', '3gp', 'apng'].includes(clean)) return 'video';
  if (['pdf', 'docx', 'txt', 'md', 'html'].includes(clean)) return 'document';
  if (['csv', 'xlsx', 'json', 'xml'].includes(clean)) return 'data';
  if (['zip', 'tar', 'gz', 'bz2', 'tar.gz', 'tar.bz2', 'tgz', 'tbz2'].includes(clean)) return 'archive';
  return 'file';
}

function checkFormatCompatibility(inExt, targetFmt) {
  if (!targetFmt || targetFmt.toLowerCase() === 'select') {
    return { compatible: true, pending: true, possible: [] };
  }
  const src = getFileDomain(inExt);
  const tgt = getFileDomain(targetFmt);
  const inUpper = (inExt || '').toUpperCase();
  const tgtUpper = (targetFmt || '').toUpperCase();
  const tgtLower = (targetFmt || '').toLowerCase().trim();
  const inLower = (inExt || '').toLowerCase().trim();

  // Universal archive formats can package any file
  if (['zip', 'tar.gz', 'tar.bz2', 'tar', 'tgz', 'tbz2'].includes(tgtLower)) {
    return { compatible: true, possible: ['ZIP', 'TAR.GZ', 'TAR.BZ2', 'TAR'] };
  }

  // Same format is always compatible
  if (inLower && tgtLower && inLower === tgtLower) {
    return { compatible: true, possible: [tgtUpper] };
  }

  if (src === 'archive') {
    if (['zip', 'tar.gz', 'tar.bz2', 'tar', 'tgz', 'tbz2'].includes(tgtLower)) {
      return { compatible: true, possible: ['ZIP', 'TAR.GZ', 'TAR.BZ2', 'TAR'] };
    }
    return {
      compatible: false,
      reason: `Archive files (${inUpper}) contain compressed collections of files. They can be converted to other archive containers (ZIP, TAR.GZ, TAR.BZ2, TAR).`,
      possible: ['ZIP', 'TAR.GZ', 'TAR.BZ2', 'TAR']
    };
  }

  if (src === 'image') {
    // Animated GIF can be converted to video formats!
    if (inLower === 'gif' && ['mp4', 'webm', 'mkv', 'avi', 'mov'].includes(tgtLower)) {
      return { compatible: true, possible: ['MP4', 'WEBM', 'PNG', 'JPG', 'WEBP', 'PDF', 'ZIP'] };
    }
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tiff', 'ico', 'svg', 'pdf', 'avif', 'jxl'].includes(tgtLower)) {
      return { compatible: true, possible: ['PNG', 'JPG', 'WEBP', 'AVIF', 'JXL', 'GIF', 'BMP', 'TIFF', 'ICO', 'SVG', 'PDF', 'ZIP'] };
    }
    if (['audio', 'midi'].includes(tgt)) {
      return {
        compatible: false,
        reason: `Still pictures (${inUpper}) consist of visual color pixel matrices, with no acoustic frequency, pitch, or sound wave data. Images cannot produce audio or MIDI.`,
        possible: ['PNG', 'JPG', 'WEBP', 'GIF', 'BMP', 'TIFF', 'ICO', 'SVG', 'PDF', 'ZIP'],
        advice: 'To convert audio or generate MIDI with the Piano Roll, please select or drop a sound recording (.wav, .mp3, .ogg).'
      };
    }
    if (tgt === 'video') {
      return {
        compatible: false,
        reason: `A single still image (${inUpper}) contains no motion frames, frame rate, or temporal video stream.`,
        possible: ['GIF', 'PNG', 'JPG', 'WEBP', 'BMP', 'PDF', 'SVG', 'ZIP'],
        advice: 'If you want an animated image format, select GIF! To create full video, a sequence of frames or video footage is required.'
      };
    }
    if (tgt === 'data') {
      return {
        compatible: false,
        reason: `Images (${inUpper}) contain graphic pixels, not tabular spreadsheet rows and columns.`,
        possible: ['PNG', 'JPG', 'WEBP', 'GIF', 'BMP', 'PDF', 'ZIP']
      };
    }
    return {
      compatible: false,
      reason: `Images (${inUpper}) cannot be converted to ${tgtUpper}.`,
      possible: ['PNG', 'JPG', 'WEBP', 'GIF', 'BMP', 'TIFF', 'ICO', 'SVG', 'PDF', 'ZIP']
    };
  }

  if (src === 'audio') {
    if (['mp3', 'wav', 'ogg', 'flac', 'aiff', 'm4a', 'aac', 'wma', 'opus', 'midi', 'mid'].includes(tgtLower)) {
      return { compatible: true, possible: ['WAV', 'MP3', 'MIDI', 'OGG', 'FLAC', 'AIFF', 'ZIP'] };
    }
    if (tgt === 'image') {
      return {
        compatible: false,
        reason: `Audio recordings (${inUpper}) contain acoustic sound vibrations over time, not visual pixels or spatial graphics.`,
        possible: ['WAV', 'MP3', 'MIDI', 'OGG', 'FLAC', 'AIFF', 'ZIP'],
        advice: 'You can convert audio to any standard sound format or transcribe it into a MIDI musical score!'
      };
    }
    if (tgt === 'video') {
      return {
        compatible: false,
        reason: `Audio files (${inUpper}) do not contain visual video track sequences.`,
        possible: ['WAV', 'MP3', 'MIDI', 'OGG', 'FLAC', 'AIFF', 'ZIP']
      };
    }
    return {
      compatible: false,
      reason: `Audio (${inUpper}) cannot be converted to ${tgtUpper}.`,
      possible: ['WAV', 'MP3', 'MIDI', 'OGG', 'FLAC', 'AIFF', 'ZIP']
    };
  }

  if (src === 'midi') {
    if (['wav', 'mp3', 'flac', 'ogg', 'aiff', 'midi', 'mid'].includes(tgtLower)) {
      return { compatible: true, possible: ['WAV', 'MP3', 'FLAC', 'OGG', 'AIFF', 'ZIP'] };
    }
    return {
      compatible: false,
      reason: `MIDI files contain musical synthesizer note instructions. They can be synthesized into audible sound (WAV/MP3/FLAC) or archived.`,
      possible: ['WAV', 'MP3', 'FLAC', 'OGG', 'AIFF', 'ZIP']
    };
  }

  if (src === 'data') {
    if (['csv', 'xlsx', 'json', 'xml'].includes(tgtLower)) {
      return { compatible: true, possible: ['CSV', 'XLSX', 'JSON', 'XML', 'ZIP'] };
    }
    return {
      compatible: false,
      reason: `Data tables (${inUpper}) contain structured cell records and values.`,
      possible: ['CSV', 'XLSX', 'JSON', 'XML', 'ZIP']
    };
  }

  if (src === 'video') {
    if (['mp4', 'webm', 'mkv', 'avi', 'mov', 'flv', 'wmv', 'gif', 'mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'midi', 'mid'].includes(tgtLower)) {
      return { compatible: true, possible: ['MP4', 'WEBM', 'GIF', 'MKV', 'AVI', 'MOV', 'MP3', 'WAV', 'MIDI', 'ZIP'] };
    }
    if (['data', 'document'].includes(tgt)) {
      return {
        compatible: false,
        reason: `Video files (${inUpper}) contain visual motion frames and an audio soundtrack, not tabular spreadsheet records or text documents.`,
        possible: ['MP4', 'WEBM', 'GIF', 'MKV', 'AVI', 'MOV', 'MP3', 'WAV', 'MIDI', 'ZIP'],
        advice: 'You can convert video to other video containers, export an animated GIF, extract the audio soundtrack as MP3/WAV, or transcribe notes to MIDI!'
      };
    }
    return {
      compatible: false,
      reason: `Video (${inUpper}) cannot be converted to ${tgtUpper}.`,
      possible: ['MP4', 'WEBM', 'GIF', 'MKV', 'AVI', 'MOV', 'MP3', 'WAV', 'MIDI', 'ZIP']
    };
  }

  if (src === 'document') {
    if (['pdf', 'docx', 'txt', 'md', 'html'].includes(tgtLower)) {
      return { compatible: true, possible: ['PDF', 'DOCX', 'TXT', 'MD', 'HTML', 'ZIP'] };
    }
    return {
      compatible: false,
      reason: `Documents (${inUpper}) contain text structure and layout formatting.`,
      possible: ['PDF', 'DOCX', 'TXT', 'MD', 'HTML', 'ZIP']
    };
  }

  return { compatible: true, possible: ['ZIP', 'TAR.GZ'] };
}

function openFormatModal(targetQueueId) {
  modalTargetQueueId = targetQueueId;
  const item = convertQueue.find(q => q.id === targetQueueId);
  if (item) {
    modalSelectedFormat = item.targetFmt;
    const dom = getFileDomain(item.inExt);
    if (dom === 'image') modalSelectedCategory = 'image';
    else if (dom === 'audio' || dom === 'midi') modalSelectedCategory = 'audio';
    else if (dom === 'video') modalSelectedCategory = 'video';
    else if (dom === 'document') modalSelectedCategory = 'document';
    else if (dom === 'data') modalSelectedCategory = 'data';
    else if (dom === 'archive') modalSelectedCategory = 'archive';
    else modalSelectedCategory = 'video';
  }
  document.getElementById('convertModalCurrentFormat').textContent = (modalSelectedFormat && modalSelectedFormat.toLowerCase() !== 'select') ? modalSelectedFormat.toUpperCase() : 'Select';
  selectModalCategory(modalSelectedCategory);
  const searchInput = document.getElementById('convertFormatSearch');
  if (searchInput) {
    searchInput.value = '';
  }
  const modal = document.getElementById('convertFormatModal');
  if (modal) modal.classList.remove('hidden');
}

function openFormatModalForBatch() {
  modalTargetQueueId = 'batch';
  document.getElementById('convertModalCurrentFormat').textContent = 'Select';
  const searchInput = document.getElementById('convertFormatSearch');
  if (searchInput) searchInput.value = '';
  selectModalCategory(modalSelectedCategory || 'image');
  const modal = document.getElementById('convertFormatModal');
  if (modal) modal.classList.remove('hidden');
}

function closeConvertFormatModal() {
  const modal = document.getElementById('convertFormatModal');
  if (modal) modal.classList.add('hidden');
}

function selectModalCategory(catId) {
  modalSelectedCategory = catId;
  document.querySelectorAll('.format-modal-cat-btn').forEach(b => b.classList.remove('active'));
  const activeBtn = document.getElementById(`modalCatBtn-${catId}`);
  if (activeBtn) activeBtn.classList.add('active');
  renderModalFormatGrid(catId, '');
}

function filterConvertModalFormats(query) {
  const q = (query || '').trim().toLowerCase();
  renderModalFormatGrid(modalSelectedCategory, q);
}

function renderModalFormatGrid(catId, filterQuery) {
  const grid = document.getElementById('convertFormatGrid');
  if (!grid) return;

  // Check if current single file is incompatible with this whole category
  if (modalTargetQueueId && modalTargetQueueId !== 'batch') {
    const item = convertQueue.find(q => q.id === modalTargetQueueId);
    if (item) {
      const srcDom = getFileDomain(item.inExt);
      let isCategoryIncompatible = false;
      let incompatReason = '';
      let possibleList = [];

      if (srcDom === 'image' && (catId === 'audio' || catId === 'video' || catId === 'data')) {
        isCategoryIncompatible = true;
        if (catId === 'audio') {
          incompatReason = `Still images (${item.inExt.toUpperCase()}) contain visual color pixel matrices, with no acoustic frequency, sound waves, or musical notes.`;
        } else if (catId === 'video') {
          incompatReason = `A single static image has no temporal motion frames or video stream. (If you want animation, choose GIF from Picture!)`;
        } else {
          incompatReason = `Images contain graphic pixels rather than structured spreadsheet tables.`;
        }
        possibleList = ['PNG', 'JPG', 'WEBP', 'GIF', 'BMP', 'TIFF', 'PDF', 'SVG', 'ZIP'];
      } else if ((srcDom === 'audio' || srcDom === 'midi') && (catId === 'image' || catId === 'video' || catId === 'document' || catId === 'data')) {
        isCategoryIncompatible = true;
        incompatReason = `Audio recordings (${item.inExt.toUpperCase()}) contain acoustic vibrations over time, not visual graphics, video frames, or text documents.`;
        possibleList = srcDom === 'midi' ? ['WAV', 'MP3', 'FLAC', 'OGG', 'ZIP'] : ['MIDI', 'WAV', 'MP3', 'OGG', 'FLAC', 'AIFF', 'ZIP'];
      } else if (srcDom === 'data' && (catId === 'audio' || catId === 'video' || catId === 'image')) {
        isCategoryIncompatible = true;
        incompatReason = `Spreadsheet tables (${item.inExt.toUpperCase()}) contain structured records and numbers, not sound waves or graphics.`;
        possibleList = ['CSV', 'XLSX', 'JSON', 'XML', 'ZIP'];
      } else if (srcDom === 'video' && (catId === 'data' || catId === 'document')) {
        isCategoryIncompatible = true;
        incompatReason = `Video files (${item.inExt.toUpperCase()}) contain moving visual frames and soundtrack audio, not spreadsheet cells or text documents.`;
        possibleList = ['MP4', 'WEBM', 'GIF', 'MKV', 'AVI', 'MOV', 'MP3', 'WAV', 'MIDI', 'ZIP'];
      } else if (srcDom === 'document' && (catId === 'audio' || catId === 'video' || catId === 'image')) {
        isCategoryIncompatible = true;
        incompatReason = `Documents (${item.inExt.toUpperCase()}) contain formatted text and page layout.`;
        possibleList = item.inExt === 'pdf' ? ['TXT', 'MD', 'ZIP'] : ['PDF', 'DOCX', 'HTML', 'TXT', 'ZIP'];
      }

      if (isCategoryIncompatible && !filterQuery) {
        grid.innerHTML = `
          <div class="col-span-3 sm:col-span-4 p-6 text-center space-y-4 bg-slate-950/70 rounded-2xl border border-amber-500/30 shadow-inner">
            <div class="w-12 h-12 mx-auto rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 text-2xl shadow-inner">
              <i class="fa-solid fa-triangle-exclamation"></i>
            </div>
            <div class="space-y-1">
              <h4 class="text-sm font-bold text-white">Cannot convert ${srcDom.toUpperCase()} to ${catId.toUpperCase()}</h4>
              <p class="text-xs text-slate-300 max-w-md mx-auto leading-relaxed">
                ${incompatReason}
              </p>
            </div>
            <div class="pt-3 border-t border-slate-800 space-y-2">
              <p class="text-[11px] text-emerald-400 font-bold uppercase tracking-wider">What is possible with this file:</p>
              <div class="flex flex-wrap items-center justify-center gap-2">
                ${possibleList.map(fmt => `
                  <button type="button" onclick="selectModalFormat('${fmt.toLowerCase()}')" 
                          class="px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 font-bold font-mono text-xs cursor-pointer transition-all hover:scale-105">
                    <i class="fa-solid fa-arrow-right mr-1 text-[10px]"></i>${fmt}
                  </button>
                `).join('')}
              </div>
            </div>
          </div>
        `;
        return;
      }
    }
  }

  let formats = CONVERT_FORMATS[catId] || [];
  if (filterQuery) {
    // If search active, search across ALL categories
    formats = [];
    for (const list of Object.values(CONVERT_FORMATS)) {
      for (const item of list) {
        if (item.ext.toLowerCase().includes(filterQuery) ||
            item.label.toLowerCase().includes(filterQuery) ||
            item.desc.toLowerCase().includes(filterQuery)) {
          formats.push(item);
        }
      }
    }
  }

  if (formats.length === 0) {
    grid.innerHTML = '<div class="col-span-4 text-center py-8 text-xs text-slate-500">No formats match your search.</div>';
    return;
  }

  // Check if current file has incompatibilities with specific formats
  const currentItem = (modalTargetQueueId && modalTargetQueueId !== 'batch') ? convertQueue.find(q => q.id === modalTargetQueueId) : null;

  grid.innerHTML = formats.map(f => {
    const isAct = f.ext === modalSelectedFormat ? 'active' : '';
    let disabledBadge = '';
    let isCompat = true;
    if (currentItem) {
      const check = checkFormatCompatibility(currentItem.inExt, f.ext);
      if (!check.compatible) {
        isCompat = false;
        disabledBadge = '<span class="block text-[8px] text-amber-400 font-sans truncate">Incompatible</span>';
      }
    }

    const opacityClass = isCompat ? '' : 'opacity-60 border-dashed border-amber-500/30';

    return `
      <button type="button" onclick="selectModalFormat('${f.ext}')" class="format-pill-btn ${isAct} ${opacityClass}" title="${f.desc}">
        <span class="block text-xs font-bold">${f.label}</span>
        <span class="block text-[9px] text-slate-400 font-sans truncate">${f.ext}</span>
        ${disabledBadge}
      </button>
    `;
  }).join('');
}

function selectModalFormat(ext) {
  if (modalTargetQueueId && modalTargetQueueId !== 'batch') {
    const item = convertQueue.find(q => q.id === modalTargetQueueId);
    if (item) {
      const check = checkFormatCompatibility(item.inExt, ext);
      if (!check.compatible) {
        openIncompatibleModal(item, ext, check.reason, check.possible);
        return;
      }
      modalSelectedFormat = ext;
      item.targetFmt = ext;
      item.status = 'ready';
      item.error = null;
      renderConvertQueue();
    }
  } else if (modalTargetQueueId === 'batch') {
    modalSelectedFormat = ext;
    document.getElementById('convertBatchFormatLabel').textContent = ext.toUpperCase();
    convertQueue.forEach(item => {
      const check = checkFormatCompatibility(item.inExt, ext);
      if (check.compatible) {
        item.targetFmt = ext;
        item.status = 'ready';
        item.error = null;
      }
    });
    renderConvertQueue();
  }
  closeConvertFormatModal();
}

function openIncompatibleModal(item, targetFmt, reason, possibleList) {
  const modal = document.getElementById('convertIncompatibleModal');
  if (!modal) return;

  document.getElementById('incompatModalTitle').textContent = 'Incompatible Conversion';
  document.getElementById('incompatModalFileName').textContent = item.name;
  document.getElementById('incompatModalRoute').textContent = `${(item.inExt || 'FILE').toUpperCase()} → ${targetFmt.toUpperCase()}`;
  document.getElementById('incompatModalReason').textContent = reason;

  const listEl = document.getElementById('incompatModalPossibleList');
  if (listEl) {
    listEl.innerHTML = (possibleList || []).map(fmt => `
      <button type="button" onclick="switchItemFormatAndRetry('${item.id}', '${fmt.toLowerCase()}')" 
              class="px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 font-bold font-mono text-xs cursor-pointer transition-all hover:scale-105">
        <i class="fa-solid fa-arrow-right mr-1 text-[10px]"></i>Switch to ${fmt.toUpperCase()}
      </button>
    `).join('');
  }

  modal.classList.remove('hidden');
}

function showQueueErrorModal(id) {
  const item = convertQueue.find(q => q.id === id);
  if (!item) return;

  const check = checkFormatCompatibility(item.inExt, item.targetFmt);
  const modal = document.getElementById('convertIncompatibleModal');
  if (!modal) return;

  document.getElementById('incompatModalTitle').textContent = 'Conversion Error & Solution';
  document.getElementById('incompatModalFileName').textContent = item.name;
  document.getElementById('incompatModalRoute').textContent = `${(item.inExt || 'FILE').toUpperCase()} → ${item.targetFmt.toUpperCase()}`;
  document.getElementById('incompatModalReason').textContent = item.error || check.reason || 'The conversion pipeline encountered an issue.';

  const listEl = document.getElementById('incompatModalPossibleList');
  if (listEl) {
    const list = check.possible && check.possible.length ? check.possible : ['PNG', 'JPG', 'WEBP', 'PDF', 'ZIP'];
    listEl.innerHTML = list.map(fmt => `
      <button type="button" onclick="switchItemFormatAndRetry('${item.id}', '${fmt.toLowerCase()}')" 
              class="px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 font-bold font-mono text-xs cursor-pointer transition-all hover:scale-105">
        <i class="fa-solid fa-arrow-right mr-1 text-[10px]"></i>Switch to ${fmt.toUpperCase()}
      </button>
    `).join('');
  }

  modal.classList.remove('hidden');
}

function showItemIncompatibleModal(id) {
  const item = convertQueue.find(q => q.id === id);
  if (!item) return;
  const check = checkFormatCompatibility(item.inExt, item.targetFmt);
  openIncompatibleModal(item, item.targetFmt, check.reason, check.possible);
}

function switchItemFormatAndRetry(id, newFmt) {
  const item = convertQueue.find(q => q.id === id);
  if (item) {
    item.targetFmt = newFmt.toLowerCase();
    item.status = 'ready';
    item.error = null;
    renderConvertQueue();
  }
  closeIncompatibleModal();
  closeConvertFormatModal();
}

function closeIncompatibleModal() {
  const modal = document.getElementById('convertIncompatibleModal');
  if (modal) modal.classList.add('hidden');
}

// ---------------------------------------------------------------------------
// Universal Converter Queue & Batch Pipeline
// ---------------------------------------------------------------------------
async function triggerConvertFileSelect(e) {
  if (e) {
    e.stopPropagation();
  }

  // 1. In native PyWebView desktop mode, use native multi-file dialog
  if (window.pywebview && window.pywebview.api && typeof window.pywebview.api.pick_files === 'function') {
    try {
      const res = await window.pywebview.api.pick_files();
      if (res && Array.isArray(res.files) && res.files.length > 0) {
        handleConvertNativeFilesSelected(res.files);
        return;
      }
    } catch (err) {
      console.warn('Native pick_files fallback to browser file input:', err);
    }
  }

  // 2. Standard Web fallback: click the hidden <input type="file">
  const input = document.getElementById('convertFileInput');
  if (input) {
    input.value = '';
    input.click();
  }
}

async function triggerCompressFileSelect(e) {
  if (e) {
    e.stopPropagation();
  }

  if (window.pywebview && window.pywebview.api && typeof window.pywebview.api.pick_files === 'function') {
    try {
      const res = await window.pywebview.api.pick_files();
      if (res && Array.isArray(res.files) && res.files.length > 0) {
        handleCompressNativeFilesSelected(res.files);
        return;
      }
    } catch (err) {
      console.warn('Native pick_files fallback to browser file input:', err);
    }
  }

  const input = document.getElementById('compressFileInput');
  if (input) {
    input.value = '';
    input.click();
  }
}

async function triggerMidiFileSelect(e) {
  if (e) {
    e.stopPropagation();
  }

  if (window.pywebview && window.pywebview.api && typeof window.pywebview.api.pick_files === 'function') {
    try {
      const res = await window.pywebview.api.pick_files();
      if (res && Array.isArray(res.files) && res.files.length > 0) {
        handleMidiNativeAudioSelected(res.files[0]);
        return;
      }
    } catch (err) {
      console.warn('Native pick_files fallback to browser file input:', err);
    }
  }

  const input = document.getElementById('midiFileInput');
  if (input) {
    input.value = '';
    input.click();
  }
}

function handleConvertDragOver(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('convertDropzone');
  if (dz) dz.classList.add('drag-active');
}

function handleConvertDragLeave(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('convertDropzone');
  if (dz) dz.classList.remove('drag-active');
}

function handleConvertDrop(e) {
  e.preventDefault();
  e.stopPropagation();
  const dz = document.getElementById('convertDropzone');
  if (dz) dz.classList.remove('drag-active');
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
    handleConvertFilesSelected(e.dataTransfer.files);
  }
}

function guessTargetFormat(inExt) {
  const ext = (inExt || '').toLowerCase();
  if (['wav', 'mp3', 'ogg', 'flac', 'aiff', 'm4a', 'aac', 'wma', 'opus'].includes(ext)) {
    return ext === 'wav' ? 'midi' : 'wav';
  }
  if (['png', 'jpg', 'jpeg', 'bmp', 'tiff', 'webp'].includes(ext)) {
    return ext === 'webp' ? 'png' : 'webp';
  }
  if (ext === 'svg') return 'png';
  if (['mp4', 'mkv', 'avi', 'mov', 'flv', 'wmv'].includes(ext)) {
    return 'webm';
  }
  if (ext === 'webm') return 'mp4';
  if (ext === 'gif') return 'mp4';
  if (['csv'].includes(ext)) return 'xlsx';
  if (['xlsx'].includes(ext)) return 'csv';
  if (['json'].includes(ext)) return 'csv';
  if (['xml'].includes(ext)) return 'json';
  if (['pdf'].includes(ext)) return 'docx';
  if (['docx'].includes(ext)) return 'pdf';
  if (['txt', 'md', 'html'].includes(ext)) return 'pdf';
  if (['mid', 'midi'].includes(ext)) return 'wav';
  if (['tar.gz', 'tar.bz2', 'tar', 'gz', 'bz2'].includes(ext)) return 'zip';
  return 'zip';
}

function handleConvertNativeFilesSelected(nativeFiles, overrideTargetFmt = null) {
  if (!nativeFiles || nativeFiles.length === 0) return [];
  const added = [];

  for (let i = 0; i < nativeFiles.length; i++) {
    const f = nativeFiles[i];
    // Deduplicate
    if (convertQueue.some(item => (item.nativePath && item.nativePath === f.path) || (item.name === f.name && item.size === f.size))) {
      continue;
    }
    const name = f.name;
    const lowerName = name.toLowerCase();
    let inExt = '';
    if (lowerName.endsWith('.tar.gz')) inExt = 'tar.gz';
    else if (lowerName.endsWith('.tar.bz2')) inExt = 'tar.bz2';
    else {
      const parts = name.split('.');
      inExt = parts.length > 1 ? parts.pop().toLowerCase() : '';
    }
    const targetFmt = overrideTargetFmt || null;

    const item = {
      id: 'cq_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7) + '_' + i,
      file: null,
      nativePath: f.path,
      name: name,
      size: f.size || 0,
      inExt: inExt,
      targetFmt: targetFmt,
      status: 'ready',
      result: null,
      error: null
    };
    convertQueue.push(item);
    added.push(item);
  }

  renderConvertQueue();
  return added;
}

function handleConvertFilesSelected(fileList, overrideTargetFmt = null) {
  if (!fileList || fileList.length === 0) return [];
  const added = [];

  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i];
    // Deduplicate
    if (convertQueue.some(item => item.name === file.name && item.size === file.size)) {
      continue;
    }
    const name = file.name;
    const lowerName = name.toLowerCase();
    let inExt = '';
    if (lowerName.endsWith('.tar.gz')) inExt = 'tar.gz';
    else if (lowerName.endsWith('.tar.bz2')) inExt = 'tar.bz2';
    else {
      const parts = name.split('.');
      inExt = parts.length > 1 ? parts.pop().toLowerCase() : '';
    }
    const targetFmt = overrideTargetFmt || null;

    const item = {
      id: 'cq_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7) + '_' + i,
      file: file,
      nativePath: null,
      name: name,
      size: file.size,
      inExt: inExt,
      targetFmt: targetFmt,
      status: 'ready',
      result: null,
      error: null
    };
    convertQueue.push(item);
    added.push(item);
  }

  renderConvertQueue();
  return added;
}

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function getFormatIconClass(ext) {
  const e = (ext || '').toLowerCase();
  if (['mp3', 'wav', 'ogg', 'flac', 'aiff', 'm4a', 'aac'].includes(e)) return 'fa-solid fa-file-audio text-amber-400';
  if (['mp4', 'webm', 'mkv', 'avi', 'mov', 'flv', 'wmv', 'm4v'].includes(e)) return 'fa-solid fa-file-video text-violet-400';
  if (['mid', 'midi'].includes(e)) return 'fa-solid fa-music text-[#818cf8]';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(e)) return 'fa-solid fa-file-image text-pink-400';
  if (['pdf'].includes(e)) return 'fa-solid fa-file-pdf text-red-400';
  if (['docx', 'txt', 'md', 'html'].includes(e)) return 'fa-solid fa-file-lines text-blue-400';
  if (['csv', 'xlsx', 'json', 'xml'].includes(e)) return 'fa-solid fa-file-excel text-emerald-400';
  if (['zip', 'tar', 'gz', 'bz2'].includes(e)) return 'fa-solid fa-file-zipper text-purple-400';
  return 'fa-solid fa-file text-slate-400';
}

let currentSettingsQueueId = null;

function openFileSettingsModal(id) {
  const item = convertQueue.find(q => q.id === id);
  if (!item) return;
  currentSettingsQueueId = id;
  const modal = document.getElementById('convertSettingsModal');
  const nameEl = document.getElementById('convertSettingsFileName');
  const targetEl = document.getElementById('convertSettingsTargetFmt');
  const audioFields = document.getElementById('convertSettingsAudioFields');
  const imageFields = document.getElementById('convertSettingsImageFields');

  if (nameEl) nameEl.textContent = `${item.name} (${formatBytes(item.size)})`;
  if (targetEl) targetEl.textContent = item.targetFmt.toUpperCase();

  const isAudio = ['mp3', 'wav', 'midi', 'ogg', 'flac', 'aiff', 'm4a'].includes(item.inExt) || ['mid', 'midi'].includes(item.targetFmt);
  const isImage = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tiff'].includes(item.inExt);

  if (audioFields) audioFields.classList.toggle('hidden', !isAudio);
  if (imageFields) imageFields.classList.toggle('hidden', !isImage);

  if (item.options) {
    if (item.options.bpm && document.getElementById('convertSettingsBpm')) {
      document.getElementById('convertSettingsBpm').value = item.options.bpm;
      document.getElementById('convertSettingsBpmVal').textContent = item.options.bpm;
    }
    if (item.options.mode && document.getElementById('convertSettingsAudioMode')) {
      document.getElementById('convertSettingsAudioMode').value = item.options.mode;
    }
    if (item.options.quality && document.getElementById('convertSettingsQuality')) {
      document.getElementById('convertSettingsQuality').value = item.options.quality;
      document.getElementById('convertSettingsQualityVal').textContent = item.options.quality + '%';
    }
  }

  if (modal) modal.classList.remove('hidden');
}

function closeFileSettingsModal() {
  const modal = document.getElementById('convertSettingsModal');
  if (modal) modal.classList.add('hidden');
}

function saveFileSettingsModal() {
  if (!currentSettingsQueueId) return;
  const item = convertQueue.find(q => q.id === currentSettingsQueueId);
  if (item) {
    if (!item.options) item.options = {};
    const bpmEl = document.getElementById('convertSettingsBpm');
    const modeEl = document.getElementById('convertSettingsAudioMode');
    const qualEl = document.getElementById('convertSettingsQuality');
    const resizeEl = document.getElementById('convertSettingsResize');

    if (bpmEl) item.options.bpm = parseInt(bpmEl.value, 10);
    if (modeEl) item.options.mode = modeEl.value;
    if (qualEl) item.options.quality = parseInt(qualEl.value, 10);
    if (resizeEl) item.options.resize_pct = parseInt(resizeEl.value, 10);
  }
  closeFileSettingsModal();
}

function openFileInfoModal(id) {
  const item = convertQueue.find(q => q.id === id);
  if (!item) return;
  const modal = document.getElementById('convertInfoModal');
  const content = document.getElementById('convertInfoModalContent');
  if (content) {
    content.innerHTML = `
      <div><strong>File Name:</strong> ${item.name}</div>
      <div><strong>Original Size:</strong> ${formatBytes(item.size)} (${item.size.toLocaleString()} bytes)</div>
      <div><strong>Input Format:</strong> ${item.inExt.toUpperCase()}</div>
      <div><strong>Target Output:</strong> ${item.targetFmt ? item.targetFmt.toUpperCase() : 'Not selected yet'}</div>
      <div><strong>Pipeline:</strong> ${item.inExt} &rarr; ${item.targetFmt || 'Select'} (Local Native Processing)</div>
      <div><strong>Status:</strong> ${item.status.toUpperCase()}</div>
      ${item.result ? `<div><strong>Output Size:</strong> ${formatBytes(item.result.output_size)} (Saved: ${item.result.saved_pct}%)</div>` : ''}
    `;
  }
  if (modal) modal.classList.remove('hidden');
}

function closeFileInfoModal() {
  const modal = document.getElementById('convertInfoModal');
  if (modal) modal.classList.add('hidden');
}

function renderConvertQueue() {
  const dropzone = document.getElementById('convertDropzone');
  const container = document.getElementById('convertQueueContainer');
  const list = document.getElementById('convertQueueList');
  const countFooter = document.getElementById('convertQueueCountFooter');
  const downloadZipBtn = document.getElementById('convertDownloadZipBtn');
  const convertAllBtn = document.getElementById('convertAllBtn');
  const convertAllText = document.getElementById('convertAllBtnText');

  if (!container || !list) return;

  if (convertQueue.length === 0) {
    // Show big dropzone, hide queue card
    if (dropzone) dropzone.classList.remove('hidden');
    container.classList.add('hidden');
    list.innerHTML = '';
    return;
  }

  // Files added: HIDE the big initial dropzone and SHOW the FreeConvert table card!
  if (dropzone) dropzone.classList.add('hidden');
  container.classList.remove('hidden');

  if (countFooter) {
    countFooter.textContent = `Added ${convertQueue.length} ${convertQueue.length === 1 ? 'file' : 'files'}`;
  }

  const hasDone = convertQueue.some(item => item.status === 'done');
  if (downloadZipBtn) {
    if (hasDone) downloadZipBtn.classList.remove('hidden');
    else downloadZipBtn.classList.add('hidden');
  }

  // Render rows matching media_1792837430022_757515c0.png
  list.innerHTML = convertQueue.map(item => {
    let statusBadge = '';
    let doneActions = '';

    if (item.status === 'converting') {
      statusBadge = '<span class="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-500/30 animate-pulse"><i class="fa-solid fa-spinner fa-spin mr-1"></i>Converting...</span>';
    } else if (item.status === 'done' && item.result) {
      const saved = item.result.saved_pct > 0 ? `(-${item.result.saved_pct}%)` : '';
      statusBadge = `<span class="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-500/30 font-bold"><i class="fa-solid fa-check mr-1"></i>Done ${formatBytes(item.result.output_size)} ${saved}</span>`;
      
      let extraBtn = '';
      if (item.result.is_midi) {
        extraBtn = `
          <button type="button" onclick="loadMidiResultToStudio('${item.id}')" class="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#5046e6]/20 hover:bg-[#5046e6]/30 text-[#818cf8] border border-[#5046e6]/40 inline-flex items-center gap-1.5 cursor-pointer" title="View in Piano Roll Visualizer">
            <i class="fa-solid fa-music"></i>
            <span>Piano Roll</span>
          </button>
        `;
      }
      const isDl = !!item.downloaded;
      doneActions = `
        ${extraBtn}
        <button type="button" onclick="downloadQueueResult('${item.id}')" class="px-3 py-1.5 rounded-lg text-xs font-bold ${isDl ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-blue-600 hover:bg-blue-500'} text-white shadow inline-flex items-center gap-1.5 cursor-pointer" title="${isDl ? 'Downloaded (click to download again)' : 'Download converted file'}">
          <i class="fa-solid ${isDl ? 'fa-check' : 'fa-download'}"></i>
          <span>${isDl ? 'Downloaded' : 'Download'}</span>
        </button>
      `;
    } else if (item.status === 'error') {
      statusBadge = `
        <button type="button" onclick="showQueueErrorModal('${item.id}')" class="text-[10px] font-mono px-2 py-0.5 rounded bg-rose-950 hover:bg-rose-900 text-rose-300 border border-rose-500/50 inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm" title="Click to view explanation and fix">
          <i class="fa-solid fa-triangle-exclamation text-rose-400"></i>
          <span>Error</span>
        </button>
      `;
    } else {

  const compat = checkFormatCompatibility(item.inExt, item.targetFmt);
      if (!compat.compatible) {
        statusBadge = `
          <button type="button" onclick="showItemIncompatibleModal('${item.id}')" class="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-950 hover:bg-amber-900 text-amber-300 border border-amber-500/50 inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm animate-pulse" title="Incompatible conversion: click to see why and choose valid format">
            <i class="fa-solid fa-circle-exclamation text-amber-400"></i>
            <span>Incompatible</span>
          </button>
        `;
      }
    }

    return `
      <div class="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-800/25 transition-colors">
        <!-- Left: Filename & Size (media_1792837430022_757515c0.png) -->
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <span class="text-sm font-bold text-white tracking-tight truncate">${item.name}</span>
            ${statusBadge}
          </div>
          <p class="text-xs text-slate-400 font-mono mt-0.5">${formatBytes(item.size)}</p>
        </div>

        <!-- Right: Output Dropdown, Gear, Code, Close (media_1792837430022_757515c0.png) -->
        <div class="flex items-center gap-3 shrink-0 flex-wrap">
          <div class="flex items-center gap-2">
            <span class="text-xs text-slate-400 font-medium">Output:</span>
            <button type="button" onclick="openFormatModal('${item.id}')" 
                    class="px-3.5 py-1.5 rounded-lg border-2 border-indigo-500 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 hover:text-indigo-300 font-bold font-mono text-xs inline-flex items-center gap-2 transition-all shadow-sm cursor-pointer"
                    title="Click to change output format">
              <span>${(item.targetFmt && item.targetFmt.toLowerCase() !== 'select') ? item.targetFmt.toUpperCase() : 'Select'}</span>
              <i class="fa-solid fa-chevron-down text-[10px]"></i>
            </button>
          </div>

          ${doneActions}

          <!-- Gear icon button -->
          <button type="button" onclick="openFileSettingsModal('${item.id}')" class="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer" title="Conversion Settings">
            <i class="fa-solid fa-gear text-sm"></i>
          </button>

          <!-- Code icon button -->
          <button type="button" onclick="openFileInfoModal('${item.id}')" class="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer" title="File Details">
            <i class="fa-solid fa-code text-sm"></i>
          </button>

          <!-- Close / delete icon button (circle with X) -->
          <button type="button" onclick="removeQueueItem('${item.id}')" class="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer" title="Remove File">
            <i class="fa-regular fa-circle-xmark text-base"></i>
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function removeQueueItem(id) {
  convertQueue = convertQueue.filter(item => item.id !== id);
  renderConvertQueue();
}

function clearConvertQueue() {
  convertQueue = [];
  const batchLabel = document.getElementById('convertBatchFormatLabel');
  if (batchLabel) batchLabel.textContent = 'Select';
  renderConvertQueue();
}

async function convertQueueItem(id) {
  const item = convertQueue.find(q => q.id === id);
  if (!item) return;

  if (!item.targetFmt || item.targetFmt.toLowerCase() === 'select') {
    const alertFn = (typeof window.ctsAlert === 'function') ? window.ctsAlert : alert;
    await alertFn(`Please select an output format for "${item.name}" before converting.`);
    openFormatModal(item.id);
    return;
  }

  const compat = checkFormatCompatibility(item.inExt, item.targetFmt);
  if (!compat.compatible) {
    item.status = 'error';
    item.error = compat.reason;
    renderConvertQueue();
    return;
  }

  item.status = 'converting';
  renderConvertQueue();

  try {
    const formData = new FormData();
    if (item.nativePath) {
      formData.append('native_path', item.nativePath);
    } else if (item.file) {
      formData.append('file', item.file);
    } else {
      throw new Error('No file data available for conversion');
    }
    formData.append('target_format', item.targetFmt);
    formData.append('options', JSON.stringify(item.options || { bpm: 120, sensitivity: 0.5, mode: 'melody' }));

    const res = await fetch('/api/convert/file', {
      method: 'POST',
      body: formData
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Server responded with ${res.status}`);
    }

    const data = await res.json();
    item.status = 'done';
    item.result = data;
  } catch (err) {
    item.status = 'error';
    item.error = err.message;
  }

  renderConvertQueue();
}

async function convertAllQueuedFiles() {
  const readyItems = convertQueue.filter(item => item.status === 'ready' || item.status === 'error');
  if (readyItems.length === 0) return;

  const unselected = readyItems.filter(item => !item.targetFmt || item.targetFmt.toLowerCase() === 'select');
  if (unselected.length > 0) {
    const alertFn = (typeof window.ctsAlert === 'function') ? window.ctsAlert : alert;
    const msg = unselected.length === 1 
      ? `Please select an output format for "${unselected[0].name}" before converting.`
      : `Please select output formats for your files (or use "Convert all to:" above) before converting.`;
    await alertFn(msg);
    openFormatModal(unselected[0].id);
    return;
  }

  const btn = document.getElementById('convertAllBtn');
  const btnText = document.getElementById('convertAllBtnText');
  const originalText = btnText ? btnText.textContent : 'Convert';

  if (btn) btn.disabled = true;

  try {
    for (let i = 0; i < readyItems.length; i++) {
      if (btnText) btnText.textContent = `Converting (${i + 1}/${readyItems.length})...`;
      await convertQueueItem(readyItems[i].id);
    }
  } finally {
    if (btn) btn.disabled = false;
    if (btnText) btnText.textContent = originalText;
  }
}

async function downloadQueueResult(id) {
  const item = convertQueue.find(q => q.id === id);
  if (!item || !item.result || !item.result.base64_data) return;

  const filename = item.result.filename || 'converted_file';
  const mimeType = item.result.mime_type || 'application/octet-stream';

  if (typeof window.ctsSaveFile === 'function') {
    await window.ctsSaveFile({
      filename: filename,
      base64Data: item.result.base64_data,
      mimeType: mimeType,
      onSaved: () => {
        item.downloaded = true;
        renderConvertQueue();
      }
    });
    return;
  }

  const byteChars = atob(item.result.base64_data);
  const byteNums = new Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++) {
    byteNums[i] = byteChars.charCodeAt(i);
  }
  const byteArray = new Uint8Array(byteNums);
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
  renderConvertQueue();
  if (window.ctsDownloadManager) {
    window.ctsDownloadManager.trackDownload({
      filename: a.download,
      url: url,
      blob: blob,
      size: blob.size,
      mimeType: mimeType,
      nativePath: item.nativePath || ''
    });
  }
}

async function downloadAllConvertedZip() {
  const doneItems = convertQueue.filter(item => item.status === 'done' && item.result && item.result.base64_data);
  if (doneItems.length === 0) {
    alert('No completed conversions available to download.');
    return;
  }

  // Disambiguate duplicate filenames
  const usedNames = new Set();
  const filesPayload = doneItems.map(item => {
    let name = item.result.filename || item.name || 'converted_file';
    let base = name;
    let ext = '';
    const lastDot = name.lastIndexOf('.');
    if (lastDot > 0) {
      base = name.substring(0, lastDot);
      ext = name.substring(lastDot);
    }
    let uniqueName = name;
    let counter = 1;
    while (usedNames.has(uniqueName.toLowerCase())) {
      uniqueName = `${base} (${counter})${ext}`;
      counter++;
    }
    usedNames.add(uniqueName.toLowerCase());
    return {
      filename: uniqueName,
      base64_data: item.result.base64_data
    };
  });

  try {
    const res = await fetch('/api/convert/download-zip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        files: filesPayload,
        archive_name: 'convert_anything_batch.zip'
      })
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Server responded with ${res.status}`);
    }
    const data = await res.json();
    if (data.base64_data) {
      const filename = data.filename || 'converted_files.zip';
      if (typeof window.ctsSaveFile === 'function') {
        await window.ctsSaveFile({
          filename: filename,
          base64Data: data.base64_data,
          mimeType: 'application/zip',
          onSaved: () => {
            doneItems.forEach(item => { item.downloaded = true; });
            renderConvertQueue();
          }
        });
        return;
      }

      doneItems.forEach(item => { item.downloaded = true; });
      renderConvertQueue();

      const byteChars = atob(data.base64_data);
      const byteNums = new Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) {
        byteNums[i] = byteChars.charCodeAt(i);
      }
      const blob = new Blob([new Uint8Array(byteNums)], { type: 'application/zip' });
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
    }
  } catch (err) {
    alert('Failed to create batch ZIP: ' + err.message);
  }
}

// ---------------------------------------------------------------------------
// Demo Sample Generators (1-Click in-memory files)
// ---------------------------------------------------------------------------
function createWavSampleAudio(scaleFrequencies = [261.63, 293.66, 329.63, 349.23, 392.00, 440.00, 493.88, 523.25]) {
  const sampleRate = 22050;
  const noteDuration = 0.25; // seconds per note
  const totalSamples = Math.floor(sampleRate * noteDuration * scaleFrequencies.length);

  const buffer = new ArrayBuffer(44 + totalSamples * 2);
  const view = new DataView(buffer);

  // RIFF header
  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + totalSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // Subchunk1Size (16 for PCM)
  view.setUint16(20, 1, true);  // AudioFormat (1 for PCM)
  view.setUint16(22, 1, true);  // NumChannels (1 = Mono)
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // ByteRate
  view.setUint16(32, 2, true);  // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeString(36, 'data');
  view.setUint32(40, totalSamples * 2, true);

  // PCM Samples
  let offset = 44;
  scaleFrequencies.forEach(freq => {
    const noteSamples = Math.floor(sampleRate * noteDuration);
    for (let i = 0; i < noteSamples; i++) {
      const t = i / sampleRate;
      // Add small attack/decay
      const env = Math.min(1.0, i / (sampleRate * 0.02)) * Math.max(0.0, 1.0 - (i / noteSamples) * 0.8);
      const val = Math.sin(2 * Math.PI * freq * t) * env;
      const s = Math.max(-1, Math.min(1, val));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
      offset += 2;
    }
  });

  return new Blob([buffer], { type: 'audio/wav' });
}

function loadConvertSample(type) {
  if (type === 'audio_scale') {
    const blob = createWavSampleAudio();
    const file = new File([blob], 'demo_c_major_scale.wav', { type: 'audio/wav' });
    handleConvertFilesSelected([file]);
  } else if (type === 'photo_png') {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 400, 300);
    grad.addColorStop(0, '#10b981');
    grad.addColorStop(0.5, '#06b6d4');
    grad.addColorStop(1, '#8b5cf6');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 400, 300);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('EveryInk', 50, 140);
    ctx.font = '16px sans-serif';
    ctx.fillText('Convert Anything Image Sample', 50, 175);
    canvas.toBlob(blob => {
      const file = new File([blob], 'demo_gradient_art.png', { type: 'image/png' });
      handleConvertFilesSelected([file]);
    }, 'image/png');
  } else if (type === 'sales_csv') {
    const csvContent = "Product,Category,Price,UnitsSold,Revenue\nUltra Widget,Hardware,29.99,150,4498.50\nCyber Audio,Audio,79.00,85,6715.00\nMIDI Synthesizer,Music,120.00,45,5400.00\nCloud Optimizer,Software,49.95,310,15484.50\nTotal,Summary,,590,32098.00";
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const file = new File([blob], 'demo_quarterly_sales.csv', { type: 'text/csv' });
    handleConvertFilesSelected([file]);
  } else if (type === 'notes_md') {
    const mdContent = "# Project Roadmap & Milestones\n\n## 1. Overview\nConvert Anything is an offline, multi-format media and document transformation suite.\n\n## 2. Core Modules\n- Audio to MIDI pitch tracking\n- Universal image conversion\n- Document PDF generator\n- Data spreadsheet exporter\n\n## 3. Milestones\n- [x] Zero-latency local execution\n- [x] High-precision note recognition\n- [x] Interactive Piano Roll visualization";
    const blob = new Blob([mdContent], { type: 'text/markdown' });
    const file = new File([blob], 'demo_project_notes.md', { type: 'text/markdown' });
    handleConvertFilesSelected([file]);
  }
}

