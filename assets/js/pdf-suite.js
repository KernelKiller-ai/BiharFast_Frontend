function formatBytes(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
}

function downloadBytes(bytes, filename) {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function parsePageRanges(expr, maxPages) {
  const pages = new Set();
  const parts = expr.split(',').map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    if (part.includes('-')) {
      const [a, b] = part.split('-').map((n) => parseInt(n.trim(), 10));
      if (!isNaN(a) && !isNaN(b)) {
        const start = Math.max(1, Math.min(a, b));
        const end = Math.min(maxPages, Math.max(a, b));
        for (let p = start; p <= end; p++) pages.add(p - 1);
      }
    } else {
      const n = parseInt(part, 10);
      if (!isNaN(n) && n >= 1 && n <= maxPages) pages.add(n - 1);
    }
  }
  return Array.from(pages).sort((a, b) => a - b);
}

function initTabs() {
  const btns = document.querySelectorAll('.pdf-suite-tab');
  const panes = document.querySelectorAll('.pdf-suite-pane');
  btns.forEach((btn) => {
    btn.addEventListener('click', () => {
      btns.forEach((b) => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
      panes.forEach((p) => { p.hidden = true; });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      const target = document.getElementById(btn.dataset.target);
      if (target) target.hidden = false;
    });
  });
}

function initMergeMode() {
  const input = document.getElementById('mergePdfInput');
  const addBtn = document.getElementById('mergeAddBtn');
  const listEl = document.getElementById('mergeFileList');
  const runBtn = document.getElementById('mergeRunBtn');
  const statusEl = document.getElementById('mergeStatus');
  if (!input || !addBtn) return;

  const queue = [];

  function render() {
    runBtn.disabled = queue.length < 2;
    if (!queue.length) {
      listEl.innerHTML = '<p style="color:var(--muted);font-size:0.86rem;margin:0;">No PDFs queued yet. Add 2 or more PDF files to merge.</p>';
      return;
    }
    listEl.innerHTML = queue.map((item, idx) => `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;background:rgba(15,23,42,0.7);border:1px solid rgba(255,255,255,0.08);border-radius:10px;">
        <div>
          <strong style="color:var(--ink);font-size:0.9rem;">${idx + 1}. ${item.name}</strong>
          <span style="color:var(--muted);font-size:0.78rem;margin-left:8px;">${item.pages} pages · ${formatBytes(item.bytes.byteLength)}</span>
        </div>
        <div style="display:flex;gap:6px;">
          <button type="button" class="icon-btn" data-act="up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move Up">↑</button>
          <button type="button" class="icon-btn" data-act="down" data-idx="${idx}" ${idx === queue.length - 1 ? 'disabled' : ''} title="Move Down">↓</button>
          <button type="button" class="icon-btn" data-act="del" data-idx="${idx}" title="Remove">✕</button>
        </div>
      </div>
    `).join('');
  }

  listEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const idx = parseInt(btn.dataset.idx, 10);
    const act = btn.dataset.act;
    if (act === 'del') queue.splice(idx, 1);
    if (act === 'up' && idx > 0) [queue[idx - 1], queue[idx]] = [queue[idx], queue[idx - 1]];
    if (act === 'down' && idx < queue.length - 1) [queue[idx + 1], queue[idx]] = [queue[idx], queue[idx + 1]];
    render();
  });

  addBtn.addEventListener('click', () => input.click());
  input.addEventListener('change', async (e) => {
    for (const file of Array.from(e.target.files || [])) {
      if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) continue;
      const bytes = await file.arrayBuffer();
      const doc = await window.PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
      queue.push({ name: file.name, bytes, pages: doc.getPageCount() });
    }
    input.value = '';
    render();
  });

  runBtn.addEventListener('click', async () => {
    if (queue.length < 2) return;
    runBtn.disabled = true;
    statusEl.textContent = 'Merging PDFs locally…';
    try {
      const merged = await window.PDFLib.PDFDocument.create();
      for (const item of queue) {
        const src = await window.PDFLib.PDFDocument.load(item.bytes, { ignoreEncryption: true });
        const copied = await merged.copyPages(src, src.getPageIndices());
        copied.forEach((p) => merged.addPage(p));
      }
      const outBytes = await merged.save();
      downloadBytes(outBytes, `bf-studio-merged-${Date.now()}.pdf`);
      statusEl.textContent = `Merged ${queue.length} PDFs (${formatBytes(outBytes.byteLength)}) ✓`;
    } catch (err) {
      statusEl.textContent = `Error: ${err.message}`;
    } finally {
      runBtn.disabled = false;
    }
  });

  render();
}

