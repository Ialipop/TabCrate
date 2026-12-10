/**
 * TabCrate — Local-first visual tab & session manager
 * Zero dependencies, centralized state, automatic localStorage sync.
 */

(() => {
  'use strict';

  const STORAGE_KEY = 'tabcrate_data_v1';

  /* ========================================================================
     Centralized State
     ======================================================================== */

  const state = {
    crates: [],
    viewMode: 'grid', // 'grid' | 'list'
    searchQuery: '',
  };

  let activeTargetCrateId = null;
  let pendingImportCrates = null;
  let draggedCardRef = null; // { crateId, cardId }
  let toastTimer = null;

  /* ========================================================================
     DOM References
     ======================================================================== */

  const els = {
    board: document.getElementById('board'),
    statsText: document.getElementById('statsText'),
    searchInput: document.getElementById('searchInput'),
    searchShortcutHint: document.getElementById('searchShortcutHint'),
    clearSearchBtn: document.getElementById('clearSearchBtn'),
    viewGridBtn: document.getElementById('viewGridBtn'),
    viewListBtn: document.getElementById('viewListBtn'),
    newCollectionBtn: document.getElementById('newCollectionBtn'),
    exportJsonBtn: document.getElementById('exportJsonBtn'),
    importJsonBtn: document.getElementById('importJsonBtn'),
    importFileInput: document.getElementById('importFileInput'),
    toast: document.getElementById('toast'),

    // Modals
    addLinkModal: document.getElementById('addLinkModal'),
    addLinkForm: document.getElementById('addLinkForm'),
    linkUrlInput: document.getElementById('linkUrlInput'),
    linkTitleInput: document.getElementById('linkTitleInput'),
    linkUrlError: document.getElementById('linkUrlError'),

    bulkPasteModal: document.getElementById('bulkPasteModal'),
    bulkPasteForm: document.getElementById('bulkPasteForm'),
    bulkUrlsInput: document.getElementById('bulkUrlsInput'),
    bulkPasteError: document.getElementById('bulkPasteError'),

    newCollectionModal: document.getElementById('newCollectionModal'),
    newCollectionForm: document.getElementById('newCollectionForm'),
    collectionTitleInput: document.getElementById('collectionTitleInput'),
    collectionTitleError: document.getElementById('collectionTitleError'),

    importModeModal: document.getElementById('importModeModal'),
    importSummaryText: document.getElementById('importSummaryText'),
    importMergeBtn: document.getElementById('importMergeBtn'),
    importReplaceBtn: document.getElementById('importReplaceBtn'),
  };

  /* ========================================================================
     Utilities & Security (XSS Protection & URL Validation)
     ======================================================================== */

  /**
   * Generate a short unique identifier.
   */
  function generateId(prefix = 'id') {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  /**
   * Escape HTML special characters to prevent XSS when rendering user input.
   */
  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Normalize and validate a URL.
   * Auto-prepends https:// when protocol is missing and only allows http/https.
   */
  function normalizeUrl(rawInput) {
    const trimmed = String(rawInput || '').trim();
    if (!trimmed) return null;

    // Reject whitespace inside URLs
    if (/\s/.test(trimmed)) return null;

    const hasProtocol = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed);
    const candidate = hasProtocol ? trimmed : `https://${trimmed}`;

    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
      }
      // Require a plausible hostname (contains a dot or is localhost)
      if (!parsed.hostname || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost')) {
        return null;
      }
      return parsed.href;
    } catch {
      return null;
    }
  }

  /**
   * Derive a clean fallback title from a validated URL.
   */
  function deriveTitleFromUrl(urlHref) {
    try {
      const parsed = new URL(urlHref);
      const host = parsed.hostname.replace(/^www\./, '');
      const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
      return `${host}${path}`;
    } catch {
      return urlHref;
    }
  }

  /**
   * Format a URL for compact display on a card.
   */
  function formatDisplayUrl(urlHref) {
    try {
      const parsed = new URL(urlHref);
      const host = parsed.hostname.replace(/^www\./, '');
      const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
      return `${host}${path}${parsed.search}`;
    } catch {
      return urlHref;
    }
  }

  /**
   * Extract hostname for favicon lookup.
   */
  function getHostname(urlHref) {
    try {
      return new URL(urlHref).hostname;
    } catch {
      return '';
    }
  }

  /**
   * Show a brief toast notification.
   */
  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.remove('visible');
    }, 2200);
  }

  /* ========================================================================
     Storage & Seed Data
     ======================================================================== */

  function createSeedData() {
    return [
      {
        id: generateId('crate'),
        title: 'Getting Started',
        collapsed: false,
        cards: [
          {
            id: generateId('card'),
            title: 'MDN Web Docs',
            url: 'https://developer.mozilla.org/',
            createdAt: Date.now(),
          },
          {
            id: generateId('card'),
            title: 'GitHub',
            url: 'https://github.com/',
            createdAt: Date.now(),
          },
          {
            id: generateId('card'),
            title: 'Hacker News',
            url: 'https://news.ycombinator.com/',
            createdAt: Date.now(),
          },
        ],
      },
    ];
  }

  function saveState() {
    try {
      const payload = {
        version: 1,
        viewMode: state.viewMode,
        crates: state.crates,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      console.error('Failed to save TabCrate state:', err);
      showToast('Could not save to localStorage');
    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null) {
        state.crates = createSeedData();
        state.viewMode = 'grid';
        saveState();
        return;
      }

      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.crates)) {
        state.crates = sanitizeCrates(parsed.crates);
        state.viewMode = parsed.viewMode === 'list' ? 'list' : 'grid';
      } else {
        state.crates = createSeedData();
      }
    } catch (err) {
      console.error('Failed to load TabCrate state, resetting to seed:', err);
      state.crates = createSeedData();
      saveState();
    }
  }

  /**
   * Validate and sanitize an array of crate objects (used for load & import).
   */
  function sanitizeCrates(rawCrates) {
    if (!Array.isArray(rawCrates)) return [];
    const cleaned = [];

    for (const rawCrate of rawCrates) {
      if (!rawCrate || typeof rawCrate !== 'object') continue;
      const title = String(rawCrate.title || 'Untitled Crate').trim() || 'Untitled Crate';
      const cards = [];

      if (Array.isArray(rawCrate.cards)) {
        for (const rawCard of rawCrate.cards) {
          if (!rawCard || typeof rawCard !== 'object') continue;
          const validUrl = normalizeUrl(rawCard.url);
          if (!validUrl) continue;
          const cardTitle = String(rawCard.title || '').trim() || deriveTitleFromUrl(validUrl);
          cards.push({
            id: typeof rawCard.id === 'string' && rawCard.id ? rawCard.id : generateId('card'),
            title: cardTitle,
            url: validUrl,
            createdAt: Number(rawCard.createdAt) || Date.now(),
          });
        }
      }

      cleaned.push({
        id: typeof rawCrate.id === 'string' && rawCrate.id ? rawCrate.id : generateId('crate'),
        title,
        collapsed: Boolean(rawCrate.collapsed),
        cards,
      });
    }

    return cleaned;
  }

  /* ========================================================================
     Rendering
     ======================================================================== */

  const FALLBACK_GLOBE_SVG = `
    <svg class="card-favicon-fallback" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10"></circle>
      <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"></path>
      <path d="M2 12h20"></path>
    </svg>
  `;

  function updateStatsBadge() {
    const totalCrates = state.crates.length;
    const totalTabs = state.crates.reduce((sum, c) => sum + c.cards.length, 0);
    const tabLabel = totalTabs === 1 ? 'tab' : 'tabs';
    const crateLabel = totalCrates === 1 ? 'crate' : 'crates';
    els.statsText.textContent = `${totalTabs} ${tabLabel} • ${totalCrates} ${crateLabel}`;
  }

  function updateViewToggleUI() {
    const isGrid = state.viewMode === 'grid';
    els.viewGridBtn.classList.toggle('active', isGrid);
    els.viewGridBtn.setAttribute('aria-pressed', String(isGrid));
    els.viewListBtn.classList.toggle('active', !isGrid);
    els.viewListBtn.setAttribute('aria-pressed', String(!isGrid));
  }

  function render() {
    updateStatsBadge();
    updateViewToggleUI();

    const query = state.searchQuery.trim().toLowerCase();
    const isSearching = query.length > 0;

    els.clearSearchBtn.classList.toggle('hidden', !isSearching);
    els.searchShortcutHint.classList.toggle('hidden', isSearching);

    if (state.crates.length === 0) {
      els.board.innerHTML = `
        <div class="board-empty">
          <h2>Your TabCrate is empty</h2>
          <p>Create a collection to start organizing your tabs and sessions locally.</p>
          <button type="button" class="btn btn-primary" id="emptyNewCrateBtn">+ New Collection</button>
        </div>
      `;
      const emptyBtn = document.getElementById('emptyNewCrateBtn');
      if (emptyBtn) {
        emptyBtn.addEventListener('click', openNewCollectionModal);
      }
      return;
    }

    const fragment = document.createDocumentFragment();
    let visibleCratesCount = 0;

    for (const crate of state.crates) {
      const filteredCards = isSearching
        ? crate.cards.filter(
            (card) =>
              card.title.toLowerCase().includes(query) ||
              card.url.toLowerCase().includes(query)
          )
        : crate.cards;

      // Hide empty collections while searching
      if (isSearching && filteredCards.length === 0) {
        continue;
      }

      visibleCratesCount++;
      const crateEl = createCrateElement(crate, filteredCards, isSearching);
      fragment.appendChild(crateEl);
    }

    els.board.innerHTML = '';

    if (isSearching && visibleCratesCount === 0) {
      els.board.innerHTML = `
        <div class="board-empty">
          <h2>No matching tabs</h2>
          <p>No saved tabs matched "${escapeHTML(state.searchQuery.trim())}".</p>
          <button type="button" class="btn btn-secondary" id="emptyClearSearchBtn">Clear Search</button>
        </div>
      `;
      const clearBtn = document.getElementById('emptyClearSearchBtn');
      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          state.searchQuery = '';
          els.searchInput.value = '';
          render();
        });
      }
      return;
    }

    els.board.appendChild(fragment);
  }

  function createCrateElement(crate, visibleCards, isSearching) {
    const section = document.createElement('section');
    const isCollapsed = !isSearching && crate.collapsed;
    section.className = `crate${isCollapsed ? ' collapsed' : ''}`;
    section.dataset.crateId = crate.id;

    const count = visibleCards.length;
    const countLabel = `${count} ${count === 1 ? 'tab' : 'tabs'}`;

    section.innerHTML = `
      <div class="crate-header">
        <div class="crate-header-left">
          <button type="button" class="crate-toggle-btn" title="${isCollapsed ? 'Expand crate' : 'Collapse crate'}" aria-expanded="${String(!isCollapsed)}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          <h2 class="crate-title" title="Click to rename">${escapeHTML(crate.title)}</h2>
          <span class="crate-count-pill">${escapeHTML(countLabel)}</span>
        </div>
        <div class="crate-actions">
          <button type="button" class="btn btn-ghost" data-action="add-link">+ Add Link</button>
          <button type="button" class="btn btn-ghost" data-action="bulk-paste">Bulk Paste</button>
          <button type="button" class="btn btn-ghost" data-action="open-all">Open All</button>
          <button type="button" class="btn btn-danger-ghost" data-action="delete-crate">Delete Crate</button>
        </div>
      </div>
      <div class="crate-body"></div>
    `;

    // Wire crate header events
    const toggleBtn = section.querySelector('.crate-toggle-btn');
    toggleBtn.addEventListener('click', () => toggleCrateCollapse(crate.id));

    const titleEl = section.querySelector('.crate-title');
    titleEl.addEventListener('click', () => startInlineRename(crate.id, titleEl));

    section.querySelector('[data-action="add-link"]').addEventListener('click', () => {
      openAddLinkModal(crate.id);
    });
    section.querySelector('[data-action="bulk-paste"]').addEventListener('click', () => {
      openBulkPasteModal(crate.id);
    });
    section.querySelector('[data-action="open-all"]').addEventListener('click', () => {
      openAllInCrate(crate.id);
    });
    section.querySelector('[data-action="delete-crate"]').addEventListener('click', () => {
      deleteCrate(crate.id);
    });

    // Crate-level drag-and-drop (allows dropping into empty crates or at end of crate)
    section.addEventListener('dragover', (e) => {
      if (!draggedCardRef) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      section.classList.add('drag-target');
    });

    section.addEventListener('dragleave', (e) => {
      if (!section.contains(e.relatedTarget)) {
        section.classList.remove('drag-target');
      }
    });

    section.addEventListener('drop', (e) => {
      if (!draggedCardRef) return;
      e.preventDefault();
      section.classList.remove('drag-target');
      // If dropped directly on a card, the card's drop handler handles it
      if (e.target.closest('.tab-card')) return;
      moveCard(draggedCardRef.crateId, draggedCardRef.cardId, crate.id, null);
    });

    // Render cards inside crate body
    const bodyEl = section.querySelector('.crate-body');
    if (visibleCards.length === 0) {
      bodyEl.innerHTML = `<div class="crate-empty">No links in this crate yet. Click "+ Add Link" or drag cards here.</div>`;
    } else {
      const grid = document.createElement('div');
      grid.className = `cards-grid${state.viewMode === 'list' ? ' list-view' : ''}`;
      for (const card of visibleCards) {
        grid.appendChild(createCardElement(crate.id, card));
      }
      bodyEl.appendChild(grid);
    }

    return section;
  }

  function createCardElement(crateId, card) {
    const cardEl = document.createElement('article');
    cardEl.className = 'tab-card';
    cardEl.draggable = true;
    cardEl.dataset.cardId = card.id;
    cardEl.dataset.crateId = crateId;
    cardEl.setAttribute('tabindex', '0');
    cardEl.setAttribute('role', 'link');
    cardEl.setAttribute('aria-label', `${card.title} (${formatDisplayUrl(card.url)})`);

    const hostname = getHostname(card.url);
    const faviconUrl = hostname
      ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`
      : '';

    cardEl.innerHTML = `
      <div class="card-main">
        <div class="card-favicon-wrap">
          ${
            faviconUrl
              ? `<img class="card-favicon" src="${escapeHTML(faviconUrl)}" alt="" loading="lazy" />`
              : FALLBACK_GLOBE_SVG
          }
        </div>
        <div class="card-text">
          <div class="card-title" title="${escapeHTML(card.title)}">${escapeHTML(card.title)}</div>
          <div class="card-url" title="${escapeHTML(card.url)}">${escapeHTML(formatDisplayUrl(card.url))}</div>
        </div>
      </div>
      <div class="card-footer">
        <button type="button" class="copy-url-btn" title="Copy URL to clipboard">Copy URL</button>
      </div>
      <button type="button" class="delete-card-btn" title="Remove link" aria-label="Remove ${escapeHTML(card.title)}">&times;</button>
    `;

    // Clean fallback SVG if favicon fails to load (offline or invalid domain)
    const imgEl = cardEl.querySelector('.card-favicon');
    if (imgEl) {
      imgEl.addEventListener('error', () => {
        const wrap = imgEl.parentElement;
        if (wrap) {
          wrap.innerHTML = FALLBACK_GLOBE_SVG;
        }
      });
    }

    // Open URL in new tab when clicking card body
    cardEl.addEventListener('click', (e) => {
      if (e.target.closest('.copy-url-btn') || e.target.closest('.delete-card-btn')) {
        return;
      }
      openSafeTab(card.url);
    });

    cardEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target === cardEl) {
        openSafeTab(card.url);
      }
    });

    // Copy URL button
    const copyBtn = cardEl.querySelector('.copy-url-btn');
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      copyUrlToClipboard(card.url, copyBtn);
    });

    // Delete card button
    const deleteBtn = cardEl.querySelector('.delete-card-btn');
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteCard(crateId, card.id);
    });

    // HTML5 Drag & Drop
    cardEl.addEventListener('dragstart', (e) => {
      draggedCardRef = { crateId, cardId: card.id };
      cardEl.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', card.id);
    });

    cardEl.addEventListener('dragend', () => {
      draggedCardRef = null;
      cardEl.classList.remove('dragging');
      document.querySelectorAll('.drag-over, .drag-target').forEach((el) => {
        el.classList.remove('drag-over', 'drag-target');
      });
    });

    cardEl.addEventListener('dragover', (e) => {
      if (!draggedCardRef || draggedCardRef.cardId === card.id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      cardEl.classList.add('drag-over');
    });

    cardEl.addEventListener('dragleave', () => {
      cardEl.classList.remove('drag-over');
    });

    cardEl.addEventListener('drop', (e) => {
      if (!draggedCardRef || draggedCardRef.cardId === card.id) return;
      e.preventDefault();
      e.stopPropagation();
      cardEl.classList.remove('drag-over');
      moveCard(draggedCardRef.crateId, draggedCardRef.cardId, crateId, card.id);
    });

    return cardEl;
  }

  /* ========================================================================
     Actions & State Mutations
     ======================================================================== */

  function openSafeTab(url) {
    const valid = normalizeUrl(url);
    if (!valid) return;
    window.open(valid, '_blank', 'noopener,noreferrer');
  }

  async function copyUrlToClipboard(url, buttonEl) {
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
      document.body.removeChild(textarea);
    }

    if (copied) {
      buttonEl.textContent = 'Copied!';
      buttonEl.classList.add('copied');
      setTimeout(() => {
        buttonEl.textContent = 'Copy URL';
        buttonEl.classList.remove('copied');
      }, 1400);
    } else {
      showToast('Unable to copy URL');
    }
  }

  function toggleCrateCollapse(crateId) {
    const crate = state.crates.find((c) => c.id === crateId);
    if (!crate) return;
    crate.collapsed = !crate.collapsed;
    saveState();
    render();
  }

  function startInlineRename(crateId, titleEl) {
    const crate = state.crates.find((c) => c.id === crateId);
    if (!crate) return;

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'crate-title-input';
    input.value = crate.title;
    input.setAttribute('aria-label', 'Rename collection');

    let finished = false;
    const commit = (save) => {
      if (finished) return;
      finished = true;
      const nextTitle = input.value.trim();
      if (save && nextTitle) {
        crate.title = nextTitle;
        saveState();
      }
      render();
    };

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commit(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        commit(false);
      }
    });

    input.addEventListener('blur', () => commit(true));

    titleEl.replaceWith(input);
    input.focus();
    input.select();
  }

  function deleteCrate(crateId) {
    const crate = state.crates.find((c) => c.id === crateId);
    if (!crate) return;

    if (crate.cards.length > 0) {
      const ok = window.confirm(
        `Delete "${crate.title}" and its ${crate.cards.length} saved ${crate.cards.length === 1 ? 'tab' : 'tabs'}?`
      );
      if (!ok) return;
    }

    state.crates = state.crates.filter((c) => c.id !== crateId);
    saveState();
    render();
    showToast(`Deleted "${crate.title}"`);
  }

  function openAllInCrate(crateId) {
    const crate = state.crates.find((c) => c.id === crateId);
    if (!crate || crate.cards.length === 0) {
      showToast('This crate has no links to open');
      return;
    }

    if (crate.cards.length >= 10) {
      const ok = window.confirm(
        `Open all ${crate.cards.length} links in "${crate.title}" in new tabs?`
      );
      if (!ok) return;
    }

    for (const card of crate.cards) {
      openSafeTab(card.url);
    }
  }

  function deleteCard(crateId, cardId) {
    const crate = state.crates.find((c) => c.id === crateId);
    if (!crate) return;
    crate.cards = crate.cards.filter((c) => c.id !== cardId);
    saveState();
    render();
  }

  function moveCard(sourceCrateId, cardId, targetCrateId, targetCardId) {
    const sourceCrate = state.crates.find((c) => c.id === sourceCrateId);
    const targetCrate = state.crates.find((c) => c.id === targetCrateId);
    if (!sourceCrate || !targetCrate) return;

    const sourceIndex = sourceCrate.cards.findIndex((c) => c.id === cardId);
    if (sourceIndex === -1) return;

    const [movedCard] = sourceCrate.cards.splice(sourceIndex, 1);

    if (targetCardId) {
      const targetIndex = targetCrate.cards.findIndex((c) => c.id === targetCardId);
      if (targetIndex !== -1) {
        targetCrate.cards.splice(targetIndex, 0, movedCard);
      } else {
        targetCrate.cards.push(movedCard);
      }
    } else {
      targetCrate.cards.push(movedCard);
    }

    targetCrate.collapsed = false;
    saveState();
    render();
  }

  /* ========================================================================
     Modals
     ======================================================================== */

  function openModal(modalEl, focusEl) {
    modalEl.classList.remove('hidden');
    if (focusEl) {
      requestAnimationFrame(() => focusEl.focus());
    }
  }

  function closeModal(modalEl) {
    modalEl.classList.add('hidden');
  }

  function closeAllModals() {
    document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.add('hidden'));
    activeTargetCrateId = null;
    pendingImportCrates = null;
  }

  function openAddLinkModal(crateId) {
    activeTargetCrateId = crateId;
    els.addLinkForm.reset();
    els.linkUrlError.classList.add('hidden');
    els.linkUrlError.textContent = '';
    openModal(els.addLinkModal, els.linkUrlInput);
  }

  function openBulkPasteModal(crateId) {
    activeTargetCrateId = crateId;
    els.bulkPasteForm.reset();
    els.bulkPasteError.classList.add('hidden');
    els.bulkPasteError.textContent = '';
    openModal(els.bulkPasteModal, els.bulkUrlsInput);
  }

  function openNewCollectionModal() {
    els.newCollectionForm.reset();
    els.collectionTitleError.classList.add('hidden');
    els.collectionTitleError.textContent = '';
    openModal(els.newCollectionModal, els.collectionTitleInput);
  }

  /* ========================================================================
     Export & Import JSON
     ======================================================================== */

  function exportJsonBackup() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const timestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const filename = `tabcrate-backup-${timestamp}.json`;

    const payload = {
      app: 'TabCrate',
      version: 1,
      exportedAt: now.toISOString(),
      crates: state.crates,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Exported ${filename}`);
  }

  function handleImportFileSelected(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        const rawCrates = Array.isArray(parsed) ? parsed : parsed && parsed.crates;
        const sanitized = sanitizeCrates(rawCrates);

        if (sanitized.length === 0) {
          showToast('No valid collections found in JSON file');
          return;
        }

        pendingImportCrates = sanitized;
        const totalTabs = sanitized.reduce((sum, c) => sum + c.cards.length, 0);
        els.importSummaryText.textContent = `Found ${sanitized.length} ${sanitized.length === 1 ? 'collection' : 'collections'} and ${totalTabs} ${totalTabs === 1 ? 'tab' : 'tabs'}. Choose how you want to import:`;
        openModal(els.importModeModal, els.importMergeBtn);
      } catch {
        showToast('Invalid JSON backup file');
      }
    };
    reader.onerror = () => {
      showToast('Failed to read selected file');
    };
    reader.readAsText(file);
  }

  function applyImport(mode) {
    if (!pendingImportCrates) return;

    if (mode === 'replace') {
      state.crates = pendingImportCrates;
      showToast('Workspace replaced from backup');
    } else {
      // Merge: assign fresh IDs to avoid collisions with existing crates/cards
      const merged = pendingImportCrates.map((crate) => ({
        ...crate,
        id: generateId('crate'),
        cards: crate.cards.map((card) => ({
          ...card,
          id: generateId('card'),
        })),
      }));
      state.crates = [...state.crates, ...merged];
      showToast(`Merged ${merged.length} ${merged.length === 1 ? 'collection' : 'collections'}`);
    }

    pendingImportCrates = null;
    closeModal(els.importModeModal);
    saveState();
    render();
  }

  /* ========================================================================
     Event Listeners
     ======================================================================== */

  function bindEvents() {
    // Search
    els.searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      render();
    });

    els.clearSearchBtn.addEventListener('click', () => {
      state.searchQuery = '';
      els.searchInput.value = '';
      render();
      els.searchInput.focus();
    });

    // View toggle
    els.viewGridBtn.addEventListener('click', () => {
      state.viewMode = 'grid';
      saveState();
      render();
    });

    els.viewListBtn.addEventListener('click', () => {
      state.viewMode = 'list';
      saveState();
      render();
    });

    // Header buttons
    els.newCollectionBtn.addEventListener('click', openNewCollectionModal);
    els.exportJsonBtn.addEventListener('click', exportJsonBackup);
    els.importJsonBtn.addEventListener('click', () => els.importFileInput.click());
    els.importFileInput.addEventListener('change', handleImportFileSelected);

    // Import mode buttons
    els.importMergeBtn.addEventListener('click', () => applyImport('merge'));
    els.importReplaceBtn.addEventListener('click', () => applyImport('replace'));

    // Modal close buttons & backdrop clicks
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-close-modal');
        const modal = document.getElementById(id);
        if (modal) closeModal(modal);
      });
    });

    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) {
          closeModal(backdrop);
        }
      });
    });

    // Add Single Link form submit
    els.addLinkForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const validUrl = normalizeUrl(els.linkUrlInput.value);
      if (!validUrl) {
        els.linkUrlError.textContent = 'Please enter a valid http/https URL (e.g., example.com).';
        els.linkUrlError.classList.remove('hidden');
        els.linkUrlInput.focus();
        return;
      }

      const crate = state.crates.find((c) => c.id === activeTargetCrateId);
      if (!crate) {
        closeModal(els.addLinkModal);
        return;
      }

      const customTitle = els.linkTitleInput.value.trim();
      crate.cards.push({
        id: generateId('card'),
        title: customTitle || deriveTitleFromUrl(validUrl),
        url: validUrl,
        createdAt: Date.now(),
      });
      crate.collapsed = false;

      saveState();
      closeModal(els.addLinkModal);
      render();
      showToast('Link added');
    });

    // Bulk Paste form submit
    els.bulkPasteForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const lines = els.bulkUrlsInput.value.split(/\r?\n/);
      const crate = state.crates.find((c) => c.id === activeTargetCrateId);
      if (!crate) {
        closeModal(els.bulkPasteModal);
        return;
      }

      const existingUrls = new Set(crate.cards.map((c) => c.url));
      const newCards = [];

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const validUrl = normalizeUrl(trimmed);
        if (!validUrl || existingUrls.has(validUrl)) continue;
        existingUrls.add(validUrl);
        newCards.push({
          id: generateId('card'),
          title: deriveTitleFromUrl(validUrl),
          url: validUrl,
          createdAt: Date.now(),
        });
      }

      if (newCards.length === 0) {
        els.bulkPasteError.textContent = 'No new valid URLs found. Check your input or duplicates.';
        els.bulkPasteError.classList.remove('hidden');
        els.bulkUrlsInput.focus();
        return;
      }

      crate.cards.push(...newCards);
      crate.collapsed = false;
      saveState();
      closeModal(els.bulkPasteModal);
      render();
      showToast(`Added ${newCards.length} ${newCards.length === 1 ? 'link' : 'links'}`);
    });

    // New Collection form submit
    els.newCollectionForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = els.collectionTitleInput.value.trim();
      if (!title) {
        els.collectionTitleError.textContent = 'Please enter a collection name.';
        els.collectionTitleError.classList.remove('hidden');
        els.collectionTitleInput.focus();
        return;
      }

      state.crates.unshift({
        id: generateId('crate'),
        title,
        collapsed: false,
        cards: [],
      });

      saveState();
      closeModal(els.newCollectionModal);
      render();
      showToast(`Created "${title}"`);
    });

    // Global keyboard shortcuts ('/' to focus search, 'Escape' to close modals)
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const openModalEl = document.querySelector('.modal-backdrop:not(.hidden)');
        if (openModalEl) {
          e.preventDefault();
          closeAllModals();
        } else if (document.activeElement === els.searchInput) {
          els.searchInput.blur();
        }
        return;
      }

      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = document.activeElement ? document.activeElement.tagName : '';
        const isTyping =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          (document.activeElement && document.activeElement.isContentEditable);
        const hasOpenModal = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));

        if (!isTyping && !hasOpenModal) {
          e.preventDefault();
          els.searchInput.focus();
          els.searchInput.select();
        }
      }
    });
  }

  /* ========================================================================
     Initialization
     ======================================================================== */

  function init() {
    loadState();
    bindEvents();
    render();
  }

  init();
})();
