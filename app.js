(() => {
  'use strict';

  const DATA_URL = './data/prices.json';
  const HISTORY_DATA_URL = './data/price_history.json';
  const PAGE_SIZE = 60;
  const DEBOUNCE_MS = 150;
  const MAX_RECENT_SEARCHES = 5;
  const DEFAULT_CATEGORY = 'Egyéb';
  const VALID_SORTS = new Set(['name-asc', 'name-desc', 'price-asc', 'price-desc', 'changed-desc']);
  const PRIMARY_CATEGORIES_LIMIT = 8;
  const CATEGORY_SHORT_LABELS = {
    'Finomra vágott fogyasztási dohány': 'Cigarettadohány',
    'Egyéb fogyasztási dohány': 'Pipadohány / Egyéb',
    'Egyéb nikotinos termékek (zárjegyes)': 'Nikotinpárna',
    'Egyéb nikotinos termékek': 'Egyéb nikotinos',
    'Elektromos cigaretta folyadék': 'E-liquid',
    'Elektromos cigaretta folyadék nikotinmentes (zárjegyes)': 'E-liquid (0 mg)',
    'Elektromos cigaretta folyadék nikotinos (zárjegyes)': 'E-liquid (nikotinos)',
    'Hevítésre szánt dohánytermék (zárjegyes)': 'Hevítéses',
    'Dohányzási célú gyógynövénytermék (zárjegyes)': 'Gyógynövényes',
    'Rágódohány (zárjegyes)': 'Rágódohány (zárj.)',
    'Dohányt tartalmazó kiegészítő': 'Kiegészítő',
    'Tüsszentésre szolgáló dohánytermék (zárjegyes)': 'Tubák',
  };

  function getCategoryDisplayLabel(catName) {
    return CATEGORY_SHORT_LABELS[catName] || catName;
  }

  const ICONS = {
    sun: '<svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>',
    moon: '<svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path></svg>',
    starOutline: '<svg class="icon icon-star" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>',
    starFilled: '<svg class="icon icon-star" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>',
    historyChart: '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"></polyline><polyline points="16 7 22 7 22 13"></polyline></svg>',
  };

  const STORAGE_KEYS = {
    theme: 'dohany_theme',
    favorites: 'dohany_favorites',
    view: 'dohany_view',
    recentSearches: 'dohany_recent_searches',
    ageVerified: 'dohany_age_verified',
  };

  const huCollator = new Intl.Collator('hu', { sensitivity: 'base', numeric: true });
  const huNumber = new Intl.NumberFormat('hu-HU');
  const huDecimal = new Intl.NumberFormat('hu-HU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const huDateTime = new Intl.DateTimeFormat('hu-HU', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const desktopMq = window.matchMedia('(min-width: 1025px)');

  function readStorage(key, fallback) {
    try {
      const value = window.localStorage.getItem(key);
      return value !== null ? value : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (_) {
      // Ignore storage quota/privacy errors
    }
  }

  function loadTheme() {
    const raw = readStorage(STORAGE_KEYS.theme, 'dark');
    return raw === 'light' || raw === 'dark' ? raw : 'dark';
  }

  function loadViewMode() {
    const raw = readStorage(STORAGE_KEYS.view, 'grid');
    return raw === 'grid' || raw === 'table' ? raw : 'grid';
  }

  function loadFavorites() {
    const raw = readStorage(STORAGE_KEYS.favorites, '[]');
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return new Set();
      return new Set(parsed.filter((id) => typeof id === 'string' && id.length > 0));
    } catch (_) {
      return new Set();
    }
  }

  function saveFavorites(favSet) {
    writeStorage(STORAGE_KEYS.favorites, JSON.stringify(Array.from(favSet)));
  }

  function loadRecentSearches() {
    const raw = readStorage(STORAGE_KEYS.recentSearches, '[]');
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((s) => typeof s === 'string' && s.trim().length >= 2)
        .map((s) => s.trim())
        .slice(0, MAX_RECENT_SEARCHES);
    } catch (_) {
      return [];
    }
  }

  function saveRecentSearches(list) {
    writeStorage(STORAGE_KEYS.recentSearches, JSON.stringify(list.slice(0, MAX_RECENT_SEARCHES)));
  }

  function formatUnitPrice(price, unit) {
    if (!price || price <= 0 || !unit) return '';
    const match = String(unit).trim().match(/^(\d+(?:[.,]\d+)?)\s*(szál|g|ml|db)$/i);
    if (!match) return '';
    const qty = Number(match[1].replace(',', '.'));
    const unitLabel = match[2].toLowerCase();
    if (!Number.isFinite(qty) || qty <= 1) return '';
    const perUnit = price / qty;
    const formatted = perUnit >= 20 ? huNumber.format(Math.round(perUnit)) : huDecimal.format(perUnit);
    return `${formatted} Ft/${unitLabel}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeText(str) {
    return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  function tokenizeQuery(query) {
    return Array.from(new Set(normalizeText(query).trim().split(/\s+/).filter(Boolean)));
  }

  function highlightNameHtml(originalName, queryTokens) {
    const text = String(originalName || '');
    if (!queryTokens.length || !text) return escapeHtml(text);

    let norm = '';
    const map = [];
    for (let i = 0; i < text.length; i++) {
      const base = text[i].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      for (let j = 0; j < base.length; j++) {
        norm += base[j];
        map.push(i);
      }
    }

    const ranges = [];
    for (const tok of queryTokens) {
      if (!tok || tok.length > norm.length) continue;
      let pos = 0;
      while ((pos = norm.indexOf(tok, pos)) !== -1) {
        ranges.push([map[pos], map[pos + tok.length - 1] + 1]);
        pos += 1;
      }
    }
    if (!ranges.length) return escapeHtml(text);

    ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = [ranges[0]];
    for (let i = 1; i < ranges.length; i++) {
      const prev = merged[merged.length - 1];
      if (ranges[i][0] <= prev[1]) prev[1] = Math.max(prev[1], ranges[i][1]);
      else merged.push(ranges[i]);
    }

    let html = '';
    let cursor = 0;
    for (const [start, end] of merged) {
      if (start > cursor) html += escapeHtml(text.slice(cursor, start));
      html += `<mark class="search-mark">${escapeHtml(text.slice(start, end))}</mark>`;
      cursor = end;
    }
    return cursor < text.length ? html + escapeHtml(text.slice(cursor)) : html;
  }

  function formatTimestamp(value) {
    if (!value) return '—';
    const str = String(value).trim();
    if (!str) return '—';
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      return str;
    }
    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime())) {
      return huDateTime.format(parsed);
    }
    return str;
  }

  function formatPrice(value) {
    return `${huNumber.format(value)} Ft`;
  }

  function isSafeHttpUrl(url) {
    if (typeof url !== 'string') return false;
    return /^https?:\/\//i.test(url.trim());
  }

  const dom = {
    themeToggle: document.getElementById('theme-toggle'),
    metaLastUpdated: document.getElementById('meta-last-updated'),
    metaTotalCount: document.getElementById('meta-total-count'),
    searchInput: document.getElementById('search-input'),
    searchClear: document.getElementById('search-clear'),
    quickSearchBar: document.getElementById('quick-search-bar'),
    recentSearchesGroup: document.getElementById('recent-searches-group'),
    recentSearchesList: document.getElementById('recent-searches-list'),
    clearRecentBtn: document.getElementById('clear-recent-btn'),
    categoryChips: document.getElementById('category-chips'),
    favoritesToggle: document.getElementById('favorites-toggle'),
    favoritesCount: document.getElementById('favorites-count'),
    filterChanged: document.getElementById('filter-changed'),
    changedCount: document.getElementById('changed-count'),
    resultCounter: document.getElementById('result-counter'),
    shareLinkBtn: document.getElementById('share-link-btn'),
    sortSelect: document.getElementById('sort-select'),
    viewToggle: document.getElementById('view-toggle'),
    viewGridBtn: document.getElementById('view-grid-btn'),
    viewTableBtn: document.getElementById('view-table-btn'),
    mainContent: document.getElementById('main-content'),
    loadingState: document.getElementById('loading-state'),
    errorState: document.getElementById('error-state'),
    errorMessage: document.getElementById('error-message'),
    retryBtn: document.getElementById('retry-btn'),
    emptyState: document.getElementById('empty-state'),
    emptyMessage: document.getElementById('empty-message'),
    resetFiltersBtn: document.getElementById('reset-filters-btn'),
    resultsRegion: document.getElementById('results-region'),
    productsGrid: document.getElementById('products-grid'),
    productsTableWrap: document.getElementById('products-table-wrap'),
    productsTableBody: document.getElementById('products-table-body'),
    paginationControls: document.getElementById('pagination-controls'),
    paginationInfo: document.getElementById('pagination-info'),
    loadMoreBtn: document.getElementById('load-more-btn'),
    sztfhSourceLink: document.getElementById('sztfh-source-link'),
    footerLastUpdated: document.getElementById('footer-last-updated'),
    footerSourceFile: document.getElementById('footer-source-file'),
    footerTotalCount: document.getElementById('footer-total-count'),
    historyModal: document.getElementById('history-modal'),
    historyModalPanel: document.getElementById('history-modal-panel'),
    historyModalTitle: document.getElementById('history-modal-title'),
    historyModalSubtitle: document.getElementById('history-modal-subtitle'),
    historyModalClose: document.getElementById('history-modal-close'),
    historyStats: document.getElementById('history-stats'),
    historyChartWrap: document.getElementById('history-chart-wrap'),
    historyTableWrap: document.getElementById('history-table-wrap'),
    historyTableBody: document.getElementById('history-table-body'),
    legalOpenBtn: document.getElementById('legal-open-btn'),
    legalModal: document.getElementById('legal-modal'),
    legalModalPanel: document.getElementById('legal-modal-panel'),
    ageGateModal: document.getElementById('age-gate-modal'),
    ageGatePanel: document.getElementById('age-gate-panel'),
    ageConfirmBtn: document.getElementById('age-confirm-btn'),
  };

  const state = {
    theme: loadTheme(),
    viewMode: loadViewMode(),
    favorites: loadFavorites(),
    recentSearches: loadRecentSearches(),
    items: [],
    itemIds: new Set(),
    itemById: new Map(),
    filteredItems: [],
    queryTokens: [],
    query: '',
    category: 'all',
    onlyFavorites: false,
    onlyChanged: false,
    showAllCategories: false,
    sortBy: 'name-asc',
    visibleCount: PAGE_SIZE,
    debounceTimer: null,
    recentTimer: null,
    shareResetTimer: null,
    isLoaded: false,
    priceHistory: null,
    priceHistoryPromise: null,
    activeHistoryId: null,
  };

  function applyTheme(theme) {
    const valid = theme === 'light' ? 'light' : 'dark';
    state.theme = valid;
    document.documentElement.setAttribute('data-theme', valid);
    writeStorage(STORAGE_KEYS.theme, valid);

    if (dom.themeToggle) {
      const isLight = valid === 'light';
      dom.themeToggle.setAttribute('aria-pressed', String(isLight));
      const iconEl = dom.themeToggle.querySelector('.theme-icon');
      const labelEl = dom.themeToggle.querySelector('.theme-label');
      if (iconEl) iconEl.innerHTML = isLight ? ICONS.moon : ICONS.sun;
      if (labelEl) labelEl.textContent = isLight ? 'Sötét mód' : 'Világos mód';
    }
  }

  function getEffectiveView() {
    return desktopMq.matches && state.viewMode === 'table' ? 'table' : 'grid';
  }

  function syncViewButtons() {
    const isTable = state.viewMode === 'table';
    if (dom.viewGridBtn) {
      dom.viewGridBtn.classList.toggle('is-active', !isTable);
      dom.viewGridBtn.setAttribute('aria-pressed', String(!isTable));
    }
    if (dom.viewTableBtn) {
      dom.viewTableBtn.classList.toggle('is-active', isTable);
      dom.viewTableBtn.setAttribute('aria-pressed', String(isTable));
    }
    if (dom.resultsRegion) {
      dom.resultsRegion.dataset.view = getEffectiveView();
    }
  }

  function getActiveFavoritesCount() {
    if (!state.items.length) return state.favorites.size;
    let count = 0;
    for (const id of state.favorites) {
      if (state.itemIds.has(id)) count += 1;
    }
    return count;
  }

  function updateCounts() {
    if (dom.favoritesCount) {
      dom.favoritesCount.textContent = huNumber.format(getActiveFavoritesCount());
    }
    if (dom.changedCount) {
      let changed = 0;
      for (const item of state.items) {
        if (item._hasChange) changed += 1;
      }
      dom.changedCount.textContent = huNumber.format(changed);
    }
  }

  function renderDiffBadgesMarkup(item) {
    const parts = [];
    if (item.is_new) {
      parts.push('<span class="badge badge-new">Új</span>');
    }
    if (item.price_diff !== null && item.price_diff > 0) {
      parts.push(`<span class="badge badge-up">+${huNumber.format(item.price_diff)} Ft</span>`);
    } else if (item.price_diff !== null && item.price_diff < 0) {
      parts.push(`<span class="badge badge-down">-${huNumber.format(Math.abs(item.price_diff))} Ft</span>`);
    }
    return parts.join('');
  }

  function renderPrevPriceMarkup(item) {
    if (item.previous_price !== null && item.price_diff !== null && item.price_diff !== 0) {
      return `<del class="prev-price">${formatPrice(item.previous_price)}</del>`;
    }
    return '';
  }

  function renderFavButtonMarkup(item, isFav) {
    const label = isFav ? 'Eltávolítás a kedvencekből' : 'Hozzáadás a kedvencekhez';
    return `<button type="button" class="fav-btn${isFav ? ' is-favorite' : ''}" data-id="${escapeHtml(item.id)}" aria-pressed="${isFav}" aria-label="${label}: ${escapeHtml(item.name)}" title="${label}">${isFav ? ICONS.starFilled : ICONS.starOutline}</button>`;
  }

  function renderHistoryButtonMarkup(item) {
    return `<button type="button" class="history-btn" data-history-id="${escapeHtml(item.id)}" aria-label="Árelőzmény megtekintése: ${escapeHtml(item.name)}" title="Árelőzmény (2017–2026)">${ICONS.historyChart}</button>`;
  }

  function createCardElement(item) {
    const isFav = state.favorites.has(item.id);
    const article = document.createElement('article');
    article.className = 'product-card';
    article.dataset.id = item.id;

    const unitPriceText = formatUnitPrice(item.price, item.unit);
    article.innerHTML = `
      <div class="card-top">
        <div class="card-meta">
          <span class="product-category">${escapeHtml(item.category)}</span>
          ${item.unit ? `<span class="product-unit">${escapeHtml(item.unit)}</span>` : ''}
        </div>
        <div class="card-actions-inline">
          ${renderHistoryButtonMarkup(item)}
          ${renderFavButtonMarkup(item, isFav)}
        </div>
      </div>
      <h2 class="product-name">${highlightNameHtml(item.name, state.queryTokens)}</h2>
      <div class="card-bottom">
        <div class="card-pricing">
          <span class="product-price">${formatPrice(item.price)}</span>
          ${unitPriceText ? `<span class="unit-price">${escapeHtml(unitPriceText)}</span>` : ''}
          ${renderPrevPriceMarkup(item)}
          ${renderDiffBadgesMarkup(item)}
        </div>
        ${item.valid_from ? `<div class="card-validity"><span class="valid-from">Utolsó árváltozás: ${escapeHtml(item.valid_from)}</span></div>` : ''}
      </div>
    `;
    return article;
  }

  function createTableRowElement(item) {
    const isFav = state.favorites.has(item.id);
    const tr = document.createElement('tr');
    tr.className = 'product-row';
    tr.dataset.id = item.id;

    const unitPriceText = formatUnitPrice(item.price, item.unit);
    tr.innerHTML = `
      <td class="cell-fav">${renderFavButtonMarkup(item, isFav)}</td>
      <td class="cell-name"><span class="table-product-name">${highlightNameHtml(item.name, state.queryTokens)}</span></td>
      <td class="cell-cat"><span class="product-category">${escapeHtml(item.category)}</span></td>
      <td class="cell-unit"><span class="product-unit">${escapeHtml(item.unit || '—')}</span></td>
      <td class="cell-price">
        <span class="table-price">${formatPrice(item.price)}</span>
        ${unitPriceText ? `<span class="table-unit-price">${escapeHtml(unitPriceText)}</span>` : ''}
      </td>
      <td class="cell-diff">
        <div class="cell-diff-wrap">
          ${renderDiffBadgesMarkup(item) || '<span class="valid-from">—</span>'}
          ${renderPrevPriceMarkup(item)}
        </div>
      </td>
      <td class="cell-valid">
        <div class="cell-valid-wrap">
          <span class="valid-from">${escapeHtml(item.valid_from || '—')}</span>
          ${renderHistoryButtonMarkup(item)}
        </div>
      </td>
    `;
    return tr;
  }

  function renderBatch(startIdx, endIdx, replaceExisting) {
    const effectiveView = getEffectiveView();
    if (dom.resultsRegion) {
      dom.resultsRegion.dataset.view = effectiveView;
    }

    const slice = state.filteredItems.slice(startIdx, endIdx);
    const frag = document.createDocumentFragment();

    if (effectiveView === 'table') {
      dom.productsGrid.hidden = true;
      dom.productsGrid.textContent = '';
      dom.productsTableWrap.hidden = false;
      if (replaceExisting) {
        dom.productsTableBody.textContent = '';
      }
      for (const item of slice) {
        frag.appendChild(createTableRowElement(item));
      }
      dom.productsTableBody.appendChild(frag);
    } else {
      dom.productsTableWrap.hidden = true;
      dom.productsTableBody.textContent = '';
      dom.productsGrid.hidden = false;
      if (replaceExisting) {
        dom.productsGrid.textContent = '';
      }
      for (const item of slice) {
        frag.appendChild(createCardElement(item));
      }
      dom.productsGrid.appendChild(frag);
    }
  }

  function updatePaginationUi() {
    const totalFiltered = state.filteredItems.length;
    const shownCount = Math.min(state.visibleCount, totalFiltered);

    if (totalFiltered > shownCount) {
      const remaining = totalFiltered - shownCount;
      dom.paginationControls.hidden = false;
      dom.paginationInfo.textContent = `Megjelenítve: ${huNumber.format(shownCount)} / ${huNumber.format(totalFiltered)} termék`;
      dom.loadMoreBtn.textContent = `Továbbiak betöltése (még ${huNumber.format(remaining)} tétel)`;
    } else {
      dom.paginationControls.hidden = true;
    }
  }

  function renderCurrentResults() {
    if (!state.isLoaded) return;

    const total = state.items.length;
    const matched = state.filteredItems.length;

    dom.resultCounter.textContent = `${huNumber.format(matched)} / ${huNumber.format(total)} termék`;

    if (matched === 0) {
      dom.productsGrid.hidden = true;
      dom.productsTableWrap.hidden = true;
      dom.paginationControls.hidden = true;

      if (state.onlyFavorites && getActiveFavoritesCount() === 0) {
        dom.emptyMessage.textContent = 'Még nincs kedvenc terméked. Jelölj meg termékeket a csillag ikonnal!';
      } else if (total === 0) {
        dom.emptyMessage.textContent = 'Az árlista jelenleg nem tartalmaz megjeleníthető terméket.';
      } else {
        dom.emptyMessage.textContent = 'Nincs a keresési vagy szűrési feltételeknek megfelelő termék.';
      }
      dom.emptyState.hidden = false;
      return;
    }

    dom.emptyState.hidden = true;
    const endIdx = Math.min(state.visibleCount, matched);
    renderBatch(0, endIdx, true);
    updatePaginationUi();
  }

  function sortItems(items, sortBy) {
    const sorted = items.slice();
    switch (sortBy) {
      case 'name-desc':
        sorted.sort((a, b) => b._azIndex - a._azIndex);
        break;
      case 'price-asc':
        sorted.sort((a, b) => (a.price - b.price) || (a._azIndex - b._azIndex));
        break;
      case 'price-desc':
        sorted.sort((a, b) => (b.price - a.price) || (a._azIndex - b._azIndex));
        break;
      case 'changed-desc':
        sorted.sort((a, b) => {
          const changeCmp = Number(b._hasChange) - Number(a._hasChange);
          if (changeCmp !== 0) return changeCmp;
          const da = a.changed_at || '';
          const db = b.changed_at || '';
          if (da !== db) return db > da ? 1 : -1;
          const va = a.valid_from || '';
          const vb = b.valid_from || '';
          if (va !== vb) return vb > va ? 1 : -1;
          const absCmp = Math.abs(b.price_diff || 0) - Math.abs(a.price_diff || 0);
          if (absCmp !== 0) return absCmp;
          return a._azIndex - b._azIndex;
        });
        break;
      case 'name-asc':
      default:
        sorted.sort((a, b) => a._azIndex - b._azIndex);
        break;
    }
    return sorted;
  }

  function applyFiltersAndRender(resetPagination = true) {
    if (!state.isLoaded) return;

    const tokens = tokenizeQuery(state.query);
    state.queryTokens = tokens;

    const filtered = [];
    for (const item of state.items) {
      if (state.onlyFavorites && !state.favorites.has(item.id)) continue;
      if (state.onlyChanged && !item._hasChange) continue;
      if (state.category !== 'all' && item.category !== state.category) continue;
      if (tokens.length > 0) {
        let allMatch = true;
        for (const tok of tokens) {
          if (!item._search.includes(tok)) {
            allMatch = false;
            break;
          }
        }
        if (!allMatch) continue;
      }
      filtered.push(item);
    }

    state.filteredItems = sortItems(filtered, state.sortBy);
    if (resetPagination) {
      state.visibleCount = PAGE_SIZE;
    }

    syncUrlWithState();
    renderCurrentResults();
  }

  function readStateFromUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get('q');
      if (q && q.trim()) {
        state.query = q.trim();
        dom.searchInput.value = state.query;
        dom.searchClear.hidden = false;
      }
      const cat = params.get('cat');
      if (cat && cat.trim()) {
        state.category = cat.trim();
      }
      const sort = params.get('sort');
      if (sort && VALID_SORTS.has(sort)) {
        state.sortBy = sort;
        dom.sortSelect.value = sort;
      }
      if (params.get('fav') === '1') {
        state.onlyFavorites = true;
        dom.favoritesToggle.classList.add('is-active');
        dom.favoritesToggle.setAttribute('aria-pressed', 'true');
      }
      if (params.get('changed') === '1') {
        state.onlyChanged = true;
        dom.filterChanged.classList.add('is-active');
        dom.filterChanged.setAttribute('aria-pressed', 'true');
      }
    } catch (_) {
      // Ignore malformed URLs
    }
  }

  function syncUrlWithState() {
    try {
      const params = new URLSearchParams();
      if (state.query.trim()) params.set('q', state.query.trim());
      if (state.category && state.category !== 'all') params.set('cat', state.category);
      if (state.sortBy && state.sortBy !== 'name-asc') params.set('sort', state.sortBy);
      if (state.onlyFavorites) params.set('fav', '1');
      if (state.onlyChanged) params.set('changed', '1');

      const qs = params.toString();
      const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (nextUrl !== currentUrl) {
        window.history.replaceState(null, '', nextUrl);
      }
    } catch (_) {
      // Ignore SecurityError in restricted environments
    }
  }

  function renderRecentSearches() {
    if (!dom.recentSearchesGroup || !dom.recentSearchesList) return;
    if (!state.recentSearches.length) {
      dom.recentSearchesGroup.hidden = true;
      dom.recentSearchesList.textContent = '';
      return;
    }

    const frag = document.createDocumentFragment();
    for (const term of state.recentSearches) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-chip is-recent';
      btn.dataset.quickQuery = term;
      btn.textContent = term;
      frag.appendChild(btn);
    }
    dom.recentSearchesList.textContent = '';
    dom.recentSearchesList.appendChild(frag);
    dom.recentSearchesGroup.hidden = false;
  }

  function recordRecentSearch(rawQuery) {
    const trimmed = String(rawQuery || '').trim();
    if (trimmed.length < 2) return;
    const norm = normalizeText(trimmed);
    const next = [
      trimmed,
      ...state.recentSearches.filter((item) => normalizeText(item) !== norm),
    ].slice(0, MAX_RECENT_SEARCHES);
    state.recentSearches = next;
    saveRecentSearches(next);
    renderRecentSearches();
  }

  function applyQuickQuery(term) {
    const cleaned = String(term || '').trim();
    if (!cleaned) return;
    if (state.debounceTimer !== null) {
      clearTimeout(state.debounceTimer);
      state.debounceTimer = null;
    }
    dom.searchInput.value = cleaned;
    dom.searchClear.hidden = false;
    state.query = cleaned;
    recordRecentSearch(cleaned);
    applyFiltersAndRender(true);
  }

  async function copyShareUrl() {
    syncUrlWithState();
    let copied = false;
    try {
      await navigator.clipboard.writeText(window.location.href);
      copied = true;
    } catch (_) {
      copied = false;
    }

    if (dom.shareLinkBtn) {
      const label = dom.shareLinkBtn.querySelector('.share-btn-label');
      if (state.shareResetTimer !== null) clearTimeout(state.shareResetTimer);
      dom.shareLinkBtn.classList.toggle('is-copied', copied);
      if (label) label.textContent = copied ? 'Link másolva!' : 'Másolás sikertelen';
      state.shareResetTimer = setTimeout(() => {
        state.shareResetTimer = null;
        dom.shareLinkBtn.classList.remove('is-copied');
        if (label) label.textContent = 'Megosztás';
      }, 1800);
    }
  }

  async function ensurePriceHistoryLoaded() {
    if (state.priceHistory !== null) return state.priceHistory;
    if (!state.priceHistoryPromise) {
      state.priceHistoryPromise = fetch(HISTORY_DATA_URL, { cache: 'no-cache' })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then((data) => {
          state.priceHistory = data && typeof data === 'object' ? data : {};
          return state.priceHistory;
        })
        .catch((err) => {
          console.warn('Nem sikerült betölteni az árelőzményeket:', err);
          state.priceHistory = {};
          return state.priceHistory;
        });
    }
    return state.priceHistoryPromise;
  }

  function renderHistoryChartSvg(points) {
    if (!points || points.length < 2) {
      return '<p class="history-chart-note">Ehhez a termékhez csak 1 hivatalos árpont szerepel a 2017–2026-os nyilvántartásban.</p>';
    }

    const width = 600;
    const height = 220;
    const padL = 62;
    const padR = 18;
    const padT = 18;
    const padB = 34;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const times = points.map(([d]) => new Date(`${d}T00:00:00Z`).getTime());
    const prices = points.map(([, p]) => p);
    const minT = Math.min(...times);
    const maxT = Math.max(...times);
    const spanT = maxT > minT ? maxT - minT : 1;

    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const padP = maxP > minP ? Math.max(50, Math.round((maxP - minP) * 0.12)) : Math.max(100, Math.round(minP * 0.1));
    const yMin = Math.max(0, minP - padP);
    const yMax = maxP + padP;
    const spanY = yMax > yMin ? yMax - yMin : 1;

    const xOf = (t) => padL + ((t - minT) / spanT) * plotW;
    const yOf = (p) => padT + plotH - ((p - yMin) / spanY) * plotH;

    // Step-line path (accurate for official fixed prices between change dates)
    let linePath = '';
    for (let i = 0; i < points.length; i++) {
      const x = xOf(times[i]);
      const y = yOf(prices[i]);
      if (i === 0) {
        linePath += `M ${x.toFixed(1)} ${y.toFixed(1)}`;
      } else {
        const prevY = yOf(prices[i - 1]);
        linePath += ` L ${x.toFixed(1)} ${prevY.toFixed(1)} L ${x.toFixed(1)} ${y.toFixed(1)}`;
      }
    }

    const firstX = xOf(times[0]).toFixed(1);
    const lastX = xOf(times[times.length - 1]).toFixed(1);
    const baseY = (padT + plotH).toFixed(1);
    const areaPath = `${linePath} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;

    const yTicks = 4;
    let gridHtml = '';
    for (let i = 0; i <= yTicks; i++) {
      const val = Math.round(yMin + (spanY * i) / yTicks);
      const y = yOf(val).toFixed(1);
      gridHtml += `
        <line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="var(--border-subtle)" stroke-dasharray="3 3" />
        <text x="${padL - 8}" y="${(Number(y) + 4).toFixed(1)}" text-anchor="end" fill="var(--text-secondary)" font-size="11">${escapeHtml(huNumber.format(val))} Ft</text>
      `;
    }

    const xLabels = [
      { x: padL, text: points[0][0], anchor: 'start' },
      { x: padL + plotW / 2, text: points[Math.floor(points.length / 2)][0], anchor: 'middle' },
      { x: width - padR, text: points[points.length - 1][0], anchor: 'end' },
    ];
    let xLabelHtml = '';
    for (const lbl of xLabels) {
      xLabelHtml += `<text x="${lbl.x.toFixed(1)}" y="${height - 10}" text-anchor="${lbl.anchor}" fill="var(--text-secondary)" font-size="11">${escapeHtml(lbl.text)}</text>`;
    }

    let circlesHtml = '';
    for (let i = 0; i < points.length; i++) {
      const cx = xOf(times[i]).toFixed(1);
      const cy = yOf(prices[i]).toFixed(1);
      const isLast = i === points.length - 1;
      const delta = i > 0 ? prices[i] - prices[i - 1] : 0;
      const deltaStr = i === 0 ? 'Kezdőár' : (delta > 0 ? `+${huNumber.format(delta)} Ft` : delta < 0 ? `${huNumber.format(delta)} Ft` : '0 Ft');
      circlesHtml += `
        <g class="history-point${isLast ? ' is-selected' : ''}" data-point-idx="${i}" data-date="${escapeHtml(points[i][0])}" data-price="${escapeHtml(formatPrice(prices[i]))}" data-delta="${escapeHtml(deltaStr)}" tabindex="0" role="button" aria-label="${escapeHtml(points[i][0])}: ${escapeHtml(formatPrice(prices[i]))}">
          <circle cx="${cx}" cy="${cy}" r="11" fill="transparent" />
          <circle class="history-point-dot" cx="${cx}" cy="${cy}" r="3.5" fill="var(--accent)" stroke="var(--bg-card)" stroke-width="1.5" />
        </g>`;
    }

    const lastIdx = points.length - 1;
    const lastDelta = lastIdx > 0 ? prices[lastIdx] - prices[lastIdx - 1] : 0;
    const lastDeltaStr = lastIdx === 0 ? 'Kezdőár' : (lastDelta > 0 ? `+${huNumber.format(lastDelta)} Ft` : lastDelta < 0 ? `${huNumber.format(lastDelta)} Ft` : '0 Ft');

    return `
      <div id="history-chart-readout" class="history-chart-readout" aria-live="polite">
        <span class="readout-date">Dátum: <strong>${escapeHtml(points[lastIdx][0])}</strong></span>
        <span class="readout-price">Ár: <strong>${escapeHtml(formatPrice(points[lastIdx][1]))}</strong> (${escapeHtml(lastDeltaStr)})</span>
      </div>
      <svg class="history-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Árelőzmény grafikon">
        <defs>
          <linearGradient id="historyAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.28" />
            <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.02" />
          </linearGradient>
        </defs>
        ${gridHtml}
        <path d="${areaPath}" fill="url(#historyAreaGrad)" />
        <path d="${linePath}" fill="none" stroke="var(--accent)" stroke-width="2.25" stroke-linejoin="round" />
        ${circlesHtml}
        ${xLabelHtml}
      </svg>
    `;
  }

  function selectHistoryPoint(pointEl) {
    if (!pointEl || !dom.historyChartWrap) return;
    const readout = dom.historyChartWrap.querySelector('#history-chart-readout');
    if (!readout) return;
    for (const el of dom.historyChartWrap.querySelectorAll('.history-point.is-selected')) {
      el.classList.remove('is-selected');
    }
    pointEl.classList.add('is-selected');
    readout.innerHTML = `
      <span class="readout-date">Dátum: <strong>${escapeHtml(pointEl.dataset.date || '')}</strong></span>
      <span class="readout-price">Ár: <strong>${escapeHtml(pointEl.dataset.price || '')}</strong> (${escapeHtml(pointEl.dataset.delta || '')})</span>
    `;
  }

  async function openHistoryModal(itemId) {
    if (!dom.historyModal) return;
    const item = state.itemById.get(itemId);
    if (!item) return;

    state.activeHistoryId = itemId;
    const unitPricePart = formatUnitPrice(item.price, item.unit);
    dom.historyModalTitle.textContent = item.name;
    const metaPills = [
      `<span class="modal-meta-pill">${escapeHtml(getCategoryDisplayLabel(item.category))}</span>`,
      item.unit ? `<span class="modal-meta-pill">${escapeHtml(item.unit)}</span>` : '',
      unitPricePart ? `<span class="modal-meta-pill">${escapeHtml(unitPricePart)}</span>` : '',
    ].filter(Boolean);
    dom.historyModalSubtitle.innerHTML = metaPills.join('');
    dom.historyStats.innerHTML = '';
    dom.historyChartWrap.innerHTML = '<p class="history-chart-note">Árelőzmények betöltése...</p>';
    dom.historyTableBody.textContent = '';
    if (!dom.historyModal.open) {
      dom.historyModal.showModal();
      if (dom.historyModalPanel) {
        dom.historyModalPanel.focus({ preventScroll: true });
      }
    }

    const historyMap = await ensurePriceHistoryLoaded();
    if (state.activeHistoryId !== itemId) return;

    let points = Array.isArray(historyMap[itemId]) ? historyMap[itemId].slice() : [];
    if (!points.length && item.valid_from) {
      points = [[item.valid_from, item.price]];
    } else if (points.length && points[points.length - 1][1] !== item.price && item.valid_from) {
      points.push([item.valid_from, item.price]);
    }

    const firstPt = points[0];
    const lastPt = points[points.length - 1];
    const totalDiff = firstPt && lastPt ? lastPt[1] - firstPt[1] : 0;
    const totalPct = firstPt && firstPt[1] > 0 ? (totalDiff / firstPt[1]) * 100 : 0;
    const diffClass = totalDiff > 0 ? 'is-up' : totalDiff < 0 ? 'is-down' : '';
    const diffSign = totalDiff > 0 ? '+' : '';
    const pctStr = `${totalDiff > 0 ? '+' : ''}${huDecimal.format(totalPct)}%`;

    dom.historyStats.innerHTML = `
      <div class="history-stat">
        <span class="history-stat-label">Aktuális ár</span>
        <span class="history-stat-value">${escapeHtml(formatPrice(item.price))}</span>
      </div>
      <div class="history-stat">
        <span class="history-stat-label">Első ár (${escapeHtml(firstPt ? firstPt[0] : '—')})</span>
        <span class="history-stat-value">${escapeHtml(firstPt ? formatPrice(firstPt[1]) : '—')}</span>
      </div>
      <div class="history-stat">
        <span class="history-stat-label">Összes változás</span>
        <span class="history-stat-value ${diffClass}">${escapeHtml(points.length >= 2 ? `${diffSign}${huNumber.format(totalDiff)} Ft (${pctStr})` : '—')}</span>
      </div>
      <div class="history-stat">
        <span class="history-stat-label">Rögzített árpontok</span>
        <span class="history-stat-value">${escapeHtml(huNumber.format(points.length))} db</span>
      </div>
    `;

    dom.historyChartWrap.innerHTML = renderHistoryChartSvg(points);

    const rowsHtml = [];
    for (let i = points.length - 1; i >= 0; i--) {
      const [dt, pr] = points[i];
      let diffHtml = '<span class="history-diff-neutral">Kezdőár</span>';
      if (i > 0) {
        const prevPr = points[i - 1][1];
        const delta = pr - prevPr;
        const pct = prevPr > 0 ? (delta / prevPr) * 100 : 0;
        if (delta > 0) {
          diffHtml = `<span class="history-diff-up">+${escapeHtml(huNumber.format(delta))} Ft (+${escapeHtml(huDecimal.format(pct))}%)</span>`;
        } else if (delta < 0) {
          diffHtml = `<span class="history-diff-down">${escapeHtml(huNumber.format(delta))} Ft (${escapeHtml(huDecimal.format(pct))}%)</span>`;
        } else {
          diffHtml = '<span class="history-diff-neutral">0 Ft</span>';
        }
      }
      rowsHtml.push(`
        <tr>
          <td>${escapeHtml(dt)}</td>
          <td><strong>${escapeHtml(formatPrice(pr))}</strong></td>
          <td>${diffHtml}</td>
        </tr>
      `);
    }
    dom.historyTableBody.innerHTML = rowsHtml.join('');
    if (dom.historyModalPanel) {
      dom.historyModalPanel.focus({ preventScroll: true });
    }
  }

  function closeHistoryModal() {
    if (!dom.historyModal || !dom.historyModal.open) return;
    dom.historyModal.close();
    state.activeHistoryId = null;
  }

  function buildCategoryChips() {
    const counts = new Map();
    for (const item of state.items) {
      counts.set(item.category, (counts.get(item.category) || 0) + 1);
    }

    if (state.category !== 'all' && !counts.has(state.category)) {
      state.category = 'all';
    }

    const categories = Array.from(counts.entries()).sort((a, b) => {
      return (b[1] - a[1]) || huCollator.compare(a[0], b[0]);
    });

    const activeIdx = categories.findIndex(([catName]) => catName === state.category);
    if (activeIdx >= PRIMARY_CATEGORIES_LIMIT) {
      state.showAllCategories = true;
    }

    const visibleCats = state.showAllCategories
      ? categories
      : categories.slice(0, PRIMARY_CATEGORIES_LIMIT);
    const hiddenCount = categories.length - visibleCats.length;

    const frag = document.createDocumentFragment();

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `chip${state.category === 'all' ? ' is-active' : ''}`;
    allBtn.dataset.category = 'all';
    allBtn.setAttribute('role', 'tab');
    allBtn.setAttribute('aria-selected', state.category === 'all' ? 'true' : 'false');
    allBtn.innerHTML = `Összes <span class="chip-count">${huNumber.format(state.items.length)}</span>`;
    frag.appendChild(allBtn);

    for (const [catName, count] of visibleCats) {
      const active = state.category === catName;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chip${active ? ' is-active' : ''}`;
      btn.dataset.category = catName;
      btn.title = catName;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.innerHTML = `${escapeHtml(getCategoryDisplayLabel(catName))} <span class="chip-count">${huNumber.format(count)}</span>`;
      frag.appendChild(btn);
    }

    if (categories.length > PRIMARY_CATEGORIES_LIMIT) {
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.id = 'toggle-more-cats';
      toggleBtn.className = 'chip chip-more';
      toggleBtn.dataset.toggleMoreCats = 'true';
      toggleBtn.setAttribute('aria-expanded', state.showAllCategories ? 'true' : 'false');
      toggleBtn.textContent = state.showAllCategories
        ? 'Kevesebb'
        : `Továbbiak (+${hiddenCount})`;
      frag.appendChild(toggleBtn);
    }

    dom.categoryChips.textContent = '';
    dom.categoryChips.appendChild(frag);
  }

  function populateMetadata(meta, totalCount) {
    const lastUpdated = formatTimestamp(meta && meta.last_updated);
    const totalFormatted = `${huNumber.format(totalCount)} db`;
    const sourceFile = (meta && meta.source_file) ? String(meta.source_file) : '—';

    dom.metaLastUpdated.textContent = lastUpdated;
    dom.metaTotalCount.textContent = totalFormatted;
    dom.footerLastUpdated.textContent = lastUpdated;
    dom.footerSourceFile.textContent = sourceFile;
    dom.footerTotalCount.textContent = totalFormatted;

    if (meta && isSafeHttpUrl(meta.page_url)) {
      dom.sztfhSourceLink.href = meta.page_url.trim();
    }
  }

  function normalizeDataset(rawItems) {
    const items = rawItems.map((raw) => {
      const id = raw && raw.id != null ? String(raw.id) : '';
      const name = raw && raw.name != null ? String(raw.name) : '';
      const categoryRaw = raw && raw.category != null ? String(raw.category).trim() : '';
      const category = categoryRaw || DEFAULT_CATEGORY;
      const unit = raw && raw.unit != null ? String(raw.unit).trim() : '';
      const priceNum = Number(raw && raw.price);
      const price = Number.isFinite(priceNum) ? Math.round(priceNum) : 0;
      const validFrom = raw && raw.valid_from ? String(raw.valid_from).trim() : '';
      const prevRaw = raw && raw.previous_price;
      const prevPrice = typeof prevRaw === 'number' && Number.isFinite(prevRaw) ? Math.round(prevRaw) : null;
      const diffRaw = raw && raw.price_diff;
      const priceDiff = typeof diffRaw === 'number' && Number.isFinite(diffRaw) ? Math.round(diffRaw) : null;
      const changedAt = raw && raw.changed_at ? String(raw.changed_at).trim() : null;
      const isNew = Boolean(raw && raw.is_new);
      const hasChange = (priceDiff !== null && priceDiff !== 0) || isNew;

      return {
        id,
        name,
        category,
        unit,
        price,
        valid_from: validFrom,
        previous_price: prevPrice,
        price_diff: priceDiff,
        changed_at: changedAt,
        is_new: isNew,
        _hasChange: hasChange,
        _search: `${normalizeText(name)} ${normalizeText(category)}`,
        _azIndex: 0,
      };
    });

    const sortedRefs = items.slice().sort((a, b) => {
      const cmp = huCollator.compare(a.name, b.name);
      if (cmp !== 0) return cmp;
      if (a.id < b.id) return -1;
      if (a.id > b.id) return 1;
      return 0;
    });
    for (let idx = 0; idx < sortedRefs.length; idx++) {
      sortedRefs[idx]._azIndex = idx;
    }

    return items;
  }

  async function loadPrices() {
    state.isLoaded = false;
    dom.loadingState.hidden = false;
    dom.errorState.hidden = true;
    dom.emptyState.hidden = true;
    dom.productsGrid.hidden = true;
    dom.productsTableWrap.hidden = true;
    dom.paginationControls.hidden = true;

    try {
      const res = await fetch(DATA_URL, { cache: 'no-cache' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      if (!data || !Array.isArray(data.items)) {
        throw new Error('Érvénytelen JSON struktúra');
      }

      const items = normalizeDataset(data.items);
      state.items = items;
      state.itemIds = new Set(items.map((item) => item.id));
      state.itemById = new Map(items.map((item) => [item.id, item]));
      state.isLoaded = true;

      const meta = data.meta && typeof data.meta === 'object' ? data.meta : {};
      const reportedCount = typeof meta.total_count === 'number' && Number.isFinite(meta.total_count)
        ? meta.total_count
        : items.length;

      populateMetadata(meta, reportedCount);
      buildCategoryChips();
      updateCounts();

      dom.loadingState.hidden = true;
      applyFiltersAndRender(true);
    } catch (err) {
      console.warn('Nem sikerült betölteni az árlistát:', err);
      dom.loadingState.hidden = true;
      dom.errorMessage.textContent = 'Nem sikerült betölteni a hivatalos árlistát. Kérjük, próbálja újra.';
      dom.errorState.hidden = false;
    }
  }

  function syncCategoryChipsUi() {
    const buttons = dom.categoryChips.querySelectorAll('.chip[data-category]');
    for (const btn of buttons) {
      const isActive = btn.dataset.category === state.category;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    }
  }

  function clearSearchImmediate() {
    if (state.debounceTimer !== null) {
      clearTimeout(state.debounceTimer);
      state.debounceTimer = null;
    }
    dom.searchInput.value = '';
    dom.searchClear.hidden = true;
    if (state.query !== '') {
      state.query = '';
      applyFiltersAndRender(true);
    }
  }

  function resetAllFilters() {
    if (state.debounceTimer !== null) {
      clearTimeout(state.debounceTimer);
      state.debounceTimer = null;
    }
    state.query = '';
    state.category = 'all';
    state.onlyFavorites = false;
    state.onlyChanged = false;

    dom.searchInput.value = '';
    dom.searchClear.hidden = true;
    dom.favoritesToggle.classList.remove('is-active');
    dom.favoritesToggle.setAttribute('aria-pressed', 'false');
    dom.filterChanged.classList.remove('is-active');
    dom.filterChanged.setAttribute('aria-pressed', 'false');

    syncCategoryChipsUi();
    applyFiltersAndRender(true);
  }

  function toggleFavoriteById(id) {
    if (!id) return;
    const isNowFav = !state.favorites.has(id);
    if (isNowFav) {
      state.favorites.add(id);
    } else {
      state.favorites.delete(id);
    }
    saveFavorites(state.favorites);
    updateCounts();

    if (state.onlyFavorites) {
      applyFiltersAndRender(false);
      return;
    }

    const buttons = dom.mainContent.querySelectorAll('.fav-btn[data-id]');
    for (const btn of buttons) {
      if (btn.dataset.id === id) {
        btn.classList.toggle('is-favorite', isNowFav);
        btn.setAttribute('aria-pressed', isNowFav ? 'true' : 'false');
        btn.innerHTML = isNowFav ? ICONS.starFilled : ICONS.starOutline;
        const labelPrefix = isNowFav ? 'Eltávolítás a kedvencekből' : 'Hozzáadás a kedvencekhez';
        const item = state.items.find((entry) => entry.id === id);
        if (item) {
          btn.setAttribute('aria-label', `${labelPrefix}: ${item.name}`);
        }
        btn.title = labelPrefix;
      }
    }
  }

  function bindEvents() {
    dom.themeToggle.addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    });

    dom.searchInput.addEventListener('input', () => {
      const val = dom.searchInput.value;
      dom.searchClear.hidden = val.length === 0;
      if (state.debounceTimer !== null) {
        clearTimeout(state.debounceTimer);
      }
      state.debounceTimer = setTimeout(() => {
        state.debounceTimer = null;
        state.query = dom.searchInput.value;
        applyFiltersAndRender(true);
      }, DEBOUNCE_MS);
      if (state.recentTimer !== null) {
        clearTimeout(state.recentTimer);
      }
      if (val.trim().length >= 2) {
        state.recentTimer = setTimeout(() => {
          state.recentTimer = null;
          recordRecentSearch(dom.searchInput.value);
        }, 1200);
      }
    });

    if (dom.quickSearchBar) {
      dom.quickSearchBar.addEventListener('click', (event) => {
        const chip = event.target.closest('.quick-chip[data-quick-query]');
        if (!chip) return;
        applyQuickQuery(chip.dataset.quickQuery);
      });
    }

    if (dom.clearRecentBtn) {
      dom.clearRecentBtn.addEventListener('click', () => {
        state.recentSearches = [];
        saveRecentSearches([]);
        renderRecentSearches();
      });
    }

    if (dom.shareLinkBtn) {
      dom.shareLinkBtn.addEventListener('click', () => {
        copyShareUrl();
      });
    }

    if (dom.historyModal) {
      dom.historyModal.addEventListener('click', (event) => {
        const pt = event.target.closest('.history-point');
        if (pt) {
          selectHistoryPoint(pt);
          return;
        }
        if (event.target === dom.historyModal || event.target.closest('#history-modal-close')) {
          closeHistoryModal();
        }
      });
      dom.historyModal.addEventListener('mouseover', (event) => {
        const pt = event.target.closest('.history-point');
        if (pt) selectHistoryPoint(pt);
      });
      dom.historyModal.addEventListener('focusin', (event) => {
        const pt = event.target.closest('.history-point');
        if (pt) selectHistoryPoint(pt);
      });
      dom.historyModal.addEventListener('close', () => {
        state.activeHistoryId = null;
      });
    }

    if (dom.legalOpenBtn && dom.legalModal) {
      dom.legalOpenBtn.addEventListener('click', () => {
        if (!dom.legalModal.open) {
          dom.legalModal.showModal();
          if (dom.legalModalPanel) dom.legalModalPanel.focus({ preventScroll: true });
        }
      });
      dom.legalModal.addEventListener('click', (event) => {
        if (event.target === dom.legalModal || event.target.closest('#legal-modal-close')) {
          dom.legalModal.close();
        }
      });
    }

    if (dom.ageGateModal && dom.ageConfirmBtn) {
      dom.ageGateModal.addEventListener('cancel', (event) => {
        event.preventDefault();
      });
      dom.ageConfirmBtn.addEventListener('click', () => {
        writeStorage(STORAGE_KEYS.ageVerified, '1');
        if (dom.ageGateModal.open) dom.ageGateModal.close();
      });
    }

    dom.searchInput.addEventListener('search', () => {
      const val = dom.searchInput.value;
      dom.searchClear.hidden = val.length === 0;
      if (val === '' && state.query !== '') {
        clearSearchImmediate();
      }
    });

    dom.searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && dom.searchInput.value.length > 0) {
        event.preventDefault();
        clearSearchImmediate();
      }
    });

    dom.searchClear.addEventListener('click', () => {
      clearSearchImmediate();
      dom.searchInput.focus();
    });

    dom.categoryChips.addEventListener('click', (event) => {
      if (event.target.closest('[data-toggle-more-cats="true"]')) {
        state.showAllCategories = !state.showAllCategories;
        buildCategoryChips();
        return;
      }
      const chip = event.target.closest('.chip[data-category]');
      if (!chip) return;
      const nextCategory = chip.dataset.category || 'all';
      if (nextCategory === state.category) return;
      state.category = nextCategory;
      syncCategoryChipsUi();
      applyFiltersAndRender(true);
    });

    dom.favoritesToggle.addEventListener('click', () => {
      state.onlyFavorites = !state.onlyFavorites;
      dom.favoritesToggle.classList.toggle('is-active', state.onlyFavorites);
      dom.favoritesToggle.setAttribute('aria-pressed', state.onlyFavorites ? 'true' : 'false');
      applyFiltersAndRender(true);
    });

    dom.filterChanged.addEventListener('click', () => {
      state.onlyChanged = !state.onlyChanged;
      dom.filterChanged.classList.toggle('is-active', state.onlyChanged);
      dom.filterChanged.setAttribute('aria-pressed', state.onlyChanged ? 'true' : 'false');
      applyFiltersAndRender(true);
    });

    dom.sortSelect.addEventListener('change', () => {
      state.sortBy = dom.sortSelect.value || 'name-asc';
      applyFiltersAndRender(true);
    });

    dom.viewToggle.addEventListener('click', (event) => {
      const btn = event.target.closest('.view-btn[data-view]');
      if (!btn) return;
      const nextView = btn.dataset.view === 'table' ? 'table' : 'grid';
      if (nextView === state.viewMode) return;
      state.viewMode = nextView;
      writeStorage(STORAGE_KEYS.view, nextView);
      syncViewButtons();
      renderCurrentResults();
    });

    const handleBreakpointChange = () => {
      if (!state.isLoaded) {
        syncViewButtons();
        return;
      }
      const nextEffective = getEffectiveView();
      if (dom.resultsRegion && dom.resultsRegion.dataset.view !== nextEffective) {
        syncViewButtons();
        renderCurrentResults();
      }
    };
    if (typeof desktopMq.addEventListener === 'function') {
      desktopMq.addEventListener('change', handleBreakpointChange);
    } else if (typeof desktopMq.addListener === 'function') {
      desktopMq.addListener(handleBreakpointChange);
    }

    dom.mainContent.addEventListener('click', (event) => {
      const historyBtn = event.target.closest('.history-btn[data-history-id]');
      if (historyBtn) {
        openHistoryModal(historyBtn.dataset.historyId);
        return;
      }
      const favBtn = event.target.closest('.fav-btn[data-id]');
      if (!favBtn) return;
      toggleFavoriteById(favBtn.dataset.id);
    });

    dom.loadMoreBtn.addEventListener('click', () => {
      if (!state.isLoaded) return;
      const prevCount = Math.min(state.visibleCount, state.filteredItems.length);
      state.visibleCount += PAGE_SIZE;
      const nextCount = Math.min(state.visibleCount, state.filteredItems.length);
      if (nextCount > prevCount) {
        renderBatch(prevCount, nextCount, false);
      }
      updatePaginationUi();
    });

    dom.resetFiltersBtn.addEventListener('click', () => {
      resetAllFilters();
    });

    dom.retryBtn.addEventListener('click', () => {
      loadPrices();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      dom.searchInput.focus();
      dom.searchInput.select();
    });
  }

  function initAgeGate() {
    if (!dom.ageGateModal) return;
    if (readStorage(STORAGE_KEYS.ageVerified, '') !== '1') {
      dom.ageGateModal.showModal();
      if (dom.ageGatePanel) dom.ageGatePanel.focus({ preventScroll: true });
    }
  }

  function init() {
    applyTheme(state.theme);
    syncViewButtons();
    readStateFromUrl();
    renderRecentSearches();
    bindEvents();
    initAgeGate();
    loadPrices();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
