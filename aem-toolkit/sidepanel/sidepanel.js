// AEM Toolkit — Side Panel Controller (v2 Pro)
let currentTabId = null;
let currentReport = null;
let runtimeGlobals = null;
let currentInspectedDetail = null;
let activeTab = 'overview';
const requestedTabId = Number(new URLSearchParams(location.search).get('tabId')) || null;

// Filter & Tool states
let componentKindFilter = 'all';
let componentViewMode = 'tree'; // 'tree' | 'grouped' | 'flat'
let clientlibFilter = 'aem';
let damFilter = 'all';
let overlayEnabled = false;
let gridEnabled = false;
let pickerEnabled = false;
let rulerEnabled = false;
const activeOutlineLayers = new Set(['core', 'xf', 'cf', 'eds', 'spa']);
let toastTimer = null;

// Sling Lab state
let lastSlingFetch = null;
let lastHeadersResult = null;
let lastAuditResults = null;

// DOM refs
const els = {
  statusBadge: document.getElementById('statusBadge'),
  pageUrl: document.getElementById('pageUrl'),
  btnScan: document.getElementById('btnScan'),
  btnExport: document.getElementById('btnExport'),
  btnPick: document.getElementById('btnPick'),
  btnRuler: document.getElementById('btnRuler'),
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
  selectorTester: document.getElementById('selectorTester'),
  btnTestSelector: document.getElementById('btnTestSelector'),
  selectorResult: document.getElementById('selectorResult'),
  inspectContainer: document.getElementById('inspectContainer'),
  componentSearch: document.getElementById('componentSearch'),
  componentFilters: document.getElementById('componentFilters'),
  componentViewMode: document.getElementById('componentViewMode'),
  componentShownCount: document.getElementById('componentShownCount'),
  componentList: document.getElementById('componentList'),
  clientlibSearch: document.getElementById('clientlibSearch'),
  clientlibFilters: document.getElementById('clientlibFilters'),
  clientlibStats: document.getElementById('clientlibStats'),
  clientlibList: document.getElementById('clientlibList'),
  damSearch: document.getElementById('damSearch'),
  damFilters: document.getElementById('damFilters'),
  damList: document.getElementById('damList'),
  toast: document.getElementById('toast')
};

// -----------------------------------------------------------------------------
// Utilities
// -----------------------------------------------------------------------------
function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2200);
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

// Render JSON as real token nodes instead of plain text for easy scanning.
function jsonCode(value, options = {}) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  const pre = createEl('pre', { className: `code-block json-code ${options.className || ''}` });
  const tokenRe = /("(?:\\.|[^"\\])*")(?=\s*:)|("(?:\\.|[^"\\])*")|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|(\btrue\b|\bfalse\b)|(\bnull\b)|(\{|\}|\[|\]|,|:)/g;
  let last = 0;
  let match;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) pre.appendChild(document.createTextNode(text.slice(last, match.index)));
    const cls = match[1] ? 'json-key' : match[2] ? 'json-string' : match[3] ? 'json-number' : match[4] ? 'json-boolean' : match[5] ? 'json-null' : 'json-punctuation';
    pre.appendChild(createEl('span', { className: cls, textContent: match[0] }));
    last = tokenRe.lastIndex;
  }
  if (last < text.length) pre.appendChild(document.createTextNode(text.slice(last)));
  return pre;
}

// -----------------------------------------------------------------------------
// Page Communication & Scanning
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

