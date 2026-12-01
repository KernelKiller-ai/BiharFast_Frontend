const TAG_NAMES = {
  0x010f: 'Camera Make',
  0x0110: 'Camera Model',
  0x0112: 'Orientation',
  0x0131: 'Software',
  0x0132: 'Date / Time',
  0x9003: 'Date Taken',
  0x9004: 'Date Digitized',
  0x829a: 'Exposure Time',
  0x829d: 'F-Number',
  0x8827: 'ISO Speed'
};

function readAscii(view, offset, length) {
  let out = '';
  const end = Math.min(offset + length, view.byteLength);
  for (let i = offset; i < end; i++) {
    const code = view.getUint8(i);
    if (code === 0) break;
    if (code >= 32 && code <= 126) out += String.fromCharCode(code);
  }
  return out.trim();
}

function readIfdTags(view, tiffStart, ifdOffset, littleEndian, tags, state) {
  const abs = tiffStart + ifdOffset;
  if (abs + 2 > view.byteLength) return;
  const count = view.getUint16(abs, littleEndian);
  for (let i = 0; i < count; i++) {
    const entry = abs + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    const tag = view.getUint16(entry, littleEndian);
    const type = view.getUint16(entry + 2, littleEndian);
    const numValues = view.getUint32(entry + 4, littleEndian);
    const valueOffset = view.getUint32(entry + 8, littleEndian);

    if (tag === 0x8769) {
      readIfdTags(view, tiffStart, valueOffset, littleEndian, tags, state);
    } else if (tag === 0x8825) {
      state.hasGps = true;
      readGpsIfd(view, tiffStart, valueOffset, littleEndian, tags);
    } else if (TAG_NAMES[tag]) {
      if (type === 2) {
        const strOffset = numValues > 4 ? tiffStart + valueOffset : entry + 8;
        const val = readAscii(view, strOffset, numValues);
        if (val) tags[TAG_NAMES[tag]] = val;
      } else if (type === 3) {
        tags[TAG_NAMES[tag]] = String(view.getUint16(entry + 8, littleEndian));
      }
    }
  }
}

function readRational(view, offset, littleEndian) {
  if (offset + 8 > view.byteLength) return 0;
  const num = view.getUint32(offset, littleEndian);
  const den = view.getUint32(offset + 4, littleEndian);
  return den ? num / den : 0;
}

function readGpsIfd(view, tiffStart, ifdOffset, littleEndian, tags) {
  const abs = tiffStart + ifdOffset;
  if (abs + 2 > view.byteLength) return;
  const count = view.getUint16(abs, littleEndian);
  let latRef = 'N';
  let lonRef = 'E';
  let latVals = null;
  let lonVals = null;

  for (let i = 0; i < count; i++) {
    const entry = abs + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    const tag = view.getUint16(entry, littleEndian);
    const numValues = view.getUint32(entry + 4, littleEndian);
    const valueOffset = view.getUint32(entry + 8, littleEndian);

    if (tag === 0x0001) latRef = readAscii(view, entry + 8, 2) || 'N';
    if (tag === 0x0003) lonRef = readAscii(view, entry + 8, 2) || 'E';
    if (tag === 0x0002 && numValues === 3) {
      const o = tiffStart + valueOffset;
      latVals = [
        readRational(view, o, littleEndian),
        readRational(view, o + 8, littleEndian),
        readRational(view, o + 16, littleEndian)
      ];
    }
    if (tag === 0x0004 && numValues === 3) {
      const o = tiffStart + valueOffset;
      lonVals = [
        readRational(view, o, littleEndian),
        readRational(view, o + 8, littleEndian),
        readRational(view, o + 16, littleEndian)
      ];
    }
  }

  if (latVals) {
    const dec = (latVals[0] + latVals[1] / 60 + latVals[2] / 3600).toFixed(5);
    tags['GPS Latitude'] = `${dec}° ${latRef}`;
  }
  if (lonVals) {
    const dec = (lonVals[0] + lonVals[1] / 60 + lonVals[2] / 3600).toFixed(5);
    tags['GPS Longitude'] = `${dec}° ${lonRef}`;
  }
}

