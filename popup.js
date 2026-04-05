const STORAGE_KEY = 'beanfunAccountMappings';

const listElement = document.getElementById('list');
const emptyStateElement = document.getElementById('emptyState');
const refreshButton = document.getElementById('refreshButton');
const clearButton = document.getElementById('clearButton');

function normalizeText(value = '') {
  return String(value).replace(/\s+/g, ' ').trim();
}

function sanitizeMappings(rawMappings) {
  const next = {};

  for (const [accountId, value] of Object.entries(rawMappings || {})) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      continue;
    }

    const cleanedAccountId = normalizeText(value.accountId || accountId);
    if (!cleanedAccountId) {
      continue;
    }

    next[cleanedAccountId] = {
      ...value,
      accountId: cleanedAccountId,
      alias: normalizeText(value.alias || ''),
      detectedName: normalizeText(value.detectedName || ''),
      gameTitle: normalizeText(value.gameTitle || ''),
      gameCode: normalizeText(value.gameCode || ''),
      serverCode: normalizeText(value.serverCode || ''),
      updatedAt: normalizeText(value.updatedAt || ''),
    };
  }

  return next;
}

async function getMappings() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return sanitizeMappings(result[STORAGE_KEY] || {});
}

async function saveMappings(mappings) {
  await chrome.storage.local.set({ [STORAGE_KEY]: sanitizeMappings(mappings) });
}

function sortMappings(mappings) {
  return Object.values(mappings).sort((left, right) => {
    return new Date(right.updatedAt || 0).getTime() - new Date(left.updatedAt || 0).getTime();
  });
}

function appendMetaLine(container, text) {
  const meta = document.createElement('div');
  meta.className = 'meta';
  meta.textContent = text;
  container.appendChild(meta);
}

function createActionButton(action, accountId, label) {
  const button = document.createElement('button');
  button.className = 'secondary';
  button.dataset.action = action;
  button.dataset.id = accountId;
  button.textContent = label;
  return button;
}

function renderList(mappings) {
  const items = sortMappings(mappings);
  listElement.innerHTML = '';
  emptyStateElement.hidden = items.length > 0;

  for (const item of items) {
    const card = document.createElement('div');
    card.className = 'item';

    const title = document.createElement('strong');
    title.textContent = item.alias || item.detectedName || '未命名帳號';
    card.appendChild(title);

    appendMetaLine(card, `ID：${item.accountId}`);
    appendMetaLine(card, `遊戲：${item.gameTitle || '未記錄'}`);
    appendMetaLine(card, `遊戲代碼：${item.gameCode || '未記錄'}${item.serverCode ? ` / ${item.serverCode}` : ''}`);
    appendMetaLine(card, `最近更新：${item.updatedAt ? new Date(item.updatedAt).toLocaleString() : '未記錄'}`);

    const actions = document.createElement('div');
    actions.className = 'actions';
    actions.appendChild(createActionButton('rename', item.accountId, '重新命名'));
    actions.appendChild(createActionButton('delete', item.accountId, '刪除'));
    card.appendChild(actions);

    listElement.appendChild(card);
  }
}

async function refresh() {
  const mappings = await getMappings();
  renderList(mappings);
}

document.addEventListener('click', async (event) => {
  const target = event.target;
  if (!(target instanceof HTMLButtonElement)) {
    return;
  }

  const action = target.dataset.action;
  const accountId = target.dataset.id;

  if (action === 'rename' && accountId) {
    const mappings = await getMappings();
    const current = mappings[accountId];
    const value = window.prompt('請輸入新的顯示名稱：', current?.alias || current?.detectedName || '');
    if (!value) {
      return;
    }

    mappings[accountId] = {
      ...current,
      alias: normalizeText(value),
      updatedAt: new Date().toISOString(),
    };

    await saveMappings(mappings);
    await refresh();
    return;
  }

  if (action === 'delete' && accountId) {
    const mappings = await getMappings();
    delete mappings[accountId];
    await saveMappings(mappings);
    await refresh();
  }
});

refreshButton.addEventListener('click', refresh);
clearButton.addEventListener('click', async () => {
  if (!window.confirm('確定要刪除所有已記錄的帳號資料嗎？')) {
    return;
  }

  await saveMappings({});
  await refresh();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes[STORAGE_KEY]) {
    renderList(sanitizeMappings(changes[STORAGE_KEY].newValue || {}));
  }
});

document.addEventListener('DOMContentLoaded', refresh);
