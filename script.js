/**
 * TabCrate Landing Page — Minimal Interactions
 */

(() => {
  'use strict';

  const chromeBtn = document.getElementById('chromeDownloadBtn');
  const chromeNote = document.getElementById('chromeInlineNote');

  if (chromeBtn && chromeNote) {
    chromeBtn.addEventListener('click', () => {
      chromeNote.classList.remove('hidden');
    });
  }
})();
