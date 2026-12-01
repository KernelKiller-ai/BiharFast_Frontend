import { createZipBlob } from './zip-builder.js';

const MAX_FILES = 50;

function formatKB(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
}

function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Failed to decode image')); };
    img.src = url;
  });
}

async function compressFileToTarget(file, targetKB, formatChoice) {
  const img = await loadImage(file);
  const outMime = formatChoice === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const ext = outMime === 'image/webp' ? 'webp' : 'jpg';
  const maxBytes = targetKB * 1024;

  let width = img.naturalWidth;
  let height = img.naturalHeight;
  let bestBlob = null;

  for (let scalePass = 0; scalePass < 5; scalePass++) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext('2d');
    if (outMime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    let low = 0.08;
    let high = 0.95;
    let passBest = null;

    for (let i = 0; i < 7; i++) {
      const mid = (low + high) / 2;
      const blob = await canvasToBlob(canvas, outMime, mid);
      if (!blob) break;
      if (blob.size <= maxBytes) {
        passBest = blob;
        low = mid;
      } else {
        high = mid;
      }
    }

    if (passBest) {
      bestBlob = passBest;
      break;
    }

    const fallbackBlob = await canvasToBlob(canvas, outMime, 0.08);
    bestBlob = fallbackBlob;
    width *= 0.72;
    height *= 0.72;
  }

  const outName = file.name.replace(/\.[^.]+$/, '') + `_${targetKB}kb.${ext}`;
  return { blob: bestBlob, outName };
}

function initBatchCompressor() {
  const dropzone = document.getElementById('batchDropzone');
  const fileInput = document.getElementById('batchFileInput');
  const targetInput = document.getElementById('batchTargetKb');
  const formatSelect = document.getElementById('batchFormatSelect');
  const pillGroup = document.getElementById('batchPresetPills');
  const startBtn = document.getElementById('batchStartBtn');
  const zipBtn = document.getElementById('batchZipBtn');
  const clearBtn = document.getElementById('batchClearBtn');
  const progressWrap = document.getElementById('batchProgressWrap');
  const progressBar = document.getElementById('batchProgressBar');
  const progressText = document.getElementById('batchProgressText');
  const tableBody = document.getElementById('batchTableBody');
  const resultsWrap = document.getElementById('batchResultsWrap');

  if (!dropzone || !fileInput) return;

  let queuedFiles = [];
  let processedResults = [];

  function setTargetKb(kb) {
    targetInput.value = kb;
    pillGroup.querySelectorAll('.preset-chip').forEach((btn) => {
      btn.classList.toggle('active', parseInt(btn.dataset.kb, 10) === kb);
    });
  }

  pillGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.preset-chip');
    if (!btn) return;
    setTargetKb(parseInt(btn.dataset.kb, 10));
  });

  targetInput.addEventListener('input', () => {
    const val = parseInt(targetInput.value, 10);
    pillGroup.querySelectorAll('.preset-chip').forEach((btn) => {
      btn.classList.toggle('active', parseInt(btn.dataset.kb, 10) === val);
    });
  });

  function renderQueue(files) {
    const valid = Array.from(files)
      .filter((f) => /^image\/(jpeg|png|webp)$/i.test(f.type))
      .slice(0, MAX_FILES);

    if (!valid.length) {
      alert('Please select JPG, PNG, or WebP images.');
      return;
    }

    queuedFiles = valid;
    processedResults = [];
    zipBtn.disabled = true;
    startBtn.disabled = false;
    clearBtn.disabled = false;
    resultsWrap.hidden = false;
    progressWrap.hidden = true;

    tableBody.innerHTML = queuedFiles.map((f, idx) => `
      <tr id="batch-row-${idx}">
        <td><strong>${f.name}</strong></td>
        <td>${formatKB(f.size)}</td>
        <td class="compressed-cell">—</td>
        <td class="saved-cell">—</td>
        <td class="status-cell"><span class="table-tag blue">Queued</span></td>
        <td class="action-cell">—</td>
      </tr>
    `).join('');
  }

  async function runBatch() {
    if (!queuedFiles.length) return;
    const targetKB = Math.max(5, Math.min(4096, parseInt(targetInput.value, 10) || 100));
    const format = formatSelect.value;

    startBtn.disabled = true;
    zipBtn.disabled = true;
    processedResults = [];
    progressWrap.hidden = false;
    progressBar.style.width = '0%';
    progressText.textContent = `Processed 0 of ${queuedFiles.length}`;

    for (let i = 0; i < queuedFiles.length; i++) {
      const file = queuedFiles[i];
      const row = document.getElementById(`batch-row-${i}`);
      if (row) row.querySelector('.status-cell').innerHTML = '<span class="table-tag blue">Compressing…</span>';

      try {
        const { blob, outName } = await compressFileToTarget(file, targetKB, format);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        processedResults.push({ name: outName, data: bytes, blob });

        const savedPct = Math.max(0, Math.round((1 - blob.size / file.size) * 100));
        const withinLimit = blob.size <= targetKB * 1024;
        const url = URL.createObjectURL(blob);

        if (row) {
          row.querySelector('.compressed-cell').innerHTML = `<strong>${formatKB(blob.size)}</strong>`;
          row.querySelector('.saved-cell').textContent = `${savedPct}% smaller`;
          row.querySelector('.status-cell').innerHTML = withinLimit
            ? '<span class="table-tag">Under Limit ✓</span>'
            : '<span class="table-tag blue">Min Size</span>';
          row.querySelector('.action-cell').innerHTML = `<a href="${url}" download="${outName}" class="dir-action-link">Download ↓</a>`;
        }
      } catch {
        if (row) row.querySelector('.status-cell').innerHTML = '<span class="table-tag" style="color:#fb7185;border-color:rgba(244,63,94,0.4);">Error</span>';
      }

      const pct = Math.round(((i + 1) / queuedFiles.length) * 100);
      progressBar.style.width = `${pct}%`;
      progressText.textContent = `Processed ${i + 1} of ${queuedFiles.length}`;
    }

    startBtn.disabled = false;
    zipBtn.disabled = processedResults.length === 0;
  }

  zipBtn.addEventListener('click', () => {
    if (!processedResults.length) return;
    const zipBlob = createZipBlob(processedResults.map((r) => ({ name: r.name, data: r.data })));
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bf-studio-compressed-${Date.now()}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });

  clearBtn.addEventListener('click', () => {
    queuedFiles = [];
    processedResults = [];
    fileInput.value = '';
    tableBody.innerHTML = '';
    resultsWrap.hidden = true;
    progressWrap.hidden = true;
    startBtn.disabled = true;
    zipBtn.disabled = true;
    clearBtn.disabled = true;
  });

  startBtn.addEventListener('click', runBatch);
  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('drag-over'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
    if (e.dataTransfer.files.length) renderQueue(e.dataTransfer.files);
  });
  fileInput.addEventListener('change', (e) => {
    if (e.target.files.length) renderQueue(e.target.files);
  });
}

document.addEventListener('DOMContentLoaded', initBatchCompressor);
