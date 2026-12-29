const checkbox = document.getElementById('separateWindow');
const status = document.getElementById('status');

chrome.storage.local.get({ separateWindow: true }).then(({ separateWindow }) => {
  checkbox.checked = separateWindow;
});

checkbox.addEventListener('change', async () => {
  await chrome.storage.local.set({ separateWindow: checkbox.checked });
  status.textContent = 'Saved';
  setTimeout(() => { status.textContent = ''; }, 1400);
});
