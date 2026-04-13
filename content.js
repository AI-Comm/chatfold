(() => {
  const HIDDEN_ATTR = 'data-chatgpt-collapser-hidden';
  const PLACEHOLDER_ATTR = 'data-chatgpt-collapser-placeholder';
  const BADGE_ID = 'chatgpt-collapser-badge';
  const STYLE_ID = 'chatgpt-collapser-styles';
  const STORAGE_DEFAULTS = Object.freeze({ keepCount: 20, autoMode: false });
  const VALID_MESSAGE_TYPES = new Set([
    'COLLAPSE_OLDER_MESSAGES',
    'RESTORE_ALL_MESSAGES',
    'SETTINGS_UPDATED',
  ]);
  const LOG_PREFIX = '[ChatGPT Collapser]';

  let observer = null;
  let observeRoot = null;
  let debounceTimer = null;
  let autoMode = false;
  let keepCount = STORAGE_DEFAULTS.keepCount;
  let isApplyingCollapse = false;

  function log(...args) {
    console.log(LOG_PREFIX, ...args);
  }

  function normalizeKeepCount(value, fallback = STORAGE_DEFAULTS.keepCount) {
    const num = Number(value);
    if (!Number.isInteger(num)) return fallback;
    return Math.max(2, Math.min(300, num));
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      [${PLACEHOLDER_ATTR}="true"] {
        margin: 8px 0;
        padding: 8px 10px;
        border: 1px solid #d0d7de;
        border-radius: 8px;
        font-size: 12px;
        background: rgba(127, 127, 127, 0.08);
      }
      [${PLACEHOLDER_ATTR}="true"] button {
        margin-left: 8px;
        padding: 3px 8px;
        cursor: pointer;
      }
      [${HIDDEN_ATTR}="true"] {
        display: none !important;
      }
      #${BADGE_ID} {
        position: fixed;
        top: 12px;
        right: 12px;
        z-index: 2147483647;
        max-width: 220px;
        padding: 8px 10px;
        border-radius: 10px;
        background: rgba(17, 24, 39, 0.88);
        color: #fff;
        font: 12px/1.4 Arial, sans-serif;
        box-shadow: 0 6px 18px rgba(0, 0, 0, 0.2);
        pointer-events: none;
        white-space: pre-line;
        opacity: 0.9;
      }
      #${BADGE_ID}[data-state="error"] {
        background: rgba(180, 35, 24, 0.92);
      }
      #${BADGE_ID}[data-state="ok"] {
        background: rgba(17, 24, 39, 0.88);
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function ensureBadge() {
    let badge = document.getElementById(BADGE_ID);
    if (badge) return badge;

    badge = document.createElement('div');
    badge.id = BADGE_ID;
    badge.setAttribute('data-state', 'ok');
    badge.textContent = 'Collapser 연결됨';
    (document.body || document.documentElement).appendChild(badge);
    return badge;
  }

  function updateBadge(message, state = 'ok') {
    const badge = ensureBadge();
    badge.setAttribute('data-state', state);
    badge.textContent = message;
  }

  function getConversationRoot() {
    return document.querySelector('main');
  }

  function getRoleNodes(root) {
    if (!root) return [];
    return Array.from(root.querySelectorAll('[data-message-author-role]'));
  }

  function makeRoleCountCounter() {
    const cache = new WeakMap();
    return function countRoleDescendants(node) {
      if (!node) return 0;
      if (cache.has(node)) return cache.get(node);
      const count = node.querySelectorAll('[data-message-author-role]').length;
      cache.set(node, count);
      return count;
    };
  }

  function findTurnContainer(roleNode, root, countRoleDescendants) {
    let current = roleNode;
    let best = roleNode;

    while (current.parentElement && current.parentElement !== root) {
      const parent = current.parentElement;
      if (parent.hasAttribute(PLACEHOLDER_ATTR)) break;
      if (countRoleDescendants(parent) !== 1) break;
      best = parent;
      current = parent;
    }

    return best;
  }

  function getConversationNodes() {
    const root = getConversationRoot();
    if (!root) {
      return { root: null, roleNodes: [], turnNodes: [] };
    }

    const roleNodes = getRoleNodes(root).filter((node) => !node.closest(`[${PLACEHOLDER_ATTR}="true"]`));
    const countRoleDescendants = makeRoleCountCounter();
    const seen = new Set();
    const turnNodes = [];

    for (const roleNode of roleNodes) {
      const turnNode = findTurnContainer(roleNode, root, countRoleDescendants);
      if (!turnNode || seen.has(turnNode)) continue;
      seen.add(turnNode);
      turnNodes.push(turnNode);
    }

    return { root, roleNodes, turnNodes };
  }

  function removeExistingPlaceholders() {
    const root = getConversationRoot() || document;
    root.querySelectorAll(`[${PLACEHOLDER_ATTR}="true"]`).forEach((el) => el.remove());
  }

  function pauseObserver() {
    if (observer) observer.disconnect();
  }

  function resumeObserver() {
    if (!observer || !autoMode || !observeRoot) return;
    observer.observe(observeRoot, { childList: true, subtree: true });
  }

  function restoreAllMessagesInternal() {
    const root = getConversationRoot() || document;
    const hidden = root.querySelectorAll(`[${HIDDEN_ATTR}="true"]`);
    hidden.forEach((node) => {
      node.removeAttribute(HIDDEN_ATTR);
    });
    removeExistingPlaceholders();
    return hidden.length;
  }

  function makePlaceholder(hiddenNodes, anchorNode) {
    if (!hiddenNodes.length || !anchorNode?.parentNode) return;

    const placeholder = document.createElement('div');
    placeholder.setAttribute(PLACEHOLDER_ATTR, 'true');
    placeholder.textContent = `이전 메시지 ${hiddenNodes.length}개가 숨겨졌습니다.`;

    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '펼치기';
    button.addEventListener('click', () => {
      hiddenNodes.forEach((node) => node.removeAttribute(HIDDEN_ATTR));
      placeholder.remove();
      updateBadge(`복원 완료\n복원 ${hiddenNodes.length}개`, 'ok');
      log('Expanded hidden nodes from placeholder.', { restored: hiddenNodes.length });
    });

    placeholder.appendChild(button);
    anchorNode.parentNode.insertBefore(placeholder, anchorNode);
  }

  function collapseOlderMessages(countToKeep) {
    const safeKeepCount = normalizeKeepCount(countToKeep, keepCount);
    const { root, roleNodes, turnNodes } = getConversationNodes();

    pauseObserver();
    isApplyingCollapse = true;
    try {
      restoreAllMessagesInternal();

      if (!root) {
        updateBadge('main을 찾지 못했습니다.', 'error');
        return { ok: false, error: 'Conversation root not found' };
      }

      if (turnNodes.length <= safeKeepCount) {
        updateBadge(`숨길 턴 없음\n감지 ${turnNodes.length}개`, 'ok');
        log('Nothing to hide.', { roleCount: roleNodes.length, turnCount: turnNodes.length, keepCount: safeKeepCount });
        return {
          ok: true,
          hiddenCount: 0,
          totalCount: turnNodes.length,
          roleCount: roleNodes.length,
          keepCount: safeKeepCount,
        };
      }

      const hiddenNodes = turnNodes.slice(0, turnNodes.length - safeKeepCount);
      const firstVisibleNode = turnNodes[turnNodes.length - safeKeepCount];

      hiddenNodes.forEach((node) => {
        node.setAttribute(HIDDEN_ATTR, 'true');
      });

      makePlaceholder(hiddenNodes, firstVisibleNode);
      updateBadge(`접기 완료\n턴 ${turnNodes.length}개 중 ${hiddenNodes.length}개 숨김`, 'ok');
      log('Collapsed older nodes.', {
        roleCount: roleNodes.length,
        turnCount: turnNodes.length,
        hiddenCount: hiddenNodes.length,
        keepCount: safeKeepCount,
      });

      return {
        ok: true,
        hiddenCount: hiddenNodes.length,
        totalCount: turnNodes.length,
        roleCount: roleNodes.length,
        keepCount: safeKeepCount,
      };
    } finally {
      isApplyingCollapse = false;
      resumeObserver();
    }
  }

  function restoreAllMessages() {
    pauseObserver();
    try {
      const restoredCount = restoreAllMessagesInternal();
      updateBadge(`복원 완료\n복원 ${restoredCount}개`, 'ok');
      log('Restored all hidden nodes.', { restoredCount });
      return { ok: true, restoredCount };
    } finally {
      resumeObserver();
    }
  }

  function shouldIgnoreMutation(mutation) {
    const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
    return nodes.every((node) => {
      if (!(node instanceof Element)) return true;
      if (node.id === STYLE_ID || node.id === BADGE_ID) return true;
      if (node.hasAttribute(PLACEHOLDER_ATTR)) return true;
      return Boolean(
        node.closest(`[${PLACEHOLDER_ATTR}="true"]`) ||
        node.closest(`#${BADGE_ID}`)
      );
    });
  }

  function scheduleAutoCollapse() {
    if (!autoMode || isApplyingCollapse) return;
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      collapseOlderMessages(keepCount);
    }, 1500);
  }

  async function loadSettings() {
    const stored = await chrome.storage.local.get(STORAGE_DEFAULTS);
    keepCount = normalizeKeepCount(stored.keepCount, STORAGE_DEFAULTS.keepCount);
    autoMode = Boolean(stored.autoMode);
  }

  function startObserver() {
    pauseObserver();
    observeRoot = getConversationRoot();
    if (!observeRoot) {
      updateBadge('main 대기 중...', 'ok');
      window.setTimeout(startObserver, 1000);
      return;
    }

    observer = new MutationObserver((mutations) => {
      if (!autoMode || isApplyingCollapse) return;
      const hasMeaningfulMutation = mutations.some((mutation) => !shouldIgnoreMutation(mutation));
      if (hasMeaningfulMutation) {
        scheduleAutoCollapse();
      }
    });

    resumeObserver();
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message.type !== 'string' || !VALID_MESSAGE_TYPES.has(message.type)) {
      sendResponse({ ok: false, error: 'Invalid message' });
      return false;
    }

    if (message.type === 'COLLAPSE_OLDER_MESSAGES') {
      keepCount = normalizeKeepCount(message.keepCount, keepCount);
      sendResponse(collapseOlderMessages(keepCount));
      return true;
    }

    if (message.type === 'RESTORE_ALL_MESSAGES') {
      sendResponse(restoreAllMessages());
      return true;
    }

    if (message.type === 'SETTINGS_UPDATED') {
      keepCount = normalizeKeepCount(message.keepCount, keepCount);
      autoMode = Boolean(message.autoMode);
      startObserver();
      if (autoMode) {
        scheduleAutoCollapse();
      }
      updateBadge(`설정 반영\n최근 ${keepCount}개 유지`, 'ok');
      sendResponse({ ok: true, keepCount, autoMode });
      return true;
    }

    sendResponse({ ok: false, error: 'Unhandled message' });
    return false;
  });

  async function init() {
    injectStyles();
    ensureBadge();
    await loadSettings();
    startObserver();
    updateBadge(`Collapser 연결됨\n최근 ${keepCount}개 유지`, 'ok');
    log('Initialized.', { keepCount, autoMode });
    if (autoMode) {
      collapseOlderMessages(keepCount);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      init().catch((error) => {
        updateBadge('초기화 오류', 'error');
        log('Initialization failed.', error);
      });
    }, { once: true });
  } else {
    init().catch((error) => {
      updateBadge('초기화 오류', 'error');
      log('Initialization failed.', error);
    });
  }
})();
