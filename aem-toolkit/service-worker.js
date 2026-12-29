const TOOLKIT_PAGE = chrome.runtime.getURL('sidepanel/sidepanel.html');
const DEFAULT_SETTINGS = { separateWindow: false };

async function syncPanelBehavior(separateWindow) {
  const value = typeof separateWindow === 'boolean'
    ? separateWindow
    : (await chrome.storage.local.get(DEFAULT_SETTINGS)).separateWindow;
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: !value });
}

async function findExistingToolkitWindow() {
  const windows = await chrome.windows.getAll({ populate: true, windowTypes: ['popup'] });
  return windows.find((win) => win.tabs?.some((tab) => tab.url?.startsWith(TOOLKIT_PAGE))) || null;
}

async function closeExistingToolkitWindow() {
  const existing = await findExistingToolkitWindow();
  if (existing?.id) {
    try {
      await chrome.windows.remove(existing.id);
    } catch {
      // Window may already be closed.
    }
  }
}

async function openOrFocusToolkitWindow(sourceTabId, sourceWindowId) {
  const params = new URLSearchParams({ mode: 'window' });
  if (sourceTabId) params.set('tabId', String(sourceTabId));
  if (sourceWindowId) params.set('windowId', String(sourceWindowId));
  const url = `${TOOLKIT_PAGE}?${params.toString()}`;

  const existing = await findExistingToolkitWindow();
  if (existing?.id) {
    const toolkitTab = existing.tabs?.find((tab) => tab.url?.startsWith(TOOLKIT_PAGE));
    if (toolkitTab?.id) {
      try {
        await chrome.tabs.sendMessage(toolkitTab.id, {
          type: 'AEM_SWITCH_TARGET_TAB',
          tabId: sourceTabId || null,
          windowId: sourceWindowId || null
        });
      } catch {
        await chrome.tabs.update(toolkitTab.id, { url });
      }
    }
    await chrome.windows.update(existing.id, { focused: true, state: 'normal' });
    return;
  }

  await chrome.windows.create({
    url,
    type: 'popup',
    width: 480,
    height: 820,
    focused: true
  });
}

// Only fires when openPanelOnActionClick is false (Separate Window mode).
chrome.action.onClicked.addListener(async (sourceTab) => {
  const { separateWindow } = await chrome.storage.local.get(DEFAULT_SETTINGS);
  if (!separateWindow) {
    // Re-sync behavior in case it drifted.
    await syncPanelBehavior(false);
    return;
  }
  await openOrFocusToolkitWindow(sourceTab?.id || null, sourceTab?.windowId || null);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;

  if (msg.type === 'AEM_OPEN_SEPARATE_WINDOW') {
    (async () => {
      await chrome.storage.local.set({ separateWindow: true });
      await syncPanelBehavior(true);
      await openOrFocusToolkitWindow(msg.tabId || null, msg.windowId || null);
      sendResponse({ ok: true });
    })().catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  return false;
});

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName !== 'local' || !changes.separateWindow) return;
  const separateWindow = Boolean(changes.separateWindow.newValue);
  await syncPanelBehavior(separateWindow);
  if (!separateWindow) {
    await closeExistingToolkitWindow();
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.local.get(DEFAULT_SETTINGS);
  await chrome.storage.local.set({ separateWindow: Boolean(current.separateWindow) });
  await syncPanelBehavior(Boolean(current.separateWindow));
});

chrome.runtime.onStartup.addListener(async () => {
  await syncPanelBehavior();
});

// Keep panel behavior synced whenever the service worker wakes up.
syncPanelBehavior().catch(() => {});
