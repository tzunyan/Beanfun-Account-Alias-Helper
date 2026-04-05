(() => {
  if (window.__beanfunAliasHelperLoaded) {
    return;
  }
  window.__beanfunAliasHelperLoaded = true;

  const STORAGE_KEY = 'beanfunAccountMappings';
  const DEBUG = false;
  const state = {
    mappings: {},
    scanTimer: null,
    scanInProgress: false,
    pendingScan: false,
    scanCount: 0,
    loggedEvents: new Set(),
  };

  const normalizeText = (value = '') => String(value).replace(/\s+/g, ' ').trim();

  function sanitizeMappingRecord(accountId, value) {
    if (!accountId || !value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }

    const cleanedAccountId = normalizeText(value.accountId || accountId);
    if (!cleanedAccountId) {
      return null;
    }

    return {
      accountId: cleanedAccountId,
      alias: normalizeText(value.alias || ''),
      detectedName: normalizeText(value.detectedName || ''),
      aliasSource: value.aliasSource === 'manual' ? 'manual' : 'auto',
      gameTitle: normalizeText(value.gameTitle || ''),
      gameCode: normalizeText(value.gameCode || ''),
      serverCode: normalizeText(value.serverCode || ''),
      source: normalizeText(value.source || ''),
      createdAt: normalizeText(value.createdAt || '') || new Date().toISOString(),
      updatedAt: normalizeText(value.updatedAt || ''),
    };
  }

  function sanitizeMappings(rawMappings) {
    const next = {};
    if (!rawMappings || typeof rawMappings !== 'object') {
      return next;
    }

    for (const [accountId, value] of Object.entries(rawMappings)) {
      const cleaned = sanitizeMappingRecord(accountId, value);
      if (cleaned) {
        next[cleaned.accountId] = cleaned;
      }
    }

    return next;
  }

  function debugLog(message, payload) {
    if (!DEBUG) {
      return;
    }

    if (payload === undefined) {
      console.log('[Beanfun Alias Helper]', message);
      return;
    }

    console.log('[Beanfun Alias Helper]', message, payload);
  }

  function debugWarn(message, payload) {
    if (!DEBUG) {
      return;
    }

    if (payload === undefined) {
      console.warn('[Beanfun Alias Helper]', message);
      return;
    }

    console.warn('[Beanfun Alias Helper]', message, payload);
  }

  function debugOnce(key, message, payload) {
    if (state.loggedEvents.has(key)) {
      return;
    }

    state.loggedEvents.add(key);
    debugLog(message, payload);
  }

  function parseAccountId(onclickText = '') {
    const patterns = [
      /GameAccount\.StartGame\(\s*['\"](\d+)['\"]\s*\)/i,
      /GameAccount\.StartGame\(\s*event\s*,\s*['\"]([^'\"]+)['\"]\s*\)/i,
      /StartGameWithAccountData\(\s*['\"][^'\"]+['\"]\s*,\s*['\"][^'\"]+['\"]\s*,\s*['\"](\d+)['\"]\s*\)/i,
    ];

    for (const pattern of patterns) {
      const match = String(onclickText).match(pattern);
      if (match) {
        return match[1];
      }
    }

    return null;
  }

  function getAccountKey(li, accountNode) {
    const snValue = normalizeText(
      accountNode?.getAttribute('sn') ||
      accountNode?.dataset?.sn ||
      li?.getAttribute('sn') ||
      ''
    );

    if (snValue) {
      return snValue;
    }

    const onclickText = li?.getAttribute('onclick') || accountNode?.getAttribute('onclick') || '';
    return parseAccountId(onclickText) || accountNode?.getAttribute('id') || null;
  }

  function parseQuickLaunchMeta(onclickText = '') {
    const startGameMatch = String(onclickText).match(
      /StartGameWithAccountData\(\s*['\"]([^'\"]+)['\"]\s*,\s*['\"]([^'\"]+)['\"]\s*,\s*['\"]([^'\"]+)['\"]\s*\)/i
    );

    if (startGameMatch) {
      return {
        gameCode: startGameMatch[1],
        serverCode: startGameMatch[2],
        accountId: startGameMatch[3],
      };
    }

    const trendMatch = String(onclickText).match(
      /WebTrendCounter\(\s*['\"][^'\"]+['\"]\s*,\s*['\"](\d+)([A-Za-z0-9]+)_StartGame['\"]\s*\)/i
    );

    if (!trendMatch) {
      return null;
    }

    return {
      gameCode: trendMatch[1],
      serverCode: trendMatch[2],
      accountId: '',
    };
  }

  function collectOnclickTexts(element) {
    if (!(element instanceof Element)) {
      return [];
    }

    const texts = new Set();
    const candidates = [element, ...element.querySelectorAll('[onclick]')];

    for (const node of candidates) {
      const onclickText = normalizeText(node.getAttribute('onclick') || '');
      if (onclickText) {
        texts.add(onclickText);
      }
    }

    return Array.from(texts);
  }

  function getQuickLaunchRows() {
    const selectors = [
      '#BF_BaseList li',
      '#BF_divPopWindow #divDashBoard > li',
      '#BF_divPopWindow .GamesList #divDashBoard > li',
      '#BF_divActionBar #divDashBoard > li',
    ];
    const rows = [];
    const seen = new Set();

    for (const selector of selectors) {
      const matches = document.querySelectorAll(selector);
      for (const element of matches) {
        if (seen.has(element)) {
          continue;
        }

        seen.add(element);
        rows.push(element);
      }
    }

    return rows.filter((row) => {
      return collectOnclickTexts(row).some((text) => {
        return /StartGameWithAccountData|WebTrendCounter/i.test(text);
      });
    });
  }

  function findMappingForQuickLaunch(accountId, quickLaunchMeta) {
    if (accountId && state.mappings[accountId]) {
      return state.mappings[accountId];
    }

    const gameCode = quickLaunchMeta?.gameCode || '';
    const serverCode = quickLaunchMeta?.serverCode || '';
    if (!gameCode) {
      return null;
    }

    const candidates = Object.values(state.mappings)
      .filter((item) => item.gameCode === gameCode && (!serverCode || !item.serverCode || item.serverCode === serverCode))
      .sort((left, right) => {
        return new Date(right.updatedAt || 0).getTime() - new Date(left.updatedAt || 0).getTime();
      });

    return candidates[0] || null;
  }

  async function loadMappings() {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    state.mappings = sanitizeMappings(result[STORAGE_KEY] || {});

    debugLog('Loaded mappings from storage', {
      storedCount: Object.keys(state.mappings).length,
      host: location.host,
    });

    return state.mappings;
  }

  async function saveMappings() {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    const latestMappings = sanitizeMappings(result[STORAGE_KEY] || {});

    state.mappings = sanitizeMappings({
      ...latestMappings,
      ...state.mappings,
    });

    await chrome.storage.local.set({ [STORAGE_KEY]: state.mappings });
  }

  async function saveDetectedAccount({
    accountId,
    detectedName = '',
    gameTitle = '',
    source = '',
    gameCode = '',
    serverCode = '',
  }) {
    if (!accountId) {
      return;
    }

    const current = state.mappings[accountId] || {
      accountId,
      createdAt: new Date().toISOString(),
    };

    const cleanedDetectedName = normalizeText(detectedName);
    const cleanedGameTitle = normalizeText(gameTitle);
    const cleanedGameCode = normalizeText(gameCode);
    const cleanedServerCode = normalizeText(serverCode);

    const nextDetectedName = cleanedDetectedName || current.detectedName || '';
    const aliasWasCustomized =
      current.aliasSource === 'manual' ||
      Boolean(current.alias && current.detectedName && current.alias !== current.detectedName);
    const nextAlias = aliasWasCustomized
      ? (current.alias || nextDetectedName)
      : (nextDetectedName || current.alias || '');
    const nextAliasSource = aliasWasCustomized ? 'manual' : 'auto';
    const nextGameTitle = current.gameTitle || cleanedGameTitle || '';
    const nextGameCode = current.gameCode || cleanedGameCode || '';
    const nextServerCode = current.serverCode || cleanedServerCode || '';
    const nextSource = source || current.source || '';

    const didChange =
      current.detectedName !== nextDetectedName ||
      current.alias !== nextAlias ||
      current.aliasSource !== nextAliasSource ||
      current.gameTitle !== nextGameTitle ||
      current.gameCode !== nextGameCode ||
      current.serverCode !== nextServerCode ||
      current.source !== nextSource;

    if (!didChange) {
      return;
    }

    const next = {
      ...current,
      accountId,
      detectedName: nextDetectedName,
      alias: nextAlias,
      aliasSource: nextAliasSource,
      gameTitle: nextGameTitle,
      gameCode: nextGameCode,
      serverCode: nextServerCode,
      source: nextSource,
      updatedAt: new Date().toISOString(),
    };

    state.mappings[accountId] = next;
    await saveMappings();
    debugLog('Saved account mapping', {
      accountId,
      detectedName: next.detectedName,
      alias: next.alias,
      gameTitle: next.gameTitle,
      gameCode: next.gameCode,
      serverCode: next.serverCode,
      source: next.source,
    });
  }

  async function renameAccount(accountId, alias) {
    if (!accountId) {
      return;
    }

    const cleanedAlias = normalizeText(alias);
    if (!cleanedAlias) {
      return;
    }

    const current = state.mappings[accountId] || {
      accountId,
      createdAt: new Date().toISOString(),
    };

    state.mappings[accountId] = {
      ...current,
      alias: cleanedAlias,
      aliasSource: 'manual',
      updatedAt: new Date().toISOString(),
    };

    await saveMappings();
    debugLog('Renamed account alias', { accountId, alias: cleanedAlias });
    renderAll();
    showToast(`已儲存帳號名稱：${cleanedAlias}，之後會顯示在快速啟動`);
  }

  function showToast(message) {
    const existing = document.querySelector('.bf-alias-toast');
    if (existing) {
      existing.remove();
    }

    const toast = document.createElement('div');
    toast.className = 'bf-alias-toast';
    toast.textContent = message;
    document.body.appendChild(toast);

    window.setTimeout(() => {
      toast.remove();
    }, 2200);
  }

  function isHelperNode(node) {
    if (!node) {
      return false;
    }

    if (node instanceof Text) {
      return isHelperNode(node.parentElement);
    }

    if (!(node instanceof Element)) {
      return false;
    }

    if (
      node.classList.contains('bf-recorded-hint') ||
      node.classList.contains('bf-quicklaunch-alias') ||
      node.classList.contains('bf-alias-toast') ||
      node.classList.contains('bf-record-button') ||
      node.classList.contains('bf-record-toolbar')
    ) {
      return true;
    }

    return Boolean(
      node.closest(
        '.bf-recorded-hint, .bf-quicklaunch-alias, .bf-alias-toast, .bf-record-button, .bf-record-toolbar'
      )
    );
  }

  function getGameTitle(element) {
    const candidates = [
      element.closest('#divMain')?.querySelector('.GameName'),
      element.closest('#BF_divPopWindow')?.querySelector('.RightDetails h2'),
      element.querySelector?.('.RightDetails h2'),
      element.querySelector?.('img[alt]'),
      document.querySelector('.GameName'),
    ];

    for (const node of candidates) {
      const text = normalizeText(node?.textContent || node?.getAttribute?.('alt') || '');
      if (text) {
        return text;
      }
    }

    return '';
  }

  function clearPickerTrackedState(li) {
    delete li.dataset.bfTrackedAccount;

    const hint = li.querySelector('.bf-recorded-hint');
    if (hint) {
      hint.remove();
    }
  }

  function markPickerAsTracked(li, accountId) {
    const mapping = state.mappings[accountId];
    if (!mapping) {
      clearPickerTrackedState(li);
      return;
    }

    const accountNode = li.querySelector('.Account');
    const displayName = mapping.alias || mapping.detectedName || '已記錄帳號';
    const nextText = `已記錄名稱：${displayName}`;
    const nextTitle = `已記錄名稱：${displayName}（ID ${accountId}），之後會顯示在快速啟動`;

    if (li.dataset.bfTrackedAccount !== accountId) {
      li.dataset.bfTrackedAccount = accountId;
    }

    if (li.title !== nextTitle) {
      li.title = nextTitle;
    }

    let hint = li.querySelector('.bf-recorded-hint');
    if (!hint) {
      hint = document.createElement('div');
      hint.className = 'bf-recorded-hint';
    }

    if (accountNode && hint.previousElementSibling !== accountNode) {
      accountNode.insertAdjacentElement('afterend', hint);
    } else if (!hint.parentElement) {
      li.appendChild(hint);
    }

    if (hint.textContent !== nextText) {
      hint.textContent = nextText;
    }
  }

  function attachRenameButton(li, accountId) {
    if (state.mappings[accountId]) {
      markPickerAsTracked(li, accountId);
      return;
    }

    clearPickerTrackedState(li);
  }

  function ensureRecordButton() {
    const header = document.querySelector('#divServiceFamilyName') || document.querySelector('.MainHeader');
    const titleNode = header?.querySelector('h2') || document.querySelector('#h2ServiceFamilyName');
    if (!header || !titleNode) {
      return;
    }

    header.classList.add('bf-title-actions-host');

    let toolbar = header.querySelector('.bf-record-toolbar');
    if (!toolbar) {
      toolbar = document.createElement('div');
      toolbar.className = 'bf-record-toolbar';
    }

    if (toolbar.previousElementSibling !== titleNode) {
      titleNode.insertAdjacentElement('afterend', toolbar);
    }

    let button = toolbar.querySelector('.bf-record-button');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'bf-record-button';
      button.textContent = '記錄目前帳號';
      button.title = '把目前這個遊戲視窗裡的帳號名稱記錄下來';
      button.addEventListener('click', async (event) => {
        event.preventDefault();
        event.stopPropagation();
        await recordAccountsFromPicker();
      });
      toolbar.appendChild(button);
    }
  }

  async function recordAccountsFromPicker() {
    const rows = Array.from(document.querySelectorAll('#ulServiceAccountList li'));
    if (!rows.length) {
      showToast('目前找不到可記錄的帳號清單');
      return;
    }

    const gameTitle = getGameTitle(document.querySelector('#divServiceAccountList') || document.body);
    let savedCount = 0;

    for (const li of rows) {
      const accountNode = li.querySelector('.Account');
      const onclickText = li.getAttribute('onclick') || accountNode?.getAttribute('onclick') || '';
      const accountId = getAccountKey(li, accountNode);
      const detectedName = normalizeText(
        accountNode?.getAttribute('name') || accountNode?.textContent || li.textContent || ''
      );

      if (!accountId || !detectedName) {
        debugWarn('Manual record skipped a row because key data is missing', {
          accountId,
          detectedName,
          onclickText,
        });
        continue;
      }

      const beforeSnapshot = JSON.stringify(state.mappings[accountId] || {});
      await saveDetectedAccount({
        accountId,
        detectedName,
        gameTitle,
        source: 'manual-record',
      });
      const afterSnapshot = JSON.stringify(state.mappings[accountId] || {});

      if (beforeSnapshot !== afterSnapshot) {
        savedCount += 1;
      }

      markPickerAsTracked(li, accountId);
    }

    await annotateQuickLaunch();
    debugLog('Manual record completed', {
      totalRows: rows.length,
      savedCount,
      gameTitle,
    });
    showToast(savedCount > 0 ? `已記錄 ${savedCount} 個帳號名稱` : '目前顯示的名稱已經是最新');
  }

  async function processAccountPicker() {
    const rows = document.querySelectorAll('#ulServiceAccountList li');
    if (!rows.length) {
      return;
    }

    ensureRecordButton();

    debugOnce(`picker:${location.href}:${rows.length}`, 'Detected account picker rows', {
      count: rows.length,
      href: location.href,
      inFrame: window.top !== window.self,
    });

    for (const li of rows) {
      const accountNode = li.querySelector('.Account');
      const onclickText = li.getAttribute('onclick') || accountNode?.getAttribute('onclick') || '';
      const accountId = getAccountKey(li, accountNode);
      const detectedName = normalizeText(
        accountNode?.getAttribute('name') || accountNode?.textContent || li.textContent || ''
      );

      if (!accountId || !detectedName) {
        debugWarn('Account picker row skipped because key data is missing', {
          accountId,
          detectedName,
          sn: accountNode?.getAttribute('sn'),
          id: accountNode?.getAttribute('id'),
          onclickText,
        });
        continue;
      }

      debugOnce(`picker-account:${accountId}`, 'Resolved picker account key', {
        accountId,
        detectedName,
        sn: accountNode?.getAttribute('sn'),
        id: accountNode?.getAttribute('id'),
      });

      attachRenameButton(li, accountId);
    }
  }

  async function annotateQuickLaunch() {
    const rows = getQuickLaunchRows();
    if (!rows.length) {
      return;
    }

    debugOnce(`quicklaunch:${location.href}:${rows.length}`, 'Detected quick launch rows', {
      count: rows.length,
      href: location.href,
      inFrame: window.top !== window.self,
    });

    for (const li of rows) {
      const onclickTexts = collectOnclickTexts(li);
      const quickLaunchMeta = onclickTexts.map((text) => parseQuickLaunchMeta(text)).find(Boolean) || null;
      const accountId =
        quickLaunchMeta?.accountId ||
        onclickTexts.map((text) => parseAccountId(text)).find(Boolean) ||
        '';

      if (!accountId && !quickLaunchMeta?.gameCode) {
        debugWarn('Quick launch row found but no usable metadata could be parsed', { onclickTexts });
        continue;
      }

      const mapping = findMappingForQuickLaunch(accountId, quickLaunchMeta);
      const resolvedAccountId = accountId || mapping?.accountId || '';

      if (quickLaunchMeta) {
        debugOnce(
          `quicklaunch-meta:${resolvedAccountId || quickLaunchMeta.gameCode}`,
          'Parsed quick launch metadata',
          quickLaunchMeta
        );
      }

      if (resolvedAccountId) {
        await saveDetectedAccount({
          accountId: resolvedAccountId,
          detectedName: mapping?.detectedName || state.mappings[resolvedAccountId]?.detectedName || '',
          gameTitle: getGameTitle(li),
          source: state.mappings[resolvedAccountId]?.source || 'quick-launch',
          gameCode: quickLaunchMeta?.gameCode || mapping?.gameCode || '',
          serverCode: quickLaunchMeta?.serverCode || mapping?.serverCode || '',
        });
      }

      const currentMapping = resolvedAccountId ? state.mappings[resolvedAccountId] || mapping : mapping;
      const target =
        li.querySelector('.RightDetails') ||
        li.querySelector('.DetailsPaneRight') ||
        li.querySelector('.Extra') ||
        li.querySelector('.StartButtonSmall') ||
        li;

      let badge = li.querySelector('.bf-quicklaunch-alias');
      if (!currentMapping?.alias) {
        if (badge) {
          badge.remove();
        }
        debugOnce(
          `quicklaunch-missing:${resolvedAccountId || quickLaunchMeta?.gameCode || 'unknown'}`,
          'No alias found for quick launch account yet',
          {
            accountId: resolvedAccountId,
            onclickTexts,
            gameCode: quickLaunchMeta?.gameCode || '',
          }
        );
        continue;
      }

      if (!badge) {
        badge = document.createElement('div');
        badge.className = 'bf-quicklaunch-alias';
        target.appendChild(badge);
      }

      const badgeText = `帳號：${currentMapping.alias}`;
      const badgeTitle = `Account ID: ${resolvedAccountId || '未解析'}${currentMapping.gameCode ? ` · Game: ${currentMapping.gameCode}` : ''}`;

      if (badge.textContent !== badgeText) {
        badge.textContent = badgeText;
      }

      if (badge.title !== badgeTitle) {
        badge.title = badgeTitle;
      }

      li.dataset.bfAccountId = resolvedAccountId;
      li.dataset.bfGameCode = currentMapping.gameCode || quickLaunchMeta?.gameCode || '';

      debugOnce(
        `quicklaunch-annotated:${resolvedAccountId || currentMapping.gameCode || currentMapping.alias}`,
        'Annotated quick launch alias',
        {
          accountId: resolvedAccountId,
          alias: currentMapping.alias,
          gameCode: currentMapping.gameCode || quickLaunchMeta?.gameCode || '',
        }
      );
    }
  }

  function renderAll() {
    annotateQuickLaunch();
  }

  function scheduleScan(reason = 'unknown') {
    window.clearTimeout(state.scanTimer);
    state.scanTimer = window.setTimeout(async () => {
      if (state.scanInProgress) {
        state.pendingScan = true;
        debugLog('Scan requested while another scan is still running', { reason, href: location.href });
        return;
      }

      state.scanInProgress = true;
      state.scanCount += 1;
      const currentScan = state.scanCount;

      debugLog('Running scan cycle', {
        scanCount: currentScan,
        reason,
        href: location.href,
        inFrame: window.top !== window.self,
      });

      try {
        await processAccountPicker();
        await annotateQuickLaunch();
        debugLog('Finished scan cycle', {
          scanCount: currentScan,
          reason,
          mappings: Object.keys(state.mappings).length,
        });
      } finally {
        state.scanInProgress = false;

        if (state.pendingScan) {
          state.pendingScan = false;
          scheduleScan('pending');
        }
      }
    }, 160);
  }

  async function init() {
    await loadMappings();
    window.__beanfunAliasHelperState = state;
    debugLog('Script initialized', {
      href: location.href,
      inFrame: window.top !== window.self,
      savedMappings: Object.keys(state.mappings).length,
    });
    scheduleScan('init');
    window.setTimeout(() => scheduleScan('init-followup'), 600);

    document.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }

      const relevantTrigger = target.closest(
        '.StartButtonSmall, .StartButtonSmall input, input[onclick*="WebTrendCounter"], #BF_divActionBar, #BF_divPopWindow, #BF_divPopWindow #divDashBoard, #BF_divActionBar #divDashBoard'
      );

      if (!relevantTrigger) {
        return;
      }

      const reason = relevantTrigger.matches('#BF_divActionBar, #BF_divPopWindow, #divDashBoard')
        ? 'quick-launch-open'
        : 'start-button-click';

      scheduleScan(reason);
      window.setTimeout(() => scheduleScan(`${reason}-followup`), 500);
    }, true);

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || !changes[STORAGE_KEY]) {
        return;
      }

      state.mappings = sanitizeMappings(changes[STORAGE_KEY].newValue || {});
      renderAll();
    });
  }

  init().catch((error) => {
    console.error('[Beanfun Alias Helper] initialization failed', error);
  });
})();
