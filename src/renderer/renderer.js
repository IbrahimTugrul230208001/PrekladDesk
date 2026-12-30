(() => {
  const api = window.registryApi;
  const I18N = window.I18N;
  const QUICK_TYPES = window.QUICK_DOCUMENT_TYPES;

  const COMPACT_COLUMN_IDS = [1, 2, 3, 5, 6, 'addedBy', 10, 12];
  const ALL_COLUMN_IDS = [1, 2, 3, 4, 5, 6, 'addedBy', 7, 8, 9, 10, 11, 12, 13, 14];

  const state = {
    lang: 'tr',
    hasUsers: false,
    authenticated: false,
    user: null,
    settings: {
      language: 'tr',
      bilingualHeaders: true,
      columnMode: 'compact',
      initialSerialNumber: 1,
      initialDocumentNumber: 1
    },
    dbInfo: null,
    entries: [],
    pagination: {
      page: 1,
      pageSize: 20,
      totalEntries: 0,
      totalDocuments: 0,
      totalPages: 1
    },
    stats: {
      totalEntries: 0,
      totalDocuments: 0,
      thisMonthDocuments: 0,
      nextSerialNumber: 1,
      nextDocumentNumber: 1
    },
    suggestions: {
      senders: [],
      addressees: [],
      subjects: [],
      processors: [],
      completionMethods: [],
      authors: []
    },
    filters: {
      q: '',
      dateFrom: '',
      dateTo: '',
      senderName: '',
      addressee: '',
      subject: '',
      addedBy: '',
      sortDir: 'desc'
    },
    editingEntryId: null,
    editingEntry: null,
    pendingDeleteEntry: null,
    activeProfile: null,
    matchingProfiles: [],
    autoFilledFromSender: '',
    autoFilledValues: { senderDetails: '', addressee: '', registryMark: '' },
    toastTimer: null,
    searchTimer: null
  };

  const $ = (sel) => document.querySelector(sel);

  // ---------- i18n Helpers ----------

  function dict() {
    return I18N[state.lang] || I18N.tr;
  }

  function t(key, vars = null) {
    let text = dict()[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replace(`{${k}}`, String(v));
      }
    }
    return text;
  }

  function colLabel(colNum) {
    const c = dict().columns[colNum];
    if (!c) return String(colNum);
    return `${colNum}. ${c.label}`;
  }

  function formatDisplayDate(iso) {
    if (!iso) return '—';
    const parts = String(iso).split('-');
    if (parts.length === 3) {
      return `${parts[2]}.${parts[1]}.${parts[0]}`;
    }
    return iso;
  }

  function todayIso() {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function getInitials(name) {
    const parts = String(name || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function mapErrorMessage(res) {
    const code = res?.code;
    if (code === 'DUPLICATE_SERIAL_NUMBER') return t('errDuplicateSerial');
    if (code === 'DUPLICATE_DOCUMENT_NUMBER') return t('errDuplicateDocument');
    if (code === 'DUPLICATE_ACCOUNT_NAME') return t('errDuplicateAccount');
    if (code === 'INVALID_CREDENTIALS') return t('errInvalidCredentials');
    if (code === 'INVALID_CURRENT_PASSWORD') return t('errInvalidCurrentPassword');
    if (code === 'VALIDATION_ERROR') {
      const field = res?.details?.field;
      if (field === 'accountName') return t('errAccountNameShort');
      if (field === 'password' || field === 'newPassword') return t('errPasswordShort');
      if (field === 'initialSerialNumber' || field === 'initialDocumentNumber') {
        return t('errInvalidStartingNumber');
      }
      return t('errValidation');
    }
    return res?.message || t('errGeneric');
  }

  function showToast(message, isError = false) {
    const el = $('#toast');
    el.textContent = message;
    el.classList.toggle('error', isError);
    el.classList.remove('hidden');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 3200);
  }

  // ---------- Translation / UI Sync ----------

  function applyTranslations() {
    document.documentElement.lang = state.lang;
    document.title = t('documentTitle');

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });

    document.querySelectorAll('.lang-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.lang === state.lang);
    });

    // Auth dynamic text (shown only for first-time setup; login is minimalist logo + inputs)
    const isSetup = !state.hasUsers;
    $('#auth-card').classList.toggle('setup-mode', isSetup);
    $('#auth-title').classList.toggle('hidden', !isSetup);
    $('#auth-desc').classList.toggle('hidden', !isSetup);
    if (isSetup) {
      $('#auth-title').textContent = t('setupTitle');
      $('#auth-desc').textContent = t('setupDesc');
    }

    // Placeholders
    $('#setup-account-name').placeholder = t('accountNamePlaceholder');
    $('#setup-password').placeholder = t('passwordPlaceholder');
    $('#setup-confirm').placeholder = t('confirmPasswordPlaceholder');
    $('#login-account-name').placeholder = t('accountNamePlaceholder');
    $('#login-password').placeholder = t('passwordPlaceholder');
    $('#search-input').placeholder = t('searchPlaceholder');

    $('#f-sender-name').placeholder = t('senderNamePlaceholder');
    $('#f-sender-details').placeholder = t('senderDetailsPlaceholder');
    $('#f-addressee').placeholder = t('addresseePlaceholder');
    $('#f-registry-mark').placeholder = t('registryMarkPlaceholder');
    $('#f-notes').placeholder = t('notesPlaceholder');

    // Modal column field labels
    [1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 13, 14].forEach((num) => {
      const el = $(`#lbl-col-${num}`);
      if (el) el.textContent = colLabel(num);
    });

    // Subtitle with signed-in user
    if (state.user) {
      $('#app-subtitle').textContent = `${t('appSubtitle')} · ${state.user.accountName}`;
    } else {
      $('#app-subtitle').textContent = t('appSubtitle');
    }

    // Column mode, lock tooltip & sort toggle labels
    const colBtn = $('#toggle-columns-btn');
    const isAll = state.settings.columnMode === 'all';
    colBtn.textContent = isAll ? t('showFewerColumns') : t('showMoreColumns');
    colBtn.classList.toggle('active', isAll);

    const lockBtn = $('#logout-btn');
    lockBtn.title = t('logoutBtn');
    lockBtn.setAttribute('aria-label', t('logoutBtn'));

    $('#sort-toggle-btn').textContent =
      state.filters.sortDir === 'desc' ? `↓ ${t('sortNewest')}` : `↑ ${t('sortOldest')}`;

    renderFilterDropdowns();
    renderMatchingProfiles();
    renderActiveChips();
    renderTable();
    if (state.activeProfile && !$('#profile-modal').classList.contains('hidden')) {
      renderProfileModal(state.activeProfile);
    }

    // Update doc row placeholders if modal is open
    document.querySelectorAll('.doc-num-input').forEach((inp) => {
      inp.placeholder = t('docNumberPlaceholder');
    });
    document.querySelectorAll('.doc-subject-input').forEach((inp) => {
      inp.placeholder = t('docSubjectPlaceholder');
    });
  }

  async function setLanguage(lang) {
    if (!['tr', 'sk'].includes(lang)) return;
    state.lang = lang;
    state.settings.language = lang;
    applyTranslations();
    await api.settings.update({ language: lang });
  }

  // ---------- Screens & Auth ----------

  function showAuthScreen() {
    $('#app-screen').classList.add('hidden');
    $('#auth-screen').classList.remove('hidden');
    $('#auth-error').classList.add('hidden');

    if (!state.hasUsers) {
      $('#setup-form').classList.remove('hidden');
      $('#login-form').classList.add('hidden');
      $('#setup-serial').value = String(state.settings.initialSerialNumber || 1);
      $('#setup-docnum').value = String(state.settings.initialDocumentNumber || 270001);
      $('#setup-account-name').focus();
    } else {
      $('#setup-form').classList.add('hidden');
      $('#login-form').classList.remove('hidden');
      $('#login-password').value = '';
      $('#login-account-name').focus();
    }
    applyTranslations();
  }

  async function showAppScreen() {
    $('#auth-screen').classList.add('hidden');
    $('#app-screen').classList.remove('hidden');
    applyTranslations();
    await refreshAllData();
  }

  async function bootstrap() {
    const res = await api.auth.status();
    if (!res.ok) {
      showToast(mapErrorMessage(res), true);
      return;
    }

    const { hasUsers, authenticated, user, settings, dbInfo, appVersion } = res.data;
    state.hasUsers = hasUsers;
    state.authenticated = authenticated;
    state.user = user;
    state.settings = settings;
    state.lang = settings.language || 'tr';
    state.dbInfo = dbInfo;

    if (appVersion) {
      const displayVersion = String(appVersion).replace(/^(\d+\.\d+)\.0$/, '$1');
      $('#app-version-tag').textContent = `v${displayVersion}`;
    }

    renderQuickPickChips();

    if (authenticated) {
      await showAppScreen();
    } else {
      showAuthScreen();
    }
  }

  // ---------- Data Loading ----------

  async function refreshAllData() {
    const queryPayload = {
      ...state.filters,
      page: state.pagination.page,
      pageSize: state.pagination.pageSize
    };
    const [entriesRes, statsRes, suggRes, dbRes, matchesRes] = await Promise.all([
      api.entries.listPage(queryPayload),
      api.entries.stats(),
      api.entries.suggestions(),
      api.db.info(),
      state.filters.q.trim().length >= 2
        ? api.entries.searchSenders(state.filters.q)
        : Promise.resolve({ ok: true, data: [] })
    ]);

    if (entriesRes.ok) {
      state.entries = entriesRes.data.items;
      state.pagination = {
        page: entriesRes.data.page,
        pageSize: entriesRes.data.pageSize,
        totalEntries: entriesRes.data.totalEntries,
        totalDocuments: entriesRes.data.totalDocuments,
        totalPages: entriesRes.data.totalPages
      };
    }
    if (statsRes.ok) state.stats = statsRes.data;
    if (suggRes.ok) state.suggestions = suggRes.data;
    if (dbRes.ok) state.dbInfo = dbRes.data;
    if (matchesRes.ok) state.matchingProfiles = matchesRes.data;

    renderStats();
    renderDatalists();
    renderFilterDropdowns();
    renderMatchingProfiles();
    renderActiveChips();
    renderTable();
  }

  async function refreshEntriesOnly(resetPage = true) {
    if (resetPage) {
      state.pagination.page = 1;
    }
    const queryPayload = {
      ...state.filters,
      page: state.pagination.page,
      pageSize: state.pagination.pageSize
    };
    const [res, matchesRes] = await Promise.all([
      api.entries.listPage(queryPayload),
      state.filters.q.trim().length >= 2
        ? api.entries.searchSenders(state.filters.q)
        : Promise.resolve({ ok: true, data: [] })
    ]);

    if (matchesRes.ok) state.matchingProfiles = matchesRes.data;
    if (res.ok) {
      state.entries = res.data.items;
      state.pagination = {
        page: res.data.page,
        pageSize: res.data.pageSize,
        totalEntries: res.data.totalEntries,
        totalDocuments: res.data.totalDocuments,
        totalPages: res.data.totalPages
      };
      renderMatchingProfiles();
      renderActiveChips();
      renderTable();
    }
  }

  function renderMatchingProfiles() {
    const container = $('#profile-matches');
    container.replaceChildren();

    if (!state.matchingProfiles || state.matchingProfiles.length === 0) {
      container.classList.add('hidden');
      return;
    }

    const label = document.createElement('span');
    label.className = 'profile-matches-label';
    label.textContent = t('matchingProfilesLabel');
    container.appendChild(label);

    for (const p of state.matchingProfiles) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'profile-match-btn';

      const avatar = document.createElement('span');
      avatar.className = 'profile-match-avatar';
      avatar.textContent = getInitials(p.senderName);
      btn.appendChild(avatar);

      btn.appendChild(document.createTextNode(p.senderName));

      const meta = document.createElement('span');
      meta.className = 'profile-match-meta';
      meta.textContent = t('profileChipMeta', {
        entries: p.entryCount,
        docs: p.documentCount
      });
      btn.appendChild(meta);

      btn.addEventListener('click', () => openSenderProfile(p.senderName));
      container.appendChild(btn);
    }

    container.classList.remove('hidden');
  }

  function renderStats() {
    $('#stat-entries').textContent = String(state.stats.totalEntries);
    $('#stat-documents').textContent = String(state.stats.totalDocuments);
    $('#stat-month').textContent = String(state.stats.thisMonthDocuments);
  }

  function fillDatalist(id, items) {
    const dl = $(id);
    dl.replaceChildren();
    for (const val of items) {
      const opt = document.createElement('option');
      opt.value = val;
      dl.appendChild(opt);
    }
  }

  function renderDatalists() {
    fillDatalist('#dl-senders', state.suggestions.senders);
    fillDatalist('#dl-addressees', state.suggestions.addressees);
    fillDatalist('#dl-subjects', Array.from(new Set([...QUICK_TYPES, ...state.suggestions.subjects])));
    fillDatalist('#dl-processors', state.suggestions.processors);
    fillDatalist('#dl-methods', state.suggestions.completionMethods);
  }

  function renderFilterDropdowns() {
    const addrSel = $('#filter-addressee');
    const prevAddr = state.filters.addressee;
    addrSel.replaceChildren();
    const addrAll = document.createElement('option');
    addrAll.value = '';
    addrAll.textContent = t('allAddressees');
    addrSel.appendChild(addrAll);
    for (const a of state.suggestions.addressees) {
      const opt = document.createElement('option');
      opt.value = a;
      opt.textContent = a;
      addrSel.appendChild(opt);
    }
    addrSel.value = prevAddr;

    const subjSel = $('#filter-subject');
    const prevSubj = state.filters.subject;
    subjSel.replaceChildren();
    const subjAll = document.createElement('option');
    subjAll.value = '';
    subjAll.textContent = t('allSubjects');
    subjSel.appendChild(subjAll);
    for (const s of state.suggestions.subjects) {
      const opt = document.createElement('option');
      opt.value = s;
      opt.textContent = s;
      subjSel.appendChild(opt);
    }
    subjSel.value = prevSubj;

    const authorSel = $('#filter-author');
    const prevAuthor = state.filters.addedBy;
    authorSel.replaceChildren();
    const authorAll = document.createElement('option');
    authorAll.value = '';
    authorAll.textContent = t('allAuthors');
    authorSel.appendChild(authorAll);
    for (const author of state.suggestions.authors || []) {
      const opt = document.createElement('option');
      opt.value = author;
      opt.textContent = author;
      authorSel.appendChild(opt);
    }
    authorSel.value = prevAuthor;
  }

  function hasActiveFilters() {
    const f = state.filters;
    return Boolean(
      f.q || f.dateFrom || f.dateTo || f.senderName || f.addressee || f.subject || f.addedBy
    );
  }

  function renderActiveChips() {
    const container = $('#active-chips');
    container.replaceChildren();

    const chips = [];
    if (state.filters.senderName) {
      chips.push({
        label: t('filteredBySender', { name: state.filters.senderName }),
        onClear: () => {
          state.filters.senderName = '';
          refreshEntriesOnly();
        }
      });
    }
    if (state.filters.addressee) {
      chips.push({
        label: t('filteredByAddressee', { name: state.filters.addressee }),
        onClear: () => {
          state.filters.addressee = '';
          $('#filter-addressee').value = '';
          refreshEntriesOnly();
        }
      });
    }
    if (state.filters.addedBy) {
      chips.push({
        label: t('filteredByAuthor', { name: state.filters.addedBy }),
        onClear: () => {
          state.filters.addedBy = '';
          $('#filter-author').value = '';
          refreshEntriesOnly();
        }
      });
    }

    for (const chip of chips) {
      const el = document.createElement('span');
      el.className = 'filter-chip';
      el.appendChild(document.createTextNode(chip.label));
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', chip.onClear);
      el.appendChild(closeBtn);
      container.appendChild(el);
    }

    container.classList.toggle('hidden', chips.length === 0);
    $('#clear-filters-btn').classList.toggle('hidden', !hasActiveFilters());
  }

  // ---------- Registry Table Rendering ----------

  function getVisibleColumnIds() {
    return state.settings.columnMode === 'all' ? ALL_COLUMN_IDS : COMPACT_COLUMN_IDS;
  }

  function renderTable() {
    const visibleCols = getVisibleColumnIds();
    const thead = $('#registry-thead');
    const tbody = $('#registry-tbody');
    thead.replaceChildren();
    tbody.replaceChildren();

    // Header row
    const headTr = document.createElement('tr');
    for (const colNum of visibleCols) {
      const th = document.createElement('th');

      if (colNum === 'addedBy') {
        const badge = document.createElement('span');
        badge.className = 'th-num';
        badge.textContent = '★';
        th.appendChild(badge);

        const titleSpan = document.createElement('span');
        titleSpan.className = 'th-title';
        titleSpan.textContent = t('colAddedBy');
        th.appendChild(titleSpan);

        if (state.settings.bilingualHeaders) {
          const subSpan = document.createElement('span');
          subSpan.className = 'th-sub';
          subSpan.textContent = t('colAddedByOfficial');
          th.appendChild(subSpan);
        }
        headTr.appendChild(th);
        continue;
      }

      const colDef = dict().columns[colNum];

      const numSpan = document.createElement('span');
      numSpan.className = 'th-num';
      numSpan.textContent = String(colNum);
      th.appendChild(numSpan);

      const titleSpan = document.createElement('span');
      titleSpan.className = 'th-title';
      titleSpan.textContent = colDef.label;
      th.appendChild(titleSpan);

      if (state.settings.bilingualHeaders) {
        const subSpan = document.createElement('span');
        subSpan.className = 'th-sub';
        subSpan.textContent = colDef.official;
        th.appendChild(subSpan);
      }

      headTr.appendChild(th);
    }

    const actionsTh = document.createElement('th');
    actionsTh.textContent = t('colActions');
    headTr.appendChild(actionsTh);
    thead.appendChild(headTr);

    // Count summary (across all pages matching active filters)
    $('#results-count').textContent = t('showingCount', {
      shown: state.pagination.totalEntries,
      docs: state.pagination.totalDocuments
    });

    // Pagination footer & PDF export availability
    renderPaginationBar();
    $('#export-pdf-btn').disabled = state.entries.length === 0;

    // Empty state
    const isEmpty = state.entries.length === 0;
    $('#table-scroll').classList.toggle('hidden', isEmpty);
    $('#empty-state').classList.toggle('hidden', !isEmpty);
    if (isEmpty) {
      const filtered = hasActiveFilters();
      $('#empty-title').textContent = filtered ? t('emptyFilteredTitle') : t('emptyTitle');
      $('#empty-desc').textContent = filtered ? t('emptyFilteredDesc') : t('emptyDesc');
      $('#empty-cta-btn').classList.toggle('hidden', filtered);
      return;
    }

    // Body rows
    for (const entry of state.entries) {
      const tr = document.createElement('tr');

      for (const colNum of visibleCols) {
        const td = document.createElement('td');
        populateCell(td, colNum, entry);
        tr.appendChild(td);
      }

      // Row actions (Delete lives inside Edit modal to prevent accidental clicks)
      const actTd = document.createElement('td');
      actTd.className = 'cell-actions';
      const group = document.createElement('div');
      group.className = 'action-group';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'row-btn';
      editBtn.textContent = t('editBtn');
      editBtn.addEventListener('click', () => openEditEntryModal(entry));

      group.appendChild(editBtn);
      actTd.appendChild(group);
      tr.appendChild(actTd);

      tbody.appendChild(tr);
    }
  }

  function renderPaginationBar() {
    const bar = $('#pagination-bar');
    const { page, pageSize, totalEntries, totalPages } = state.pagination;

    if (totalEntries === 0 || totalPages <= 1) {
      bar.classList.add('hidden');
      return;
    }

    const from = (page - 1) * pageSize + 1;
    const to = Math.min(page * pageSize, totalEntries);

    $('#pagination-range').textContent = t('paginationRange', {
      from,
      to,
      total: totalEntries
    });
    $('#pagination-page').textContent = t('paginationPage', {
      page,
      totalPages
    });

    const prevBtn = $('#page-prev-btn');
    const nextBtn = $('#page-next-btn');
    prevBtn.textContent = `‹ ${t('prevPageBtn')}`;
    nextBtn.textContent = `${t('nextPageBtn')} ›`;
    prevBtn.disabled = page <= 1;
    nextBtn.disabled = page >= totalPages;

    bar.classList.remove('hidden');
  }

  function populateCell(td, colNum, entry) {
    switch (colNum) {
      case 1:
        td.className = 'cell-serial';
        td.textContent = String(entry.serialNumber);
        break;

      case 2:
        td.className = 'cell-date';
        td.textContent = formatDisplayDate(entry.dateReceived);
        break;

      case 3: {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sender-link';
        btn.title = t('clickToFilterPerson');
        btn.textContent = entry.senderName;
        btn.addEventListener('click', () => openSenderProfile(entry.senderName));
        td.appendChild(btn);

        if (entry.senderDetails) {
          const sub = document.createElement('span');
          sub.className = 'sender-sub';
          sub.textContent = entry.senderDetails;
          td.appendChild(sub);
        }
        break;
      }

      case 4:
        td.className = 'cell-date';
        td.textContent = formatDisplayDate(entry.dateSentBySender);
        break;

      case 5: {
        const stack = document.createElement('div');
        stack.className = 'doc-stack';
        for (const doc of entry.documents) {
          const line = document.createElement('div');
          line.className = 'doc-line-num';
          line.textContent = String(doc.documentNumber);
          stack.appendChild(line);
        }
        td.appendChild(stack);
        break;
      }

      case 6: {
        const stack = document.createElement('div');
        stack.className = 'doc-stack';
        for (const doc of entry.documents) {
          const line = document.createElement('div');
          line.className = 'doc-line-subject';
          line.textContent = doc.subject;
          stack.appendChild(line);
        }
        td.appendChild(stack);
        break;
      }

      case 'addedBy': {
        const stack = document.createElement('div');
        stack.className = 'doc-stack';
        for (const doc of entry.documents) {
          const line = document.createElement('div');
          line.className = 'doc-line-author';
          const author = doc.createdByName || entry.createdByName || '';
          if (author) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'author-pill';
            btn.title = t('clickToFilterAuthor');
            btn.textContent = author;
            btn.addEventListener('click', () => {
              state.filters.addedBy = author;
              $('#filter-author').value = author;
              refreshEntriesOnly();
            });
            line.appendChild(btn);
          } else {
            line.className += ' cell-muted';
            line.textContent = '—';
          }
          stack.appendChild(line);
        }
        td.appendChild(stack);
        break;
      }

      case 7:
        td.textContent = entry.processor || '—';
        if (!entry.processor) td.className = 'cell-muted';
        break;

      case 8:
        td.className = 'cell-date';
        td.textContent = formatDisplayDate(entry.dateHandedOver);
        break;

      case 9:
        td.className = 'cell-date';
        td.textContent = formatDisplayDate(entry.dateCompleted);
        break;

      case 10:
        if (entry.addressee) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'addressee-link';
          btn.title = t('clickToFilterAddressee');
          btn.textContent = entry.addressee;
          btn.addEventListener('click', () => {
            state.filters.addressee = entry.addressee;
            $('#filter-addressee').value = entry.addressee;
            refreshEntriesOnly();
          });
          td.appendChild(btn);
        } else {
          td.className = 'cell-muted';
          td.textContent = '—';
        }
        break;

      case 11:
        td.textContent = entry.completionMethod || '—';
        if (!entry.completionMethod) td.className = 'cell-muted';
        break;

      case 12:
        td.className = entry.registryMark ? 'cell-mark' : 'cell-muted';
        td.textContent = entry.registryMark || '—';
        break;

      case 13:
        td.textContent = entry.archivalValue || '—';
        if (!entry.archivalValue) td.className = 'cell-muted';
        break;

      case 14:
        td.textContent = entry.retentionPeriod || '—';
        if (!entry.retentionPeriod) td.className = 'cell-muted';
        break;

      default:
        break;
    }
  }

  // ---------- Modals ----------

  function openModal(id) {
    $(`#${id}`).classList.remove('hidden');
  }

  function closeModal(id) {
    $(`#${id}`).classList.add('hidden');
  }

  function renderQuickPickChips() {
    const wrap = $('#quick-pick-chips');
    wrap.replaceChildren();
    for (const label of QUICK_TYPES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = label;
      btn.addEventListener('click', () => handleQuickPickSubject(label));
      wrap.appendChild(btn);
    }
  }

  function handleQuickPickSubject(subjectText) {
    const rows = Array.from(document.querySelectorAll('#doc-rows-container .doc-row'));
    // Fill the first empty subject row if available; otherwise add a new auto-numbered row
    const emptyRow = rows.find((r) => !r.querySelector('.doc-subject-input').value.trim());
    if (emptyRow) {
      emptyRow.querySelector('.doc-subject-input').value = subjectText;
      emptyRow.querySelector('.doc-subject-input').focus();
      return;
    }
    const nextNum = computeNextModalDocNumber();
    addDocumentRow(nextNum, subjectText);
  }

  function computeNextModalDocNumber() {
    const nums = Array.from(document.querySelectorAll('#doc-rows-container .doc-num-input'))
      .map((inp) => Number(inp.value))
      .filter((n) => Number.isInteger(n) && n > 0);
    if (nums.length > 0) {
      return Math.max(...nums) + 1;
    }
    return state.stats.nextDocumentNumber || 1;
  }

  function updateDocRemoveButtons() {
    const rows = document.querySelectorAll('#doc-rows-container .doc-row');
    rows.forEach((row) => {
      row.querySelector('.doc-remove-btn').disabled = rows.length <= 1;
    });
  }

  function addDocumentRow(documentNumber = '', subject = '', docId = null) {
    const container = $('#doc-rows-container');
    const row = document.createElement('div');
    row.className = 'doc-row';
    if (docId) {
      row.dataset.docId = String(docId);
    }

    const numInput = document.createElement('input');
    numInput.type = 'number';
    numInput.min = '1';
    numInput.step = '1';
    numInput.required = true;
    numInput.className = 'doc-num-input mono';
    numInput.placeholder = t('docNumberPlaceholder');
    numInput.value = documentNumber !== '' ? String(documentNumber) : '';

    const subjInput = document.createElement('input');
    subjInput.type = 'text';
    subjInput.required = true;
    subjInput.className = 'doc-subject-input';
    subjInput.setAttribute('list', 'dl-subjects');
    subjInput.placeholder = t('docSubjectPlaceholder');
    subjInput.value = subject;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'doc-remove-btn';
    removeBtn.title = t('removeDocTooltip');
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => {
      row.remove();
      updateDocRemoveButtons();
    });

    row.appendChild(numInput);
    row.appendChild(subjInput);
    row.appendChild(removeBtn);
    container.appendChild(row);
    updateDocRemoveButtons();
    return { numInput, subjInput };
  }

  async function openSenderProfile(senderName) {
    const res = await api.entries.senderProfile(senderName);
    if (!res.ok || !res.data) {
      showToast(mapErrorMessage(res), true);
      return;
    }
    state.activeProfile = res.data;
    renderProfileModal(res.data);
    openModal('profile-modal');
  }

  function renderProfileModal(profile) {
    $('#profile-avatar').textContent = getInitials(profile.senderName);
    $('#profile-modal-title').textContent = profile.senderName;

    $('#profile-kpi-entries').textContent = String(profile.totalEntries);
    $('#profile-kpi-docs').textContent = String(profile.totalDocuments);
    $('#profile-kpi-first').textContent = formatDisplayDate(profile.firstDate);
    $('#profile-kpi-last').textContent = formatDisplayDate(profile.lastDate);

    // Metadata badges (details, phones, agencies)
    const metaEl = $('#profile-meta');
    metaEl.replaceChildren();
    const addMetaBadge = (prefixKey, items) => {
      if (!items || items.length === 0) return;
      const badge = document.createElement('span');
      badge.className = 'profile-meta-badge';
      badge.appendChild(document.createTextNode(`${t(prefixKey)} `));
      const strong = document.createElement('strong');
      strong.textContent = items.join(', ');
      badge.appendChild(strong);
      metaEl.appendChild(badge);
    };
    addMetaBadge('profileDetailsPrefix', profile.details);
    addMetaBadge('profilePhonePrefix', profile.registryMarks);
    addMetaBadge('profileAgencyPrefix', profile.addressees);
    metaEl.classList.toggle('hidden', metaEl.childElementCount === 0);

    // Document type summary pills
    const summaryEl = $('#profile-doc-summary');
    summaryEl.replaceChildren();
    for (const item of profile.documentTypes) {
      const pill = document.createElement('span');
      pill.className = 'profile-type-pill';
      pill.appendChild(document.createTextNode(item.subject));
      const cnt = document.createElement('span');
      cnt.className = 'profile-type-count';
      cnt.textContent = `×${item.count}`;
      pill.appendChild(cnt);
      summaryEl.appendChild(pill);
    }

    // Chronological entries & sent documents
    const historyEl = $('#profile-history');
    historyEl.replaceChildren();
    const c = dict().columns;

    for (const entry of profile.entries) {
      const card = document.createElement('div');
      card.className = 'profile-entry-card';

      const head = document.createElement('div');
      head.className = 'profile-entry-head';

      const info = document.createElement('div');
      info.className = 'profile-entry-info';

      const serial = document.createElement('span');
      serial.className = 'profile-entry-serial';
      serial.textContent = `#${entry.serialNumber}`;
      info.appendChild(serial);

      const dateSpan = document.createElement('span');
      dateSpan.className = 'profile-entry-date';
      dateSpan.textContent = formatDisplayDate(entry.dateReceived);
      info.appendChild(dateSpan);

      if (entry.addressee) {
        const ag = document.createElement('span');
        ag.className = 'profile-entry-agency';
        ag.textContent = entry.addressee;
        info.appendChild(ag);
      }

      if (entry.dateCompleted) {
        const comp = document.createElement('span');
        comp.className = 'cell-muted';
        comp.textContent = `${t('profileCompletedLabel')} ${formatDisplayDate(entry.dateCompleted)}`;
        info.appendChild(comp);
      }

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'row-btn';
      editBtn.textContent = t('editBtn');
      editBtn.addEventListener('click', () => {
        closeModal('profile-modal');
        openEditEntryModal(entry);
      });

      head.appendChild(info);
      head.appendChild(editBtn);
      card.appendChild(head);

      const table = document.createElement('table');
      table.className = 'profile-docs-table';

      const thead = document.createElement('thead');
      const htr = document.createElement('tr');
      [c[5].label, c[6].label, t('colAddedBy')].forEach((heading) => {
        const th = document.createElement('th');
        th.textContent = heading;
        htr.appendChild(th);
      });
      thead.appendChild(htr);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      for (const doc of entry.documents) {
        const tr = document.createElement('tr');

        const tdNum = document.createElement('td');
        tdNum.className = 'doc-line-num';
        tdNum.textContent = String(doc.documentNumber);

        const tdSubj = document.createElement('td');
        tdSubj.textContent = doc.subject;

        const tdAuth = document.createElement('td');
        const author = doc.createdByName || entry.createdByName || '';
        if (author) {
          const pill = document.createElement('span');
          pill.className = 'author-pill';
          pill.textContent = author;
          tdAuth.appendChild(pill);
        } else {
          tdAuth.className = 'cell-muted';
          tdAuth.textContent = '—';
        }

        tr.appendChild(tdNum);
        tr.appendChild(tdSubj);
        tr.appendChild(tdAuth);
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      card.appendChild(table);

      if (entry.notes || entry.completionMethod) {
        const noteBar = document.createElement('div');
        noteBar.className = 'profile-entry-note';
        const parts = [];
        if (entry.completionMethod) parts.push(`${c[11].label}: ${entry.completionMethod}`);
        if (entry.notes) parts.push(entry.notes);
        noteBar.textContent = parts.join(' · ');
        card.appendChild(noteBar);
      }

      historyEl.appendChild(card);
    }
  }

  async function openNewEntryModal(prefill = null) {
    state.editingEntryId = null;
    state.editingEntry = null;
    $('#entry-delete-btn').classList.add('hidden');
    state.autoFilledFromSender = prefill?.senderName || '';
    state.autoFilledValues = {
      senderDetails: prefill?.senderDetails || '',
      addressee: prefill?.addressee || '',
      registryMark: prefill?.registryMark || ''
    };
    $('#entry-form-error').classList.add('hidden');
    $('#entry-modal-title').textContent = t('modalNewEntry');

    const today = todayIso();
    const nextRes = await api.entries.nextNumbers(today);
    const nextSerial = nextRes.ok ? nextRes.data.nextSerialNumber : 1;
    const nextDoc = nextRes.ok ? nextRes.data.nextDocumentNumber : 1;

    $('#f-serial').value = String(nextSerial);
    $('#f-date-received').value = today;
    $('#f-sender-name').value = prefill?.senderName || '';
    $('#f-sender-details').value = prefill?.senderDetails || '';
    $('#f-addressee').value = prefill?.addressee || '';
    $('#f-registry-mark').value = prefill?.registryMark || '';

    $('#f-date-sent').value = '';
    $('#f-processor').value = '';
    $('#f-date-handed').value = '';
    $('#f-date-completed').value = '';
    $('#f-completion-method').value = '';
    $('#f-archival-value').value = '';
    $('#f-retention-period').value = '';
    $('#f-notes').value = '';
    $('#additional-columns-details').open = false;

    $('#doc-rows-container').replaceChildren();
    addDocumentRow(nextDoc, '');

    openModal('entry-modal');
    if (prefill?.senderName) {
      document.querySelector('#doc-rows-container .doc-subject-input')?.focus();
    } else {
      $('#f-sender-name').focus();
    }
  }

  function openEditEntryModal(entry) {
    state.editingEntryId = entry.id;
    state.editingEntry = entry;
    $('#entry-delete-btn').classList.remove('hidden');
    state.autoFilledFromSender = '';
    state.autoFilledValues = { senderDetails: '', addressee: '', registryMark: '' };
    $('#entry-form-error').classList.add('hidden');
    $('#entry-modal-title').textContent = t('modalEditEntry', { serial: entry.serialNumber });

    $('#f-serial').value = String(entry.serialNumber);
    $('#f-date-received').value = entry.dateReceived;
    $('#f-sender-name').value = entry.senderName;
    $('#f-sender-details').value = entry.senderDetails;
    $('#f-addressee').value = entry.addressee;
    $('#f-registry-mark').value = entry.registryMark;

    $('#f-date-sent').value = entry.dateSentBySender;
    $('#f-processor').value = entry.processor;
    $('#f-date-handed').value = entry.dateHandedOver;
    $('#f-date-completed').value = entry.dateCompleted;
    $('#f-completion-method').value = entry.completionMethod;
    $('#f-archival-value').value = entry.archivalValue;
    $('#f-retention-period').value = entry.retentionPeriod;
    $('#f-notes').value = entry.notes;

    const hasAdditional = Boolean(
      entry.dateSentBySender ||
        entry.processor ||
        entry.dateHandedOver ||
        entry.dateCompleted ||
        entry.completionMethod ||
        entry.archivalValue ||
        entry.retentionPeriod ||
        entry.notes
    );
    $('#additional-columns-details').open = hasAdditional;

    $('#doc-rows-container').replaceChildren();
    if (entry.documents.length > 0) {
      for (const doc of entry.documents) {
        addDocumentRow(doc.documentNumber, doc.subject, doc.id);
      }
    } else {
      addDocumentRow(state.stats.nextDocumentNumber || 1, '');
    }

    openModal('entry-modal');
    $('#f-sender-name').focus();
  }

  function openSettingsModal() {
    $('#password-error').classList.add('hidden');
    $('#s-language').value = state.settings.language;
    $('#s-bilingual').checked = Boolean(state.settings.bilingualHeaders);
    $('#s-init-serial').value = String(state.settings.initialSerialNumber);
    $('#s-init-doc').value = String(state.settings.initialDocumentNumber);
    $('#p-current').value = '';
    $('#p-new').value = '';
    $('#p-confirm').value = '';
    openModal('settings-modal');
  }

  function openDeleteModal(entry) {
    state.pendingDeleteEntry = entry;
    $('#delete-confirm-text').textContent = t('deleteConfirmText', {
      serial: entry.serialNumber,
      sender: entry.senderName,
      count: entry.documents.length
    });
    openModal('delete-modal');
  }

  async function tryAutoFillFromExistingSender(rawName) {
    if (state.editingEntryId) return;
    const name = String(rawName || '').trim();
    if (name.length < 2) return;
    if (state.autoFilledFromSender.toLowerCase() === name.toLowerCase()) return;

    const knownMatch = (state.suggestions.senders || []).some(
      (s) => s.toLowerCase() === name.toLowerCase()
    );
    if (!knownMatch) return;

    const res = await api.entries.senderProfile(name);
    if (!res.ok || !res.data || !res.data.entries.length) return;

    const profile = res.data;
    const latest = profile.entries[0];
    const nextValues = {
      senderDetails: latest.senderDetails || profile.details[0] || '',
      addressee: latest.addressee || profile.addressees[0] || '',
      registryMark: latest.registryMark || profile.registryMarks[0] || ''
    };

    const fieldMap = [
      ['senderDetails', '#f-sender-details'],
      ['addressee', '#f-addressee'],
      ['registryMark', '#f-registry-mark']
    ];

    for (const [key, selector] of fieldMap) {
      const input = $(selector);
      const currentVal = input.value.trim();
      const prevAuto = state.autoFilledValues[key] || '';
      if (!currentVal || currentVal === prevAuto) {
        input.value = nextValues[key];
        state.autoFilledValues[key] = nextValues[key];
      }
    }

    state.autoFilledFromSender = profile.senderName;
  }

  function buildCurrentPagePdfPayload() {
    const visibleCols = getVisibleColumnIds();
    const columns = visibleCols.map((colNum) => {
      if (colNum === 'addedBy') {
        return {
          badge: '★',
          label: t('colAddedBy'),
          sub: state.settings.bilingualHeaders ? t('colAddedByOfficial') : '',
          alignClass: 'nowrap'
        };
      }
      const def = dict().columns[colNum];
      const nowrapCols = [1, 2, 4, 5, 8, 9, 12];
      return {
        badge: String(colNum),
        label: def.label,
        sub: state.settings.bilingualHeaders ? def.official : '',
        alignClass: nowrapCols.includes(colNum) ? 'nowrap' : ''
      };
    });

    const rows = state.entries.map((entry) =>
      visibleCols.map((colNum) => {
        switch (colNum) {
          case 1:
            return { text: String(entry.serialNumber), mono: true, bold: true };
          case 2:
            return { text: formatDisplayDate(entry.dateReceived), mono: true };
          case 3:
            return { text: entry.senderName, bold: true, sub: entry.senderDetails || '' };
          case 4:
            return { text: formatDisplayDate(entry.dateSentBySender), mono: true };
          case 5:
            return {
              lines: entry.documents.map((d) => String(d.documentNumber)),
              mono: true
            };
          case 6:
            return { lines: entry.documents.map((d) => d.subject) };
          case 'addedBy':
            return {
              lines: entry.documents.map((d) => d.createdByName || entry.createdByName || '—')
            };
          case 7:
            return entry.processor || '—';
          case 8:
            return { text: formatDisplayDate(entry.dateHandedOver), mono: true };
          case 9:
            return { text: formatDisplayDate(entry.dateCompleted), mono: true };
          case 10:
            return entry.addressee || '—';
          case 11:
            return entry.completionMethod || '—';
          case 12:
            return { text: entry.registryMark || '—', mono: Boolean(entry.registryMark) };
          case 13:
            return entry.archivalValue || '—';
          case 14:
            return entry.retentionPeriod || '—';
          default:
            return '—';
        }
      })
    );

    const { page, pageSize, totalEntries, totalPages } = state.pagination;
    const from = totalEntries > 0 ? (page - 1) * pageSize + 1 : 0;
    const to = Math.min(page * pageSize, totalEntries);
    const pageSummary = `${t('paginationPage', { page, totalPages })} · ${t('paginationRange', {
      from,
      to,
      total: totalEntries
    })}`;

    const activeFilterParts = [];
    if (state.filters.q) activeFilterParts.push(`"${state.filters.q}"`);
    if (state.filters.dateFrom) {
      activeFilterParts.push(`${t('dateFrom')}: ${formatDisplayDate(state.filters.dateFrom)}`);
    }
    if (state.filters.dateTo) {
      activeFilterParts.push(`${t('dateTo')}: ${formatDisplayDate(state.filters.dateTo)}`);
    }
    if (state.filters.senderName) activeFilterParts.push(state.filters.senderName);
    if (state.filters.addressee) activeFilterParts.push(state.filters.addressee);
    if (state.filters.subject) activeFilterParts.push(state.filters.subject);
    if (state.filters.addedBy) activeFilterParts.push(state.filters.addedBy);

    const filterSummary =
      activeFilterParts.length > 0
        ? t('pdfFilterPrefix', { filters: activeFilterParts.join(' · ') })
        : '';

    return {
      page,
      title: `PrekladDesk — ${t('appTitle')}`,
      subtitle: state.user ? `${t('appSubtitle')} · ${state.user.accountName}` : t('appSubtitle'),
      exportedAt: t('pdfExportedAt', { date: formatDisplayDate(todayIso()) }),
      pageSummary,
      filterSummary,
      columns,
      rows
    };
  }

  // ---------- Event Listeners ----------

  function bindEvents() {
    // Language buttons (in auth & topbar)
    document.querySelectorAll('.lang-btn').forEach((btn) => {
      btn.addEventListener('click', () => setLanguage(btn.dataset.lang));
    });

    // Modal close buttons & backdrop click
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      });
    });

    // Global keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('#delete-modal').classList.contains('hidden')) {
          closeModal('delete-modal');
          return;
        }
        ['entry-modal', 'settings-modal', 'profile-modal'].forEach(closeModal);
      }
      if (!state.authenticated) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        $('#search-input').focus();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        openNewEntryModal();
      }
    });

    // Setup form
    $('#setup-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('#auth-error');
      errBox.classList.add('hidden');

      const password = $('#setup-password').value;
      const confirm = $('#setup-confirm').value;
      if (password !== confirm) {
        errBox.textContent = t('errPasswordMismatch');
        errBox.classList.remove('hidden');
        return;
      }

      const res = await api.auth.registerFirstUser({
        accountName: $('#setup-account-name').value,
        password,
        initialSerialNumber: $('#setup-serial').value,
        initialDocumentNumber: $('#setup-docnum').value
      });

      if (!res.ok) {
        errBox.textContent = mapErrorMessage(res);
        errBox.classList.remove('hidden');
        return;
      }

      state.hasUsers = true;
      state.authenticated = true;
      state.user = res.data.user;
      state.settings = res.data.settings;
      state.dbInfo = res.data.dbInfo;
      await showAppScreen();
    });

    // Login form
    $('#login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('#auth-error');
      errBox.classList.add('hidden');

      const res = await api.auth.login({
        accountName: $('#login-account-name').value,
        password: $('#login-password').value
      });

      if (!res.ok) {
        errBox.textContent = mapErrorMessage(res);
        errBox.classList.remove('hidden');
        return;
      }

      state.authenticated = true;
      state.user = res.data.user;
      state.settings = res.data.settings;
      state.dbInfo = res.data.dbInfo;
      await showAppScreen();
    });

    // Logout
    $('#logout-btn').addEventListener('click', async () => {
      await api.auth.logout();
      state.authenticated = false;
      state.user = null;
      state.entries = [];
      showAuthScreen();
    });

    // Column mode toggle
    $('#toggle-columns-btn').addEventListener('click', async () => {
      const nextMode = state.settings.columnMode === 'all' ? 'compact' : 'all';
      state.settings.columnMode = nextMode;
      applyTranslations();
      await api.settings.update({ columnMode: nextMode });
    });

    // Search & filters
    $('#search-input').addEventListener('input', (e) => {
      clearTimeout(state.searchTimer);
      const val = e.target.value;
      state.searchTimer = setTimeout(() => {
        state.filters.q = val;
        refreshEntriesOnly(true);
      }, 160);
    });

    $('#search-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && state.matchingProfiles.length === 1) {
        e.preventDefault();
        openSenderProfile(state.matchingProfiles[0].senderName);
      }
    });

    $('#filter-date-from').addEventListener('change', (e) => {
      state.filters.dateFrom = e.target.value;
      refreshEntriesOnly(true);
    });

    $('#filter-date-to').addEventListener('change', (e) => {
      state.filters.dateTo = e.target.value;
      refreshEntriesOnly(true);
    });

    $('#filter-addressee').addEventListener('change', (e) => {
      state.filters.addressee = e.target.value;
      refreshEntriesOnly(true);
    });

    $('#filter-subject').addEventListener('change', (e) => {
      state.filters.subject = e.target.value;
      refreshEntriesOnly(true);
    });

    $('#filter-author').addEventListener('change', (e) => {
      state.filters.addedBy = e.target.value;
      refreshEntriesOnly(true);
    });

    $('#sort-toggle-btn').addEventListener('click', () => {
      state.filters.sortDir = state.filters.sortDir === 'desc' ? 'asc' : 'desc';
      $('#sort-toggle-btn').textContent =
        state.filters.sortDir === 'desc' ? `↓ ${t('sortNewest')}` : `↑ ${t('sortOldest')}`;
      refreshEntriesOnly(true);
    });

    $('#clear-filters-btn').addEventListener('click', () => {
      state.filters.q = '';
      state.filters.dateFrom = '';
      state.filters.dateTo = '';
      state.filters.senderName = '';
      state.filters.addressee = '';
      state.filters.subject = '';
      state.filters.addedBy = '';
      $('#search-input').value = '';
      $('#filter-date-from').value = '';
      $('#filter-date-to').value = '';
      $('#filter-addressee').value = '';
      $('#filter-subject').value = '';
      $('#filter-author').value = '';
      refreshEntriesOnly(true);
    });

    // Pagination buttons
    $('#page-prev-btn').addEventListener('click', async () => {
      if (state.pagination.page <= 1) return;
      state.pagination.page -= 1;
      await refreshEntriesOnly(false);
      $('#table-scroll').scrollTop = 0;
    });

    $('#page-next-btn').addEventListener('click', async () => {
      if (state.pagination.page >= state.pagination.totalPages) return;
      state.pagination.page += 1;
      await refreshEntriesOnly(false);
      $('#table-scroll').scrollTop = 0;
    });

    // New Entry & Current-Page PDF Export buttons
    $('#new-entry-btn').addEventListener('click', () => openNewEntryModal());
    $('#empty-cta-btn').addEventListener('click', () => openNewEntryModal());

    $('#export-pdf-btn').addEventListener('click', async () => {
      if (state.entries.length === 0) return;
      const btn = $('#export-pdf-btn');
      btn.disabled = true;
      try {
        const res = await api.db.exportPagePdf(buildCurrentPagePdfPayload());
        if (!res.ok) {
          showToast(mapErrorMessage(res), true);
        } else if (!res.data.canceled) {
          showToast(t('toastPdfDone'));
        }
      } finally {
        btn.disabled = state.entries.length === 0;
      }
    });

    // Delete button inside Edit Entry modal
    $('#entry-delete-btn').addEventListener('click', () => {
      if (!state.editingEntry) return;
      openDeleteModal(state.editingEntry);
    });

    // Client Profile modal actions
    $('#profile-new-entry-btn').addEventListener('click', () => {
      if (!state.activeProfile) return;
      const latest = state.activeProfile.entries[0] || {};
      const prefill = {
        senderName: state.activeProfile.senderName,
        senderDetails: latest.senderDetails || state.activeProfile.details[0] || '',
        addressee: latest.addressee || state.activeProfile.addressees[0] || '',
        registryMark: latest.registryMark || state.activeProfile.registryMarks[0] || ''
      };
      closeModal('profile-modal');
      openNewEntryModal(prefill);
    });

    // Add document row inside entry modal
    $('#add-doc-row-btn').addEventListener('click', () => {
      const nextNum = computeNextModalDocNumber();
      const { subjInput } = addDocumentRow(nextNum, '');
      subjInput.focus();
    });

    // When creating a new entry and switching the received date to another year,
    // re-sequence the suggested YY0001 document numbers for that year.
    $('#f-date-received').addEventListener('change', async (e) => {
      if (state.editingEntryId) return;
      const dateVal = e.target.value;
      if (!dateVal) return;
      const nextRes = await api.entries.nextNumbers(dateVal);
      if (!nextRes.ok) return;
      const startNum = nextRes.data.nextDocumentNumber;
      const inputs = document.querySelectorAll('#doc-rows-container .doc-num-input');
      inputs.forEach((inp, idx) => {
        inp.value = String(startNum + idx);
      });
    });

    // Auto-fill client details, agency, and phone when selecting a known sender in New Entry
    $('#f-sender-name').addEventListener('input', (e) => {
      tryAutoFillFromExistingSender(e.target.value);
    });
    $('#f-sender-name').addEventListener('change', (e) => {
      tryAutoFillFromExistingSender(e.target.value);
    });

    // Save Entry form
    $('#entry-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('#entry-form-error');
      errBox.classList.add('hidden');

      const documents = Array.from(document.querySelectorAll('#doc-rows-container .doc-row')).map(
        (row) => ({
          id: row.dataset.docId ? Number(row.dataset.docId) : null,
          documentNumber: Number(row.querySelector('.doc-num-input').value),
          subject: row.querySelector('.doc-subject-input').value.trim()
        })
      );

      const payload = {
        serialNumber: Number($('#f-serial').value),
        dateReceived: $('#f-date-received').value,
        senderName: $('#f-sender-name').value.trim(),
        senderDetails: $('#f-sender-details').value.trim(),
        dateSentBySender: $('#f-date-sent').value,
        processor: $('#f-processor').value.trim(),
        dateHandedOver: $('#f-date-handed').value,
        dateCompleted: $('#f-date-completed').value,
        addressee: $('#f-addressee').value.trim(),
        completionMethod: $('#f-completion-method').value.trim(),
        registryMark: $('#f-registry-mark').value.trim(),
        archivalValue: $('#f-archival-value').value.trim(),
        retentionPeriod: $('#f-retention-period').value.trim(),
        notes: $('#f-notes').value.trim(),
        documents
      };

      const res = state.editingEntryId
        ? await api.entries.update(state.editingEntryId, payload)
        : await api.entries.create(payload);

      if (!res.ok) {
        errBox.textContent = mapErrorMessage(res);
        errBox.classList.remove('hidden');
        return;
      }

      closeModal('entry-modal');
      showToast(
        state.editingEntryId
          ? t('toastEntryUpdated', { serial: res.data.serialNumber })
          : t('toastEntryCreated', { serial: res.data.serialNumber })
      );
      await refreshAllData();
    });

    // Delete confirm
    $('#confirm-delete-btn').addEventListener('click', async () => {
      if (!state.pendingDeleteEntry) return;
      const res = await api.entries.delete(state.pendingDeleteEntry.id);
      if (!res.ok) {
        showToast(mapErrorMessage(res), true);
        return;
      }
      state.pendingDeleteEntry = null;
      state.editingEntryId = null;
      state.editingEntry = null;
      closeModal('delete-modal');
      closeModal('entry-modal');
      showToast(t('toastEntryDeleted'));
      await refreshAllData();
    });

    // Settings modal
    $('#open-settings-btn').addEventListener('click', openSettingsModal);

    $('#settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await api.settings.update({
        language: $('#s-language').value,
        bilingualHeaders: $('#s-bilingual').checked,
        initialSerialNumber: Number($('#s-init-serial').value),
        initialDocumentNumber: Number($('#s-init-doc').value)
      });
      if (!res.ok) {
        showToast(mapErrorMessage(res), true);
        return;
      }
      state.settings = res.data;
      state.lang = res.data.language;
      applyTranslations();
      showToast(t('toastSettingsSaved'));
    });

    $('#password-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = $('#password-error');
      errBox.classList.add('hidden');

      const newPassword = $('#p-new').value;
      const confirm = $('#p-confirm').value;
      if (newPassword !== confirm) {
        errBox.textContent = t('errPasswordMismatch');
        errBox.classList.remove('hidden');
        return;
      }

      const res = await api.auth.changePassword({
        currentPassword: $('#p-current').value,
        newPassword
      });
      if (!res.ok) {
        errBox.textContent = mapErrorMessage(res);
        errBox.classList.remove('hidden');
        return;
      }

      $('#p-current').value = '';
      $('#p-new').value = '';
      $('#p-confirm').value = '';
      showToast(t('toastPasswordChanged'));
    });
  }

  bindEvents();
  bootstrap();
})();
