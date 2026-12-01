function formatBytes(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
}

function initSignatureCleaner() {
  const dropzone = document.getElementById('sigDropzone');
  const fileInput = document.getElementById('sigFileInput');
  const workspace = document.getElementById('sigWorkspace');
  const canvas = document.getElementById('sigCanvas');
  const thresholdSlider = document.getElementById('sigThreshold');
  const thresholdVal = document.getElementById('sigThresholdVal');
  const darkenToggle = document.getElementById('sigDarkenToggle');
  const tintSelect = document.getElementById('sigTintSelect');
  const maxKbInput = document.getElementById('sigMaxKb');
  const outMeta = document.getElementById('sigOutputMeta');
  const downloadBtn = document.getElementById('sigDownloadBtn');
  const resetBtn = document.getElementById('sigResetBtn');

  if (!dropzone || !fileInput || !canvas) return;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let sourceImg = null;
  let sourceFileName = 'signature';
  let outputBlob = null;

  function renderCleanSignature() {
    if (!sourceImg) return;
    const w = sourceImg.naturalWidth;
    const h = sourceImg.naturalHeight;
    canvas.width = w;
    canvas.height = h;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(sourceImg, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const threshold = parseInt(thresholdSlider.value, 10) || 190;
    const darken = darkenToggle.checked;
    const tint = tintSelect.value;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const chroma = maxC - minC;

      if (luma >= threshold && chroma < 48) {
        data[i + 3] = 0;
        continue;
      }

      if (luma > threshold - 25 && chroma < 48) {
        const alphaRatio = 1 - (luma - (threshold - 25)) / 25;
        data[i + 3] = Math.max(0, Math.min(255, Math.round(data[i + 3] * alphaRatio)));
      }

      if (tint === 'black') {
        data[i] = 0;
        data[i + 1] = 0;
        data[i + 2] = 0;
      } else if (tint === 'blue') {
        data[i] = 29;
        data[i + 1] = 78;
        data[i + 2] = 216;
      } else if (darken) {
        data[i] = Math.max(0, Math.round(r * 0.65));
        data[i + 1] = Math.max(0, Math.round(g * 0.65));
        data[i + 2] = Math.max(0, Math.round(b * 0.65));
      }
    }

    ctx.putImageData(imgData, 0, 0);
    exportPngWithOptionalKbLimit();
  }

  async function exportPngWithOptionalKbLimit() {
    const limitKB = parseInt(maxKbInput.value, 10) || 0;
    const toPng = (srcCanvas) => new Promise((res) => srcCanvas.toBlob(res, 'image/png'));

    let blob = await toPng(canvas);
    if (limitKB > 0 && blob && blob.size > limitKB * 1024) {
      let scale = 0.85;
      while (scale >= 0.2 && blob.size > limitKB * 1024) {
        const tmp = document.createElement('canvas');
        tmp.width = Math.max(40, Math.round(canvas.width * scale));
        tmp.height = Math.max(20, Math.round(canvas.height * scale));
        tmp.getContext('2d').drawImage(canvas, 0, 0, tmp.width, tmp.height);
        blob = await toPng(tmp);
        scale -= 0.12;
      }
    }

    outputBlob = blob;
    if (blob) {
      outMeta.textContent = `${canvas.width}×${canvas.height} px • ${formatBytes(blob.size)} PNG`;
      downloadBtn.disabled = false;
    }
  }

  function handleFile(file) {
    if (!file || !/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      alert('Please select a JPG, PNG, or WebP signature image.');
      return;
    }
    sourceFileName = file.name.replace(/\.[^.]+$/, '');
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      sourceImg = img;
      dropzone.hidden = true;
      workspace.hidden = false;
      renderCleanSignature();
    };
    img.src = url;
  }

  thresholdSlider.addEventListener('input', () => {
    thresholdVal.textContent = thresholdSlider.value;
    renderCleanSignature();
  });
  darkenToggle.addEventListener('change', renderCleanSignature);
  tintSelect.addEventListener('change', renderCleanSignature);
  maxKbInput.addEventListener('change', exportPngWithOptionalKbLimit);

  downloadBtn.addEventListener('click', () => {
    if (!outputBlob) return;
    const url = URL.createObjectURL(outputBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sourceFileName}_transparent.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  });

  resetBtn.addEventListener('click', () => {
    sourceImg = null;
    outputBlob = null;
    fileInput.value = '';
    workspace.hidden = true;
    dropzone.hidden = false;
    downloadBtn.disabled = true;
  });

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('drag-over'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', (e) => {
    if (e.target.files[0]) handleFile(e.target.files[0]);
  });
}

document.addEventListener('DOMContentLoaded', initSignatureCleaner);
