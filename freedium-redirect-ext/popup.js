document.addEventListener('DOMContentLoaded', () => {
  const urlInput = document.getElementById('url');
  const redirectBtn = document.getElementById('redirect');

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0] && tabs[0].url) {
      urlInput.value = tabs[0].url;
    }
  });

  function doRedirect() {
    const rawUrl = urlInput.value.trim();
    if (!rawUrl) return;

    let targetUrl = rawUrl;
    if (!/^https?:\/\//i.test(targetUrl)) {
      targetUrl = 'https://' + targetUrl;
    }

    const freediumUrl = `https://freedium-mirror.cfd/${targetUrl}`;

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        chrome.tabs.update(tabs[0].id, { url: freediumUrl });
      } else {
        chrome.tabs.create({ url: freediumUrl });
      }
      window.close();
    });
  }

  redirectBtn.addEventListener('click', doRedirect);
  urlInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      doRedirect();
    }
  });
});