export function parseImageMetadata(arrayBuffer, mimeType) {
  const view = new DataView(arrayBuffer);
  const tags = {};
  const state = { hasExif: false, hasGps: false, hasXmp: false, hasIptc: false };

  if (view.byteLength >= 4 && view.getUint16(0, false) === 0xffd8) {
    let offset = 2;
    while (offset + 4 <= view.byteLength) {
      const marker = view.getUint16(offset, false);
      if (marker === 0xffda || marker === 0xffd9) break;
      const segLen = view.getUint16(offset + 2, false);
      if (segLen < 2) break;

      if (marker === 0xffe1 && offset + 10 <= view.byteLength) {
        const header = readAscii(view, offset + 4, 6);
        if (header === 'Exif') {
          state.hasExif = true;
          const tiffStart = offset + 10;
          if (tiffStart + 8 <= view.byteLength) {
            const byteOrder = view.getUint16(tiffStart, false);
            const littleEndian = byteOrder === 0x4949;
            const firstIfd = view.getUint32(tiffStart + 4, littleEndian);
            readIfdTags(view, tiffStart, firstIfd, littleEndian, tags, state);
          }
        } else if (readAscii(view, offset + 4, 29).includes('ns.adobe.com/xap')) {
          state.hasXmp = true;
        }
      } else if (marker === 0xffed) {
        state.hasIptc = true;
      }
      offset += 2 + segLen;
    }
  } else if (mimeType === 'image/png' && view.byteLength > 8) {
    let offset = 8;
    while (offset + 12 <= view.byteLength) {
      const len = view.getUint32(offset, false);
      const type = readAscii(view, offset + 4, 4);
      if (type === 'eXIf') state.hasExif = true;
      if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') state.hasXmp = true;
      if (type === 'IEND') break;
      offset += 12 + len;
    }
  } else if (mimeType === 'image/webp' && view.byteLength > 12) {
    let offset = 12;
    while (offset + 8 <= view.byteLength) {
      const chunkId = readAscii(view, offset, 4);
      const chunkSize = view.getUint32(offset + 4, true);
      if (chunkId === 'EXIF') state.hasExif = true;
      if (chunkId === 'XMP ') state.hasXmp = true;
      offset += 8 + chunkSize + (chunkSize % 2);
    }
  }

  if (state.hasGps && !tags['GPS Latitude']) tags['GPS Data'] = 'Embedded GPS Block Detected';
  if (state.hasXmp) tags['XMP / Text Metadata'] = 'Present';
  if (state.hasIptc) tags['IPTC Profile'] = 'Present';

  return { tags, state };
}

function formatBytes(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
}

function initExifCleaner() {
  const dropzone = document.getElementById('exifDropzone');
  const fileInput = document.getElementById('exifFileInput');
  const resultsBox = document.getElementById('exifResultsBox');
  const previewImg = document.getElementById('exifPreviewImg');
  const origSizeEl = document.getElementById('exifOrigSize');
  const cleanSizeEl = document.getElementById('exifCleanSize');
  const beforeBadge = document.getElementById('exifBeforeBadge');
  const afterBadge = document.getElementById('exifAfterBadge');
  const tableBody = document.getElementById('exifTagsBody');
  const cleanBtn = document.getElementById('exifDownloadBtn');
  const resetBtn = document.getElementById('exifResetBtn');

  if (!dropzone || !fileInput) return;

  let cleanBlobUrl = null;
  let cleanFileName = 'cleaned_image.jpg';

  function resetAll() {
    if (cleanBlobUrl) URL.revokeObjectURL(cleanBlobUrl);
    cleanBlobUrl = null;
    fileInput.value = '';
    resultsBox.hidden = true;
    dropzone.hidden = false;
    tableBody.innerHTML = '';
    cleanBtn.disabled = true;
  }

  async function processFile(file) {
    if (!file || !/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      alert('Please select a JPG, PNG, or WebP image file.');
      return;
    }

    const buffer = await file.arrayBuffer();
    const { tags } = parseImageMetadata(buffer, file.type);
    const entries = Object.entries(tags);

    origSizeEl.textContent = formatBytes(file.size);
    beforeBadge.textContent = entries.length > 0
      ? `${entries.length} Metadata Tag${entries.length > 1 ? 's' : ''} Found`
      : 'No EXIF Tags Found (Will Still Re-encode Cleanly)';

    tableBody.innerHTML = entries.length > 0
      ? entries.map(([k, v]) => `<tr><td><strong>${k}</strong></td><td>${v}</td><td><span class="table-tag">Will Be Stripped</span></td></tr>`).join('')
      : '<tr><td colspan="3" style="color:var(--muted);">No embedded camera EXIF or GPS coordinates detected in this file. Re-encoding still ensures 100% clean pixel output.</td></tr>';

    const imgUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(imgUrl);

      const outMime = file.type === 'image/png' ? 'image/png' : (file.type === 'image/webp' ? 'image/webp' : 'image/jpeg');
      const ext = outMime === 'image/png' ? 'png' : (outMime === 'image/webp' ? 'webp' : 'jpg');
      cleanFileName = file.name.replace(/\.[^.]+$/, '') + `_clean.${ext}`;

      canvas.toBlob((blob) => {
        if (!blob) return;
        if (cleanBlobUrl) URL.revokeObjectURL(cleanBlobUrl);
        cleanBlobUrl = URL.createObjectURL(blob);
        previewImg.src = cleanBlobUrl;
        cleanSizeEl.textContent = formatBytes(blob.size);
        afterBadge.textContent = '0 Metadata Tags Remaining ✓';
        cleanBtn.disabled = false;
        dropzone.hidden = true;
        resultsBox.hidden = false;
      }, outMime, 0.94);
    };
    img.src = imgUrl;
  }

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('drag-over'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
    if (e.dataTransfer.files[0]) processFile(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', (e) => {
    if (e.target.files[0]) processFile(e.target.files[0]);
  });

  cleanBtn.addEventListener('click', () => {
    if (!cleanBlobUrl) return;
    const a = document.createElement('a');
    a.href = cleanBlobUrl;
    a.download = cleanFileName;
    a.click();
  });

  resetBtn.addEventListener('click', resetAll);
}

document.addEventListener('DOMContentLoaded', initExifCleaner);
