// AEM Toolkit — Panel & Standalone Window Controller
const urlParams = new URLSearchParams(location.search);
const isWindowMode = urlParams.get('mode') === 'window';

let myWindowId = null;
let targetTabId = Number(urlParams.get('tabId')) || null;
let targetWindowId = Number(urlParams.get('windowId')) || null;
let currentTabId = null;
let currentReport = null;
let runtimeGlobals = null;
let currentInspectedDetail = null;
let activeTab = 'overview';

// Filter & Tool states
let componentKindFilter = 'all';
let componentViewMode = 'tree'; // 'tree' | 'grouped'
let clientlibFilter = 'aem';
let damFilter = 'all';
let overlayEnabled = false;
let gridEnabled = false;
let pickerEnabled = false;
const activeOutlineLayers = new Set(['core', 'xf', 'cf', 'eds', 'spa']);
let toastTimer = null;

// Sling state
let lastSlingFetch = null;
let lastHeadersResult = null;

const KIND_LABELS = {
  core: 'Core',
  xf: 'XF',
  cf: 'CF',
  grid: 'Grid',
  eds: 'EDS',
  spa: 'SPA',
  custom: 'Custom'
};

// DOM refs
const els = {
  colorSchemeMeta: document.querySelector('meta[name="color-scheme"]'),
  statusBadge: document.getElementById('statusBadge'),
  pageUrl: document.getElementById('pageUrl'),
  btnTheme: document.getElementById('btnTheme'),
  btnWindowMode: document.getElementById('btnWindowMode'),
  btnExport: document.getElementById('btnExport'),
  btnScan: document.getElementById('btnScan'),
  btnPick: document.getElementById('btnPick'),
  btnOverlay: document.getElementById('btnOverlay'),
  btnGrid: document.getElementById('btnGrid'),
  btnClearHighlight: document.getElementById('btnClearHighlight'),
  outlineLayerBar: document.getElementById('outlineLayerBar'),
  outlineLayerChips: document.getElementById('outlineLayerChips'),
  stateMessage: document.getElementById('stateMessage'),
  countComponents: document.getElementById('countComponents'),
  countClientlibs: document.getElementById('countClientlibs'),
  countDam: document.getElementById('countDam'),
  tabOverview: document.getElementById('tab-overview'),
  tabInspect: document.getElementById('tab-inspect'),
  tabComponents: document.getElementById('tab-components'),
  tabClientlibs: document.getElementById('tab-clientlibs'),
  tabDam: document.getElementById('tab-dam'),
  tabSling: document.getElementById('tab-sling'),
  inspectContainer: document.getElementById('inspectContainer'),
  componentSearch: document.getElementById('componentSearch'),
  componentFilters: document.getElementById('componentFilters'),
  componentViewMode: document.getElementById('componentViewMode'),
  componentShownCount: document.getElementById('componentShownCount'),
  componentList: document.getElementById('componentList'),
  clientlibSearch: document.getElementById('clientlibSearch'),
  clientlibFilters: document.getElementById('clientlibFilters'),
  clientlibList: document.getElementById('clientlibList'),
  damSearch: document.getElementById('damSearch'),
  damFilters: document.getElementById('damFilters'),
  damList: document.getElementById('damList'),
  toast: document.getElementById('toast')
};

// -----------------------------------------------------------------------------
// Theme (follows system by default; 2-state toggle overrides or reverts to system)
// -----------------------------------------------------------------------------
const darkMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

function applyColorScheme(scheme) {
  const normalized = scheme === 'dark' || scheme === 'light' ? scheme : 'system';
  els.colorSchemeMeta.content = normalized === 'system' ? 'light dark' : normalized;
  try {
    if (normalized === 'system') localStorage.removeItem('color-scheme');
    else localStorage.setItem('color-scheme', normalized);
  } catch {
    // Ignore storage access errors.
  }
}

async function toggleTheme() {
  const currentMeta = els.colorSchemeMeta.content;
  const systemDark = darkMediaQuery.matches;
  const renderedScheme = currentMeta === 'dark' || currentMeta === 'light'
    ? currentMeta
    : (systemDark ? 'dark' : 'light');
  const targetScheme = renderedScheme === 'dark' ? 'light' : 'dark';
  const systemScheme = systemDark ? 'dark' : 'light';
  const nextStored = targetScheme === systemScheme ? 'system' : targetScheme;

  applyColorScheme(nextStored);
  await chrome.storage.local.set({ colorScheme: nextStored });
  showToast(targetScheme === 'dark' ? 'Dark theme' : 'Light theme');
}

// -----------------------------------------------------------------------------
// Window Mode UI (Side Panel <-> Separate Window)
// -----------------------------------------------------------------------------
function initWindowModeButton() {
  const iconPopout = els.btnWindowMode.querySelector('.icon-popout');
  const iconDock = els.btnWindowMode.querySelector('.icon-dock');
  if (isWindowMode) {
    iconPopout.classList.add('hidden');
    iconDock.classList.remove('hidden');
    els.btnWindowMode.title = 'Dock to Chrome side panel';
    els.btnWindowMode.setAttribute('aria-label', 'Dock to Chrome side panel');
  } else {
    iconPopout.classList.remove('hidden');
    iconDock.classList.add('hidden');
    els.btnWindowMode.title = 'Open in separate window';
    els.btnWindowMode.setAttribute('aria-label', 'Open in separate window');
  }
}

async function switchWindowMode() {
  if (isWindowMode) {
    // Call sidePanel.open() synchronously BEFORE any await to preserve the user gesture.
    const openPromise = targetWindowId
      ? chrome.sidePanel.open({ windowId: targetWindowId })
      : Promise.resolve();
    await clearPageTools(currentTabId);
    await chrome.storage.local.set({ separateWindow: false });
    await openPromise.catch(() => {});
    window.close();
    return;
  }

  // Side Panel -> Separate Window
  await clearPageTools(currentTabId);
  const res = await chrome.runtime.sendMessage({
    type: 'AEM_OPEN_SEPARATE_WINDOW',
    tabId: currentTabId,
    windowId: targetWindowId || myWindowId
  });
  if (res?.ok) {
    window.close();
  } else {
    showToast('Could not open separate window');
  }
}

// -----------------------------------------------------------------------------
// Utilities
// -----------------------------------------------------------------------------
function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2000);
}

async function copyText(text, label = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label);
  } catch {
    showToast('Copy failed');
  }
}

function formatBytes(bytes) {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function createEl(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else {
      node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child == null) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function badgeForKind(kind) {
  const map = {
    core: ['Core', 'badge-blue'],
    xf: ['XF', 'badge-purple'],
    cf: ['CF', 'badge-teal'],
    grid: ['Grid', 'badge-neutral'],
    eds: ['EDS', 'badge-orange'],
    spa: ['SPA', 'badge-medium'],
    custom: ['Custom', 'badge-neutral'],
    dom: ['DOM', 'badge-neutral']
  };
  const [label, cls] = map[kind] || [kind, 'badge-neutral'];
  return createEl('span', { className: `badge ${cls}`, textContent: label });
}

function isInspectableUrl(url) {
  return typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'));
}

const SUPPORTS_CUSTOM_HIGHLIGHT =
  typeof CSS !== 'undefined' &&
  Boolean(CSS.highlights) &&
  typeof Highlight === 'function' &&
  typeof StaticRange === 'function';

const JSON_HIGHLIGHT_NAMES = [
  'json-key',
  'json-string',
  'json-number',
  'json-boolean',
  'json-null',
  'json-punctuation'
];

// Tracks StaticRange buckets per active <pre> node so disconnected nodes are pruned cleanly.
const jsonHighlightStore = new Map();
let highlightSyncScheduled = false;

function scheduleJsonHighlightSync() {
  if (!SUPPORTS_CUSTOM_HIGHLIGHT || highlightSyncScheduled) return;
  highlightSyncScheduled = true;
  queueMicrotask(() => {
    highlightSyncScheduled = false;
    const merged = Object.fromEntries(JSON_HIGHLIGHT_NAMES.map((n) => [n, []]));
    for (const [pre, buckets] of jsonHighlightStore.entries()) {
      if (!pre.isConnected) {
        jsonHighlightStore.delete(pre);
        continue;
      }
      for (const name of JSON_HIGHLIGHT_NAMES) {
        const list = buckets[name];
        if (list.length) merged[name].push(...list);
      }
    }
    for (const name of JSON_HIGHLIGHT_NAMES) {
      if (merged[name].length) {
        CSS.highlights.set(name, new Highlight(...merged[name]));
      } else {
        CSS.highlights.delete(name);
      }
    }
  });
}

function jsonCode(value, options = {}) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  const pre = createEl('pre', { className: `code-block json-code ${options.className || ''}` });
  const tokenRe = /("(?:\\.|[^"\\])*")(?=\s*:)|("(?:\\.|[^"\\])*")|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|(\btrue\b|\bfalse\b)|(\bnull\b)|(\{|\}|\[|\]|,|:)/g;

  // Fast path: Chromium/Edge native CSS Custom Highlight API (1 Text node + StaticRanges).
  if (SUPPORTS_CUSTOM_HIGHLIGHT) {
    const textNode = document.createTextNode(text);
    pre.appendChild(textNode);
    const buckets = Object.fromEntries(JSON_HIGHLIGHT_NAMES.map((n) => [n, []]));
    let match;
    while ((match = tokenRe.exec(text)) !== null) {
      const name = match[1]
        ? 'json-key'
        : match[2]
        ? 'json-string'
        : match[3]
        ? 'json-number'
        : match[4]
        ? 'json-boolean'
        : match[5]
        ? 'json-null'
        : 'json-punctuation';
      buckets[name].push(
        new StaticRange({
          startContainer: textNode,
          startOffset: match.index,
          endContainer: textNode,
          endOffset: tokenRe.lastIndex
        })
      );
    }
    jsonHighlightStore.set(pre, buckets);
    scheduleJsonHighlightSync();
    return pre;
  }

  // Fallback for browsers without CSS Custom Highlight API.
  let last = 0;
  let match;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) pre.appendChild(document.createTextNode(text.slice(last, match.index)));
    const cls = match[1]
      ? 'json-key'
      : match[2]
      ? 'json-string'
      : match[3]
      ? 'json-number'
      : match[4]
      ? 'json-boolean'
      : match[5]
      ? 'json-null'
      : 'json-punctuation';
    pre.appendChild(createEl('span', { className: cls, textContent: match[0] }));
    last = tokenRe.lastIndex;
  }
  if (last < text.length) pre.appendChild(document.createTextNode(text.slice(last)));
  return pre;
}

