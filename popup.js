const keepCountInput = document.getElementById('keepCount');
const autoModeInput = document.getElementById('autoMode');
const applyBtn = document.getElementById('applyBtn');
const restoreBtn = document.getElementById('restoreBtn');
const saveBtn = document.getElementById('saveBtn');
const statusEl = document.getElementById('status');

const STORAGE_DEFAULTS = Object.freeze({
  keepCount: 20,
  autoMode: false,
});

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.className = `status ${isError ? 'error' : 'ok'}`;
}

function normalizeKeepCount(value, fallback = STORAGE_DEFAULTS.keepCount) {
  const num = Number(value);
  if (!Number.isInteger(num)) return fallback;
  return Math.max(2, Math.min(300, num));
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

function formatCollapseStatus(response) {
  if (!response) return '이전 메시지를 접었습니다.';
  const total = Number(response.totalCount) || 0;
  const hidden = Number(response.hiddenCount) || 0;
  const keep = Number(response.keepCount) || normalizeKeepCount(keepCountInput.value);
  return `총 ${total}개 턴 중 ${hidden}개를 숨겼습니다.\n최근 ${keep}개만 표시합니다.`;
}

async function loadSettings() {
  const stored = await chrome.storage.local.get(STORAGE_DEFAULTS);
  keepCountInput.value = normalizeKeepCount(stored.keepCount);
  autoModeInput.checked = Boolean(stored.autoMode);
}

async function sendMessageToActiveTab(message) {
  const tab = await getActiveTab();
  if (!tab?.id) {
    throw new Error('활성 탭을 찾지 못했습니다.');
  }
  return chrome.tabs.sendMessage(tab.id, message);
}

async function saveSettings(pushToTab = true) {
  const keepCount = normalizeKeepCount(keepCountInput.value);
  const autoMode = Boolean(autoModeInput.checked);

  await chrome.storage.local.set({ keepCount, autoMode });
  keepCountInput.value = keepCount;

  if (!pushToTab) {
    setStatus('설정을 저장했습니다.');
    return;
  }

  try {
    await sendMessageToActiveTab({
      type: 'SETTINGS_UPDATED',
      keepCount,
      autoMode,
    });
    setStatus('설정을 저장했고 현재 탭에 반영했습니다.');
  } catch {
    setStatus('설정은 저장됐지만 현재 탭에서 확장이 응답하지 않습니다.\nChatGPT 탭을 열고 새로고침한 뒤 다시 시도하세요.', true);
  }
}

async function sendCommand(type) {
  const keepCount = normalizeKeepCount(keepCountInput.value);

  try {
    const response = await sendMessageToActiveTab({ type, keepCount });
    if (type === 'RESTORE_ALL_MESSAGES') {
      const restored = Number(response?.restoredCount) || 0;
      setStatus(`숨긴 메시지를 모두 복원했습니다.\n복원된 턴: ${restored}개`);
      return;
    }
    setStatus(formatCollapseStatus(response));
  } catch {
    setStatus('현재 탭에서 확장이 응답하지 않습니다.\nChatGPT 탭을 새로고침한 뒤 다시 시도하세요.', true);
  }
}

applyBtn.addEventListener('click', async () => {
  await saveSettings(false);
  await sendCommand('COLLAPSE_OLDER_MESSAGES');
});

restoreBtn.addEventListener('click', async () => {
  await sendCommand('RESTORE_ALL_MESSAGES');
});

saveBtn.addEventListener('click', async () => {
  await saveSettings(true);
});

loadSettings().catch(() => {
  setStatus('설정을 읽지 못했습니다.', true);
});
