/**
 * TabCrate Extension — 3-Pane Workspace (Manifest V3)
 * - extension storage persistence (+ one-time localStorage migration)
 * - Live Open Tabs right drawer via the extension tabs API
 * - 4-column crate card grid, left nav rail filters, keyboard navigation
 */

(() => {
  'use strict';

  const STORAGE_KEY = 'tabcrate_data_v1';
  const MIGRATION_FLAG_KEY = 'tabcrate_migrated_from_localstorage_v1';
  // Firefox exposes the promise-based `browser` namespace; Chromium exposes
  // `chrome`. Prefer `browser` so the same promise-based code path works in all
  // browsers (Chrome/Edge MV3 APIs return promises when no callback is passed).
  const EXTENSION_API =
    typeof globalThis.browser !== 'undefined'
      ? globalThis.browser
      : typeof globalThis.chrome !== 'undefined'
        ? globalThis.chrome
        : null;
  const HAS_EXTENSION_STORAGE = Boolean(
    EXTENSION_API && EXTENSION_API.storage && EXTENSION_API.storage.local
  );
  const HAS_EXTENSION_TABS = Boolean(
    EXTENSION_API && EXTENSION_API.tabs && EXTENSION_API.tabs.query
  );

  const VALID_THEMES = ['linear', 'oled', 'nord', 'paper'];
  const TAG_COLORS = ['none', 'blue', 'green', 'amber', 'red', 'purple'];

  /* ========================================================================
     Centralized State
     ======================================================================== */

  const state = {
    crates: [],
    theme: 'linear', // 'linear' | 'oled' | 'nord' | 'paper'
    viewMode: 'grid', // 'grid' | 'list'
    closeOnSave: false,
    searchQuery: '',
    activeFilter: { type: 'all', value: null }, // { type: 'all' | 'pinned' | 'tag', value }
  };

  let openTabs = [];
  let activeTargetCrateId = null;
  let pendingImportCrates = null;
  let draggedCardRef = null;
  let draggedOpenTabRef = null;
  let selectedCardId = null;
  let toastTimer = null;

  /* ========================================================================
     DOM References
     ======================================================================== */

  const els = {
    cratesContainer: document.getElementById('cratesContainer'),
    workspaceHeading: document.getElementById('workspaceHeading'),
    statsText: document.getElementById('statsText'),
    searchInput: document.getElementById('searchInput'),
    searchShortcutHint: document.getElementById('searchShortcutHint'),
    clearSearchBtn: document.getElementById('clearSearchBtn'),

    railNewTagBtn: document.getElementById('railNewTagBtn'),
    openSettingsBtn: document.getElementById('openSettingsBtn'),
    toggleCollapseAllBtn: document.getElementById('toggleCollapseAllBtn'),
    collapseAllLabel: document.getElementById('collapseAllLabel'),
    toggleViewBtn: document.getElementById('toggleViewBtn'),
    viewLabel: document.getElementById('viewLabel'),
    saveSessionBtn: document.getElementById('saveSessionBtn'),
    newCollectionBtn: document.getElementById('newCollectionBtn'),

    openTabsCountPill: document.getElementById('openTabsCountPill'),
    saveAllOpenTabsBtn: document.getElementById('saveAllOpenTabsBtn'),
    removeDuplicatesBtn: document.getElementById('removeDuplicatesBtn'),
    closeOnSaveToggle: document.getElementById('closeOnSaveToggle'),
    openTabsList: document.getElementById('openTabsList'),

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

    settingsModal: document.getElementById('settingsModal'),
    themeSelect: document.getElementById('themeSelect'),
    exportJsonBtn: document.getElementById('exportJsonBtn'),
    importJsonBtn: document.getElementById('importJsonBtn'),
    importFileInput: document.getElementById('importFileInput'),

    importModeModal: document.getElementById('importModeModal'),
    importSummaryText: document.getElementById('importSummaryText'),
    importMergeBtn: document.getElementById('importMergeBtn'),
    importReplaceBtn: document.getElementById('importReplaceBtn'),
  };

  /* ========================================================================
     Utilities & Security
     ======================================================================== */

  function generateId(prefix = 'id') {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function normalizeUrl(rawInput) {
    const trimmed = String(rawInput || '').trim();
    if (!trimmed || /\s/.test(trimmed)) return null;

    const hasProtocol = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed);
    const candidate = hasProtocol ? trimmed : `https://${trimmed}`;

    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
      }
      if (!parsed.hostname || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost')) {
        return null;
      }
      return parsed.href;
    } catch {
      return null;
    }
  }

  function isSafeFaviconUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    try {
      const parsed = new URL(rawUrl);
      return (
        parsed.protocol === 'https:' ||
        parsed.protocol === 'http:' ||
        parsed.protocol === 'data:'
      );
    } catch {
      return false;
    }
  }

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

  function formatDisplayUrl(urlHref) {
    try {
      return new URL(urlHref).hostname.replace(/^www\./, '');
    } catch {
      return urlHref;
    }
  }

  function formatSessionTitle(date = new Date()) {
    const datePart = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
    }).format(date);
    const timePart = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
    return `Session — ${datePart}, ${timePart}`;
  }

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
        pinned: true,
        colorTag: 'blue',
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
          {
            id: generateId('card'),
            title: 'Chrome Extensions MV3',
            url: 'https://developer.chrome.com/docs/extensions/mv3/',
            createdAt: Date.now(),
          },
        ],
      },
    ];
  }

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
          const cardObj = {
            id: typeof rawCard.id === 'string' && rawCard.id ? rawCard.id : generateId('card'),
            title: cardTitle,
            url: validUrl,
            createdAt: Number(rawCard.createdAt) || Date.now(),
          };
          if (isSafeFaviconUrl(rawCard.favIconUrl)) {
            cardObj.favIconUrl = rawCard.favIconUrl;
          }
          cards.push(cardObj);
        }
      }

      const colorTag = TAG_COLORS.includes(rawCrate.colorTag) ? rawCrate.colorTag : 'none';
      cleaned.push({
        id: typeof rawCrate.id === 'string' && rawCrate.id ? rawCrate.id : generateId('crate'),
        title,
        collapsed: Boolean(rawCrate.collapsed),
        pinned: Boolean(rawCrate.pinned),
        colorTag,
        cards,
      });
    }

    return cleaned;
  }

  function buildStoragePayload() {
    return {
      version: 1,
      theme: state.theme,
      viewMode: state.viewMode,
      closeOnSave: state.closeOnSave,
      crates: state.crates,
    };
  }

  async function saveState() {
    const payload = buildStoragePayload();
    if (HAS_EXTENSION_STORAGE) {
      try {
        await EXTENSION_API.storage.local.set({ [STORAGE_KEY]: payload });
      } catch (err) {
        console.error('Failed to save to extension storage:', err);
        showToast('Could not save to extension storage');
      }
      return;
    }

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      console.error('Failed to save to localStorage:', err);
    }
  }

  function applyLoadedPayload(parsed) {
    state.crates = sanitizeCrates(parsed.crates);
    state.theme = VALID_THEMES.includes(parsed.theme) ? parsed.theme : 'linear';
    state.viewMode = parsed.viewMode === 'list' ? 'list' : 'grid';
    state.closeOnSave = Boolean(parsed.closeOnSave);
  }

  async function loadState() {
    if (HAS_EXTENSION_STORAGE) {
      try {
        const result = await EXTENSION_API.storage.local.get([STORAGE_KEY, MIGRATION_FLAG_KEY]);
        const stored = result[STORAGE_KEY];

        if (stored && Array.isArray(stored.crates)) {
          applyLoadedPayload(stored);
          return;
        }

        if (!result[MIGRATION_FLAG_KEY]) {
          let localRaw = null;
          try {
            localRaw = localStorage.getItem(STORAGE_KEY);
          } catch {
            localRaw = null;
          }

          if (localRaw) {
            const parsedLocal = JSON.parse(localRaw);
            if (parsedLocal && Array.isArray(parsedLocal.crates)) {
              applyLoadedPayload(parsedLocal);
              await EXTENSION_API.storage.local.set({
                [STORAGE_KEY]: buildStoragePayload(),
                [MIGRATION_FLAG_KEY]: true,
              });
              showToast('Migrated TabCrate data to extension storage');
              return;
            }
          }

          await EXTENSION_API.storage.local.set({ [MIGRATION_FLAG_KEY]: true });
        }

        state.crates = createSeedData();
        await saveState();
      } catch (err) {
        console.error('Failed to load extension storage:', err);
        state.crates = createSeedData();
      }
      return;
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.crates)) {
          applyLoadedPayload(parsed);
          return;
        }
      }
    } catch {
      // Ignore and seed
    }
    state.crates = createSeedData();
    await saveState();
  }

  /* ========================================================================
     Preferences & Navigation UI
     ======================================================================== */

  function applyPreferencesUI() {
    document.documentElement.dataset.theme = state.theme;
    document.documentElement.dataset.view = state.viewMode;
    els.themeSelect.value = state.theme;
    els.closeOnSaveToggle.checked = state.closeOnSave;

    const isGrid = state.viewMode === 'grid';
    els.viewLabel.textContent = isGrid ? '4-Col Grid' : 'List View';
    els.toggleViewBtn.classList.toggle('active', isGrid);

    const allCollapsed =
      state.crates.length > 0 && state.crates.every((crate) => crate.collapsed);
    els.collapseAllLabel.textContent = allCollapsed ? 'Expand all' : 'Collapse all';
  }

  function updateRailNavUI() {
    document.querySelectorAll('[data-filter-view]').forEach((btn) => {
      const isActive =
        state.activeFilter.type === btn.dataset.filterView;
      btn.classList.toggle('active', isActive);
    });

    document.querySelectorAll('[data-filter-tag]').forEach((btn) => {
      const isActive =
        state.activeFilter.type === 'tag' &&
        state.activeFilter.value === btn.dataset.filterTag;
      btn.classList.toggle('active', isActive);
    });

    if (state.activeFilter.type === 'pinned') {
      els.workspaceHeading.textContent = 'Pinned Crates';
    } else if (state.activeFilter.type === 'tag') {
      const label = state.activeFilter.value || '';
      els.workspaceHeading.textContent = `${label.charAt(0).toUpperCase() + label.slice(1)} Tag`;
    } else {
      els.workspaceHeading.textContent = 'All Crates';
    }
  }

  /* ========================================================================
     Rendering: Center Crate Canvas
     ======================================================================== */

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function createFallbackGlobe() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'favicon-fallback');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '10');

    const meridian = document.createElementNS(SVG_NS, 'path');
    meridian.setAttribute('d', 'M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20');

    const equator = document.createElementNS(SVG_NS, 'path');
    equator.setAttribute('d', 'M2 12h20');

    svg.append(circle, meridian, equator);
    return svg;
  }

  /**
   * Renders a favicon using the tab's own favIconUrl and a local SVG fallback.
   * No third-party favicon service is contacted, so no browsing data leaves
   * the browser and the "no data collection" AMO declaration stays accurate.
   */
  function renderFavicon(frameEl, faviconUrl) {
    if (!frameEl) return;
    frameEl.replaceChildren();

    const fallback = createFallbackGlobe();

    if (!isSafeFaviconUrl(faviconUrl)) {
      frameEl.appendChild(fallback);
      return;
    }

    const img = document.createElement('img');
    img.className = 'favicon-img';
    img.alt = '';
    img.loading = 'lazy';

    const showFallback = () => {
      frameEl.replaceChildren(createFallbackGlobe());
    };

    img.addEventListener('error', showFallback, { once: true });
    img.src = faviconUrl;
    frameEl.appendChild(img);
  }

  function getOrderedCrates() {
    const pinned = state.crates.filter((c) => c.pinned);
    const unpinned = state.crates.filter((c) => !c.pinned);
    let ordered = [...pinned, ...unpinned];

    if (state.activeFilter.type === 'pinned') {
      ordered = ordered.filter((c) => c.pinned);
    } else if (state.activeFilter.type === 'tag') {
      ordered = ordered.filter((c) => c.colorTag === state.activeFilter.value);
    }
    return ordered;
  }

  function updateStatsBadge() {
    const totalCrates = state.crates.length;
    const totalTabs = state.crates.reduce((sum, c) => sum + c.cards.length, 0);
    els.statsText.textContent = `${totalCrates} ${totalCrates === 1 ? 'Crate' : 'Crates'} · ${totalTabs} ${totalTabs === 1 ? 'tab' : 'tabs'}`;
  }

  function render() {
    applyPreferencesUI();
    updateRailNavUI();
    updateStatsBadge();

    const query = state.searchQuery.trim().toLowerCase();
    const isSearching = query.length > 0;

    els.clearSearchBtn.classList.toggle('hidden', !isSearching);
    els.searchShortcutHint.classList.toggle('hidden', isSearching);

    const orderedCrates = getOrderedCrates();

    if (state.crates.length === 0) {
      els.cratesContainer.innerHTML = `
        <div class="board-empty">
          <h2>No crates yet</h2>
          <p>Drop open tabs from the right drawer or create your first crate.</p>
          <button type="button" class="btn btn-primary" id="emptyNewCrateBtn">+ New Crate</button>
        </div>
      `;
      const emptyBtn = document.getElementById('emptyNewCrateBtn');
      if (emptyBtn) emptyBtn.addEventListener('click', openNewCollectionModal);
      return;
    }

    const fragment = document.createDocumentFragment();
    let visibleCratesCount = 0;

    for (const crate of orderedCrates) {
      const filteredCards = isSearching
        ? crate.cards.filter(
            (card) =>
              card.title.toLowerCase().includes(query) ||
              card.url.toLowerCase().includes(query)
          )
        : crate.cards;

      if (isSearching && filteredCards.length === 0) {
        continue;
      }

      visibleCratesCount++;
      fragment.appendChild(createCrateElement(crate, filteredCards, isSearching));
    }

    els.cratesContainer.innerHTML = '';

    if (visibleCratesCount === 0) {
      const board = document.createElement('div');
      board.className = 'board-empty';

      const heading = document.createElement('h2');
      heading.textContent = 'Nothing here';

      const message = document.createElement('p');
      message.textContent = isSearching
        ? `No saved tabs matched "${state.searchQuery.trim()}".`
        : 'No crates match this filter yet.';

      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'btn btn-secondary';
      resetBtn.id = 'emptyResetBtn';
      resetBtn.textContent = 'Show All Crates';

      board.append(heading, message, resetBtn);
      els.cratesContainer.appendChild(board);

      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          state.searchQuery = '';
          els.searchInput.value = '';
          state.activeFilter = { type: 'all', value: null };
          selectedCardId = null;
          render();
        });
      }
      return;
    }

    els.cratesContainer.appendChild(fragment);
  }

  function createCrateElement(crate, visibleCards, isSearching) {
    const section = document.createElement('section');
    const isCollapsed = !isSearching && crate.collapsed;
    section.className = `crate-section${isCollapsed ? ' collapsed' : ''}`;
    section.dataset.crateId = crate.id;

    const countLabel = `${visibleCards.length} ${visibleCards.length === 1 ? 'tab' : 'tabs'}`;
    const colorTag = crate.colorTag || 'none';

    section.innerHTML = `
      <div class="crate-header">
        <div class="crate-header-left">
          <button type="button" class="crate-chevron-btn" title="" aria-expanded="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>

          <div class="crate-tag-anchor">
            <button type="button" class="crate-tag-btn" title="Set color tag" aria-label="Set crate color tag">
              <span class="tag-dot" data-color="none"></span>
            </button>
            <div class="tag-popover hidden" role="menu" aria-label="Color tags"></div>
          </div>

          <h2 class="crate-title" title="Click to rename"></h2>
          <span class="crate-count-pill"></span>
        </div>

        <div class="crate-actions">
          <button type="button" class="btn-crate-action" data-action="pin-crate">
            <span></span>
          </button>
          <button type="button" class="btn-crate-action" data-action="open-all" title="Open all in background tabs">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M15 3h6v6" />
              <path d="M10 14 21 3" />
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            </svg>
            <span>Open All</span>
          </button>
          <button type="button" class="btn-crate-action" data-action="add-link" title="Add link">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M5 12h14" />
              <path d="M12 5v14" />
            </svg>
            <span>Add</span>
          </button>
          <button type="button" class="btn-crate-action" data-action="bulk-paste" title="Bulk paste URLs">
            <span>Bulk</span>
          </button>
          <button type="button" class="btn-crate-action btn-crate-danger" data-action="delete-crate" title="Delete crate">
            <span>&times;</span>
          </button>
        </div>
      </div>
      <div class="crate-body"></div>
    `;

    const chevronBtn = section.querySelector('.crate-chevron-btn');
    chevronBtn.title = isCollapsed ? 'Expand crate' : 'Collapse crate';
    chevronBtn.setAttribute('aria-expanded', String(!isCollapsed));

    section.querySelector('.crate-tag-btn .tag-dot').dataset.color = colorTag;
    section.querySelector('.crate-count-pill').textContent = countLabel;

    const pinBtn = section.querySelector('[data-action="pin-crate"]');
    pinBtn.classList.toggle('active', crate.pinned);
    pinBtn.title = crate.pinned ? 'Unpin crate' : 'Pin crate';
    pinBtn.querySelector('span').textContent = crate.pinned ? 'Pinned' : 'Pin';

    const titleEl = section.querySelector('.crate-title');
    titleEl.textContent = crate.title;

    const tagPopover = section.querySelector('.tag-popover');
    for (const color of TAG_COLORS) {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'tag-swatch-btn';
      swatch.dataset.tagColor = color;
      swatch.title = color === 'none' ? 'No tag' : color;

      const swatchDot = document.createElement('span');
      swatchDot.className = 'tag-dot';
      swatchDot.dataset.color = color;

      swatch.appendChild(swatchDot);
      tagPopover.appendChild(swatch);
    }

    section.querySelector('.crate-chevron-btn').addEventListener('click', () => {
      toggleCrateCollapse(crate.id);
    });

    const tagBtn = section.querySelector('.crate-tag-btn');
    tagBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasHidden = tagPopover.classList.contains('hidden');
      closeAllPopovers();
      if (wasHidden) tagPopover.classList.remove('hidden');
    });

    tagPopover.querySelectorAll('.tag-swatch-btn').forEach((swatch) => {
      swatch.addEventListener('click', (e) => {
        e.stopPropagation();
        crate.colorTag = swatch.dataset.tagColor || 'none';
        closeAllPopovers();
        saveState();
        render();
      });
    });

    titleEl.addEventListener('click', () => startInlineRename(crate.id, titleEl));

    section.querySelector('[data-action="pin-crate"]').addEventListener('click', () => {
      crate.pinned = !crate.pinned;
      saveState();
      render();
      showToast(crate.pinned ? `Pinned "${crate.title}"` : `Unpinned "${crate.title}"`);
    });
    section.querySelector('[data-action="open-all"]').addEventListener('click', () => {
      openAllInCrate(crate.id);
    });
    section.querySelector('[data-action="add-link"]').addEventListener('click', () => {
      openAddLinkModal(crate.id);
    });
    section.querySelector('[data-action="bulk-paste"]').addEventListener('click', () => {
      openBulkPasteModal(crate.id);
    });
    section.querySelector('[data-action="delete-crate"]').addEventListener('click', () => {
      deleteCrate(crate.id);
    });

    section.addEventListener('dragover', (e) => {
      if (!draggedCardRef && !draggedOpenTabRef) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = draggedOpenTabRef ? 'copy' : 'move';
      section.classList.add('drag-target');
    });

    section.addEventListener('dragleave', (e) => {
      if (!section.contains(e.relatedTarget)) {
        section.classList.remove('drag-target');
      }
    });

    section.addEventListener('drop', (e) => {
      if (!draggedCardRef && !draggedOpenTabRef) return;
      e.preventDefault();
      section.classList.remove('drag-target');
      if (e.target.closest('.tab-card')) return;

      if (draggedOpenTabRef) {
        saveOpenTabToCrate(draggedOpenTabRef, crate.id, null);
      } else if (draggedCardRef) {
        moveCard(draggedCardRef.crateId, draggedCardRef.cardId, crate.id, null);
      }
    });

    const bodyEl = section.querySelector('.crate-body');
    if (visibleCards.length === 0) {
      bodyEl.innerHTML = `<div class="crate-empty-hint">Drop tabs here or click + Add to save a link.</div>`;
    } else {
      const grid = document.createElement('div');
      grid.className = 'cards-grid-4';
      for (const card of visibleCards) {
        grid.appendChild(createTabCardElement(crate.id, card));
      }
      bodyEl.appendChild(grid);
    }

    return section;
  }

  function createTabCardElement(crateId, card) {
    const cardEl = document.createElement('article');
    cardEl.className = `tab-card${selectedCardId === card.id ? ' kb-selected' : ''}`;
    cardEl.draggable = true;
    cardEl.dataset.cardId = card.id;
    cardEl.dataset.crateId = crateId;
    cardEl.dataset.url = card.url;
    cardEl.setAttribute('tabindex', '0');
    cardEl.setAttribute('role', 'link');
    cardEl.setAttribute('aria-label', `${card.title} (${formatDisplayUrl(card.url)})`);

    const faviconUrl = isSafeFaviconUrl(card.favIconUrl) ? card.favIconUrl : '';

    cardEl.innerHTML = `
      <div class="favicon-frame"></div>
      <div class="tab-card-text">
        <div class="tab-card-title"></div>
        <div class="tab-card-url"></div>
      </div>
      <div class="tab-card-actions">
        <button type="button" class="card-mini-btn copy-url-btn" title="Copy URL" aria-label="Copy URL">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
            <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
          </svg>
        </button>
        <button type="button" class="card-mini-btn delete" title="Remove link">&times;</button>
      </div>
    `;

    const titleEl = cardEl.querySelector('.tab-card-title');
    titleEl.textContent = card.title;
    titleEl.title = card.title;

    const urlEl = cardEl.querySelector('.tab-card-url');
    urlEl.textContent = formatDisplayUrl(card.url);
    urlEl.title = card.url;

    cardEl
      .querySelector('.card-mini-btn.delete')
      .setAttribute('aria-label', `Remove ${card.title}`);

    renderFavicon(cardEl.querySelector('.favicon-frame'), faviconUrl);

    cardEl.addEventListener('click', (e) => {
      if (e.target.closest('.card-mini-btn')) return;
      openTab(card.url, true);
    });

    cardEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target === cardEl) {
        openTab(card.url, true);
      }
    });

    const copyBtn = cardEl.querySelector('.copy-url-btn');
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      copyUrlToClipboard(card.url, copyBtn);
    });

    cardEl.querySelector('.card-mini-btn.delete').addEventListener('click', (e) => {
      e.stopPropagation();
      deleteCard(crateId, card.id);
    });

    cardEl.addEventListener('dragstart', (e) => {
      draggedCardRef = { crateId, cardId: card.id };
      draggedOpenTabRef = null;
      cardEl.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', card.id);
    });

    cardEl.addEventListener('dragend', clearDragStates);

    cardEl.addEventListener('dragover', (e) => {
      if (!draggedCardRef && !draggedOpenTabRef) return;
      if (draggedCardRef && draggedCardRef.cardId === card.id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = draggedOpenTabRef ? 'copy' : 'move';
      cardEl.classList.add('drag-over');
    });

    cardEl.addEventListener('dragleave', () => {
      cardEl.classList.remove('drag-over');
    });

    cardEl.addEventListener('drop', (e) => {
      if (!draggedCardRef && !draggedOpenTabRef) return;
      if (draggedCardRef && draggedCardRef.cardId === card.id) return;
      e.preventDefault();
      e.stopPropagation();
      cardEl.classList.remove('drag-over');

      if (draggedOpenTabRef) {
        saveOpenTabToCrate(draggedOpenTabRef, crateId, card.id);
      } else if (draggedCardRef) {
        moveCard(draggedCardRef.crateId, draggedCardRef.cardId, crateId, card.id);
      }
    });

    return cardEl;
  }

  function clearDragStates() {
    draggedCardRef = null;
    draggedOpenTabRef = null;
    document.querySelectorAll('.dragging, .drag-over, .drag-target').forEach((el) => {
      el.classList.remove('dragging', 'drag-over', 'drag-target');
    });
  }

  /* ========================================================================
     Right-Hand Open Tabs Drawer (extension tabs API)
     ======================================================================== */

  async function refreshOpenTabs() {
    if (!HAS_EXTENSION_TABS) {
      openTabs = [];
      renderOpenTabsDrawer();
      return;
    }

    try {
      const [currentTab, windowTabs] = await Promise.all([
        EXTENSION_API.tabs.getCurrent().catch(() => null),
        EXTENSION_API.tabs.query({ currentWindow: true }),
      ]);

      const extensionIndexUrl = EXTENSION_API.runtime.getURL('index.html');

      openTabs = windowTabs.filter((tab) => {
        if (currentTab && tab.id === currentTab.id) return false;
        const rawUrl = tab.url || tab.pendingUrl || '';
        if (rawUrl === extensionIndexUrl || rawUrl.startsWith(`${extensionIndexUrl}#`)) {
          return false;
        }
        return Boolean(normalizeUrl(rawUrl));
      });

      renderOpenTabsDrawer();
    } catch (err) {
      console.error('Failed to query open tabs:', err);
    }
  }

  function renderOpenTabsDrawer() {
    const count = openTabs.length;
    els.openTabsCountPill.textContent = `${count} ${count === 1 ? 'tab' : 'tabs'}`;

    if (!HAS_EXTENSION_TABS) {
      els.openTabsList.innerHTML = `<div class="drawer-empty">Open Tabs syncs live when loaded as a browser extension.</div>`;
      return;
    }

    if (count === 0) {
      els.openTabsList.innerHTML = `<div class="drawer-empty">No other web tabs open in this window.</div>`;
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const tab of openTabs) {
      const rawUrl = tab.url || tab.pendingUrl || '';
      const validUrl = normalizeUrl(rawUrl);
      if (!validUrl) continue;

      const title = String(tab.title || '').trim() || deriveTitleFromUrl(validUrl);
      const faviconUrl = isSafeFaviconUrl(tab.favIconUrl) ? tab.favIconUrl : '';

      const item = document.createElement('div');
      item.className = 'open-tab-item';
      item.draggable = true;
      item.title = `${title}\n${validUrl}`;

      item.innerHTML = `
        <div class="open-tab-left">
          <div class="favicon-frame"></div>
          <span class="open-tab-title"></span>
        </div>
        <div class="open-tab-actions">
          <button type="button" class="open-tab-btn save" title="Save to top crate">+</button>
          <button type="button" class="open-tab-btn close" title="Close browser tab">&times;</button>
        </div>
      `;

      item.querySelector('.open-tab-title').textContent = title;

      const saveBtn = item.querySelector('.open-tab-btn.save');
      saveBtn.setAttribute('aria-label', `Save ${title}`);
      item
        .querySelector('.open-tab-btn.close')
        .setAttribute('aria-label', `Close ${title}`);

      renderFavicon(item.querySelector('.favicon-frame'), faviconUrl);

      item.addEventListener('click', (e) => {
        if (e.target.closest('.open-tab-btn')) return;
        if (typeof tab.id === 'number' && HAS_EXTENSION_TABS) {
          EXTENSION_API.tabs.update(tab.id, { active: true });
        }
      });

      const tabPayload = {
        tabId: tab.id,
        title,
        url: validUrl,
        favIconUrl: isSafeFaviconUrl(tab.favIconUrl) ? tab.favIconUrl : undefined,
      };

      item.querySelector('.open-tab-btn.save').addEventListener('click', async (e) => {
        e.stopPropagation();
        const ordered = getOrderedCrates();
        let targetCrate = ordered[0];
        if (!targetCrate) {
          targetCrate = {
            id: generateId('crate'),
            title: 'Saved Tabs',
            collapsed: false,
            pinned: false,
            colorTag: 'none',
            cards: [],
          };
          state.crates.unshift(targetCrate);
        }
        await saveOpenTabToCrate(tabPayload, targetCrate.id, null);
      });

      item.querySelector('.open-tab-btn.close').addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof tab.id === 'number' && HAS_EXTENSION_TABS) {
          EXTENSION_API.tabs.remove(tab.id);
        }
      });

      item.addEventListener('dragstart', (e) => {
        draggedOpenTabRef = tabPayload;
        draggedCardRef = null;
        item.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('text/plain', validUrl);
      });

      item.addEventListener('dragend', clearDragStates);

      fragment.appendChild(item);
    }

    els.openTabsList.innerHTML = '';
    els.openTabsList.appendChild(fragment);
  }

  async function removeDuplicateOpenTabs() {
    if (!HAS_EXTENSION_TABS || openTabs.length === 0) {
      showToast('No duplicate open tabs found');
      return;
    }

    const seenUrls = new Set();
    const duplicateIds = [];

    for (const tab of openTabs) {
      const validUrl = normalizeUrl(tab.url || tab.pendingUrl || '');
      if (!validUrl) continue;
      if (seenUrls.has(validUrl)) {
        if (typeof tab.id === 'number') duplicateIds.push(tab.id);
      } else {
        seenUrls.add(validUrl);
      }
    }

    if (duplicateIds.length === 0) {
      showToast('No duplicate open tabs found');
      return;
    }

    try {
      await EXTENSION_API.tabs.remove(duplicateIds);
      showToast(`Closed ${duplicateIds.length} duplicate ${duplicateIds.length === 1 ? 'tab' : 'tabs'}`);
    } catch (err) {
      console.error('Failed to close duplicate tabs:', err);
      showToast('Could not close duplicate tabs');
    }
  }

  async function saveOpenTabToCrate(tabData, targetCrateId, targetCardId) {
    const crate = state.crates.find((c) => c.id === targetCrateId);
    if (!crate) return;

    const newCard = {
      id: generateId('card'),
      title: tabData.title || deriveTitleFromUrl(tabData.url),
      url: tabData.url,
      createdAt: Date.now(),
    };
    if (tabData.favIconUrl) {
      newCard.favIconUrl = tabData.favIconUrl;
    }

    if (targetCardId) {
      const idx = crate.cards.findIndex((c) => c.id === targetCardId);
      if (idx !== -1) {
        crate.cards.splice(idx, 0, newCard);
      } else {
        crate.cards.push(newCard);
      }
    } else {
      crate.cards.push(newCard);
    }

    crate.collapsed = false;
    clearDragStates();
    await saveState();
    render();
    showToast(`Saved to "${crate.title}"`);

    if (state.closeOnSave && typeof tabData.tabId === 'number' && HAS_EXTENSION_TABS) {
      try {
        await EXTENSION_API.tabs.remove(tabData.tabId);
      } catch (err) {
        console.error('Failed to close saved tab:', err);
      }
    }
  }

  async function saveAllOpenTabsToCrate() {
    if (openTabs.length === 0) {
      showToast('No open tabs to save');
      return;
    }

    const cards = [];
    const tabIdsToClose = [];

    for (const tab of openTabs) {
      const validUrl = normalizeUrl(tab.url || tab.pendingUrl || '');
      if (!validUrl) continue;
      const card = {
        id: generateId('card'),
        title: String(tab.title || '').trim() || deriveTitleFromUrl(validUrl),
        url: validUrl,
        createdAt: Date.now(),
      };
      if (isSafeFaviconUrl(tab.favIconUrl)) {
        card.favIconUrl = tab.favIconUrl;
      }
      cards.push(card);
      if (typeof tab.id === 'number') {
        tabIdsToClose.push(tab.id);
      }
    }

    if (cards.length === 0) {
      showToast('No savable web tabs found');
      return;
    }

    const sessionTitle = formatSessionTitle();
    state.crates.unshift({
      id: generateId('crate'),
      title: sessionTitle,
      collapsed: false,
      pinned: false,
      colorTag: 'none',
      cards,
    });

    await saveState();
    render();
    showToast(`Saved ${cards.length} ${cards.length === 1 ? 'tab' : 'tabs'} to "${sessionTitle}"`);

    if (state.closeOnSave && tabIdsToClose.length > 0 && HAS_EXTENSION_TABS) {
      try {
        await EXTENSION_API.tabs.remove(tabIdsToClose);
      } catch (err) {
        console.error('Failed to close open tabs:', err);
      }
    }
  }

  /* ========================================================================
     Actions & State Mutations
     ======================================================================== */

  function openTab(url, active = true) {
    const valid = normalizeUrl(url);
    if (!valid) return;
    if (HAS_EXTENSION_TABS) {
      EXTENSION_API.tabs.create({ url: valid, active });
    } else {
      window.open(valid, '_blank', 'noopener,noreferrer');
    }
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
      buttonEl.classList.add('copied');
      showToast('Copied URL');
      setTimeout(() => buttonEl.classList.remove('copied'), 1200);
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
    input.setAttribute('aria-label', 'Rename crate');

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
        `Open all ${crate.cards.length} links in "${crate.title}" in new background tabs?`
      );
      if (!ok) return;
    }

    for (const card of crate.cards) {
      openTab(card.url, false);
    }
    showToast(`Opened ${crate.cards.length} background ${crate.cards.length === 1 ? 'tab' : 'tabs'}`);
  }

  function deleteCard(crateId, cardId) {
    const crate = state.crates.find((c) => c.id === crateId);
    if (!crate) return;
    crate.cards = crate.cards.filter((c) => c.id !== cardId);
    if (selectedCardId === cardId) selectedCardId = null;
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
    clearDragStates();
    saveState();
    render();
  }

  /* ========================================================================
     Keyboard Navigation
     ======================================================================== */

  function moveKeyboardSelection(direction) {
    const cards = Array.from(
      els.cratesContainer.querySelectorAll('.crate-section:not(.collapsed) .tab-card')
    );
    if (cards.length === 0) return;

    let currentIndex = cards.findIndex((c) => c.dataset.cardId === selectedCardId);
    if (currentIndex === -1) {
      currentIndex = direction > 0 ? 0 : cards.length - 1;
    } else {
      currentIndex = (currentIndex + direction + cards.length) % cards.length;
    }

    cards.forEach((c) => c.classList.remove('kb-selected'));
    const nextCard = cards[currentIndex];
    selectedCardId = nextCard.dataset.cardId;
    nextCard.classList.add('kb-selected');
    nextCard.scrollIntoView({ block: 'nearest' });
  }

  /* ========================================================================
     Popovers & Modals
     ======================================================================== */

  function closeAllPopovers() {
    document.querySelectorAll('.tag-popover').forEach((p) => p.classList.add('hidden'));
  }

  function openModal(modalEl, focusEl) {
    closeAllPopovers();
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
          showToast('No valid crates found in JSON file');
          return;
        }

        pendingImportCrates = sanitized;
        const totalTabs = sanitized.reduce((sum, c) => sum + c.cards.length, 0);
        els.importSummaryText.textContent = `Found ${sanitized.length} ${sanitized.length === 1 ? 'crate' : 'crates'} and ${totalTabs} ${totalTabs === 1 ? 'tab' : 'tabs'}. Choose how you want to import:`;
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
      const merged = pendingImportCrates.map((crate) => ({
        ...crate,
        id: generateId('crate'),
        cards: crate.cards.map((card) => ({
          ...card,
          id: generateId('card'),
        })),
      }));
      state.crates = [...state.crates, ...merged];
      showToast(`Merged ${merged.length} ${merged.length === 1 ? 'crate' : 'crates'}`);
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
      selectedCardId = null;
      render();
    });

    els.clearSearchBtn.addEventListener('click', () => {
      state.searchQuery = '';
      els.searchInput.value = '';
      selectedCardId = null;
      render();
      els.searchInput.focus();
    });

    // Left rail filters
    document.querySelectorAll('[data-filter-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeFilter = { type: btn.dataset.filterView, value: null };
        selectedCardId = null;
        render();
      });
    });

    document.querySelectorAll('[data-filter-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tag = btn.dataset.filterTag;
        if (state.activeFilter.type === 'tag' && state.activeFilter.value === tag) {
          state.activeFilter = { type: 'all', value: null };
        } else {
          state.activeFilter = { type: 'tag', value: tag };
        }
        selectedCardId = null;
        render();
      });
    });

    // Toolbar controls
    els.toggleCollapseAllBtn.addEventListener('click', () => {
      if (state.crates.length === 0) return;
      const shouldCollapse = !state.crates.every((c) => c.collapsed);
      state.crates.forEach((c) => {
        c.collapsed = shouldCollapse;
      });
      saveState();
      render();
    });

    els.toggleViewBtn.addEventListener('click', () => {
      state.viewMode = state.viewMode === 'grid' ? 'list' : 'grid';
      saveState();
      applyPreferencesUI();
    });

    els.saveSessionBtn.addEventListener('click', saveAllOpenTabsToCrate);
    els.newCollectionBtn.addEventListener('click', openNewCollectionModal);
    els.railNewTagBtn.addEventListener('click', () => {
      showToast('Click any crate dot to assign a tag');
    });

    // Settings & Backup
    els.openSettingsBtn.addEventListener('click', () => {
      openModal(els.settingsModal, els.themeSelect);
    });

    els.themeSelect.addEventListener('change', (e) => {
      const chosen = e.target.value;
      if (VALID_THEMES.includes(chosen)) {
        state.theme = chosen;
        saveState();
        applyPreferencesUI();
      }
    });

    els.exportJsonBtn.addEventListener('click', exportJsonBackup);
    els.importJsonBtn.addEventListener('click', () => els.importFileInput.click());
    els.importFileInput.addEventListener('change', handleImportFileSelected);

    // Right drawer actions
    els.saveAllOpenTabsBtn.addEventListener('click', saveAllOpenTabsToCrate);
    els.removeDuplicatesBtn.addEventListener('click', removeDuplicateOpenTabs);
    els.closeOnSaveToggle.addEventListener('change', (e) => {
      state.closeOnSave = e.target.checked;
      saveState();
    });

    document.addEventListener('click', () => closeAllPopovers());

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
        if (e.target === backdrop) closeModal(backdrop);
      });
    });

    // Add Single Link submit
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

    // Bulk Paste submit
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

    // New Crate submit
    els.newCollectionForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = els.collectionTitleInput.value.trim();
      if (!title) {
        els.collectionTitleError.textContent = 'Please enter a crate name.';
        els.collectionTitleError.classList.remove('hidden');
        els.collectionTitleInput.focus();
        return;
      }

      state.crates.unshift({
        id: generateId('crate'),
        title,
        collapsed: false,
        pinned: false,
        colorTag: 'none',
        cards: [],
      });

      saveState();
      closeModal(els.newCollectionModal);
      render();
      showToast(`Created "${title}"`);
    });

    // Keyboard navigation
    document.addEventListener('keydown', (e) => {
      const openModalEl = document.querySelector('.modal-backdrop:not(.hidden)');
      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      const isSearchFocused = document.activeElement === els.searchInput;
      const isTypingElsewhere =
        !isSearchFocused &&
        (activeTag === 'INPUT' ||
          activeTag === 'TEXTAREA' ||
          (document.activeElement && document.activeElement.isContentEditable));

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (!openModalEl) {
          e.preventDefault();
          els.searchInput.focus();
          els.searchInput.select();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (openModalEl) {
          e.preventDefault();
          closeAllModals();
          return;
        }
        closeAllPopovers();
        if (state.searchQuery || isSearchFocused) {
          e.preventDefault();
          state.searchQuery = '';
          els.searchInput.value = '';
          selectedCardId = null;
          els.searchInput.blur();
          render();
        } else if (selectedCardId) {
          selectedCardId = null;
          render();
        }
        return;
      }

      if (openModalEl || isTypingElsewhere) return;

      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        els.searchInput.focus();
        els.searchInput.select();
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveKeyboardSelection(1);
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveKeyboardSelection(-1);
        return;
      }

      if (e.key === 'Enter' && selectedCardId && (isSearchFocused || document.activeElement === document.body)) {
        const selectedRow = els.cratesContainer.querySelector(
          `.tab-card[data-card-id="${CSS.escape(selectedCardId)}"]`
        );
        if (selectedRow && selectedRow.dataset.url) {
          e.preventDefault();
          openTab(selectedRow.dataset.url, true);
        }
      }
    });

    // Live Chrome Tabs listeners
    if (HAS_EXTENSION_TABS) {
      EXTENSION_API.tabs.onCreated.addListener(() => refreshOpenTabs());
      EXTENSION_API.tabs.onUpdated.addListener(() => refreshOpenTabs());
      EXTENSION_API.tabs.onRemoved.addListener(() => refreshOpenTabs());
    }
  }

  /* ========================================================================
     Initialization
     ======================================================================== */

  async function init() {
    bindEvents();
    await loadState();
    render();
    await refreshOpenTabs();
  }

  init();
})();