// -----------------------------------------------------------------------------
// Page Communication & Target Tab Resolution
// -----------------------------------------------------------------------------
function readMainWorldAemGlobals() {
  function safeClone(val, depth = 0, seen = new WeakSet()) {
    if (val === null || val === undefined) return val;
    if (typeof val !== 'object') return typeof val === 'function' ? '[Function]' : val;
    if (depth > 5) return '[MaxDepth]';
    if (seen.has(val)) return '[Circular]';
    seen.add(val);
    if (Array.isArray(val)) return val.slice(0, 60).map((item) => safeClone(item, depth + 1, seen));
    const out = {};
    for (const k of Object.keys(val).slice(0, 50)) {
      try {
        out[k] = safeClone(val[k], depth + 1, seen);
      } catch {
        out[k] = '[Unreadable]';
      }
    }
    return out;
  }

  let adobeDataLayerState = null;
  let adobeDataLayerRaw = null;
  let adobeDataLayerLength = 0;

  if (Array.isArray(window.adobeDataLayer)) {
    adobeDataLayerLength = window.adobeDataLayer.length;
    try {
      if (typeof window.adobeDataLayer.getState === 'function') {
        adobeDataLayerState = safeClone(window.adobeDataLayer.getState());
      }
    } catch {
      // ignore
    }
    adobeDataLayerRaw = safeClone(window.adobeDataLayer.slice(0, 30));
  }

  return {
    hasAdobeDataLayer: Array.isArray(window.adobeDataLayer),
    adobeDataLayerLength,
    adobeDataLayerState,
    adobeDataLayerRaw,
    hasGranite: Boolean(window.Granite),
    hasCQ: Boolean(window.CQ),
    hasSatellite: Boolean(window._satellite),
    satelliteEnv: window._satellite?.environment?.stage || null,
    hasAlloy: typeof window.alloy === 'function',
    hasDigitalData: Boolean(window.digitalData)
  };
}

async function getTargetTab() {
  if (!isWindowMode) {
    // Integrated Side Panel: always inspect the active tab of its own browser window.
    if (myWindowId == null) {
      const win = await chrome.windows.getCurrent();
      myWindowId = win?.id ?? null;
    }
    const query = myWindowId != null
      ? { active: true, windowId: myWindowId }
      : { active: true, currentWindow: true };
    const [tab] = await chrome.tabs.query(query);
    if (tab?.windowId) targetWindowId = tab.windowId;
    return tab || null;
  }

  // Separate Window: use pinned/active targetTabId if still open, else active tab in a normal window.
  if (targetTabId) {
    try {
      const tab = await chrome.tabs.get(targetTabId);
      if (tab && tab.windowId !== myWindowId) {
        targetWindowId = tab.windowId;
        return tab;
      }
    } catch {
      targetTabId = null;
    }
  }

  const normalWindows = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
  const preferred = normalWindows.find((w) => w.id === targetWindowId)
    || normalWindows.find((w) => w.focused)
    || normalWindows[0];
  const active = preferred?.tabs?.find((t) => t.active) || preferred?.tabs?.[0] || null;
  if (active) {
    targetTabId = active.id;
    targetWindowId = active.windowId;
  }
  return active;
}

async function ensureInspectorInjected(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content/inspector.js']
  });
}

async function sendToTab(tabId, message) {
  await ensureInspectorInjected(tabId);
  return chrome.tabs.sendMessage(tabId, message);
}

function showStateMessage(msg) {
  els.stateMessage.textContent = msg;
  els.stateMessage.classList.remove('hidden');
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
}

function hideStateMessage() {
  els.stateMessage.classList.add('hidden');
  setActiveTab(activeTab);
}

async function clearPageTools(tabId) {
  if (!tabId) return;
  const messages = [
    { type: 'AEM_TOGGLE_ALL_OVERLAY', enabled: false, items: [] },
    { type: 'AEM_TOGGLE_GRID_OVERLAY', enabled: false },
    { type: 'AEM_TOGGLE_PICKER', enabled: false },
    { type: 'AEM_CLEAR_HIGHLIGHT' }
  ];
  await Promise.allSettled(messages.map((message) => sendToTab(tabId, message)));
}

function resetToolButtons() {
  overlayEnabled = false;
  gridEnabled = false;
  pickerEnabled = false;
  els.btnOverlay.setAttribute('aria-pressed', 'false');
  els.btnGrid.setAttribute('aria-pressed', 'false');
  els.btnPick.setAttribute('aria-pressed', 'false');
  els.outlineLayerBar.classList.add('hidden');
  els.btnClearHighlight.classList.add('hidden');
}

async function scanCurrentTab() {
  const tab = await getTargetTab();
  if (!tab || !tab.id) {
    showStateMessage('No active browser tab found.');
    return;
  }

  const previousTabId = currentTabId;
  currentTabId = tab.id;
  if (previousTabId && previousTabId !== currentTabId) {
    await clearPageTools(previousTabId);
  }
  await clearPageTools(currentTabId);
  resetToolButtons();

  currentInspectedDetail = null;
  lastSlingFetch = null;
  lastHeadersResult = null;

  const url = tab.url || '';
  els.pageUrl.textContent = url || '(unknown URL)';
  els.pageUrl.title = url;

  if (!isInspectableUrl(url)) {
    els.statusBadge.className = 'badge badge-neutral';
    els.statusBadge.textContent = 'Unsupported';
    showStateMessage('Open an http:// or https:// page to inspect with AEM Toolkit.');
    return;
  }

  els.statusBadge.className = 'badge badge-neutral';
  els.statusBadge.textContent = 'Scanning...';

  try {
    const [domRes, mainRes] = await Promise.all([
      sendToTab(tab.id, { type: 'AEM_SCAN_PAGE' }),
      chrome.scripting
        .executeScript({
          target: { tabId: tab.id },
          world: 'MAIN',
          func: readMainWorldAemGlobals
        })
        .catch(() => [{ result: null }])
    ]);

    if (!domRes || !domRes.ok) {
      throw new Error(domRes?.error || 'Failed to inspect page DOM.');
    }

    currentReport = domRes.report;
    runtimeGlobals = mainRes?.[0]?.result || null;

    if (runtimeGlobals) {
      if (runtimeGlobals.hasGranite || runtimeGlobals.hasCQ) {
        currentReport.detection.signals.push({
          category: 'Runtime JS',
          label: runtimeGlobals.hasGranite ? 'window.Granite detected' : 'window.CQ detected',
          detail: 'AEM runtime object in MAIN world',
          weight: 20
        });
        currentReport.detection.score = Math.min(100, currentReport.detection.score + 20);
        if (currentReport.detection.score >= 50) {
          currentReport.detection.confidence = 'high';
          currentReport.detection.isAem = true;
        }
      }
      if (runtimeGlobals.hasAdobeDataLayer) {
        currentReport.detection.ecosystem.push({
          name: 'window.adobeDataLayer',
          detail: `${runtimeGlobals.adobeDataLayerLength} item(s)`
        });
      }
      if (runtimeGlobals.hasSatellite) {
        currentReport.detection.ecosystem.push({
          name: 'Adobe Launch (_satellite)',
          detail: runtimeGlobals.satelliteEnv ? `stage: ${runtimeGlobals.satelliteEnv}` : 'active'
        });
      }
    }

    hideStateMessage();
    renderAll();
  } catch (err) {
    els.statusBadge.className = 'badge badge-red';
    els.statusBadge.textContent = 'Error';
    showStateMessage(`Could not inspect this page: ${err?.message || String(err)}`);
  }
}

