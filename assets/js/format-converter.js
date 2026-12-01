import { createZipBlob } from './zip-builder.js';

function formatBytes(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Unsupported or unreadable image format')); };
    img.src = url;
  });
}

function convertImage(img, file, targetMime, quality, bgColor) {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 800;
    canvas.height = img.naturalHeight || 800;
    const ctx = canvas.getContext('2d');

    if (targetMime === 'image/jpeg') {
      ctx.fillStyle = bgColor || '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const ext = targetMime === 'image/webp' ? 'webp' : (targetMime === 'image/png' ? 'png' : 'jpg');
    const outName = file.name.replace(/\.[^.]+$/, '') + `.${ext}`;

    canvas.toBlob((blob) => {
      if (!blob) return reject(new Error('Conversion failed'));
      resolve({ blob, outName, width: canvas.width, height: canvas.height });
    }, targetMime, targetMime === 'image/png' ? undefined : quality);
  });
}

function initFormatConverter() {
  const dropzone = document.getElementById('convDropzone');
  const fileInput = document.getElementById('convFileInput');
  const formatSelect = document.getElementById('convTargetFormat');
  const qualitySlider = document.getElementById('convQualitySlider');
  const qualityValue = document.getElementById('convQualityVal');
  const bgRow = document.getElementById('convBgRow');
  const bgPicker = document.getElementById('convBgColor');
  const convertBtn = document.getElementById('convStartBtn');
  const zipBtn = document.getElementById('convZipBtn');
  const clearBtn = document.getElementById('convClearBtn');
  const resultsWrap = document.getElementById('convResultsWrap');
  const tableBody = document.getElementById('convTableBody');

  if (!dropzone || !fileInput) return;

  let selectedFiles = [];
  let convertedItems = [];

  function syncUiState() {
    const isJpeg = formatSelect.value === 'image/jpeg';
    const isPng = formatSelect.value === 'image/png';
    bgRow.hidden = !isJpeg;
    qualitySlider.disabled = isPng;
    qualityValue.textContent = isPng ? 'Lossless' : `${qualitySlider.value}%`;
  }

  formatSelect.addEventListener('change', syncUiState);
  qualitySlider.addEventListener('input', syncUiState);
  syncUiState();

  function loadFiles(files) {
    const valid = Array.from(files).filter((f) => f.type.startsWith('image/') || /\.(avif|heic|svg|bmp|gif|webp|png|jpe?g)$/i.test(f.name)).slice(0, 50);
    if (!valid.length) {
      alert('Please select valid image files (JPG, PNG, WebP, GIF, BMP, SVG, AVIF, or HEIC).');
      return;
    }
    selectedFiles = valid;
    convertedItems = [];
    resultsWrap.hidden = false;
    convertBtn.disabled = false;
    clearBtn.disabled = false;
    zipBtn.disabled = true;

    tableBody.innerHTML = selectedFiles.map((f, i) => `
      <tr id="conv-row-${i}">
        <td><strong>${f.name}</strong></td>
        <td>${formatBytes(f.size)}</td>
        <td class="conv-out-cell">—</td>
        <td class="conv-status-cell"><span class="table-tag blue">Ready</span></td>
        <td class="conv-action-cell">—</td>
      </tr>
    `).join('');
  }

  async function runConversion() {
    if (!selectedFiles.length) return;
    const targetMime = formatSelect.value;
    const quality = (parseInt(qualitySlider.value, 10) || 90) / 100;
    const bgColor = bgPicker.value || '#ffffff';

    convertBtn.disabled = true;
    zipBtn.disabled = true;
    convertedItems = [];

    for (let i = 0; i < selectedFiles.length; i++) {
      const file = selectedFiles[i];
      const row = document.getElementById(`conv-row-${i}`);
      if (row) row.querySelector('.conv-status-cell').innerHTML = '<span class="table-tag blue">Converting…</span>';

      try {
        const img = await loadImage(file);
        const { blob, outName, width, height } = await convertImage(img, file, targetMime, quality, bgColor);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        convertedItems.push({ name: outName, data: bytes });
        const url = URL.createObjectURL(blob);

        if (row) {
          row.querySelector('.conv-out-cell').innerHTML = `<strong>${formatBytes(blob.size)}</strong> <span style="color:var(--muted);font-size:0.78rem;">(${width}×${height})</span>`;
          row.querySelector('.conv-status-cell').innerHTML = '<span class="table-tag">Converted ✓</span>';
          row.querySelector('.conv-action-cell').innerHTML = `<a href="${url}" download="${outName}" class="dir-action-link">Download ↓</a>`;
        }
      } catch {
        if (row) row.querySelector('.conv-status-cell').innerHTML = '<span class="table-tag" style="color:#fb7185;border-color:rgba(244,63,94,0.4);">Unsupported</span>';
      }
    }

    convertBtn.disabled = false;
    zipBtn.disabled = convertedItems.length === 0;
  }

  zipBtn.addEventListener('click', () => {
    if (!convertedItems.length) return;
    const zipBlob = createZipBlob(convertedItems);
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bf-studio-converted-${Date.now()}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });

  clearBtn.addEventListener('click', () => {
    selectedFiles = [];
    convertedItems = [];
    fileInput.value = '';
    tableBody.innerHTML = '';
    resultsWrap.hidden = true;
    convertBtn.disabled = true;
    zipBtn.disabled = true;
    clearBtn.disabled = true;
  });

  convertBtn.addEventListener('click', runConversion);
  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('drag-over'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
    if (e.dataTransfer.files.length) loadFiles(e.dataTransfer.files);
  });
  fileInput.addEventListener('change', (e) => {
    if (e.target.files.length) loadFiles(e.target.files);
  });
}

document.addEventListener('DOMContentLoaded', initFormatConverter);
