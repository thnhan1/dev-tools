// Open AEM Toolkit in a standalone popup window so it is not attached to a page.
let toolkitWindowId = null;

chrome.action.onClicked.addListener(async (tab) => {
  const url = chrome.runtime.getURL(`sidepanel/sidepanel.html?tabId=${tab?.id || ''}`);

  if (toolkitWindowId !== null) {
    try {
      await chrome.windows.update(toolkitWindowId, { focused: true });
      return;
    } catch {
      toolkitWindowId = null;
    }
  }

  const win = await chrome.windows.create({
    url,
    type: 'popup',
    width: 520,
    height: 820,
    focused: true
  });
  toolkitWindowId = win.id;
});

chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === toolkitWindowId) toolkitWindowId = null;
});