// -----------------------------------------------------------------------------
// Rendering: All
// -----------------------------------------------------------------------------
function renderAll() {
  if (!currentReport) return;
  const { detection, components, clientlibs, damAssets } = currentReport;

  const confLabels = {
    high: `AEM ${detection.score}%`,
    medium: `Likely ${detection.score}%`,
    low: `Weak ${detection.score}%`,
    none: 'Not AEM'
  };
  els.statusBadge.className = `badge badge-${detection.confidence}`;
  els.statusBadge.textContent = confLabels[detection.confidence] || 'Unknown';

  els.countComponents.textContent = String(components.length);
  els.countClientlibs.textContent = String(clientlibs.filter((c) => c.isAemClientlib).length);
  els.countDam.textContent = String(damAssets.length);

  renderDynamicKindChips();
  renderOverview();
  renderDeepInspector();
  renderComponents();
  renderClientlibs();
  renderDam();
  renderSlingLab();
}

function renderDynamicKindChips() {
  const presentKinds = new Set(currentReport.components.map((c) => c.kind));
  const orderedKinds = Object.keys(KIND_LABELS).filter((k) => presentKinds.has(k));

  // Component filter chips
  if (componentKindFilter !== 'all' && !presentKinds.has(componentKindFilter)) {
    componentKindFilter = 'all';
  }
  els.componentFilters.textContent = '';
  const allChip = createEl('button', {
    type: 'button',
    className: `chip${componentKindFilter === 'all' ? ' active' : ''}`,
    'data-kind': 'all',
    textContent: 'All'
  });
  els.componentFilters.appendChild(allChip);
  for (const kind of orderedKinds) {
    els.componentFilters.appendChild(
      createEl('button', {
        type: 'button',
        className: `chip${componentKindFilter === kind ? ' active' : ''}`,
        'data-kind': kind,
        textContent: KIND_LABELS[kind]
      })
    );
  }

  // Outline layer chips
  els.outlineLayerChips.textContent = '';
  for (const kind of orderedKinds) {
    els.outlineLayerChips.appendChild(
      createEl('button', {
        type: 'button',
        className: `chip${activeOutlineLayers.has(kind) ? ' active' : ''}`,
        'data-layer': kind,
        textContent: KIND_LABELS[kind]
      })
    );
  }
}

// -----------------------------------------------------------------------------
// Rendering: Overview
// -----------------------------------------------------------------------------
function renderOverview() {
  const { detection, meta, grid, components, clientlibs, damAssets } = currentReport;
  els.tabOverview.textContent = '';

  const aemClientlibs = clientlibs.filter((c) => c.isAemClientlib);
  els.tabOverview.appendChild(
    createEl('div', { className: 'kpi-strip' }, [
      createEl('div', { className: 'kpi-box' }, [
        createEl('div', { className: 'kpi-val', textContent: `${detection.score}%` }),
        createEl('div', { className: 'kpi-lbl', textContent: 'AEM Score' })
      ]),
      createEl('div', { className: 'kpi-box' }, [
        createEl('div', { className: 'kpi-val', textContent: String(components.length) }),
        createEl('div', { className: 'kpi-lbl', textContent: 'Components' })
      ]),
      createEl('div', { className: 'kpi-box' }, [
        createEl('div', { className: 'kpi-val', textContent: String(aemClientlibs.length) }),
        createEl('div', { className: 'kpi-lbl', textContent: 'Clientlibs' })
      ]),
      createEl('div', { className: 'kpi-box' }, [
        createEl('div', { className: 'kpi-val', textContent: String(damAssets.length) }),
        createEl('div', { className: 'kpi-lbl', textContent: 'DAM' })
      ])
    ])
  );

  // Fingerprint card
  const fpCard = createEl('div', { className: 'card' });
  fpCard.appendChild(createEl('h2', { className: 'card-title', textContent: 'Fingerprint' }));
  const kv = createEl('div', { className: 'kv-list' });
  const addKv = (k, v) => {
    kv.appendChild(createEl('div', { className: 'kv-key', textContent: k }));
    kv.appendChild(createEl('div', { className: 'kv-val', textContent: v || '—' }));
  };
  addKv('Variants', detection.variants.length ? detection.variants.join(', ') : 'None');
  addKv('Project', detection.inferredProjects.length ? detection.inferredProjects.join(', ') : '—');
  addKv('Template', meta.templateMeta || '—');
  addKv('Language', meta.lang || '—');
  addKv(
    'AEM Grid',
    grid.hasAemGrid
      ? `${grid.gridCount} grids · ${grid.columnCount} cols${grid.breakpoints.length ? ` (${grid.breakpoints.join(', ')})` : ''}`
      : grid.parsysCount > 0
      ? `Legacy parsys (${grid.parsysCount})`
      : 'None'
  );
  fpCard.appendChild(kv);
  els.tabOverview.appendChild(fpCard);

  // Signals (collapsible for clean minimal default view)
  const sigDetails = createEl('details', { className: 'item-card', open: detection.signals.length > 0 && detection.signals.length <= 5 });
  sigDetails.appendChild(
    createEl('summary', {}, [
      createEl('span', { className: 'item-name', textContent: 'Detection Signals' }),
      createEl('span', { className: 'badge badge-neutral', textContent: String(detection.signals.length) })
    ])
  );
  const sigBody = createEl('div', { className: 'item-body' });
  if (detection.signals.length === 0) {
    sigBody.appendChild(createEl('div', { className: 'muted-text', textContent: 'No AEM-specific signals detected.' }));
  } else {
    for (const s of detection.signals) {
      sigBody.appendChild(
        createEl('div', { className: 'signal-item' }, [
          createEl('div', {}, [
            createEl('div', { style: 'font-weight:500;', textContent: s.label }),
            createEl('div', { className: 'signal-detail', textContent: s.detail })
          ]),
          createEl('span', { className: 'badge badge-blue', textContent: `+${s.weight}` })
        ])
      );
    }
  }
  sigDetails.appendChild(sigBody);
  els.tabOverview.appendChild(sigDetails);

  // Adobe Ecosystem
  if (detection.ecosystem.length > 0) {
    const ecoCard = createEl('div', { className: 'card' });
    ecoCard.appendChild(createEl('h2', { className: 'card-title', textContent: 'Adobe Ecosystem' }));
    for (const eco of detection.ecosystem) {
      ecoCard.appendChild(
        createEl('div', { className: 'signal-item' }, [
          createEl('div', { style: 'font-weight:500;', textContent: eco.name }),
          createEl('div', { className: 'signal-detail', textContent: eco.detail })
        ])
      );
    }
    els.tabOverview.appendChild(ecoCard);
  }
}

// -----------------------------------------------------------------------------
// Rendering: Deep Inspector Tab
// -----------------------------------------------------------------------------
async function inspectElementByUid(uid, scroll = true) {
  if (!currentTabId || !uid) return;
  try {
    const res = await sendToTab(currentTabId, { type: 'AEM_INSPECT_UID', uid, scroll });
    if (res?.ok && res.detail) {
      currentInspectedDetail = res.detail;
      els.btnClearHighlight.classList.remove('hidden');
      setActiveTab('inspect');
      renderDeepInspector();
    } else {
      showToast(res?.error || 'Element not found');
    }
  } catch {
    showToast('Inspect failed — try re-scanning');
  }
}

