// Always open AEM Toolkit as a real standalone browser window.
// Do not use chrome.sidePanel: it keeps the UI attached to the current page.
let toolkitWindowId = null;
const toolkitPage = chrome.runtime.getURL('sidepanel/sidepanel.html');
const defaultSettings = { separateWindow: true };

async function findExistingToolkitWindow() {
  const windows = await chrome.windows.getAll({ populate: true });
  return windows.find((win) => win.tabs?.some((tab) => tab.url?.startsWith(toolkitPage))) || null;
}

chrome.action.onClicked.addListener(async (sourceTab) => {
  const settings = await chrome.storage.local.get(defaultSettings);
  if (!settings.separateWindow) {
    await chrome.sidePanel.open({ windowId: sourceTab.windowId });
    return;
  }

  const url = `${toolkitPage}?tabId=${encodeURIComponent(sourceTab?.id || '')}`;

  let existing = null;
  if (toolkitWindowId !== null) {
    try {
      existing = await chrome.windows.get(toolkitWindowId, { populate: true });
    } catch {
      toolkitWindowId = null;
    }
  }
  existing ||= await findExistingToolkitWindow();

  if (existing?.id) {
    toolkitWindowId = existing.id;
    const toolkitTab = existing.tabs?.find((tab) => tab.url?.startsWith(toolkitPage));
    if (toolkitTab?.id) await chrome.tabs.update(toolkitTab.id, { url });
    await chrome.windows.update(existing.id, { focused: true, state: 'normal' });
    return;
  }

  const created = await chrome.windows.create({
    url,
    type: 'popup',
    width: 560,
    height: 860,
    focused: true
  });
  toolkitWindowId = created.id;
});

chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === toolkitWindowId) toolkitWindowId = null;
});

chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.local.get(defaultSettings);
  await chrome.storage.local.set({ separateWindow: current.separateWindow });
});
