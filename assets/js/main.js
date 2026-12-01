const form = document.getElementById('idea-request-form');
const statusMessage = document.getElementById('form-status');
const submitButton = document.getElementById('submit-button');

if (form && statusMessage && submitButton) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    const originalLabel = submitButton.innerHTML;
    submitButton.disabled = true;
    submitButton.textContent = 'Sending…';
    statusMessage.className = 'form-status';
    statusMessage.textContent = '';

    try {
      const payload = Object.fromEntries(new FormData(form).entries());
      const response = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.message || 'Unable to submit suggestion right now. Please try again shortly.');
      }
      statusMessage.classList.add('is-success');
      statusMessage.textContent = 'Thank you! Your suggestion has been received.';
      form.reset();
    } catch (error) {
      statusMessage.classList.add('is-error');
      statusMessage.textContent = error.message || 'Network error. Please check your connection or email devanuragai@gmail.com.';
    } finally {
      submitButton.disabled = false;
      submitButton.innerHTML = originalLabel;
    }
  });
}

const menuToggle = document.querySelector('[data-menu-toggle]');
const primaryNav = document.querySelector('[data-primary-nav]');

if (menuToggle && primaryNav) {
  const setMenuOpen = (isOpen) => {
    menuToggle.setAttribute('aria-expanded', String(isOpen));
    menuToggle.setAttribute('aria-label', isOpen ? 'Close menu' : 'Open menu');
    primaryNav.classList.toggle('is-open', isOpen);
  };

  menuToggle.addEventListener('click', () => {
    setMenuOpen(menuToggle.getAttribute('aria-expanded') !== 'true');
  });

  primaryNav.addEventListener('click', (event) => {
    if (event.target.closest('a')) setMenuOpen(false);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setMenuOpen(false);
  });

  document.addEventListener('click', (event) => {
    if (!primaryNav.contains(event.target) && !menuToggle.contains(event.target)) setMenuOpen(false);
  });
}

document.querySelectorAll('[data-optional-image]').forEach((image) => {
  const imageFrame = image.closest('.brand-mark, .showcase-frame');
  const fallback = imageFrame?.querySelector('[data-image-fallback]');
  const showImage = () => {
    image.hidden = false;
    if (fallback) fallback.hidden = true;
  };
  const showFallback = () => {
    image.hidden = true;
    if (fallback) fallback.hidden = false;
  };

  image.addEventListener('load', showImage, { once: true });
  image.addEventListener('error', showFallback, { once: true });
  if (image.complete) image.naturalWidth ? showImage() : showFallback();
});