function buildBoxModelWidget(bm) {
  const wrap = createEl('div', { className: 'box-model' });
  const mBox = createEl('div', { className: 'bm-layer bm-margin-box' }, [
    createEl('span', { className: 'bm-layer-lbl', textContent: 'margin' }),
    createEl('span', { className: 'bm-val bm-t', textContent: String(bm.margin.top) }),
    createEl('span', { className: 'bm-val bm-r', textContent: String(bm.margin.right) }),
    createEl('span', { className: 'bm-val bm-b', textContent: String(bm.margin.bottom) }),
    createEl('span', { className: 'bm-val bm-l', textContent: String(bm.margin.left) })
  ]);
  const bBox = createEl('div', { className: 'bm-layer bm-border-box' }, [
    createEl('span', { className: 'bm-layer-lbl', textContent: 'border' }),
    createEl('span', { className: 'bm-val bm-t', textContent: String(bm.border.top) }),
    createEl('span', { className: 'bm-val bm-r', textContent: String(bm.border.right) }),
    createEl('span', { className: 'bm-val bm-b', textContent: String(bm.border.bottom) }),
    createEl('span', { className: 'bm-val bm-l', textContent: String(bm.border.left) })
  ]);
  const pBox = createEl('div', { className: 'bm-layer bm-padding-box' }, [
    createEl('span', { className: 'bm-layer-lbl', textContent: 'padding' }),
    createEl('span', { className: 'bm-val bm-t', textContent: String(bm.padding.top) }),
    createEl('span', { className: 'bm-val bm-r', textContent: String(bm.padding.right) }),
    createEl('span', { className: 'bm-val bm-b', textContent: String(bm.padding.bottom) }),
    createEl('span', { className: 'bm-val bm-l', textContent: String(bm.padding.left) })
  ]);
  const cBox = createEl('div', {
    className: 'bm-content-box',
    textContent: `${bm.width} × ${bm.height} px`
  });
  pBox.appendChild(cBox);
  bBox.appendChild(pBox);
  mBox.appendChild(bBox);
  wrap.appendChild(mBox);
  return wrap;
}

function renderDeepInspector() {
  els.inspectContainer.textContent = '';
  const d = currentInspectedDetail;
  if (!d) {
    els.inspectContainer.appendChild(
      createEl('div', { className: 'empty-state' }, [
        'Click ',
        createEl('strong', { textContent: 'Inspect' }),
        ' above and select any element on the page to inspect its AEM context, box model, and styles.'
      ])
    );
    return;
  }

  // 1. Ancestor Breadcrumb
  const crumbCard = createEl('div', { className: 'card' });
  crumbCard.appendChild(createEl('h2', { className: 'card-title', textContent: 'Ancestor Chain' }));
  const crumbRow = createEl('div', { className: 'breadcrumb' });
  d.ancestors.slice(-6).forEach((anc) => {
    const label = anc.isAem ? anc.aemName : `${anc.tag}${anc.firstClass ? '.' + anc.firstClass : ''}`;
    crumbRow.appendChild(
      createEl('button', {
        type: 'button',
        className: `crumb-btn${anc.isAem ? ' is-aem' : ''}`,
        textContent: label,
        title: anc.isAem ? `AEM ${anc.aemKind}: ${anc.aemName}` : anc.tag,
        onClick: () => inspectElementByUid(anc.uid)
      })
    );
    crumbRow.appendChild(createEl('span', { className: 'crumb-sep', textContent: '›' }));
  });
  crumbRow.appendChild(
    createEl('button', {
      type: 'button',
      className: `crumb-btn current${d.aem.isAem ? ' is-aem' : ''}`,
      textContent: d.aem.isAem ? d.aem.name : `${d.tag}${d.id ? '#' + d.id : ''}`,
      onClick: () => highlightOnPage(d.uid, d.aem.isAem ? d.aem.name : d.selector)
    })
  );
  crumbCard.appendChild(crumbRow);
  els.inspectContainer.appendChild(crumbCard);

  // 2. AEM Context
  const ctxCard = createEl('div', { className: 'card' });
  ctxCard.appendChild(
    createEl('h2', { className: 'card-title' }, [
      createEl('span', { textContent: 'AEM Context' }),
      badgeForKind(d.aem.kind)
    ])
  );

  const actions = createEl('div', { className: 'action-row', style: 'margin-bottom:8px;' }, [
    createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Highlight', onClick: () => highlightOnPage(d.uid, d.aem.name) }),
    createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Copy Selector', onClick: () => copyText(d.selector, 'Selector copied') }),
    d.nearestAem?.resourceType
      ? createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Copy @type', onClick: () => copyText(d.nearestAem.resourceType, '@type copied') })
      : null,
    d.nearestAem && d.nearestAem.uid !== d.uid
      ? createEl('button', {
          type: 'button',
          className: 'mini-btn',
          textContent: `Jump to ${d.nearestAem.name}`,
          onClick: () => inspectElementByUid(d.nearestAem.uid)
        })
      : null
  ]);
  ctxCard.appendChild(actions);

  const kv = createEl('div', { className: 'kv-list' });
  const addKv = (k, v) => {
    if (!v) return;
    kv.appendChild(createEl('div', { className: 'kv-key', textContent: k }));
    kv.appendChild(createEl('div', { className: 'kv-val', textContent: String(v) }));
  };
  addKv('Element', `<${d.tag}>${d.id ? ' #' + d.id : ''}`);
  addKv('Selector', d.selector);
  addKv('Nearest AEM', d.nearestAem ? `${d.nearestAem.name} (${d.nearestAem.kind})` : 'None');
  if (d.nearestAem?.resourceType) addKv('Sling @type', d.nearestAem.resourceType);
  if (d.aem.cmpIs) addKv('data-cmp-is', d.aem.cmpIs);
  if (d.aem.gridClasses.length) addKv('AEM Grid', d.aem.gridClasses.join(' '));
  ctxCard.appendChild(kv);

  if (d.aem.dataLayer || d.nearestAem?.dataLayer) {
    const dl = d.aem.dataLayer || d.nearestAem.dataLayer;
    ctxCard.appendChild(createEl('div', { className: 'kv-key', style: 'margin-top:8px;', textContent: 'data-cmp-data-layer' }));
    ctxCard.appendChild(jsonCode(dl));
  }
  els.inspectContainer.appendChild(ctxCard);

  // 3. Box Model
  const bmCard = createEl('div', { className: 'card' });
  bmCard.appendChild(
    createEl('h2', { className: 'card-title' }, [
      createEl('span', { textContent: 'Box Model' }),
      createEl('span', { className: 'muted-text tabular', textContent: `${d.boxModel.width} × ${d.boxModel.height}` })
    ])
  );
  bmCard.appendChild(buildBoxModelWidget(d.boxModel));
  els.inspectContainer.appendChild(bmCard);

  // 4. Computed Styles
  const styleDetails = createEl('details', { className: 'item-card' });
  styleDetails.appendChild(
    createEl('summary', {}, [createEl('span', { className: 'item-name', textContent: 'Computed Styles' })])
  );
  const styleBody = createEl('div', { className: 'item-body' });
  const skv = createEl('div', { className: 'kv-list' });
  for (const [k, v] of Object.entries(d.styles)) {
    if (!v) continue;
    skv.appendChild(createEl('div', { className: 'kv-key', textContent: k }));
    const valNode = createEl('div', { className: 'kv-val' });
    if (k === 'color' || k === 'backgroundColor') {
      valNode.appendChild(createEl('span', { className: 'color-swatch', style: `background:${v};` }));
    }
    valNode.appendChild(document.createTextNode(v));
    skv.appendChild(valNode);
  }
  styleBody.appendChild(skv);
  styleDetails.appendChild(styleBody);
  els.inspectContainer.appendChild(styleDetails);

  // 5. Data Attributes
  const dataEntries = Object.entries(d.dataAttrs || {});
  if (dataEntries.length > 0) {
    const attrDetails = createEl('details', { className: 'item-card' });
    attrDetails.appendChild(
      createEl('summary', {}, [
        createEl('span', { className: 'item-name', textContent: `Data Attributes (${dataEntries.length})` })
      ])
    );
    const attrBody = createEl('div', { className: 'item-body' });
    const akv = createEl('div', { className: 'kv-list' });
    for (const [k, v] of dataEntries) {
      akv.appendChild(createEl('div', { className: 'kv-key', textContent: k }));
      akv.appendChild(createEl('div', { className: 'kv-val', textContent: v }));
    }
    attrBody.appendChild(akv);
    attrDetails.appendChild(attrBody);
    els.inspectContainer.appendChild(attrDetails);
  }
}

