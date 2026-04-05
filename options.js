const STORAGE_KEY = 'beanfunAccountMappings';

const table = document.getElementById('table');
const tableBody = document.getElementById('tableBody');
const emptyState = document.getElementById('emptyState');
const reloadButton = document.getElementById('reloadButton');
const clearAllButton = document.getElementById('clearAllButton');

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

function sortedItems(mappings) {
  return Object.values(mappings).sort((left, right) => {
    return new Date(right.updatedAt || 0).getTime() - new Date(left.updatedAt || 0).getTime();
  });
}

function createCell(text) {
  const cell = document.createElement('td');
  cell.textContent = text;
  return cell;
}

function createActionButton(action, accountId, label) {
  const button = document.createElement('button');
  button.className = 'secondary';
  button.dataset.action = action;
  button.dataset.id = accountId;
  button.textContent = label;
  return button;
}

function render(mappings) {
  const items = sortedItems(mappings);
  tableBody.innerHTML = '';
  const hasItems = items.length > 0;
  table.hidden = !hasItems;
  emptyState.hidden = hasItems;

  for (const item of items) {
    const row = document.createElement('tr');

    row.appendChild(createCell(item.alias || item.detectedName || '未命名帳號'));

    const idCell = document.createElement('td');
    idCell.appendChild(document.createTextNode(item.accountId));
    idCell.appendChild(document.createElement('br'));
    const small = document.createElement('small');
    small.textContent = `Game: ${item.gameCode || '未記錄'}${item.serverCode ? ` / ${item.serverCode}` : ''}`;
    idCell.appendChild(small);
    row.appendChild(idCell);

    row.appendChild(createCell(item.gameTitle || '未記錄'));
    row.appendChild(createCell(item.updatedAt ? new Date(item.updatedAt).toLocaleString() : '未記錄'));

    const actionsCell = document.createElement('td');
    actionsCell.appendChild(createActionButton('rename', item.accountId, '重新命名'));
    actionsCell.appendChild(document.createTextNode(' '));
    actionsCell.appendChild(createActionButton('delete', item.accountId, '刪除'));
    row.appendChild(actionsCell);

    tableBody.appendChild(row);
  }
}

async function refresh() {
  render(await getMappings());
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

reloadButton.addEventListener('click', refresh);
clearAllButton.addEventListener('click', async () => {
  if (!window.confirm('確定要清空所有綁定資料嗎？')) {
    return;
  }

  await saveMappings({});
  await refresh();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes[STORAGE_KEY]) {
    render(sanitizeMappings(changes[STORAGE_KEY].newValue || {}));
  }
});

document.addEventListener('DOMContentLoaded', refresh);