function initSplitMode() {
  const input = document.getElementById('splitPdfInput');
  const chooseBtn = document.getElementById('splitChooseBtn');
  const infoEl = document.getElementById('splitFileInfo');
  const rangeInput = document.getElementById('splitRangeInput');
  const runBtn = document.getElementById('splitRunBtn');
  const statusEl = document.getElementById('splitStatus');
  if (!input || !chooseBtn) return;

  let currentBytes = null;
  let totalPages = 0;
  let baseName = 'document';

  chooseBtn.addEventListener('click', () => input.click());
  input.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    currentBytes = await file.arrayBuffer();
    const doc = await window.PDFLib.PDFDocument.load(currentBytes, { ignoreEncryption: true });
    totalPages = doc.getPageCount();
    baseName = file.name.replace(/\.pdf$/i, '');
    infoEl.textContent = `${file.name} — ${totalPages} page${totalPages > 1 ? 's' : ''} (${formatBytes(currentBytes.byteLength)})`;
    rangeInput.value = totalPages > 1 ? `1-${Math.min(2, totalPages)}` : '1';
    runBtn.disabled = false;
  });

  runBtn.addEventListener('click', async () => {
    if (!currentBytes) return;
    const indices = parsePageRanges(rangeInput.value, totalPages);
    if (!indices.length) {
      statusEl.textContent = `Enter valid page numbers between 1 and ${totalPages} (e.g., 1-3, 5).`;
      return;
    }
    runBtn.disabled = true;
    statusEl.textContent = 'Extracting pages…';
    try {
      const src = await window.PDFLib.PDFDocument.load(currentBytes, { ignoreEncryption: true });
      const outDoc = await window.PDFLib.PDFDocument.create();
      const copied = await outDoc.copyPages(src, indices);
      copied.forEach((p) => outDoc.addPage(p));
      const outBytes = await outDoc.save();
      downloadBytes(outBytes, `${baseName}_extracted.pdf`);
      statusEl.textContent = `Extracted ${indices.length} page(s) (${formatBytes(outBytes.byteLength)}) ✓`;
    } catch (err) {
      statusEl.textContent = `Error: ${err.message}`;
    } finally {
      runBtn.disabled = false;
    }
  });
}

function initCompressMode() {
  const input = document.getElementById('compPdfInput');
  const chooseBtn = document.getElementById('compChooseBtn');
  const infoEl = document.getElementById('compFileInfo');
  const targetInput = document.getElementById('compTargetKb');
  const pillGroup = document.getElementById('compPresetPills');
  const runBtn = document.getElementById('compRunBtn');
  const statusEl = document.getElementById('compStatus');
  if (!input || !chooseBtn) return;

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = '../assets/js/pdf.worker.min.js';
  }

  let currentBytes = null;
  let baseName = 'document';

  pillGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.preset-chip');
    if (!btn) return;
    const kb = parseInt(btn.dataset.kb, 10);
    targetInput.value = kb;
    pillGroup.querySelectorAll('.preset-chip').forEach((b) => b.classList.toggle('active', b === btn));
  });

  chooseBtn.addEventListener('click', () => input.click());
  input.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    currentBytes = await file.arrayBuffer();
    baseName = file.name.replace(/\.pdf$/i, '');
    infoEl.textContent = `${file.name} — Original Size: ${formatBytes(currentBytes.byteLength)}`;
    runBtn.disabled = false;
  });

  async function buildPdfAtScale(pdfJsDoc, scale, quality) {
    const outDoc = await window.PDFLib.PDFDocument.create();
    for (let p = 1; p <= pdfJsDoc.numPages; p++) {
      const page = await pdfJsDoc.getPage(p);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;

      const jpgBlob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
      const jpgBytes = await jpgBlob.arrayBuffer();
      const embedded = await outDoc.embedJpg(jpgBytes);
      const pdfPage = outDoc.addPage([viewport.width, viewport.height]);
      pdfPage.drawImage(embedded, { x: 0, y: 0, width: viewport.width, height: viewport.height });
    }
    return await outDoc.save();
  }

  runBtn.addEventListener('click', async () => {
    if (!currentBytes || !window.pdfjsLib) return;
    const targetKB = Math.max(30, parseInt(targetInput.value, 10) || 200);
    const maxBytes = targetKB * 1024;
    runBtn.disabled = true;
    statusEl.textContent = 'Compressing PDF pages locally…';

    try {
      const pdfJsDoc = await window.pdfjsLib.getDocument({ data: currentBytes.slice(0) }).promise;
      const attempts = [
        [1.5, 0.78],
        [1.25, 0.62],
        [1.0, 0.5],
        [0.85, 0.4],
        [0.7, 0.32]
      ];
      let finalBytes = null;
      for (const [scale, q] of attempts) {
        statusEl.textContent = `Calibrating ${pdfJsDoc.numPages} page(s) (scale ${scale}x, quality ${Math.round(q * 100)}%)…`;
        finalBytes = await buildPdfAtScale(pdfJsDoc, scale, q);
        if (finalBytes.byteLength <= maxBytes) break;
      }
      downloadBytes(finalBytes, `${baseName}_${targetKB}kb.pdf`);
      statusEl.textContent = `Done! ${formatBytes(currentBytes.byteLength)} → ${formatBytes(finalBytes.byteLength)} ✓`;
    } catch (err) {
      statusEl.textContent = `Error: ${err.message}`;
    } finally {
      runBtn.disabled = false;
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initTabs();
  initMergeMode();
  initSplitMode();
  initCompressMode();
});