async function getActiveTab() {
  if (requestedTabId) {
    try {
      return await chrome.tabs.get(requestedTabId);
    } catch {
      // Fall back to the active tab if the originating tab was closed.
    }
  }
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab || null;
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

async function clearPageTools() {
  if (!currentTabId) return;
  const messages = [
    { type: 'AEM_TOGGLE_ALL_OVERLAY', enabled: false, items: [] },
    { type: 'AEM_TOGGLE_GRID_OVERLAY', enabled: false },
    { type: 'AEM_TOGGLE_PICKER', enabled: false },
    { type: 'AEM_TOGGLE_RULER', enabled: false }
  ];
  await Promise.allSettled(messages.map((message) => sendToTab(currentTabId, message)));
}

function resetToolButtons() {
  overlayEnabled = false;
  gridEnabled = false;
  pickerEnabled = false;
  rulerEnabled = false;
  els.btnOverlay.setAttribute('aria-pressed', 'false');
  els.btnGrid.setAttribute('aria-pressed', 'false');
  els.btnPick.setAttribute('aria-pressed', 'false');
  els.btnRuler.setAttribute('aria-pressed', 'false');
  els.outlineLayerBar.classList.add('hidden');
  els.btnClearHighlight.classList.add('hidden');
}

async function scanCurrentTab() {
  const tab = await getActiveTab();
  if (!tab || !tab.id) {
    showStateMessage('No active browser tab found.');
    return;
  }

  const previousTabId = currentTabId;
  currentTabId = tab.id;
  if (previousTabId && previousTabId !== currentTabId) {
    const oldTabId = currentTabId;
    currentTabId = previousTabId;
    await clearPageTools();
    currentTabId = oldTabId;
  }
  currentInspectedDetail = null;
  lastSlingFetch = null;
  lastHeadersResult = null;
  lastAuditResults = null;
  // Do not leave stale overlays or event handlers behind after a re-scan/navigation.
  await clearPageTools();
  resetToolButtons();

  const url = tab.url || '';
  els.pageUrl.textContent = url || '(unknown URL)';
  els.pageUrl.title = url;

  if (!isInspectableUrl(url)) {
    els.statusBadge.className = 'badge badge-neutral';
    els.statusBadge.textContent = 'Unsupported';
    showStateMessage('AEM Toolkit can only inspect http:// and https:// web pages.');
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
          name: 'window.adobeDataLayer (Runtime)',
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
// Rendering: Overview
// -----------------------------------------------------------------------------
function renderAll() {
  if (!currentReport) return;
  const { detection, components, clientlibs, damAssets } = currentReport;

  const confLabels = {
    high: `AEM ${detection.score}%`,
    medium: `Likely AEM ${detection.score}%`,
    low: `Weak ${detection.score}%`,
    none: 'Not AEM'
  };
  els.statusBadge.className = `badge badge-${detection.confidence}`;
  els.statusBadge.textContent = confLabels[detection.confidence] || 'Unknown';

  els.countComponents.textContent = String(components.length);
  els.countClientlibs.textContent = String(clientlibs.filter((c) => c.isAemClientlib).length);
  els.countDam.textContent = String(damAssets.length);

  renderOverview();
  renderDeepInspector();
  renderComponents();
  renderClientlibs();
  renderDam();
  renderSlingLab();
}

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
        createEl('div', { className: 'kpi-lbl', textContent: 'DAM Assets' })
      ])
    ])
  );

  // Fingerprint card
  const fpCard = createEl('div', { className: 'card' });
  fpCard.appendChild(createEl('h2', { className: 'card-title', textContent: 'AEM Fingerprint & Page Info' }));
  const kv = createEl('div', { className: 'kv-list' });
  const addKv = (k, v) => {
    kv.appendChild(createEl('div', { className: 'kv-key', textContent: k }));
    kv.appendChild(createEl('div', { className: 'kv-val', textContent: v || '—' }));
  };
  addKv('Variants', detection.variants.length ? detection.variants.join(', ') : 'None');
  addKv('Project / Site', detection.inferredProjects.length ? detection.inferredProjects.join(', ') : '—');
  addKv('Template', meta.templateMeta || '—');
  addKv('Body Classes', meta.bodyClasses.length ? meta.bodyClasses.slice(0, 8).join(' ') : '—');
  addKv('Language', meta.lang || '—');
  addKv(
    'AEM Grid',
    grid.hasAemGrid
      ? `${grid.gridCount} grids · ${grid.columnCount} cols (${grid.columnCounts.join('/') || '12'}-col${grid.breakpoints.length ? `, bp: ${grid.breakpoints.join(', ')}` : ''})`
      : grid.parsysCount > 0
      ? `Legacy parsys (${grid.parsysCount})`
      : 'Not detected'
  );
  fpCard.appendChild(kv);

  fpCard.appendChild(
    createEl('div', { className: 'action-row', style: 'margin-top:8px;' }, [
      createEl('button', {
        type: 'button',
        className: 'mini-btn',
        textContent: 'Open Sling Lab →',
        onClick: () => setActiveTab('sling')
      }),
      createEl('button', {
        type: 'button',
        className: 'mini-btn',
        textContent: 'Copy Markdown',
        onClick: () => copyText(buildMarkdownSummary(), 'Markdown summary copied')
      })
    ])
  );
  els.tabOverview.appendChild(fpCard);

  // Signals card
  const sigCard = createEl('div', { className: 'card' });
  sigCard.appendChild(
    createEl('h2', { className: 'card-title' }, [
      createEl('span', { textContent: 'Detection Signals' }),
      createEl('span', { className: 'badge badge-neutral', textContent: String(detection.signals.length) })
    ])
  );
  if (detection.signals.length === 0) {
    sigCard.appendChild(createEl('div', { className: 'muted-text', textContent: 'No AEM-specific signals detected.' }));
  } else {
    for (const s of detection.signals) {
      sigCard.appendChild(
        createEl('div', { className: 'signal-item' }, [
          createEl('div', {}, [
            createEl('div', { style: 'font-weight:600;', textContent: s.label }),
            createEl('div', { className: 'signal-detail', textContent: s.detail })
          ]),
          createEl('span', { className: 'badge badge-blue', textContent: `+${s.weight}` })
        ])
      );
    }
  }
  els.tabOverview.appendChild(sigCard);

  // Ecosystem
  if (detection.ecosystem.length > 0) {
    const ecoCard = createEl('div', { className: 'card' });
    ecoCard.appendChild(createEl('h2', { className: 'card-title', textContent: 'Adobe Ecosystem' }));
    for (const eco of detection.ecosystem) {
      ecoCard.appendChild(
        createEl('div', { className: 'signal-item' }, [
          createEl('div', { style: 'font-weight:600;', textContent: eco.name }),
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
        ' in the top dock (or ',
        createEl('strong', { textContent: 'Inspect' }),
        ' on any item in Components) to view AEM context, Box Model, Computed Styles, DOM Breadcrumb & HTML.'
      ])
    );
    return;
  }

  // 1. Ancestor Breadcrumb Card
  const crumbCard = createEl('div', { className: 'card' });
  crumbCard.appendChild(createEl('h2', { className: 'card-title', textContent: 'DOM & AEM Ancestor Chain' }));
  const crumbRow = createEl('div', { className: 'breadcrumb' });
  const tailAncestors = d.ancestors.slice(-6);
  tailAncestors.forEach((anc) => {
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

  // 2. AEM Context & Quick Actions
  const ctxCard = createEl('div', { className: 'card' });
  ctxCard.appendChild(
    createEl('h2', { className: 'card-title' }, [
      createEl('span', { textContent: 'Selected Element & AEM Context' }),
      badgeForKind(d.aem.kind)
    ])
  );

  const actions = createEl('div', { className: 'action-row', style: 'margin-bottom:8px;' }, [
    createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Highlight', onClick: () => highlightOnPage(d.uid, d.aem.name) }),
    createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Copy Selector', onClick: () => copyText(d.selector, 'Selector copied') }),
    createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Copy XPath', onClick: () => copyText(d.xpath, 'XPath copied') }),
    createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Copy HTML', onClick: () => copyText(d.outerHtml, 'HTML copied') }),
    d.nearestAem && d.nearestAem.uid !== d.uid
      ? createEl('button', {
          type: 'button',
          className: 'mini-btn',
          textContent: `Jump to AEM: ${d.nearestAem.name}`,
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
  addKv('Tag / ID', `<${d.tag}>${d.id ? ' #' + d.id : ''}`);
  addKv('Selector', d.selector);
  addKv('Nearest AEM', d.nearestAem ? `${d.nearestAem.name} (${d.nearestAem.kind})` : 'None');
  if (d.nearestAem?.resourceType) addKv('Sling @type', d.nearestAem.resourceType);
  if (d.aem.cmpIs) addKv('data-cmp-is', d.aem.cmpIs);
  if (d.aem.gridClasses.length) addKv('AEM Grid', d.aem.gridClasses.join(' '));
  if (d.classes.length) addKv('Classes', d.classes.join(' '));
  ctxCard.appendChild(kv);

  if (d.aem.dataLayer || d.nearestAem?.dataLayer) {
    const dl = d.aem.dataLayer || d.nearestAem.dataLayer;
    ctxCard.appendChild(createEl('div', { className: 'kv-key', style: 'margin-top:8px;', textContent: 'data-cmp-data-layer:' }));
    ctxCard.appendChild(jsonCode(dl, { className: 'json-data-layer' }));
  }
  els.inspectContainer.appendChild(ctxCard);

  // 3. Visual Box Model
  const bmCard = createEl('div', { className: 'card' });
  bmCard.appendChild(
    createEl('h2', { className: 'card-title' }, [
      createEl('span', { textContent: 'Box Model' }),
      createEl('span', { className: 'muted-text', textContent: `top:${d.boxModel.top} left:${d.boxModel.left}` })
    ])
  );
  bmCard.appendChild(buildBoxModelWidget(d.boxModel));
  els.inspectContainer.appendChild(bmCard);

  // 4. Computed Styles
  const styleDetails = createEl('details', { className: 'item-card', open: true });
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

  // 5. Data-* & HTML Attributes
  const attrEntries = [...Object.entries(d.dataAttrs), ...Object.entries(d.htmlAttrs)];
  if (attrEntries.length > 0) {
    const attrDetails = createEl('details', { className: 'item-card' });
    attrDetails.appendChild(
      createEl('summary', {}, [
        createEl('span', { className: 'item-name', textContent: `Attributes (${attrEntries.length})` })
      ])
    );
    const attrBody = createEl('div', { className: 'item-body' });
    const akv = createEl('div', { className: 'kv-list' });
    for (const [k, v] of attrEntries) {
      akv.appendChild(createEl('div', { className: 'kv-key', textContent: k }));
      akv.appendChild(createEl('div', { className: 'kv-val', textContent: v }));
    }
    attrBody.appendChild(akv);
    attrDetails.appendChild(attrBody);
    els.inspectContainer.appendChild(attrDetails);
  }

  // 6. Direct Children (click to drill down)
  if (d.children.length > 0) {
    const chDetails = createEl('details', { className: 'item-card' });
    chDetails.appendChild(
      createEl('summary', {}, [
        createEl('span', { className: 'item-name', textContent: `Direct Children (${d.totalChildren})` })
      ])
    );
    const chBody = createEl('div', { className: 'item-body' });
    for (const ch of d.children) {
      chBody.appendChild(
        createEl('div', { className: 'signal-item' }, [
          createEl('div', { className: 'item-name', textContent: ch.isAem ? `${ch.aemName} (<${ch.tag}>)` : `<${ch.tag}>${ch.firstClass ? '.' + ch.firstClass : ''}` }),
          createEl('button', {
            type: 'button',
            className: 'mini-btn',
            textContent: 'Inspect',
            onClick: () => inspectElementByUid(ch.uid)
          })
        ])
      );
    }
    chDetails.appendChild(chBody);
    els.inspectContainer.appendChild(chDetails);
  }

  // 7. Outer HTML snippet
  const htmlDetails = createEl('details', { className: 'item-card' });
  htmlDetails.appendChild(
    createEl('summary', {}, [createEl('span', { className: 'item-name', textContent: 'Outer HTML' })])
  );
  htmlDetails.appendChild(
    createEl('div', { className: 'item-body' }, [
      createEl('pre', { className: 'code-block', textContent: d.outerHtml })
    ])
  );
  els.inspectContainer.appendChild(htmlDetails);
}

// -----------------------------------------------------------------------------
// Rendering: Components Tab (Tree / Grouped / Flat)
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
          node.rect.width ? createEl('span', { className: 'muted-text', textContent: `${node.rect.width}×${node.rect.height}` }) : null
        ]),
        createEl('div', { className: 'action-row' }, [
          createEl('button', {
            type: 'button',
            className: 'mini-btn',
            textContent: 'Inspect',
            onClick: () => inspectElementByUid(node.uid)
          })
        ])
      ]);
      wrap.appendChild(row);
      if (node.children.length > 0) {
        const chWrap = createEl('div', { className: 'tree-children' });
        for (const ch of node.children) chWrap.appendChild(renderNode(ch));
        wrap.appendChild(chWrap);
      }
      return wrap;
    };

    for (const r of roots) els.componentList.appendChild(renderNode(r));
    return;
  }

  if (componentViewMode === 'grouped') {
    const map = new Map();
    for (const c of filtered) {
      const key = `${c.kind}::${c.name}::${c.resourceType}`;
      if (!map.has(key)) map.set(key, { name: c.name, kind: c.kind, resourceType: c.resourceType, items: [] });
      map.get(key).items.push(c);
    }
    const groups = Array.from(map.values()).sort((a, b) => b.items.length - a.items.length);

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
            createEl('div', { className: 'action-row' }, [
              createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Inspect', onClick: () => inspectElementByUid(inst.uid) })
            ])
          ])
        );
      }
      details.appendChild(body);
      els.componentList.appendChild(details);
    }
    return;
  }

  // Flat List
  for (const c of filtered) {
    const details = createEl('details', { className: 'item-card' });
    details.appendChild(
      createEl('summary', {}, [
        createEl('div', { className: 'summary-main' }, [
          createEl('div', { className: 'summary-title-row' }, [
            badgeForKind(c.kind),
            createEl('span', { className: 'item-name', textContent: c.name }),
            c.id ? createEl('span', { className: 'badge badge-neutral', textContent: `#${c.id}` }) : null
          ]),
          createEl('div', { className: 'item-sub', textContent: c.resourceType || c.selector })
        ])
      ])
    );
    const body = createEl('div', { className: 'item-body' });
    body.appendChild(
      createEl('div', { className: 'action-row' }, [
        createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Deep Inspect', onClick: () => inspectElementByUid(c.uid) }),
        createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Highlight', onClick: () => highlightOnPage(c.uid, c.resourceType || c.name) }),
        c.resourceType
          ? createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Copy @type', onClick: () => copyText(c.resourceType, '@type copied') })
          : null
      ])
    );
    const kv = createEl('div', { className: 'kv-list' });
    const addKv = (k, v) => {
      if (!v) return;
      kv.appendChild(createEl('div', { className: 'kv-key', textContent: k }));
      kv.appendChild(createEl('div', { className: 'kv-val', textContent: v }));
    };
    addKv('Selector', c.selector);
    addKv('ResourceType', c.resourceType);
    addKv('Size', `${c.rect.width} × ${c.rect.height} px`);
    if (c.gridClasses.length) addKv('AEM Grid', c.gridClasses.join(' '));
    body.appendChild(kv);
    if (c.dataLayer) {
      body.appendChild(jsonCode(c.dataLayer, { className: 'json-data-layer' }));
    }
    details.appendChild(body);
    els.componentList.appendChild(details);
  }
}