// -----------------------------------------------------------------------------
// Rendering: Components Tab (Tree / Grouped)
// -----------------------------------------------------------------------------
function renderComponents() {
  if (!currentReport) return;
  const query = (els.componentSearch.value || '').trim().toLowerCase();
  const filtered = currentReport.components.filter((c) => {
    if (componentKindFilter !== 'all' && c.kind !== componentKindFilter) return false;
    if (!query) return true;
    return (
      c.name.toLowerCase().includes(query) ||
      c.resourceType.toLowerCase().includes(query) ||
      c.selector.toLowerCase().includes(query) ||
      c.classes.some((cls) => cls.toLowerCase().includes(query))
    );
  });

  els.componentShownCount.textContent = `${filtered.length} / ${currentReport.components.length}`;
  els.componentList.textContent = '';

  if (filtered.length === 0) {
    els.componentList.appendChild(createEl('div', { className: 'empty-state', textContent: 'No AEM components match this filter.' }));
    return;
  }

  if (componentViewMode === 'tree') {
    const byUid = new Map(filtered.map((c) => [c.uid, { ...c, children: [] }]));
    const roots = [];
    for (const node of byUid.values()) {
      if (node.parentUid && byUid.has(node.parentUid)) {
        byUid.get(node.parentUid).children.push(node);
      } else {
        roots.push(node);
      }
    }

    const renderNode = (node) => {
      const wrap = createEl('div', { className: 'tree-node' });
      const row = createEl('div', { className: 'tree-row' }, [
        createEl('div', { className: 'tree-left' }, [
          badgeForKind(node.kind),
          createEl('span', { className: 'item-name', textContent: node.name }),
          node.rect.width ? createEl('span', { className: 'muted-text tabular', textContent: `${node.rect.width}×${node.rect.height}` }) : null
        ]),
        createEl('button', {
          type: 'button',
          className: 'mini-btn',
          textContent: 'Inspect',
          onClick: () => inspectElementByUid(node.uid)
        })
      ]);
      wrap.appendChild(row);
      if (node.children.length > 0) {
        const chWrap = createEl('div', { className: 'tree-children' });
        for (const ch of node.children) chWrap.appendChild(renderNode(ch));
        wrap.appendChild(chWrap);
      }
      return wrap;
    };

    const frag = document.createDocumentFragment();
    for (const r of roots) frag.appendChild(renderNode(r));
    els.componentList.appendChild(frag);
    return;
  }

  // Grouped View
  const map = new Map();
  for (const c of filtered) {
    const key = `${c.kind}::${c.name}::${c.resourceType}`;
    if (!map.has(key)) map.set(key, { name: c.name, kind: c.kind, resourceType: c.resourceType, items: [] });
    map.get(key).items.push(c);
  }
  const groups = Array.from(map.values()).sort((a, b) => b.items.length - a.items.length);

  const compFrag = document.createDocumentFragment();
  for (const g of groups) {
    const details = createEl('details', { className: 'item-card' });
    details.appendChild(
      createEl('summary', {}, [
        createEl('div', { className: 'summary-main' }, [
          createEl('div', { className: 'summary-title-row' }, [
            badgeForKind(g.kind),
            createEl('span', { className: 'item-name', textContent: g.name }),
            createEl('span', { className: 'badge badge-neutral', textContent: `×${g.items.length}` })
          ]),
          g.resourceType ? createEl('div', { className: 'item-sub', textContent: g.resourceType }) : null
        ])
      ])
    );
    const body = createEl('div', { className: 'item-body' });
    if (g.resourceType) {
      body.appendChild(
        createEl('div', { className: 'action-row' }, [
          createEl('button', {
            type: 'button',
            className: 'mini-btn',
            textContent: 'Copy @type',
            onClick: () => copyText(g.resourceType, 'Resource type copied')
          })
        ])
      );
    }
    for (const inst of g.items) {
      body.appendChild(
        createEl('div', { className: 'signal-item' }, [
          createEl('div', { style: 'min-width:0;' }, [
            createEl('div', { className: 'item-sub', textContent: inst.selector }),
            inst.textPreview ? createEl('div', { className: 'signal-detail', textContent: inst.textPreview }) : null
          ]),
          createEl('button', {
            type: 'button',
            className: 'mini-btn',
            textContent: 'Inspect',
            onClick: () => inspectElementByUid(inst.uid)
          })
        ])
      );
    }
    details.appendChild(body);
    compFrag.appendChild(details);
  }
  els.componentList.appendChild(compFrag);
}

// -----------------------------------------------------------------------------
// Rendering: Clientlibs & DAM
// -----------------------------------------------------------------------------
function renderClientlibs() {
  if (!currentReport) return;
  const query = (els.clientlibSearch.value || '').trim().toLowerCase();
  const filtered = currentReport.clientlibs.filter((c) => {
    if (clientlibFilter === 'aem' && !c.isAemClientlib) return false;
    if (clientlibFilter === 'css' && c.type !== 'css') return false;
    if (clientlibFilter === 'js' && c.type !== 'js') return false;
    if (!query) return true;
    return (
      c.pathname.toLowerCase().includes(query) ||
      c.namespace.toLowerCase().includes(query) ||
      c.category.toLowerCase().includes(query) ||
      c.url.toLowerCase().includes(query)
    );
  });

  els.clientlibList.textContent = '';
  if (filtered.length === 0) {
    els.clientlibList.appendChild(createEl('div', { className: 'empty-state', textContent: 'No clientlibs match this filter.' }));
    return;
  }

  const libFrag = document.createDocumentFragment();
  for (const c of filtered) {
    const details = createEl('details', { className: 'item-card' });
    details.appendChild(
      createEl('summary', {}, [
        createEl('div', { className: 'summary-main' }, [
          createEl('div', { className: 'summary-title-row' }, [
            createEl('span', { className: `badge ${c.type === 'css' ? 'badge-blue' : 'badge-medium'}`, textContent: c.type.toUpperCase() }),
            createEl('span', { className: 'item-name', textContent: c.category || c.pathname.split('/').pop() }),
            c.versionHash ? createEl('span', { className: 'badge badge-high', textContent: 'hash' }) : null,
            c.renderBlocking ? createEl('span', { className: 'badge badge-red', textContent: 'blocking' }) : null
          ]),
          createEl('div', { className: 'item-sub', textContent: c.pathname })
        ])
      ])
    );
    const body = createEl('div', { className: 'item-body' });
    const kv = createEl('div', { className: 'kv-list' });
    const addKv = (k, v) => {
      if (v == null || v === '') return;
      kv.appendChild(createEl('div', { className: 'kv-key', textContent: k }));
      kv.appendChild(createEl('div', { className: 'kv-val', textContent: String(v) }));
    };
    addKv('Proxy', c.isAemClientlib ? c.proxyType : 'external');
    if (c.namespace) addKv('Namespace', c.namespace);
    addKv('Minified', c.minified ? 'Yes' : 'No');
    if (c.transferSize != null) addKv('Transfer', formatBytes(c.transferSize));
    if (c.durationMs != null) addKv('Duration', `${c.durationMs} ms`);
    body.appendChild(kv);
    body.appendChild(
      createEl('div', { className: 'action-row' }, [
        createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Copy URL', onClick: () => copyText(c.url, 'URL copied') }),
        createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Open', onClick: () => chrome.tabs.create({ url: c.url }) })
      ])
    );
    details.appendChild(body);
    libFrag.appendChild(details);
  }
  els.clientlibList.appendChild(libFrag);
}

