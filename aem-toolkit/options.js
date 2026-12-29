const modeGroup = document.getElementById('modeGroup');
const themeGroup = document.getElementById('themeGroup');
const statusEl = document.getElementById('status');
const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');

let statusTimer = null;

function showSaved() {
  statusEl.textContent = 'Saved';
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { statusEl.textContent = ''; }, 1400);
}

function applyTheme(theme) {
  const value = theme === 'dark' || theme === 'light' ? theme : 'system';
  colorSchemeMeta.content = value === 'system' ? 'light dark' : value;
  try {
    if (value === 'system') localStorage.removeItem('color-scheme');
    else localStorage.setItem('color-scheme', value);
  } catch {
    // Ignore storage access errors.
  }
  themeGroup.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.theme === value));
  });
}

function applyMode(separateWindow) {
  const mode = separateWindow ? 'window' : 'sidepanel';
  modeGroup.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.mode === mode));
  });
}

async function init() {
  const { separateWindow = false, colorScheme = 'system' } = await chrome.storage.local.get({
    separateWindow: false,
    colorScheme: 'system'
  });
  applyMode(Boolean(separateWindow));
  applyTheme(colorScheme);
}

modeGroup.addEventListener('click', async (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  const separateWindow = btn.dataset.mode === 'window';
  applyMode(separateWindow);
  await chrome.storage.local.set({ separateWindow });
  showSaved();
});

themeGroup.addEventListener('click', async (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  const theme = btn.dataset.theme;
  applyTheme(theme);
  await chrome.storage.local.set({ colorScheme: theme });
  showSaved();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (changes.separateWindow) applyMode(Boolean(changes.separateWindow.newValue));
  if (changes.colorScheme) applyTheme(changes.colorScheme.newValue || 'system');
});

init();