// -----------------------------------------------------------------------------
// Rendering: Clientlibs & DAM
// -----------------------------------------------------------------------------
function renderClientlibs() {
  if (!currentReport) return;
  const query = (els.clientlibSearch.value || '').trim().toLowerCase();
  const all = currentReport.clientlibs;
  const aemOnly = all.filter((c) => c.isAemClientlib);

  els.clientlibStats.textContent = '';
  [
    ['AEM CSS', aemOnly.filter((c) => c.type === 'css').length],
    ['AEM JS', aemOnly.filter((c) => c.type === 'js').length],
    ['Versioned', aemOnly.filter((c) => Boolean(c.versionHash)).length],
    ['Blocking', aemOnly.filter((c) => c.renderBlocking).length]
  ].forEach(([lbl, val]) => {
    els.clientlibStats.appendChild(
      createEl('div', { className: 'kpi-box' }, [
        createEl('div', { className: 'kpi-val', textContent: String(val) }),
        createEl('div', { className: 'kpi-lbl', textContent: lbl })
      ])
    );
  });

  const filtered = all.filter((c) => {
    if (clientlibFilter === 'aem' && !c.isAemClientlib) return false;
    if (clientlibFilter === 'css' && c.type !== 'css') return false;
    if (clientlibFilter === 'js' && c.type !== 'js') return false;
    if (clientlibFilter === 'versioned' && !c.versionHash) return false;
    if (clientlibFilter === 'blocking' && !c.renderBlocking) return false;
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

  for (const c of filtered) {
    const details = createEl('details', { className: 'item-card' });
    details.appendChild(
      createEl('summary', {}, [
        createEl('div', { className: 'summary-main' }, [
          createEl('div', { className: 'summary-title-row' }, [
            createEl('span', { className: `badge ${c.type === 'css' ? 'badge-blue' : 'badge-medium'}`, textContent: c.type.toUpperCase() }),
            createEl('span', { className: `badge ${c.isAemClientlib ? 'badge-purple' : 'badge-neutral'}`, textContent: c.isAemClientlib ? c.proxyType : 'external' }),
            createEl('span', { className: 'item-name', textContent: c.category || c.pathname.split('/').pop() }),
            c.versionHash ? createEl('span', { className: 'badge badge-high', textContent: 'versioned' }) : null,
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
    addKv('Namespace', c.namespace || '—');
    addKv('Minified', c.minified ? 'Yes' : 'No');
    if (c.versionHash) addKv('Cache Hash', `lc-${c.versionHash}-lc`);
    addKv('Placement', c.dynamic ? 'Dynamic' : c.inHead ? '<head>' : '<body>');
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
    els.clientlibList.appendChild(details);
  }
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
    els.damList.appendChild(details);
  }
}

// -----------------------------------------------------------------------------
// Rendering: Sling Lab (JSON Selectors, URL Shortcuts, Dispatcher Audit, Data Layer)
// -----------------------------------------------------------------------------
function buildSlingUrl(suffix) {
  const { origin, basePath } = currentReport.meta;
  const cleanBase = basePath || '';
  if (suffix.startsWith('/')) {
    return `${origin}${cleanBase}${suffix}`;
  }
  return `${origin}${cleanBase}${suffix}`;
}

async function fetchSlingEndpoint(label, url) {
  lastSlingFetch = { label, url, loading: true };
  renderSlingLab();
  try {
    const start = performance.now();
    const res = await fetch(url, { credentials: 'include' });
    const elapsed = Math.round(performance.now() - start);
    const contentType = res.headers.get('content-type') || '';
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
    const truncated = formatted.length > 35000 ? formatted.slice(0, 35000) + '\n\n/* ...truncated (use Open in Tab for full output) */' : formatted;
    lastSlingFetch = {
      label,
      url,
      loading: false,
      status: res.status,
      ok: res.ok,
      elapsed,
      size: text.length,
      contentType,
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
      'via', 'x-vhost', 'x-served-by', 'cf-cache-status', 'etag', 'vary',
      'x-aem-client-country', 'x-frame-options', 'content-security-policy'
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

async function runDispatcherExposureCheck() {
  const { origin, basePath } = currentReport.meta;
  const targets = [
    { label: '.model.json', url: `${origin}${basePath}.model.json` },
    { label: '.1.json', url: `${origin}${basePath}.1.json` },
    { label: '.infinity.json', url: `${origin}${basePath}.infinity.json` },
    { label: '/jcr:content.json', url: `${origin}${basePath}/jcr:content.json` },
    { label: '/content.1.json', url: `${origin}/content.1.json` },
    { label: '/libs/granite/core/content/login.html', url: `${origin}/libs/granite/core/content/login.html` }
  ];
  lastAuditResults = targets.map((t) => ({ ...t, status: 'checking' }));
  renderSlingLab();

  const results = await Promise.all(
    targets.map(async (t) => {
      try {
        const res = await fetch(t.url, { method: 'HEAD', credentials: 'omit' });
        return { ...t, status: res.status, ok: res.ok };
      } catch {
        return { ...t, status: 'ERR', ok: false };
      }
    })
  );
  lastAuditResults = results;
  renderSlingLab();
}

function openModifiedUrl(modifier) {
  const u = new URL(currentReport.meta.url);
  if (modifier === 'wcmmode') {
    u.searchParams.set('wcmmode', 'disabled');
  } else if (modifier === 'debugClientLibs') {
    u.searchParams.set('debugClientLibs', 'true');
  } else if (modifier === 'debugLayout') {
    u.searchParams.set('debug', 'layout');
  } else if (modifier === 'explain') {
    u.searchParams.set('explain', 'true');
  } else if (modifier === 'editor') {
    if (u.pathname.startsWith('/editor.html/')) {
      u.pathname = u.pathname.replace(/^\/editor\.html/, '');
    } else {
      u.pathname = `/editor.html${u.pathname}`;
    }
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

function renderSlingLab() {
  if (!currentReport) return;
  const { meta, dataLayerDom } = currentReport;
  els.tabSling.textContent = '';

  // 1. Sling JSON & Model Selector Explorer
  const jsonCard = createEl('div', { className: 'card' });
  jsonCard.appendChild(createEl('h2', { className: 'card-title', textContent: 'Sling JSON & Model Selectors' }));

  const presets = [
    '.model.json',
    '.1.json',
    '.2.json',
    '.3.json',
    '.tidy.1.json',
    '.infinity.json',
    '.-1.json',
    '/jcr:content.json',
    '/jcr:content.1.json',
    '/jcr:content.infinity.json'
  ];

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

  // Custom selector bar
  const customInput = createEl('input', {
    type: 'text',
    className: 'search-input',
    placeholder: 'Custom suffix (e.g. .sitemap.xml, .caas.json, /jcr:content.2.json)'
  });
  const customRow = createEl('div', { className: 'selector-bar', style: 'margin-top:7px;' }, [
    customInput,
    createEl('button', {
      type: 'button',
      className: 'mini-btn',
      textContent: 'Fetch',
      onClick: () => {
        const val = customInput.value.trim();
        if (val) fetchSlingEndpoint(val, buildSlingUrl(val));
      }
    }),
    createEl('button', {
      type: 'button',
      className: 'mini-btn',
      textContent: 'Open',
      onClick: () => {
        const val = customInput.value.trim();
        if (val) chrome.tabs.create({ url: buildSlingUrl(val) });
      }
    })
  ]);
  jsonCard.appendChild(customRow);

  // Fetch Result Preview
  if (lastSlingFetch) {
    const resWrap = createEl('div', { style: 'margin-top:9px; display:flex; flex-direction:column; gap:6px;' });
    if (lastSlingFetch.loading) {
      resWrap.appendChild(createEl('div', { className: 'muted-text', textContent: `Fetching ${lastSlingFetch.url}...` }));
    } else if (lastSlingFetch.error) {
      resWrap.appendChild(createEl('div', { className: 'badge badge-red', textContent: `Error: ${lastSlingFetch.error}` }));
    } else {
      const statusCls = lastSlingFetch.ok ? 'badge-high' : lastSlingFetch.status === 403 || lastSlingFetch.status === 404 ? 'badge-medium' : 'badge-red';
      resWrap.appendChild(
        createEl('div', { className: 'action-row', style: 'align-items:center;' }, [
          createEl('span', { className: `badge ${statusCls}`, textContent: `HTTP ${lastSlingFetch.status}` }),
          createEl('span', { className: 'muted-text', textContent: `${formatBytes(lastSlingFetch.size)} · ${lastSlingFetch.elapsed}ms` }),
          createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Open Tab', onClick: () => chrome.tabs.create({ url: lastSlingFetch.url }) }),
          createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Copy', onClick: () => copyText(lastSlingFetch.fullBody, 'Response copied') })
        ])
      );
      resWrap.appendChild(lastSlingFetch.isJson ? jsonCode(lastSlingFetch.body || '(empty response)') : createEl('pre', { className: 'code-block', textContent: lastSlingFetch.body || '(empty response)' }));
    }
    jsonCard.appendChild(resWrap);
  }
  els.tabSling.appendChild(jsonCard);

  // 2. AEM Dev & Author Secret Shortcuts
  const modesCard = createEl('div', { className: 'card' });
  modesCard.appendChild(createEl('h2', { className: 'card-title', textContent: 'AEM Modes & URL Shortcuts' }));
  modesCard.appendChild(
    createEl('div', { className: 'action-row' }, [
      createEl('button', { type: 'button', className: 'mini-btn', textContent: '?wcmmode=disabled', onClick: () => openModifiedUrl('wcmmode') }),
      createEl('button', { type: 'button', className: 'mini-btn', textContent: '?debugClientLibs=true', onClick: () => openModifiedUrl('debugClientLibs') }),
      createEl('button', { type: 'button', className: 'mini-btn', textContent: '?debug=layout', onClick: () => openModifiedUrl('debugLayout') }),
      createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Toggle /editor.html', onClick: () => openModifiedUrl('editor') }),
      createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Page Properties', onClick: () => openModifiedUrl('properties') }),
      createEl('button', { type: 'button', className: 'mini-btn', textContent: 'CRX/DE Lite', onClick: () => openModifiedUrl('crxde') })
    ])
  );
  els.tabSling.appendChild(modesCard);

  // 3. Dispatcher & CDN Headers + Security Exposure Audit
  const dispCard = createEl('div', { className: 'card' });
  dispCard.appendChild(createEl('h2', { className: 'card-title', textContent: 'Dispatcher, CDN & Exposure Check' }));
  dispCard.appendChild(
    createEl('div', { className: 'action-row' }, [
      createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Inspect Cache/CDN Headers', onClick: fetchDispatcherHeaders }),
      createEl('button', { type: 'button', className: 'mini-btn', textContent: 'Run Dispatcher Exposure Check', onClick: runDispatcherExposureCheck })
    ])
  );

  if (lastHeadersResult) {
    if (lastHeadersResult.loading) {
      dispCard.appendChild(createEl('div', { className: 'muted-text', style: 'margin-top:7px;', textContent: 'Fetching HEAD response headers...' }));
    } else if (lastHeadersResult.error) {
      dispCard.appendChild(createEl('div', { className: 'badge badge-red', style: 'margin-top:7px;', textContent: lastHeadersResult.error }));
    } else if (lastHeadersResult.headers.length === 0) {
      dispCard.appendChild(createEl('div', { className: 'muted-text', style: 'margin-top:7px;', textContent: `HTTP ${lastHeadersResult.status} — No cache/custom headers exposed.` }));
    } else {
      const hkv = createEl('div', { className: 'kv-list', style: 'margin-top:8px;' });
      for (const [k, v] of lastHeadersResult.headers) {
        hkv.appendChild(createEl('div', { className: 'kv-key', textContent: k }));
        hkv.appendChild(createEl('div', { className: 'kv-val', textContent: v }));
      }
      dispCard.appendChild(hkv);
    }
  }

  if (lastAuditResults) {
    const auditWrap = createEl('div', { style: 'margin-top:8px;' });
    for (const item of lastAuditResults) {
      const badgeCls =
        item.status === 'checking'
          ? 'badge-neutral'
          : item.ok
          ? 'badge-red'
          : 'badge-high';
      const badgeText =
        item.status === 'checking'
          ? '...'
          : item.ok
          ? `Exposed (${item.status})`
          : `Blocked (${item.status})`;
      auditWrap.appendChild(
        createEl('div', { className: 'signal-item' }, [
          createEl('span', { className: 'item-name', textContent: item.label }),
          createEl('span', { className: `badge ${badgeCls}`, textContent: badgeText })
        ])
      );
    }
    dispCard.appendChild(auditWrap);
  }
  els.tabSling.appendChild(dispCard);

  // 4. Data Layer & HTML Comments / Meta (Collapsible)
  const dlCard = createEl('details', { className: 'item-card' });
  dlCard.appendChild(
    createEl('summary', {}, [
      createEl('span', { className: 'item-name', textContent: 'window.adobeDataLayer (Runtime)' }),
      createEl('span', {
        className: `badge ${runtimeGlobals?.hasAdobeDataLayer ? 'badge-high' : 'badge-neutral'}`,
        textContent: runtimeGlobals?.hasAdobeDataLayer ? `${runtimeGlobals.adobeDataLayerLength} items` : 'Not found'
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

  const domDlCard = createEl('details', { className: 'item-card' });
  domDlCard.appendChild(
    createEl('summary', {}, [
      createEl('span', { className: 'item-name', textContent: `DOM data-cmp-data-layer (${dataLayerDom.length})` })
    ])
  );
  const domDlBody = createEl('div', { className: 'item-body' });
  if (dataLayerDom.length === 0) {
    domDlBody.appendChild(createEl('div', { className: 'muted-text', textContent: 'No data-cmp-data-layer attributes found.' }));
  } else {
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
  }
  domDlCard.appendChild(domDlBody);
  els.tabSling.appendChild(domDlCard);

  const metaCard = createEl('details', { className: 'item-card' });
  metaCard.appendChild(
    createEl('summary', {}, [
      createEl('span', { className: 'item-name', textContent: `Meta Tags (${meta.metaTags.length}) & HTML Comments (${meta.htmlComments.length})` })
    ])
  );
  const metaBody = createEl('div', { className: 'item-body' });
  const mkv = createEl('div', { className: 'kv-list' });
  if (meta.canonical) {
    mkv.appendChild(createEl('div', { className: 'kv-key', textContent: 'canonical' }));
    mkv.appendChild(createEl('div', { className: 'kv-val', textContent: meta.canonical }));
  }
  for (const m of meta.metaTags) {
    mkv.appendChild(createEl('div', { className: 'kv-key', textContent: m.name }));
    mkv.appendChild(createEl('div', { className: 'kv-val', textContent: m.content }));
  }
  metaBody.appendChild(mkv);
  if (meta.htmlComments.length > 0) {
    metaBody.appendChild(createEl('pre', { className: 'code-block', textContent: meta.htmlComments.map((c) => `<!-- ${c} -->`).join('\n') }));
  }
  metaCard.appendChild(metaBody);
  els.tabSling.appendChild(metaCard);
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
    els.selectorResult.classList.add('hidden');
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
  els.outlineLayerBar.classList.toggle('hidden', !overlayEnabled);
  try {
    await pushOutlineLayersToPage();
    showToast(overlayEnabled ? 'Component outlines ON' : 'Component outlines OFF');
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
    showToast(gridEnabled ? 'AEM Grid overlay ON' : 'AEM Grid overlay OFF');
  } catch {
    gridEnabled = false;
    els.btnGrid.setAttribute('aria-pressed', 'false');
  }
}

async function togglePicker() {
  if (!currentTabId || !currentReport) return;
  if (rulerEnabled) {
    rulerEnabled = false;
    els.btnRuler.setAttribute('aria-pressed', 'false');
    try { await sendToTab(currentTabId, { type: 'AEM_TOGGLE_RULER', enabled: false }); } catch { /* tab may have navigated */ }
  }
  pickerEnabled = !pickerEnabled;
  els.btnPick.setAttribute('aria-pressed', String(pickerEnabled));
  try {
    await sendToTab(currentTabId, { type: 'AEM_TOGGLE_PICKER', enabled: pickerEnabled });
    if (pickerEnabled) showToast('Hover to preview Box Model • Click to inspect (Esc to exit)');
  } catch {
    pickerEnabled = false;
    els.btnPick.setAttribute('aria-pressed', 'false');
  }
}

async function toggleRuler() {
  if (!currentTabId || !currentReport) return;
  if (pickerEnabled) {
    pickerEnabled = false;
    els.btnPick.setAttribute('aria-pressed', 'false');
    try { await sendToTab(currentTabId, { type: 'AEM_TOGGLE_PICKER', enabled: false }); } catch { /* tab may have navigated */ }
  }
  rulerEnabled = !rulerEnabled;
  els.btnRuler.setAttribute('aria-pressed', String(rulerEnabled));
  try {
    await sendToTab(currentTabId, { type: 'AEM_TOGGLE_RULER', enabled: rulerEnabled });
    if (rulerEnabled) showToast('Ruler ON: Click to pin & measure distance, or Drag a box (Esc to exit)');
  } catch {
    rulerEnabled = false;
    els.btnRuler.setAttribute('aria-pressed', 'false');
  }
}

async function runSelectorTest() {
  if (!currentTabId) return;
  const sel = els.selectorTester.value.trim();
  const res = await sendToTab(currentTabId, { type: 'AEM_HIGHLIGHT_SELECTOR', selector: sel });
  els.selectorResult.classList.remove('hidden');
  if (res?.ok) {
    els.selectorResult.textContent = sel ? `Highlighted ${res.count} matching element(s) on page.` : 'Cleared selector highlights.';
    if (res.count > 0) els.btnClearHighlight.classList.remove('hidden');
  } else {
    els.selectorResult.textContent = `Invalid selector: ${res?.error || 'syntax error'}`;
  }
}

function buildMarkdownSummary() {
  const r = currentReport;
  if (!r) return '';
  const aemLibs = r.clientlibs.filter((c) => c.isAemClientlib);
  return [
    `# AEM Live-Site Inspection Report`,
    `- **URL:** ${r.meta.url}`,
    `- **AEM Detection:** ${r.detection.confidence.toUpperCase()} (${r.detection.score}%)`,
    `- **Variants:** ${r.detection.variants.join(', ') || 'None'}`,
    `- **Projects:** ${r.detection.inferredProjects.join(', ') || '—'}`,
    `- **Template:** ${r.meta.templateMeta || '—'}`,
    `- **Components:** ${r.components.length} (${r.componentSummary.length} unique)`,
    `- **AEM Clientlibs:** ${aemLibs.length}`,
    `- **DAM Assets:** ${r.damAssets.length}`
  ].join('\n');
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

els.btnScan.addEventListener('click', scanCurrentTab);
els.btnExport.addEventListener('click', exportJsonReport);
els.btnPick.addEventListener('click', togglePicker);
els.btnRuler.addEventListener('click', toggleRuler);
els.btnOverlay.addEventListener('click', toggleAllOverlay);
els.btnGrid.addEventListener('click', toggleGridOverlay);
els.btnClearHighlight.addEventListener('click', clearHighlight);
els.btnTestSelector.addEventListener('click', runSelectorTest);
els.selectorTester.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runSelectorTest();
});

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

els.componentSearch.addEventListener('input', renderComponents);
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

els.clientlibSearch.addEventListener('input', renderClientlibs);
els.clientlibFilters.addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  clientlibFilter = chip.dataset.filter;
  els.clientlibFilters.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === chip));
  renderClientlibs();
});

els.damSearch.addEventListener('input', renderDam);
els.damFilters.addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  damFilter = chip.dataset.filter;
  els.damFilters.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === chip));
  renderDam();
});

// Callbacks from content script
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || typeof msg.type !== 'string') return;
  if (msg.type === 'AEM_PICKER_STOPPED') {
    pickerEnabled = false;
    els.btnPick.setAttribute('aria-pressed', 'false');
  } else if (msg.type === 'AEM_RULER_STOPPED') {
    rulerEnabled = false;
    els.btnRuler.setAttribute('aria-pressed', 'false');
  } else if (msg.type === 'AEM_ELEMENT_INSPECTED' && msg.detail) {
    pickerEnabled = false;
    els.btnPick.setAttribute('aria-pressed', 'false');
    currentInspectedDetail = msg.detail;
    els.btnClearHighlight.classList.remove('hidden');
    setActiveTab('inspect');
    renderDeepInspector();
  }
});

if (!requestedTabId) {
  chrome.tabs.onActivated.addListener(() => scanCurrentTab());
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (tabId === currentTabId && changeInfo.status === 'complete') scanCurrentTab();
  });
}

scanCurrentTab();
