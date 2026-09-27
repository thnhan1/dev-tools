chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "redirect-freedium",
    title: "Redirect to Freedium",
    contexts: ["page", "link"]
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "redirect-freedium") {
    const rawUrl = info.linkUrl || info.pageUrl || (tab && tab.url);
    if (!rawUrl) return;

    let targetUrl = rawUrl;
    if (!/^https?:\/\//i.test(targetUrl)) {
      targetUrl = "https://" + targetUrl;
    }

    const freediumUrl = `https://freedium-mirror.cfd/${targetUrl}`;

    if (info.linkUrl) {
      chrome.tabs.create({ url: freediumUrl });
    } else if (tab && tab.id) {
      chrome.tabs.update(tab.id, { url: freediumUrl });
    } else {
      chrome.tabs.create({ url: freediumUrl });
    }
  }
});