function renderDam() {
  if (!currentReport) return;
  const query = (els.damSearch.value || '').trim().toLowerCase();
  const filtered = currentReport.damAssets.filter((a) => {
    if (damFilter !== 'all' && a.sourceType !== damFilter) return false;
    if (!query) return true;
    return (
      a.damPath.toLowerCase().includes(query) ||
      a.filename.toLowerCase().includes(query) ||
      (a.rendition || '').toLowerCase().includes(query)
    );
  });

  els.damList.textContent = '';
  if (filtered.length === 0) {
    els.damList.appendChild(createEl('div', { className: 'empty-state', textContent: 'No AEM DAM or Dynamic Media assets found.' }));
    return;
  }

  const damFrag = document.createDocumentFragment();
  for (const a of filtered) {
    const details = createEl('details', { className: 'item-card' });
    const srcBadgeClass = a.sourceType === 'dynamic-media' ? 'badge-orange' : a.sourceType === 'coreimg' ? 'badge-teal' : 'badge-blue';
    details.appendChild(
      createEl('summary', {}, [
        createEl('div', { className: 'summary-main' }, [
          createEl('div', { className: 'summary-title-row' }, [
            createEl('span', { className: `badge ${srcBadgeClass}`, textContent: a.sourceType }),
            a.format ? createEl('span', { className: 'badge badge-neutral', textContent: a.format.toUpperCase() }) : null,
            createEl('span', { className: 'item-name', textContent: a.filename })
          ]),
          createEl('div', { className: 'item-sub', textContent: a.damPath })
        ])
      ])
    );
    const body = createEl('div', { className: 'item-body' });
    const isImg = !['pdf', 'mp4', 'webm', 'zip', 'docx'].includes(a.format);
    const row = createEl('div', { className: 'dam-row' });
    if (isImg) {
      row.appendChild(createEl('img', { src: a.url, alt: a.alt || a.filename, className: 'dam-thumb', loading: 'lazy' }));
    }
    const kv = createEl('div', { className: 'kv-list', style: 'flex:1;' });
    const addKv = (k, v) => {
      if (!v) return;
      kv.appendChild(createEl('div', { className: 'kv-key', textContent: k }));
      kv.appendChild(createEl('div', { className: 'kv-val', textContent: String(v) }));
    };
    addKv('DAM Path', a.damPath);
    if (a.rendition) addKv('Rendition', a.rendition);
    if (a.naturalWidth && a.naturalHeight) addKv('Natural', `${a.naturalWidth} × ${a.naturalHeight} px`);
    if (a.widths) addKv('Widths', a.widths);
    row.appendChild(kv);
    body.appendChild(row);
    body.appendChild(
      createEl('div', { className: 'action-row' }, [
        a.uid ? createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Inspect', onClick: () => inspectElementByUid(a.uid) }) : null,
        createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Copy Path', onClick: () => copyText(a.damPath, 'DAM path copied') }),
        createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Open', onClick: () => chrome.tabs.create({ url: a.url }) })
      ])
    );
    details.appendChild(body);
    damFrag.appendChild(details);
  }
  els.damList.appendChild(damFrag);
}

// -----------------------------------------------------------------------------
// Rendering: Sling Tab (JSON Selectors, AEM Shortcuts, Cache Headers, Data Layer)
// -----------------------------------------------------------------------------
function buildSlingUrl(suffix) {
  const { origin, basePath } = currentReport.meta;
  return `${origin}${basePath || ''}${suffix}`;
}

async function fetchSlingEndpoint(label, url) {
  lastSlingFetch = { label, url, loading: true };
  renderSlingLab();
  try {
    const start = performance.now();
    const res = await fetch(url, { credentials: 'include' });
    const elapsed = Math.round(performance.now() - start);
    const text = await res.text();
    let formatted = text;
    let isJson = false;
    try {
      const parsed = JSON.parse(text);
      formatted = JSON.stringify(parsed, null, 2);
      isJson = true;
    } catch {
      // keep raw text
    }
    const truncated = formatted.length > 35000
      ? formatted.slice(0, 35000) + '\n\n/* ...truncated (use Open Tab for full output) */'
      : formatted;
    lastSlingFetch = {
      label,
      url,
      loading: false,
      status: res.status,
      ok: res.ok,
      elapsed,
      size: text.length,
      isJson,
      body: truncated,
      fullBody: formatted
    };
  } catch (err) {
    lastSlingFetch = {
      label,
      url,
      loading: false,
      status: 0,
      ok: false,
      error: err?.message || String(err)
    };
  }
  renderSlingLab();
}

async function fetchDispatcherHeaders() {
  lastHeadersResult = { loading: true };
  renderSlingLab();
  try {
    const res = await fetch(currentReport.meta.url, { method: 'HEAD', credentials: 'include' });
    const interesting = [
      'x-dispatcher', 'x-cache', 'x-cache-hits', 'age', 'cache-control', 'server',
      'via', 'x-vhost', 'x-served-by', 'cf-cache-status', 'etag', 'vary'
    ];
    const headers = [];
    for (const [k, v] of res.headers.entries()) {
      const lower = k.toLowerCase();
      if (interesting.includes(lower) || lower.startsWith('x-')) {
        headers.push([k, v]);
      }
    }
    lastHeadersResult = { loading: false, status: res.status, headers };
  } catch (err) {
    lastHeadersResult = { loading: false, error: err?.message || String(err) };
  }
  renderSlingLab();
}

function openModifiedUrl(modifier) {
  const u = new URL(currentReport.meta.url);
  if (modifier === 'wcmmode') {
    u.searchParams.set('wcmmode', 'disabled');
  } else if (modifier === 'debugClientLibs') {
    u.searchParams.set('debugClientLibs', 'true');
  } else if (modifier === 'editor') {
    u.pathname = u.pathname.startsWith('/editor.html/')
      ? u.pathname.replace(/^\/editor\.html/, '')
      : `/editor.html${u.pathname}`;
  } else if (modifier === 'properties') {
    const clean = u.pathname.replace(/^\/editor\.html/, '').replace(/\.html?$/i, '');
    chrome.tabs.create({ url: `${u.origin}/mnt/overlay/wcm/core/content/sites/properties.html?item=${encodeURIComponent(clean)}` });
    return;
  } else if (modifier === 'crxde') {
    const clean = u.pathname.replace(/^\/editor\.html/, '').replace(/\.html?$/i, '');
    chrome.tabs.create({ url: `${u.origin}/crx/de/index.jsp#${clean}` });
    return;
  }
  chrome.tabs.create({ url: u.href });
}

function classifyHeader(name, value) {
  const k = name.toLowerCase();
  const v = String(value || '').trim();
  if (/^(cf-cache-status|x-cache|x-cache-hits|x-fastly-cache|x-varnish-cache)$/.test(k)) {
    const isHit = /\b(hit|revalidated)\b/i.test(v);
    return { cat: isHit ? 'status' : 'status-warn', order: 1 };
  }
  if (/^(x-dispatcher|x-vhost|x-aem-|x-served-by)/.test(k)) {
    return { cat: 'aem', order: 2 };
  }
  if (/^(cache-control|age|vary|etag|expires)$/.test(k)) {
    return { cat: 'cache', order: 3 };
  }
  if (/^(server|via|x-cdn|x-iinfo|x-edge|x-amz-cf|x-akamai)/.test(k)) {
    return { cat: 'cdn', order: 4 };
  }
  if (/^(x-frame-options|x-content-type-options|x-xss-protection|content-security-policy|strict-transport-security|referrer-policy|permissions-policy)/.test(k)) {
    return { cat: 'sec', order: 5 };
  }
  return { cat: 'other', order: 6 };
}

function formatDurationSec(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n < 0) return null;
  if (n < 60) return `${n}s`;
  const m = Math.floor(n / 60);
  const s = n % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function renderHeaderValueNode(name, value) {
  const k = name.toLowerCase();
  const v = String(value || '').trim();
  const wrap = createEl('div', { className: 'hdr-val' });

  // Cache status pill (HIT / MISS / BYPASS / DYNAMIC)
  if (/^(cf-cache-status|x-cache)$/.test(k)) {
    const isHit = /\b(hit|revalidated)\b/i.test(v);
    const isBad = /\b(miss|bypass|dynamic|expired)\b/i.test(v);
    const cls = isHit ? 'badge-high' : isBad ? 'badge-medium' : 'badge-neutral';
    wrap.appendChild(createEl('span', { className: `badge ${cls}`, textContent: v }));
    return wrap;
  }

  // Age with human-readable duration hint
  if (k === 'age') {
    wrap.appendChild(createEl('span', { className: 'hdr-token hdr-token-info', textContent: `${v}s` }));
    const human = formatDurationSec(v);
    if (human && Number(v) >= 60) {
      wrap.appendChild(createEl('span', { className: 'muted-text tabular', textContent: `(${human})` }));
    }
    return wrap;
  }

  // Cache-Control directive chips
  if (k === 'cache-control') {
    for (const part of v.split(',').map((p) => p.trim()).filter(Boolean)) {
      let cls = 'hdr-token';
      if (/^(public|immutable)$/i.test(part)) cls += ' hdr-token-good';
      else if (/^(no-store|no-cache|private)$/i.test(part)) cls += ' hdr-token-bad';
      else if (/^(max-age|s-maxage)=/i.test(part)) cls += ' hdr-token-info';
      else if (/^stale-/i.test(part)) cls += ' hdr-token-warn';
      wrap.appendChild(createEl('span', { className: cls, textContent: part }));
    }
    return wrap;
  }

  // AEM Dispatcher / CDN highlight pill
  if (/^(x-dispatcher|x-cdn|server)$/.test(k)) {
    const cls = k === 'x-dispatcher' ? 'badge-purple' : 'badge-teal';
    wrap.appendChild(createEl('span', { className: `badge ${cls}`, textContent: v }));
    return wrap;
  }

  // Vary tokens
  if (k === 'vary') {
    for (const part of v.split(',').map((p) => p.trim()).filter(Boolean)) {
      wrap.appendChild(createEl('span', { className: 'hdr-token', textContent: part }));
    }
    return wrap;
  }

  wrap.textContent = v;
  return wrap;
}

function renderSlingLab() {
  if (!currentReport) return;
  const { dataLayerDom } = currentReport;
  els.tabSling.textContent = '';

  // 1. Core Sling JSON Selectors
  const jsonCard = createEl('div', { className: 'card' });
  jsonCard.appendChild(createEl('h2', { className: 'card-title', textContent: 'Sling JSON' }));

  const presets = ['.model.json', '.1.json', '.infinity.json', '/jcr:content.json'];
  const grid = createEl('div', { className: 'endpoint-grid' });
  for (const suffix of presets) {
    const url = buildSlingUrl(suffix);
    grid.appendChild(
      createEl('button', {
        type: 'button',
        className: 'endpoint-btn',
        title: `Fetch ${url}`,
        onClick: () => fetchSlingEndpoint(suffix, url)
      }, [
        createEl('span', { textContent: suffix }),
        createEl('span', { className: 'muted-text', textContent: 'GET' })
      ])
    );
  }
  jsonCard.appendChild(grid);

  const customInput = createEl('input', {
    type: 'text',
    className: 'search-input',
    placeholder: 'Custom suffix (e.g. .tidy.1.json, .sitemap.xml)'
  });
  customInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && customInput.value.trim()) {
      const val = customInput.value.trim();
      fetchSlingEndpoint(val, buildSlingUrl(val));
    }
  });
  jsonCard.appendChild(
    createEl('div', { className: 'selector-bar', style: 'margin-top:6px;' }, [
      customInput,
      createEl('button', {
        type: 'button',
        className: 'mini-btn',
        textContent: 'Fetch',
        onClick: () => {
          const val = customInput.value.trim();
          if (val) fetchSlingEndpoint(val, buildSlingUrl(val));
        }
      })
    ])
  );

  if (lastSlingFetch) {
    const resWrap = createEl('div', { style: 'margin-top:8px; display:flex; flex-direction:column; gap:6px;' });
    if (lastSlingFetch.loading) {
      resWrap.appendChild(createEl('div', { className: 'muted-text', textContent: `Fetching ${lastSlingFetch.label}...` }));
    } else if (lastSlingFetch.error) {
      resWrap.appendChild(createEl('div', { className: 'badge badge-red', textContent: `Error: ${lastSlingFetch.error}` }));
    } else {
      const statusCls = lastSlingFetch.ok ? 'badge-high' : lastSlingFetch.status === 403 || lastSlingFetch.status === 404 ? 'badge-medium' : 'badge-red';
      resWrap.appendChild(
        createEl('div', { className: 'action-row', style: 'align-items:center;' }, [
          createEl('span', { className: `badge ${statusCls}`, textContent: `HTTP ${lastSlingFetch.status}` }),
          createEl('span', { className: 'muted-text tabular', textContent: `${formatBytes(lastSlingFetch.size)} · ${lastSlingFetch.elapsed}ms` }),
          createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Open', onClick: () => chrome.tabs.create({ url: lastSlingFetch.url }) }),
          createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Copy', onClick: () => copyText(lastSlingFetch.fullBody, 'Response copied') })
        ])
      );
      resWrap.appendChild(
        lastSlingFetch.isJson
          ? jsonCode(lastSlingFetch.body || '(empty)')
          : createEl('pre', { className: 'code-block', textContent: lastSlingFetch.body || '(empty)' })
      );
    }
    jsonCard.appendChild(resWrap);
  }
  els.tabSling.appendChild(jsonCard);

  // 2. AEM Shortcuts
  const modesCard = createEl('div', { className: 'card' });
  modesCard.appendChild(createEl('h2', { className: 'card-title', textContent: 'AEM Shortcuts' }));
  modesCard.appendChild(
    createEl('div', { className: 'action-row' }, [
      createEl('button', { type: 'button', className: 'mini-btn', textContent: '?wcmmode=disabled', onClick: () => openModifiedUrl('wcmmode') }),
      createEl('button', { type: 'button', className: 'mini-btn', textContent: '?debugClientLibs=true', onClick: () => openModifiedUrl('debugClientLibs') }),
      createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Toggle /editor.html', onClick: () => openModifiedUrl('editor') }),
      createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Page Properties', onClick: () => openModifiedUrl('properties') }),
      createEl('button', { type: 'button', className: 'mini-btn', textContent: 'CRX/DE', onClick: () => openModifiedUrl('crxde') })
    ])
  );
  els.tabSling.appendChild(modesCard);

  // 3. Cache / Dispatcher Headers
  const dispCard = createEl('div', { className: 'card' });
  dispCard.appendChild(
    createEl('h2', { className: 'card-title' }, [
      createEl('span', { textContent: 'Cache & CDN Headers' }),
      createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Fetch HEAD', onClick: fetchDispatcherHeaders })
    ])
  );
  if (lastHeadersResult) {
    if (lastHeadersResult.loading) {
      dispCard.appendChild(createEl('div', { className: 'muted-text', textContent: 'Fetching response headers...' }));
    } else if (lastHeadersResult.error) {
      dispCard.appendChild(createEl('div', { className: 'badge badge-red', textContent: lastHeadersResult.error }));
    } else if (lastHeadersResult.headers.length === 0) {
      dispCard.appendChild(createEl('div', { className: 'muted-text', textContent: `HTTP ${lastHeadersResult.status} — No cache headers exposed.` }));
    } else {
      const sorted = [...lastHeadersResult.headers]
        .map(([k, v]) => ({ k, v, ...classifyHeader(k, v) }))
        .sort((a, b) => a.order - b.order || a.k.localeCompare(b.k));

      dispCard.appendChild(
        createEl('div', { className: 'hdr-legend' }, [
          createEl('span', { className: 'hdr-legend-item' }, [createEl('span', { className: 'hdr-dot hdr-dot-status' }), 'Status']),
          createEl('span', { className: 'hdr-legend-item' }, [createEl('span', { className: 'hdr-dot hdr-dot-aem' }), 'AEM']),
          createEl('span', { className: 'hdr-legend-item' }, [createEl('span', { className: 'hdr-dot hdr-dot-cache' }), 'Cache']),
          createEl('span', { className: 'hdr-legend-item' }, [createEl('span', { className: 'hdr-dot hdr-dot-cdn' }), 'CDN']),
          createEl('span', { className: 'hdr-legend-item' }, [createEl('span', { className: 'hdr-dot hdr-dot-sec' }), 'Security'])
        ])
      );

      const list = createEl('div', { className: 'hdr-list' });
      for (const item of sorted) {
        list.appendChild(
          createEl('div', { className: 'hdr-row', 'data-cat': item.cat }, [
            createEl('div', { className: 'hdr-key', textContent: item.k }),
            renderHeaderValueNode(item.k, item.v)
          ])
        );
      }
      dispCard.appendChild(list);
    }
  }
  els.tabSling.appendChild(dispCard);

  // 4. Data Layer
  const dlCard = createEl('details', { className: 'item-card' });
  dlCard.appendChild(
    createEl('summary', {}, [
      createEl('span', { className: 'item-name', textContent: 'window.adobeDataLayer' }),
      createEl('span', {
        className: `badge ${runtimeGlobals?.hasAdobeDataLayer ? 'badge-high' : 'badge-neutral'}`,
        textContent: runtimeGlobals?.hasAdobeDataLayer ? `${runtimeGlobals.adobeDataLayerLength} items` : 'None'
      })
    ])
  );
  const dlBody = createEl('div', { className: 'item-body' });
  if (runtimeGlobals?.hasAdobeDataLayer) {
    const payload = runtimeGlobals.adobeDataLayerState || runtimeGlobals.adobeDataLayerRaw;
    dlBody.appendChild(createEl('button', { type: 'button', className: 'mini-btn', style: 'align-self:flex-start;', textContent: 'Copy JSON', onClick: () => copyText(JSON.stringify(payload, null, 2), 'Data layer copied') }));
    dlBody.appendChild(jsonCode(payload));
  } else {
    dlBody.appendChild(createEl('div', { className: 'muted-text', textContent: 'window.adobeDataLayer is not defined.' }));
  }
  dlCard.appendChild(dlBody);
  els.tabSling.appendChild(dlCard);

  if (dataLayerDom.length > 0) {
    const domDlCard = createEl('details', { className: 'item-card' });
    domDlCard.appendChild(
      createEl('summary', {}, [
        createEl('span', { className: 'item-name', textContent: `DOM data-cmp-data-layer (${dataLayerDom.length})` })
      ])
    );
    const domDlBody = createEl('div', { className: 'item-body' });
    for (const entry of dataLayerDom.slice(0, 50)) {
      domDlBody.appendChild(
        createEl('div', { className: 'signal-item' }, [
          createEl('div', { style: 'min-width:0;' }, [
            createEl('div', { className: 'item-name', textContent: entry.type || entry.key }),
            entry.title ? createEl('div', { className: 'signal-detail', textContent: entry.title }) : null
          ]),
          entry.uid ? createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Inspect', onClick: () => inspectElementByUid(entry.uid) }) : null
        ])
      );
    }
    domDlCard.appendChild(domDlBody);
    els.tabSling.appendChild(domDlCard);
  }
}

// -----------------------------------------------------------------------------
// Live Tool Dock Actions
// -----------------------------------------------------------------------------
async function highlightOnPage(uid, label) {
  if (!currentTabId || !uid) return;
  try {
    const res = await sendToTab(currentTabId, { type: 'AEM_HIGHLIGHT_ELEMENT', uid, label, scroll: true });
    if (res?.ok) els.btnClearHighlight.classList.remove('hidden');
    else showToast(res?.error || 'Could not highlight');
  } catch {
    showToast('Highlight failed');
  }
}

async function clearHighlight() {
  if (!currentTabId) return;
  try {
    await sendToTab(currentTabId, { type: 'AEM_CLEAR_HIGHLIGHT' });
    els.btnClearHighlight.classList.add('hidden');
  } catch {
    // ignore
  }
}

async function pushOutlineLayersToPage() {
  if (!currentTabId || !currentReport) return;
  const items = currentReport.components
    .filter((c) => activeOutlineLayers.has(c.kind))
    .map((c) => ({ uid: c.uid, name: c.name, kind: c.kind }));
  await sendToTab(currentTabId, { type: 'AEM_TOGGLE_ALL_OVERLAY', enabled: overlayEnabled, items });
}

async function toggleAllOverlay() {
  if (!currentTabId || !currentReport) return;
  overlayEnabled = !overlayEnabled;
  els.btnOverlay.setAttribute('aria-pressed', String(overlayEnabled));
  els.outlineLayerBar.classList.toggle('hidden', !overlayEnabled || els.outlineLayerChips.children.length === 0);
  try {
    await pushOutlineLayersToPage();
    showToast(overlayEnabled ? 'Outlines ON' : 'Outlines OFF');
  } catch {
    overlayEnabled = false;
    els.btnOverlay.setAttribute('aria-pressed', 'false');
    els.outlineLayerBar.classList.add('hidden');
  }
}

async function toggleGridOverlay() {
  if (!currentTabId || !currentReport) return;
  gridEnabled = !gridEnabled;
  els.btnGrid.setAttribute('aria-pressed', String(gridEnabled));
  try {
    await sendToTab(currentTabId, { type: 'AEM_TOGGLE_GRID_OVERLAY', enabled: gridEnabled });
    showToast(gridEnabled ? 'Grid overlay ON' : 'Grid overlay OFF');
  } catch {
    gridEnabled = false;
    els.btnGrid.setAttribute('aria-pressed', 'false');
  }
}

async function togglePicker() {
  if (!currentTabId || !currentReport) return;
  pickerEnabled = !pickerEnabled;
  els.btnPick.setAttribute('aria-pressed', String(pickerEnabled));
  try {
    await sendToTab(currentTabId, { type: 'AEM_TOGGLE_PICKER', enabled: pickerEnabled });
    if (pickerEnabled) showToast('Click any element on page (Esc to cancel)');
  } catch {
    pickerEnabled = false;
    els.btnPick.setAttribute('aria-pressed', 'false');
  }
}

function exportJsonReport() {
  if (!currentReport) return;
  const payload = { ...currentReport, runtimeGlobals };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  let host = 'page';
  try { host = new URL(currentReport.meta.url).hostname.replace(/[^a-z0-9.-]/gi, '_'); } catch {}
  a.href = url;
  a.download = `aem-toolkit-${host}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('JSON report exported');
}

// -----------------------------------------------------------------------------
// Tabs & Event Listeners
// -----------------------------------------------------------------------------
function setActiveTab(tabName) {
  activeTab = tabName;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => setActiveTab(btn.dataset.tab));
});

els.btnTheme.addEventListener('click', toggleTheme);
els.btnWindowMode.addEventListener('click', switchWindowMode);
els.btnScan.addEventListener('click', scanCurrentTab);
els.btnExport.addEventListener('click', exportJsonReport);
els.btnPick.addEventListener('click', togglePicker);
els.btnOverlay.addEventListener('click', toggleAllOverlay);
els.btnGrid.addEventListener('click', toggleGridOverlay);
els.btnClearHighlight.addEventListener('click', clearHighlight);

els.outlineLayerChips.addEventListener('click', async (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  const layer = chip.dataset.layer;
  if (activeOutlineLayers.has(layer)) {
    activeOutlineLayers.delete(layer);
    chip.classList.remove('active');
  } else {
    activeOutlineLayers.add(layer);
    chip.classList.add('active');
  }
  if (overlayEnabled) await pushOutlineLayersToPage();
});

function rafCoalesce(fn) {
  let pending = false;
  return () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      fn();
    });
  };
}

els.componentSearch.addEventListener('input', rafCoalesce(renderComponents));
els.componentFilters.addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  componentKindFilter = chip.dataset.kind;
  els.componentFilters.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === chip));
  renderComponents();
});

els.componentViewMode.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  componentViewMode = btn.dataset.mode;
  els.componentViewMode.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
  renderComponents();
});

els.clientlibSearch.addEventListener('input', rafCoalesce(renderClientlibs));
els.clientlibFilters.addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  clientlibFilter = chip.dataset.filter;
  els.clientlibFilters.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === chip));
  renderClientlibs();
});

els.damSearch.addEventListener('input', rafCoalesce(renderDam));
els.damFilters.addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  damFilter = chip.dataset.filter;
  els.damFilters.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === chip));
  renderDam();
});

// Messages from content script & service worker
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;

  if (msg.type === 'AEM_PICKER_STOPPED') {
    pickerEnabled = false;
    els.btnPick.setAttribute('aria-pressed', 'false');
  } else if (msg.type === 'AEM_ELEMENT_INSPECTED' && msg.detail) {
    pickerEnabled = false;
    els.btnPick.setAttribute('aria-pressed', 'false');
    currentInspectedDetail = msg.detail;
    els.btnClearHighlight.classList.remove('hidden');
    setActiveTab('inspect');
    renderDeepInspector();
  } else if (msg.type === 'AEM_SWITCH_TARGET_TAB' && isWindowMode) {
    targetTabId = msg.tabId || null;
    targetWindowId = msg.windowId || targetWindowId;
    scanCurrentTab();
    sendResponse({ ok: true });
  }

  return false;
});

// Sync theme changes from Options page
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.colorScheme) {
    applyColorScheme(changes.colorScheme.newValue || 'system');
  }
});

// Tab tracking — works cleanly in BOTH Integrated Side Panel and Separate Window modes
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  if (!isWindowMode) {
    if (myWindowId == null || activeInfo.windowId === myWindowId) {
      scanCurrentTab();
    }
    return;
  }
  if (activeInfo.windowId === myWindowId) return;
  try {
    const win = await chrome.windows.get(activeInfo.windowId);
    if (win.type === 'normal') {
      targetTabId = activeInfo.tabId;
      targetWindowId = activeInfo.windowId;
      scanCurrentTab();
    }
  } catch {
    // ignore
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (tabId === currentTabId && changeInfo.status === 'complete') {
    scanCurrentTab();
  }
});

window.addEventListener('pagehide', () => {
  if (currentTabId) {
    clearPageTools(currentTabId).catch(() => {});
  }
});

// Boot
async function init() {
  initWindowModeButton();
  const [win, stored] = await Promise.all([
    chrome.windows.getCurrent().catch(() => null),
    chrome.storage.local.get({ colorScheme: 'system' })
  ]);
  myWindowId = win?.id ?? null;
  if (stored.colorScheme) applyColorScheme(stored.colorScheme);
  await scanCurrentTab();
}

init();
