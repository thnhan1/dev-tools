(() => {
  if (window.__aemToolkitInspectorLoaded) {
    return;
  }
  window.__aemToolkitInspectorLoaded = true;

  const elementRegistry = new Map();
  const elementToUid = new WeakMap();
  let uidCounter = 0;
  let overlayStyleSheet = null;
  let resizeObserver = null;

  // Shadow DOM Overlay state
  let overlayHost = null;
  let overlayShadow = null;
  let singleHighlightEl = null;
  let singleHighlightTarget = null;
  let allOverlayContainer = null;
  let gridOverlayContainer = null;
  let allOverlayEnabled = false;
  let gridOverlayEnabled = false;
  let allOverlayItems = [];
  let gridOverlayItems = [];
  let rafScrollPending = false;

  // Deep Inspector (Pick) mode state
  let pickerActive = false;
  let pickerHoverEl = null;
  let pickerOverlay = null;
  let pickerMarginBox = null;
  let pickerPaddingBox = null;
  let pickerContentBox = null;
  let pickerTooltip = null;
  let selectedInspectedEl = null;

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------
  function registerElement(el) {
    if (!el || el.nodeType !== 1) return null;
    const existing = elementToUid.get(el);
    if (existing && elementRegistry.get(existing) === el) return existing;
    uidCounter += 1;
    const uid = `aem-${uidCounter}`;
    elementRegistry.set(uid, el);
    elementToUid.set(el, uid);
    return uid;
  }

  function safeJsonParse(str) {
    if (!str || typeof str !== 'string') return null;
    try {
      return JSON.parse(str);
    } catch {
      return null;
    }
  }

  function getClassList(el) {
    if (!el || !el.classList) return [];
    return Array.from(el.classList).filter(Boolean);
  }

  function buildShortSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 4) {
      let seg = cur.tagName.toLowerCase();
      if (cur.id) {
        seg += `#${cur.id}`;
        parts.unshift(seg);
        break;
      }
      const classes = getClassList(cur).slice(0, 2);
      if (classes.length) {
        seg += '.' + classes.join('.');
      }
      parts.unshift(seg);
      cur = cur.parentElement;
      depth += 1;
    }
    return parts.join(' > ');
  }

  function getTextPreview(el) {
    const raw = (el.textContent || '').replace(/\s+/g, ' ').trim();
    return raw.length > 90 ? raw.slice(0, 87) + '...' : raw;
  }

  function parseUrlSafe(rawUrl) {
    if (typeof URL.canParse === 'function' && !URL.canParse(rawUrl, location.href)) {
      return null;
    }
    try {
      return new URL(rawUrl, location.href);
    } catch {
      return null;
    }
  }

  function pxNum(val) {
    const n = parseFloat(val);
    return Number.isFinite(n) ? Math.round(n * 10) / 10 : 0;
  }

  function extractCoreComponentBlock(classes) {
    for (const cls of classes) {
      if (/^cmp-[a-z0-9-]+$/i.test(cls) && !cls.includes('__') && !cls.includes('--')) {
        return cls;
      }
    }
    return null;
  }

  function extractGridClasses(el) {
    const out = [];
    const check = (node) => {
      if (!node) return;
      for (const cls of getClassList(node)) {
        if (cls.startsWith('aem-Grid')) out.push(cls);
      }
    };
    check(el);
    if (el.parentElement && el.parentElement.classList.contains('aem-GridColumn')) {
      check(el.parentElement);
    }
    return Array.from(new Set(out));
  }

  function detectElementAemMeta(el) {
    if (!el || el.nodeType !== 1) return null;
    const classes = getClassList(el);
    const cmpIs = el.getAttribute('data-cmp-is') || '';
    const rawDl = el.getAttribute('data-cmp-data-layer');
    const cqDataPath = el.getAttribute('data-cq-data-path') || '';
    const cfPath = el.getAttribute('data-cmp-contentfragment-path') || '';
    const blockName = el.getAttribute('data-block-name') || '';
    const sectionStatus = el.getAttribute('data-section-status') || '';
    const cmpBlock = extractCoreComponentBlock(classes);

    const isXf =
      classes.includes('experiencefragment') ||
      classes.includes('xfpage') ||
      classes.includes('cmp-experiencefragment');
    const isCf = Boolean(cfPath) || classes.includes('cmp-contentfragment');
    const isGridContainer =
      classes.includes('responsivegrid') ||
      classes.includes('parsys') ||
      classes.includes('iparsys') ||
      cmpBlock === 'cmp-container';
    const isEds = Boolean(blockName) || Boolean(sectionStatus);
    const isSpa = Boolean(cqDataPath) || el.tagName.toLowerCase() === 'aem-page';
    const isCore = Boolean(cmpIs) || Boolean(rawDl) || Boolean(cmpBlock);

    let parsedDl = null;
    let resourceType = '';
    if (rawDl) {
      parsedDl = safeJsonParse(rawDl);
      if (parsedDl && typeof parsedDl === 'object') {
        const keys = Object.keys(parsedDl);
        const firstEntry = keys.length ? parsedDl[keys[0]] : null;
        if (firstEntry && typeof firstEntry === 'object') {
          resourceType = firstEntry['@type'] || '';
        }
      }
    }

    let kind = null;
    if (isXf) kind = 'xf';
    else if (isCf) kind = 'cf';
    else if (isEds) kind = 'eds';
    else if (isSpa) kind = 'spa';
    else if (isCore && !isGridContainer) kind = 'core';
    else if (isGridContainer) kind = 'grid';

    let name = '';
    if (cmpIs) name = cmpIs;
    else if (blockName) name = blockName;
    else if (isXf) name = 'experiencefragment';
    else if (isCf) name = 'contentfragment';
    else if (cmpBlock) name = cmpBlock;
    else if (resourceType) name = resourceType.split('/').pop();
    else if (cqDataPath) name = cqDataPath.split('/').pop();
    else if (isGridContainer) {
      name = classes.find((c) => ['responsivegrid', 'parsys', 'iparsys', 'cmp-container'].includes(c)) || 'container';
    } else if (sectionStatus) {
      name = 'eds-section';
    }

    return {
      isAem: Boolean(kind),
      kind: kind || 'dom',
      name: name || el.tagName.toLowerCase(),
      cmpIs,
      resourceType: resourceType || cfPath || cqDataPath || '',
      dataLayer: parsedDl,
      gridClasses: extractGridClasses(el)
    };
  }

  // ---------------------------------------------------------------------------
  // Deep Element Inspection (for Inspector Tab)
  // ---------------------------------------------------------------------------
  function buildDeepElementReport(el) {
    if (!el || el.nodeType !== 1 || !document.contains(el)) return null;
    selectedInspectedEl = el;
    const uid = registerElement(el);
    const rect = el.getBoundingClientRect();
    const cs = window.getComputedStyle(el);
    const aem = detectElementAemMeta(el);

    // Box model
    const boxModel = {
      width: Math.round(rect.width * 10) / 10,
      height: Math.round(rect.height * 10) / 10,
      top: Math.round(rect.top),
      left: Math.round(rect.left),
      margin: {
        top: pxNum(cs.marginTop),
        right: pxNum(cs.marginRight),
        bottom: pxNum(cs.marginBottom),
        left: pxNum(cs.marginLeft)
      },
      border: {
        top: pxNum(cs.borderTopWidth),
        right: pxNum(cs.borderRightWidth),
        bottom: pxNum(cs.borderBottomWidth),
        left: pxNum(cs.borderLeftWidth)
      },
      padding: {
        top: pxNum(cs.paddingTop),
        right: pxNum(cs.paddingRight),
        bottom: pxNum(cs.paddingBottom),
        left: pxNum(cs.paddingLeft)
      }
    };

    // Computed styles snapshot
    const styles = {
      display: cs.display,
      position: cs.position,
      zIndex: cs.zIndex,
      boxSizing: cs.boxSizing,
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      lineHeight: cs.lineHeight,
      color: cs.color,
      backgroundColor: cs.backgroundColor,
      borderRadius: cs.borderRadius,
      overflow: cs.overflow,
      gap: cs.gap !== 'normal' ? cs.gap : '',
      flexDirection: cs.display.includes('flex') ? cs.flexDirection : '',
      gridTemplateColumns: cs.display.includes('grid') ? cs.gridTemplateColumns : ''
    };

    // All attributes (split AEM data-* vs regular)
    const dataAttrs = {};
    const htmlAttrs = {};
    for (const attr of Array.from(el.attributes)) {
      if (attr.name === 'data-cmp-data-layer') continue;
      if (attr.name.startsWith('data-')) {
        dataAttrs[attr.name] = attr.value.length > 220 ? attr.value.slice(0, 217) + '...' : attr.value;
      } else {
        htmlAttrs[attr.name] = attr.value.length > 180 ? attr.value.slice(0, 177) + '...' : attr.value;
      }
    }

    // Ancestor breadcrumb (up to body) + find nearest AEM component ancestor
    const ancestors = [];
    let nearestAem = aem.isAem ? { uid, ...aem } : null;
    let cur = el.parentElement;
    while (cur && cur.nodeType === 1 && cur.tagName.toLowerCase() !== 'html') {
      const curAem = detectElementAemMeta(cur);
      const curUid = registerElement(cur);
      if (!nearestAem && curAem.isAem) {
        nearestAem = { uid: curUid, ...curAem };
      }
      ancestors.unshift({
        uid: curUid,
        tag: cur.tagName.toLowerCase(),
        id: cur.id || '',
        firstClass: getClassList(cur)[0] || '',
        isAem: curAem.isAem,
        aemName: curAem.isAem ? curAem.name : '',
        aemKind: curAem.kind
      });
      cur = cur.parentElement;
    }

    return {
      uid,
      tag: el.tagName.toLowerCase(),
      id: el.id || '',
      classes: getClassList(el),
      selector: buildShortSelector(el),
      textPreview: getTextPreview(el),
      aem,
      nearestAem,
      boxModel,
      styles,
      dataAttrs,
      htmlAttrs,
      ancestors
    };
  }

  // ---------------------------------------------------------------------------
  // 1. Clientlibs & Resource Analysis
  // ---------------------------------------------------------------------------
  function analyzeClientlibUrl(rawUrl) {
    const parsed = parseUrlSafe(rawUrl);
    if (!parsed) return null;
    const path = parsed.pathname;
    const isCss = /\.css(\?|$)/i.test(path) || path.includes('.css');
    const isJs = /\.js(\?|$)/i.test(path) || path.includes('.js');

    let proxyType = 'external';
    let isAemClientlib = false;
    let namespace = '';
    let category = '';

    const etcClientlibsMatch = path.match(/\/etc\.clientlibs\/(.+)/);
    const etcDesignsMatch = path.match(/\/etc\/designs\/(.+)/);
    const etcLegacyMatch = path.match(/\/etc\/clientlibs\/(.+)/);
    const libsMatch = path.match(/\/libs\/(.+)/);
    const appsMatch = path.match(/\/apps\/(.+)/);

    if (etcClientlibsMatch) {
      isAemClientlib = true;
      proxyType = 'etc.clientlibs';
      const segs = etcClientlibsMatch[1].split('/').filter(Boolean);
      namespace = segs[0] || '';
      if (namespace === 'core' && segs[1] === 'wcm') {
        namespace = 'core/wcm/components';
      }
      const filePart = segs[segs.length - 1] || '';
      category = filePart.replace(/\.lc-[a-f0-9]+-lc/i, '').replace(/(\.min)?\.(js|css)$/i, '');
    } else if (etcDesignsMatch) {
      isAemClientlib = true;
      proxyType = 'etc/designs';
      const segs = etcDesignsMatch[1].split('/').filter(Boolean);
      namespace = segs[0] || '';
      category = (segs[segs.length - 1] || '').replace(/(\.min)?\.(js|css)$/i, '');
    } else if (etcLegacyMatch) {
      isAemClientlib = true;
      proxyType = 'etc/clientlibs';
      const segs = etcLegacyMatch[1].split('/').filter(Boolean);
      namespace = segs[0] || '';
      category = (segs[segs.length - 1] || '').replace(/(\.min)?\.(js|css)$/i, '');
    } else if (libsMatch && /clientlib|granite|cq\b|foundation/i.test(path)) {
      isAemClientlib = true;
      proxyType = 'libs';
      const segs = libsMatch[1].split('/').filter(Boolean);
      namespace = segs.slice(0, 2).join('/');
      category = (segs[segs.length - 1] || '').replace(/(\.min)?\.(js|css)$/i, '');
    } else if (appsMatch && /clientlib/i.test(path)) {
      isAemClientlib = true;
      proxyType = 'apps';
      const segs = appsMatch[1].split('/').filter(Boolean);
      namespace = segs[0] || '';
      category = (segs[segs.length - 1] || '').replace(/(\.min)?\.(js|css)$/i, '');
    }

    const hashMatch = path.match(/\.lc-([a-f0-9]+)-lc/i);
    const versionHash = hashMatch ? hashMatch[1] : null;
    const minified = /\.min\.(js|css)$/i.test(path) || /\.lc-[a-f0-9]+-lc\.min\./i.test(path);

    return {
      url: parsed.href,
      pathname: path,
      host: parsed.host,
      type: isCss ? 'css' : isJs ? 'js' : 'other',
      isAemClientlib,
      proxyType,
      namespace,
      category,
      versionHash,
      minified
    };
  }

  function scanClientlibs() {
    const perfMap = new Map();
    try {
      const entries = performance.getEntriesByType('resource') || [];
      for (const entry of entries) {
        perfMap.set(entry.name, {
          transferSize: typeof entry.transferSize === 'number' && entry.transferSize > 0 ? entry.transferSize : null,
          durationMs: Math.round(entry.duration || 0)
        });
      }
    } catch {
      // Performance API unavailable
    }

    const seen = new Map();

    document.querySelectorAll('link[rel="stylesheet"], link[rel="preload"][as="style"]').forEach((link) => {
      const href = link.getAttribute('href');
      if (!href) return;
      const info = analyzeClientlibUrl(href);
      if (!info) return;
      info.type = 'css';
      const inHead = Boolean(link.closest('head'));
      const media = link.getAttribute('media') || '';
      const isPreload = link.rel === 'preload';
      const perf = perfMap.get(info.url) || {};
      seen.set(info.url, {
        ...info,
        inHead,
        media,
        async: false,
        defer: false,
        isModule: false,
        isPreload,
        renderBlocking: inHead && !isPreload && (!media || media === 'all' || media === 'screen'),
        transferSize: perf.transferSize ?? null,
        durationMs: perf.durationMs ?? null
      });
    });

    document.querySelectorAll('script[src]').forEach((script) => {
      const src = script.getAttribute('src');
      if (!src) return;
      const info = analyzeClientlibUrl(src);
      if (!info) return;
      info.type = 'js';
      const inHead = Boolean(script.closest('head'));
      const isAsync = script.async || script.hasAttribute('async');
      const isDefer = script.defer || script.hasAttribute('defer');
      const isModule = script.type === 'module';
      const perf = perfMap.get(info.url) || {};
      seen.set(info.url, {
        ...info,
        inHead,
        media: '',
        async: isAsync,
        defer: isDefer,
        isModule,
        isPreload: false,
        renderBlocking: inHead && !isAsync && !isDefer && !isModule,
        transferSize: perf.transferSize ?? null,
        durationMs: perf.durationMs ?? null
      });
    });

    for (const [url, perf] of perfMap.entries()) {
      if (seen.has(url)) continue;
      if (!/\/(etc\.clientlibs|etc\/designs|etc\/clientlibs|libs|apps)\//i.test(url)) continue;
      if (!/\.(js|css)(\?|$)/i.test(url)) continue;
      const info = analyzeClientlibUrl(url);
      if (!info || !info.isAemClientlib) continue;
      seen.set(info.url, {
        ...info,
        inHead: false,
        media: '',
        async: true,
        defer: false,
        isModule: false,
        isPreload: false,
        dynamic: true,
        renderBlocking: false,
        transferSize: perf.transferSize ?? null,
        durationMs: perf.durationMs ?? null
      });
    }

    const items = Array.from(seen.values());
    items.sort((a, b) => {
      if (a.isAemClientlib !== b.isAemClientlib) return a.isAemClientlib ? -1 : 1;
      if (a.type !== b.type) return a.type === 'css' ? -1 : 1;
      return a.pathname.localeCompare(b.pathname);
    });
    return items;
  }

  // ---------------------------------------------------------------------------
  // 2. AEM Components & Grid Analysis (with Hierarchy!)
  // ---------------------------------------------------------------------------
  function scanComponentsAndGrid() {
    const gridEls = document.querySelectorAll('.aem-Grid');
    const colEls = document.querySelectorAll('.aem-GridColumn');
    const responsiveGrids = document.querySelectorAll('.responsivegrid');
    const parsysEls = document.querySelectorAll('.parsys, .iparsys');

    const breakpoints = new Set();
    const gridColumnsSet = new Set();
    gridEls.forEach((g) => {
      for (const cls of getClassList(g)) {
        const m = cls.match(/^aem-Grid--([a-z]+)--(\d+)$/i);
        if (m) {
          breakpoints.add(m[1]);
          gridColumnsSet.add(Number(m[2]));
        } else {
          const m2 = cls.match(/^aem-Grid--(\d+)$/i);
          if (m2) gridColumnsSet.add(Number(m2[1]));
        }
      }
    });
    colEls.forEach((c) => {
      for (const cls of getClassList(c)) {
        const m = cls.match(/^aem-GridColumn--([a-z]+)--(\d+|hide|newline)$/i);
        if (m) breakpoints.add(m[1]);
      }
    });

    const grid = {
      hasAemGrid: gridEls.length > 0 || colEls.length > 0,
      gridCount: gridEls.length,
      columnCount: colEls.length,
      responsiveGridCount: responsiveGrids.length,
      parsysCount: parsysEls.length,
      breakpoints: Array.from(breakpoints),
      columnCounts: Array.from(gridColumnsSet).sort((a, b) => b - a)
    };

    const components = [];
    const dataLayerDom = [];
    const elToUid = new Map();

    function inspectCandidate(el) {
      if (!el || el.nodeType !== 1 || elToUid.has(el)) return;
      if (el.id === 'aem-toolkit-overlay-root') return;

      const classes = getClassList(el);
      const meta = detectElementAemMeta(el);
      const isGridChild =
        !meta.isAem &&
        el.parentElement &&
        (el.parentElement.classList.contains('aem-GridColumn') ||
          el.parentElement.classList.contains('parsys')) &&
        classes.length > 0 &&
        !classes.includes('aem-Grid');

      if (!meta.isAem && !isGridChild) return;

      const uid = registerElement(el);
      elToUid.set(el, uid);

      const kind = meta.isAem ? meta.kind : 'custom';
      const name = meta.isAem ? meta.name : classes[0] || el.tagName.toLowerCase();

      if (meta.dataLayer && typeof meta.dataLayer === 'object') {
        const keys = Object.keys(meta.dataLayer);
        const firstEntry = keys.length ? meta.dataLayer[keys[0]] : null;
        if (firstEntry && typeof firstEntry === 'object') {
          dataLayerDom.push({
            uid,
            key: keys[0],
            type: firstEntry['@type'] || '',
            title: firstEntry['dc:title'] || firstEntry['xdm:title'] || '',
            linkURL: firstEntry['xdm:linkURL'] || '',
            modifyDate: firstEntry['repo:modifyDate'] || '',
            raw: meta.dataLayer
          });
        }
      }

      const dataAttrs = {};
      for (const attr of Array.from(el.attributes)) {
        if (
          attr.name.startsWith('data-cmp-') ||
          attr.name.startsWith('data-cq-') ||
          attr.name.startsWith('data-block-') ||
          attr.name.startsWith('data-section-') ||
          attr.name.startsWith('data-sly-')
        ) {
          if (attr.name !== 'data-cmp-data-layer') {
            dataAttrs[attr.name] = attr.value.length > 140 ? attr.value.slice(0, 137) + '...' : attr.value;
          }
        }
      }

      const rect = el.getBoundingClientRect();

      // Determine parent component uid for tree view
      let parentUid = null;
      let p = el.parentElement;
      while (p) {
        if (elToUid.has(p)) {
          parentUid = elToUid.get(p);
          break;
        }
        p = p.parentElement;
      }

      components.push({
        uid,
        parentUid,
        name,
        kind,
        tag: el.tagName.toLowerCase(),
        id: el.id || '',
        classes: classes.slice(0, 12),
        selector: buildShortSelector(el),
        cmpIs: meta.cmpIs,
        resourceType: meta.resourceType,
        dataLayer: meta.dataLayer,
        gridClasses: meta.gridClasses,
        dataAttrs,
        rect: {
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        },
        textPreview: getTextPreview(el)
      });
    }

    const selectorList = [
      '[data-cmp-is]',
      '[data-cmp-data-layer]',
      '[data-cq-data-path]',
      '[data-cmp-contentfragment-path]',
      '[data-block-name]',
      '[data-section-status]',
      '.experiencefragment',
      '.xfpage',
      '.cmp-experiencefragment',
      '.cmp-contentfragment',
      '.responsivegrid',
      '.parsys',
      '.iparsys',
      '[class*="cmp-"]',
      '.aem-GridColumn > div',
      '.aem-GridColumn > section',
      '.aem-GridColumn > article',
      '.aem-GridColumn > header',
      '.aem-GridColumn > footer',
      '.aem-GridColumn > nav'
    ].join(',');

    try {
      const nodes = document.querySelectorAll(selectorList);
      nodes.forEach((node) => inspectCandidate(node));
    } catch (err) {
      console.warn('[AEM Toolkit] component selector scan warning:', err);
    }

    const summaryMap = new Map();
    for (const c of components) {
      const key = `${c.kind}::${c.name}::${c.resourceType}`;
      if (!summaryMap.has(key)) {
        summaryMap.set(key, { name: c.name, kind: c.kind, resourceType: c.resourceType, count: 0, uids: [] });
      }
      const entry = summaryMap.get(key);
      entry.count += 1;
      entry.uids.push(c.uid);
    }
    const componentSummary = Array.from(summaryMap.values()).sort((a, b) => b.count - a.count);

    return { grid, components, componentSummary, dataLayerDom };
  }

  // ---------------------------------------------------------------------------
  // 3. DAM & Dynamic Media Assets
  // ---------------------------------------------------------------------------
  function classifyAssetUrl(rawUrl) {
    const parsed = parseUrlSafe(rawUrl);
    if (!parsed) return null;
    const href = parsed.href;
    const path = parsed.pathname;

    const isDam = /\/content\/dam\//i.test(path);
    const isCoreImg = /\.coreimg\./i.test(path);
    const isDynamicMedia =
      /scene7\.com\/is\/(image|content)\//i.test(href) ||
      /\/adobe\/dynamicmedia\/deliver\//i.test(path) ||
      /\/is\/image\//i.test(path);

    if (!isDam && !isCoreImg && !isDynamicMedia) return null;

    let sourceType = 'dam';
    if (isDynamicMedia) sourceType = 'dynamic-media';
    else if (isCoreImg) sourceType = 'coreimg';

    let damPath = path;
    const damIdx = path.toLowerCase().indexOf('/content/dam/');
    if (damIdx >= 0) damPath = path.slice(damIdx);

    let rendition = '';
    const rendMatch = path.match(/jcr:content\/renditions\/([^/?#]+)/i);
    const coreImgMatch = path.match(/\.coreimg\.([^/?#]+)/i);
    if (rendMatch) rendition = rendMatch[1];
    else if (coreImgMatch) rendition = 'coreimg.' + coreImgMatch[1];
    else if (isDynamicMedia) {
      const params = [];
      for (const k of ['wid', 'hei', 'fmt', 'qlt', 'fit', 'scl']) {
        if (parsed.searchParams.has(k)) params.push(`${k}=${parsed.searchParams.get(k)}`);
      }
      const presetMatch = path.match(/\$([^$]+)\$/);
      if (presetMatch) params.unshift(`preset:$${presetMatch[1]}$`);
      rendition = params.join(', ');
    }

    const cleanPath = path.replace(/\/jcr:content\/.*$/i, '');
    const filename = cleanPath.split('/').filter(Boolean).pop() || path;
    const extMatch = path.match(/\.([a-z0-9]{2,5})(?:[?#]|$)/i);
    const format = (parsed.searchParams.get('fmt') || (extMatch ? extMatch[1] : '')).toLowerCase();

    return { url: href, damPath, filename, sourceType, rendition, format };
  }

  function scanDamAssets() {
    const assets = [];
    const seen = new Set();

    function addAsset(el, rawUrl, extra = {}) {
      if (!rawUrl || rawUrl.startsWith('data:')) return;
      const info = classifyAssetUrl(rawUrl);
      if (!info) return;
      const dedupeKey = `${info.url}::${el ? el.tagName : ''}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      assets.push({ uid: el ? registerElement(el) : null, ...info, ...extra });
    }

    document.querySelectorAll('img').forEach((img) => {
      const src = img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src') || '';
      addAsset(img, src, {
        tag: 'img',
        alt: img.alt || '',
        naturalWidth: img.naturalWidth || 0,
        naturalHeight: img.naturalHeight || 0,
        lazy: img.loading === 'lazy' || img.hasAttribute('data-cmp-lazy')
      });
    });

    document.querySelectorAll('[data-cmp-src]').forEach((el) => {
      const templateSrc = el.getAttribute('data-cmp-src') || '';
      const concrete = templateSrc.replace('{.width}', '');
      addAsset(el, concrete, {
        tag: el.tagName.toLowerCase(),
        alt: el.getAttribute('data-asset') || '',
        widths: el.getAttribute('data-cmp-widths') || '',
        lazy: el.hasAttribute('data-cmp-lazy'),
        isTemplate: templateSrc.includes('{.width}')
      });
    });

    document.querySelectorAll('picture source[srcset]').forEach((source) => {
      const firstUrl = (source.getAttribute('srcset') || '').split(',')[0]?.trim().split(/\s+/)[0];
      addAsset(source.parentElement, firstUrl, {
        tag: 'picture>source',
        media: source.getAttribute('media') || '',
        mimeType: source.getAttribute('type') || ''
      });
    });

    document.querySelectorAll('a[href*="/content/dam/"]').forEach((a) => {
      addAsset(a, a.getAttribute('href'), { tag: 'a', alt: getTextPreview(a) });
    });

    document.querySelectorAll('[style*="background"]').forEach((el) => {
      const styleVal = el.getAttribute('style') || '';
      const m = styleVal.match(/url\(['"]?([^'")]+)['"]?\)/i);
      if (m && m[1]) addAsset(el, m[1], { tag: el.tagName.toLowerCase(), alt: 'CSS background-image' });
    });

    return assets;
  }

  // ---------------------------------------------------------------------------
  // 4. Meta, HTML Comments & AEM Fingerprinting
  // ---------------------------------------------------------------------------
  function scanMetaAndComments() {
    const metaTags = [];
    let templateMeta = '';
    let cqPageModelRoot = '';

    document.querySelectorAll('meta').forEach((m) => {
      const name = m.getAttribute('name') || m.getAttribute('property') || m.getAttribute('http-equiv') || '';
      const content = m.getAttribute('content') || '';
      if (!name && !content) return;
      if (name === 'template') templateMeta = content;
      if (name === 'cq:pagemodel_root_url') cqPageModelRoot = content;

      let group = 'other';
      if (/^(template|cq:|aem|sling)/i.test(name)) group = 'aem';
      else if (/^og:/i.test(name)) group = 'og';
      else if (/^twitter:/i.test(name)) group = 'twitter';
      else if (/^(description|keywords|robots|viewport|author|generator)$/i.test(name)) group = 'seo';
      metaTags.push({ name, content, group });
    });

    const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
    const hreflangs = Array.from(document.querySelectorAll('link[rel="alternate"][hreflang]')).map((l) => ({
      lang: l.getAttribute('hreflang') || '',
      href: l.getAttribute('href') || ''
    }));
    const jsonLdCount = document.querySelectorAll('script[type="application/ld+json"]').length;

    const htmlComments = [];
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_COMMENT);
    let node;
    while ((node = walker.nextNode()) && htmlComments.length < 30) {
      const text = (node.nodeValue || '').trim();
      if (!text) continue;
      if (/#include|esi:|aem|cq|sling|dispatcher|clientlib|build|version|template|xf|experience/i.test(text) || text.length <= 120) {
        htmlComments.push(text.length > 200 ? text.slice(0, 197) + '...' : text);
      }
    }

    const basePath = location.pathname.endsWith('/')
      ? location.pathname.slice(0, -1)
      : location.pathname.replace(/\.html?$/i, '');

    return {
      url: location.href,
      origin: location.origin,
      pathname: location.pathname,
      basePath: basePath || '',
      title: document.title || '',
      lang: document.documentElement.lang || '',
      bodyClasses: getClassList(document.body),
      htmlClasses: getClassList(document.documentElement),
      templateMeta,
      cqPageModelRoot,
      canonical,
      hreflangs,
      jsonLdCount,
      metaTags,
      htmlComments,
      modelJsonUrl: cqPageModelRoot
        ? parseUrlSafe(cqPageModelRoot)?.href || cqPageModelRoot
        : `${location.origin}${basePath || '/content'}.model.json`
    };
  }

  function buildDetection(meta, clientlibs, grid, components, damAssets, dataLayerDom) {
    const signals = [];
    const variants = new Set();
    const projects = new Set();
    const ecosystem = [];
    let score = 0;

    const etcClientlibs = clientlibs.filter((c) => c.proxyType === 'etc.clientlibs');
    const legacyClientlibs = clientlibs.filter((c) => c.proxyType === 'etc/designs' || c.proxyType === 'etc/clientlibs');
    const versionedClientlibs = clientlibs.filter((c) => Boolean(c.versionHash));

    if (etcClientlibs.length > 0) {
      score += 35;
      variants.add('AEM Sites');
      signals.push({ category: 'Clientlibs', label: '/etc.clientlibs/ proxy paths', detail: `${etcClientlibs.length} proxied clientlib(s)`, weight: 35 });
      etcClientlibs.forEach((c) => {
        if (c.namespace && !['core/wcm/components', 'granite', 'foundation', 'clientlibs'].includes(c.namespace)) {
          projects.add(c.namespace);
        }
      });
    }
    if (legacyClientlibs.length > 0) {
      score += 25;
      variants.add('AEM Classic / Legacy Clientlibs');
      signals.push({ category: 'Clientlibs', label: '/etc/designs/ or /etc/clientlibs/', detail: `${legacyClientlibs.length} legacy clientlib(s)`, weight: 25 });
    }
    if (versionedClientlibs.length > 0) {
      score += 10;
      variants.add('AEMaaCS / Versioned Clientlibs');
      signals.push({ category: 'Caching', label: 'Versioned clientlibs (lc-hash-lc)', detail: `${versionedClientlibs.length} cache-busted bundle(s)`, weight: 10 });
    }

    const coreComponents = components.filter((c) => c.kind === 'core');
    if (coreComponents.length > 0) {
      score += 25;
      variants.add('AEM Core Components');
      signals.push({ category: 'Components', label: 'AEM Core Components (cmp-* / data-cmp-*)', detail: `${coreComponents.length} instance(s)`, weight: 25 });
    }

    if (dataLayerDom.length > 0) {
      score += 15;
      ecosystem.push({ name: 'Adobe Client Data Layer (DOM)', detail: `${dataLayerDom.length} data-cmp-data-layer attributes` });
      signals.push({ category: 'Data Layer', label: 'data-cmp-data-layer attributes', detail: `${dataLayerDom.length} component entries`, weight: 15 });
      dataLayerDom.forEach((entry) => {
        if (entry.type && entry.type.includes('/')) {
          const proj = entry.type.split('/')[0];
          if (proj && proj !== 'core') projects.add(proj);
        }
      });
    }

    if (grid.hasAemGrid || grid.responsiveGridCount > 0 || grid.parsysCount > 0) {
      score += 20;
      variants.add('AEM Responsive Grid');
      signals.push({ category: 'Layout', label: 'AEM Grid / ResponsiveGrid / Parsys', detail: `${grid.gridCount} grids, ${grid.columnCount} cols`, weight: 20 });
    }

    const damCount = damAssets.filter((a) => a.sourceType === 'dam' || a.sourceType === 'coreimg').length;
    const dmCount = damAssets.filter((a) => a.sourceType === 'dynamic-media').length;
    if (damCount > 0) {
      score += 20;
      signals.push({ category: 'DAM', label: '/content/dam/ or .coreimg. assets', detail: `${damCount} DAM asset(s)`, weight: 20 });
      damAssets.forEach((a) => {
        const m = a.damPath.match(/^\/content\/dam\/([^/]+)/i);
        if (m && m[1]) projects.add(m[1]);
      });
    }
    if (dmCount > 0) {
      score += 10;
      ecosystem.push({ name: 'Adobe Dynamic Media / Scene7', detail: `${dmCount} asset(s)` });
      signals.push({ category: 'DAM', label: 'Dynamic Media / Scene7 URLs', detail: `${dmCount} asset(s)`, weight: 10 });
    }

    if (meta.templateMeta) {
      score += 10;
      signals.push({ category: 'Metadata', label: '<meta name="template">', detail: meta.templateMeta, weight: 10 });
    }
    if (meta.bodyClasses.includes('basicpage') || meta.bodyClasses.includes('xfpage')) {
      score += 10;
      signals.push({ category: 'HTML', label: 'AEM page body class', detail: meta.bodyClasses.filter((c) => /page|xf/i.test(c)).join(', '), weight: 10 });
    }

    const spaCount = components.filter((c) => c.kind === 'spa').length;
    if (meta.cqPageModelRoot || spaCount > 0) {
      score += 20;
      variants.add('AEM SPA Editor');
      signals.push({ category: 'SPA', label: 'AEM SPA Editor markers', detail: meta.cqPageModelRoot || `${spaCount} data-cq-data-path`, weight: 20 });
    }

    const edsCount = components.filter((c) => c.kind === 'eds').length;
    const hasHlxMedia = Boolean(document.querySelector('img[src*="media_"], script[src*="/scripts/aem.js"], script[src*="/scripts/lib-franklin.js"]'));
    if (edsCount > 0 || hasHlxMedia) {
      score += 30;
      variants.add('AEM Edge Delivery Services (EDS)');
      signals.push({ category: 'EDS', label: 'Edge Delivery Services (Franklin/Helix)', detail: `${edsCount} block/section(s)`, weight: 30 });
    }

    const xfCount = components.filter((c) => c.kind === 'xf').length;
    const cfCount = components.filter((c) => c.kind === 'cf').length;
    if (xfCount > 0) ecosystem.push({ name: 'Experience Fragments (XF)', detail: `${xfCount} fragment(s)` });
    if (cfCount > 0) ecosystem.push({ name: 'Content Fragments (CF)', detail: `${cfCount} fragment(s)` });

    const allScripts = clientlibs.map((c) => c.url);
    if (allScripts.some((u) => /assets\.adobedtm\.com/i.test(u))) ecosystem.push({ name: 'Adobe Tags / Launch', detail: 'assets.adobedtm.com' });
    if (allScripts.some((u) => /alloy(\.min)?\.js/i.test(u))) ecosystem.push({ name: 'AEP Web SDK', detail: 'alloy.js' });
    if (allScripts.some((u) => /\/at(\.min)?\.js/i.test(u))) ecosystem.push({ name: 'Adobe Target', detail: 'at.js' });

    const cappedScore = Math.min(100, score);
    let confidence = 'none';
    if (cappedScore >= 50) confidence = 'high';
    else if (cappedScore >= 25) confidence = 'medium';
    else if (cappedScore > 0) confidence = 'low';

    return {
      isAem: cappedScore >= 25,
      confidence,
      score: cappedScore,
      variants: Array.from(variants),
      signals,
      inferredProjects: Array.from(projects),
      ecosystem
    };
  }

  function scanPage() {
    elementRegistry.clear();
    uidCounter = 0;

    const clientlibs = scanClientlibs();
    const { grid, components, componentSummary, dataLayerDom } = scanComponentsAndGrid();
    const damAssets = scanDamAssets();
    const meta = scanMetaAndComments();
    const detection = buildDetection(meta, clientlibs, grid, components, damAssets, dataLayerDom);

    return {
      scannedAt: new Date().toISOString(),
      meta,
      detection,
      grid,
      components,
      componentSummary,
      clientlibs,
      damAssets,
      dataLayerDom
    };
  }

  // ---------------------------------------------------------------------------
  // 5. Shadow DOM Overlay Engine (Outlines, Grid Visualizer, Box-Model Inspector, Pro Ruler)
  // ---------------------------------------------------------------------------
  function ensureOverlayRoot() {
    if (overlayHost && document.documentElement.contains(overlayHost)) {
      return overlayShadow;
    }
    overlayHost = document.createElement('div');
    overlayHost.id = 'aem-toolkit-overlay-root';
    overlayHost.style.cssText =
      'position:fixed;inset:0;pointer-events:none;z-index:2147483646;margin:0;padding:0;border:0;';
    overlayShadow = overlayHost.attachShadow({ mode: 'open' });

    const cssText = `
      * { box-sizing: border-box; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
      .overlay-layer { position: fixed; inset: 0; contain: layout style; pointer-events: none; }

      /* Single Highlight */
      .single-box {
        position: fixed;
        top: 0;
        left: 0;
        will-change: transform;
        border: 2px solid #fa0f00;
        background: rgba(250, 15, 0, 0.08);
        border-radius: 2px;
        pointer-events: none;
        box-shadow: 0 0 0 1px rgba(255,255,255,0.75);
      }
      .single-label {
        position: absolute;
        top: -22px;
        left: -2px;
        background: #fa0f00;
        color: #fff;
        font-size: 11px;
        font-weight: 600;
        padding: 2px 7px;
        border-radius: 3px 3px 3px 0;
        white-space: nowrap;
        max-width: 380px;
        overflow: hidden;
        text-overflow: ellipsis;
        box-shadow: 0 2px 8px rgba(0,0,0,0.3);
      }

      /* Component Outlines */
      .all-box {
        position: fixed;
        top: 0;
        left: 0;
        will-change: transform;
        border: 1.5px solid #0284c7;
        background: rgba(2, 132, 199, 0.04);
        pointer-events: none;
      }
      .all-box[data-kind="xf"] { border-color: #9333ea; background: rgba(147, 51, 234, 0.06); }
      .all-box[data-kind="cf"] { border-color: #0d9488; background: rgba(13, 148, 136, 0.06); }
      .all-box[data-kind="eds"] { border-color: #ea580c; background: rgba(234, 88, 12, 0.06); }
      .all-box[data-kind="spa"] { border-color: #d97706; background: rgba(217, 119, 6, 0.05); }
      .all-box[data-kind="grid"] { border-color: #64748b; background: transparent; border-style: dashed; }
      .all-box[data-kind="custom"] { border-color: #4f46e5; background: rgba(79, 70, 229, 0.04); border-style: dashed; }
      .all-tag {
        position: absolute;
        top: 0;
        left: 0;
        background: #0284c7;
        color: #fff;
        font-size: 9.5px;
        font-weight: 600;
        line-height: 1.25;
        padding: 1px 5px;
        border-radius: 0 0 3px 0;
        white-space: nowrap;
        max-width: 220px;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .all-box[data-kind="xf"] .all-tag { background: #9333ea; }
      .all-box[data-kind="cf"] .all-tag { background: #0d9488; }
      .all-box[data-kind="eds"] .all-tag { background: #ea580c; }
      .all-box[data-kind="spa"] .all-tag { background: #d97706; }
      .all-box[data-kind="grid"] .all-tag { background: #475569; }
      .all-box[data-kind="custom"] .all-tag { background: #4f46e5; }

      /* AEM Grid Column Overlay */
      .grid-col-box {
        position: fixed;
        top: 0;
        left: 0;
        will-change: transform;
        border: 1px dashed rgba(236, 72, 153, 0.85);
        background: rgba(236, 72, 153, 0.05);
        pointer-events: none;
      }
      .grid-col-tag {
        position: absolute;
        bottom: 0;
        right: 0;
        background: rgba(219, 39, 119, 0.92);
        color: #fff;
        font-size: 9.5px;
        font-weight: 600;
        padding: 1px 5px;
        border-radius: 3px 0 0 0;
        white-space: nowrap;
      }

      /* Deep Inspector Box-Model Hover */
      .bm-margin {
        position: fixed;
        top: 0;
        left: 0;
        will-change: transform;
        background: rgba(249, 115, 22, 0.22);
        pointer-events: none;
      }
      .bm-padding {
        position: fixed;
        top: 0;
        left: 0;
        will-change: transform;
        background: rgba(34, 197, 94, 0.22);
        border: 1px solid rgba(22, 163, 74, 0.85);
        pointer-events: none;
      }
      .bm-content {
        position: fixed;
        top: 0;
        left: 0;
        will-change: transform;
        background: rgba(59, 130, 246, 0.25);
        border: 1.5px solid #2563eb;
        pointer-events: none;
      }
      .picker-tip {
        position: fixed;
        top: 0;
        left: 0;
        will-change: transform;
        background: rgba(15, 23, 42, 0.95);
        color: #f8fafc;
        font-size: 11px;
        padding: 6px 9px;
        border-radius: 6px;
        border: 1px solid rgba(148, 163, 184, 0.35);
        box-shadow: 0 8px 24px rgba(0,0,0,0.4);
        pointer-events: none;
        max-width: 360px;
        line-height: 1.45;
      }
      .picker-tip .pt-head { color: #38bdf8; font-weight: 700; }
      .picker-tip .pt-aem { color: #fb7185; font-weight: 700; }
      .picker-tip .pt-dim { color: #a7f3d0; }
      .picker-tip .pt-sub { color: #94a3b8; font-size: 10px; }
    `;

    // Use Blink's Constructable Stylesheets (parsed once in C++) when supported.
    if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in overlayShadow) {
      if (!overlayStyleSheet) {
        overlayStyleSheet = new CSSStyleSheet();
        overlayStyleSheet.replaceSync(cssText);
      }
      overlayShadow.adoptedStyleSheets = [overlayStyleSheet];
    } else {
      const style = document.createElement('style');
      style.textContent = cssText;
      overlayShadow.appendChild(style);
    }

    allOverlayContainer = document.createElement('div');
    allOverlayContainer.className = 'overlay-layer';
    gridOverlayContainer = document.createElement('div');
    gridOverlayContainer.className = 'overlay-layer';
    overlayShadow.appendChild(allOverlayContainer);
    overlayShadow.appendChild(gridOverlayContainer);

    document.documentElement.appendChild(overlayHost);
    if (!resizeObserver && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(refreshOverlayPositions);
      resizeObserver.observe(document.documentElement);
    }
    return overlayShadow;
  }

  function applyBoxRect(box, r, vw, vh) {
    if ((r.width === 0 && r.height === 0) || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) {
      if (box.style.display !== 'none') box.style.display = 'none';
      return;
    }
    if (box.style.display !== 'block') box.style.display = 'block';
    box.style.transform = `translate3d(${r.left}px, ${r.top}px, 0)`;
    box.style.width = `${r.width}px`;
    box.style.height = `${r.height}px`;
  }

  function positionBox(box, el) {
    applyBoxRect(box, el.getBoundingClientRect(), window.innerWidth, window.innerHeight);
  }

  function clearSingleHighlight() {
    if (singleHighlightEl) {
      singleHighlightEl.remove();
      singleHighlightEl = null;
    }
    singleHighlightTarget = null;
  }

  function highlightElement(uid, labelText, scroll = true) {
    const el = elementRegistry.get(uid);
    if (!el || !document.contains(el)) {
      return { ok: false, error: 'Element no longer in DOM. Try re-scanning.' };
    }

    ensureOverlayRoot();
    clearSingleHighlight();

    if (scroll) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    }

    const box = document.createElement('div');
    box.className = 'single-box';
    const label = document.createElement('div');
    label.className = 'single-label';
    const rect = el.getBoundingClientRect();
    label.textContent = `${labelText || el.tagName.toLowerCase()} (${Math.round(rect.width)}×${Math.round(rect.height)})`;
    box.appendChild(label);
    overlayShadow.appendChild(box);

    singleHighlightEl = box;
    singleHighlightTarget = el;
    positionBox(box, el);

    setTimeout(() => {
      if (singleHighlightEl === box && singleHighlightTarget === el) {
        positionBox(box, el);
      }
    }, 350);

    return { ok: true };
  }

  // Component Outlines (filtered by kinds) — batched reads before writes + scheduler.yield()
  async function renderAllOverlays(items) {
    ensureOverlayRoot();
    allOverlayContainer.textContent = '';
    allOverlayItems = [];

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const BATCH = 30;
    for (let i = 0; i < items.length; i += BATCH) {
      if (!allOverlayEnabled) return;
      const slice = items.slice(i, i + BATCH);
      const measured = [];
      for (const item of slice) {
        const el = elementRegistry.get(item.uid);
        if (!el || !document.contains(el)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 4 || rect.height < 4) continue;
        measured.push({ item, el, rect });
      }
      await new Promise((resolve) =>
        requestAnimationFrame(() => {
          const frag = document.createDocumentFragment();
          for (const { item, el, rect } of measured) {
            const box = document.createElement('div');
            box.className = 'all-box';
            box.dataset.kind = item.kind || 'custom';
            const tag = document.createElement('div');
            tag.className = 'all-tag';
            tag.textContent = `${item.name} · ${Math.round(rect.width)}×${Math.round(rect.height)}`;
            box.appendChild(tag);
            applyBoxRect(box, rect, vw, vh);
            frag.appendChild(box);
            allOverlayItems.push({ box, el });
          }
          allOverlayContainer.appendChild(frag);
          resolve();
        })
      );
      if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
    }
  }

  function clearAllOverlays() {
    allOverlayEnabled = false;
    allOverlayItems = [];
    if (allOverlayContainer) allOverlayContainer.textContent = '';
  }

  // AEM Grid Visualizer — batched reads before writes + scheduler.yield()
  async function renderGridOverlays() {
    ensureOverlayRoot();
    gridOverlayContainer.textContent = '';
    gridOverlayItems = [];
    const cols = Array.from(document.querySelectorAll(
      '.aem-Grid, .aem-GridColumn, .responsivegrid, .parsys, .iparsys'
    ));
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const BATCH = 30;
    for (let i = 0; i < cols.length; i += BATCH) {
      if (!gridOverlayEnabled) return;
      const measured = [];
      for (const el of cols.slice(i, i + BATCH)) {
        const rect = el.getBoundingClientRect();
        if (rect.width < 6 || rect.height < 6) continue;
        measured.push({ el, rect });
      }
      await new Promise((resolve) =>
        requestAnimationFrame(() => {
          const frag = document.createDocumentFragment();
          for (const { el, rect } of measured) {
            const box = document.createElement('div');
            box.className = 'grid-col-box';
            const gridCls = getClassList(el)
              .filter((c) => c.startsWith('aem-GridColumn--') || /^aem-Grid(?:$|--)/.test(c) || ['responsivegrid', 'parsys', 'iparsys'].includes(c))
              .map((c) => c.replace('aem-GridColumn--', ''))
              .slice(0, 3);
            const tag = document.createElement('div');
            tag.className = 'grid-col-tag';
            const role = el.classList.contains('aem-GridColumn') ? 'column' : 'container';
            tag.textContent = `${role}: ${gridCls.join(' | ') || 'grid'} (${Math.round(rect.width)}×${Math.round(rect.height)}px)`;
            box.appendChild(tag);
            applyBoxRect(box, rect, vw, vh);
            frag.appendChild(box);
            gridOverlayItems.push({ box, el });
          }
          gridOverlayContainer.appendChild(frag);
          resolve();
        })
      );
      if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
    }
  }

  function clearGridOverlays() {
    gridOverlayEnabled = false;
    gridOverlayItems = [];
    if (gridOverlayContainer) gridOverlayContainer.textContent = '';
  }

  function refreshOverlayPositions() {
    if (rafScrollPending) return;
    if (!singleHighlightEl && (!allOverlayEnabled || !allOverlayItems.length) && (!gridOverlayEnabled || !gridOverlayItems.length)) {
      return;
    }
    rafScrollPending = true;
    requestAnimationFrame(() => {
      rafScrollPending = false;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // Phase 1: Batch all layout reads first (zero layout thrashing).
      const singleRect = singleHighlightEl && singleHighlightTarget && document.contains(singleHighlightTarget)
        ? singleHighlightTarget.getBoundingClientRect()
        : null;
      const allRects = allOverlayEnabled && allOverlayItems.length
        ? allOverlayItems.map((item) => (document.contains(item.el) ? item.el.getBoundingClientRect() : null))
        : null;
      const gridRects = gridOverlayEnabled && gridOverlayItems.length
        ? gridOverlayItems.map((item) => (document.contains(item.el) ? item.el.getBoundingClientRect() : null))
        : null;

      // Phase 2: Batch all GPU-composited transform writes.
      if (singleRect) applyBoxRect(singleHighlightEl, singleRect, vw, vh);
      if (allRects) {
        for (let i = 0; i < allOverlayItems.length; i++) {
          if (allRects[i]) applyBoxRect(allOverlayItems[i].box, allRects[i], vw, vh);
        }
      }
      if (gridRects) {
        for (let i = 0; i < gridOverlayItems.length; i++) {
          if (gridRects[i]) applyBoxRect(gridOverlayItems[i].box, gridRects[i], vw, vh);
        }
      }
    });
  }

  window.addEventListener('scroll', refreshOverlayPositions, { passive: true, capture: true });
  window.addEventListener('resize', refreshOverlayPositions, { passive: true });

  // ---------------------------------------------------------------------------
  // 6. Deep Interactive Inspector (Pick Mode with Box Model)
  // ---------------------------------------------------------------------------
  function positionBoxModelOverlay(el) {
    const r = el.getBoundingClientRect();
    const cs = window.getComputedStyle(el);
    const mt = pxNum(cs.marginTop), mr = pxNum(cs.marginRight), mb = pxNum(cs.marginBottom), ml = pxNum(cs.marginLeft);
    const bt = pxNum(cs.borderTopWidth), br = pxNum(cs.borderRightWidth), bb = pxNum(cs.borderBottomWidth), bl = pxNum(cs.borderLeftWidth);
    const pt = pxNum(cs.paddingTop), pr = pxNum(cs.paddingRight), pb = pxNum(cs.paddingBottom), pl = pxNum(cs.paddingLeft);

    pickerMarginBox.style.cssText = `transform:translate3d(${r.left - ml}px,${r.top - mt}px,0);width:${r.width + ml + mr}px;height:${r.height + mt + mb}px;`;
    pickerPaddingBox.style.cssText = `transform:translate3d(${r.left}px,${r.top}px,0);width:${r.width}px;height:${r.height}px;`;
    pickerContentBox.style.cssText = `transform:translate3d(${r.left + bl + pl}px,${r.top + bt + pt}px,0);width:${Math.max(0, r.width - bl - br - pl - pr)}px;height:${Math.max(0, r.height - bt - bb - pt - pb)}px;`;
  }

  function onPickerMove(e) {
    if (!pickerActive) return;
    const target = e.target;
    if (!target || target === overlayHost || target.nodeType !== 1) return;
    pickerHoverEl = target;
    positionBoxModelOverlay(target);

    const r = target.getBoundingClientRect();
    const aem = detectElementAemMeta(target);
    let nearestAemName = aem.isAem ? aem.name : '';
    if (!nearestAemName) {
      let cur = target.parentElement;
      while (cur) {
        const m = detectElementAemMeta(cur);
        if (m.isAem) {
          nearestAemName = m.name;
          break;
        }
        cur = cur.parentElement;
      }
    }

    pickerTooltip.textContent = '';
    const line1 = document.createElement('div');
    const head = document.createElement('span');
    head.className = 'pt-head';
    head.textContent = `${target.tagName.toLowerCase()}${target.id ? '#' + target.id : ''}${getClassList(target).slice(0, 2).map((c) => '.' + c).join('')}`;
    const dim = document.createElement('span');
    dim.className = 'pt-dim';
    dim.textContent = `  ${Math.round(r.width)}×${Math.round(r.height)}`;
    line1.appendChild(head);
    line1.appendChild(dim);
    pickerTooltip.appendChild(line1);

    if (nearestAemName) {
      const line2 = document.createElement('div');
      line2.className = 'pt-aem';
      line2.textContent = `AEM: ${nearestAemName}${aem.resourceType ? ' (' + aem.resourceType + ')' : ''}`;
      pickerTooltip.appendChild(line2);
    }

    const line3 = document.createElement('div');
    line3.className = 'pt-sub';
    line3.textContent = 'Click to deep-inspect • Esc to exit';
    pickerTooltip.appendChild(line3);

    const x = Math.min(window.innerWidth - 360, e.clientX + 14);
    const y = Math.min(window.innerHeight - 75, e.clientY + 14);
    pickerTooltip.style.transform = `translate3d(${Math.max(8, x)}px, ${Math.max(8, y)}px, 0)`;
  }

  function onPickerClick(e) {
    if (!pickerActive) return;
    e.preventDefault();
    e.stopPropagation();
    const target = e.target;
    stopPicker();

    const detail = buildDeepElementReport(target);
    if (detail) {
      highlightElement(detail.uid, detail.aem.isAem ? detail.aem.name : detail.selector, false);
    }
    chrome.runtime.sendMessage({ type: 'AEM_ELEMENT_INSPECTED', detail }).catch(() => {});
  }

  function onPickerKeyDown(e) {
    if (pickerActive && e.key === 'Escape') {
      e.preventDefault();
      stopPicker();
      chrome.runtime.sendMessage({ type: 'AEM_PICKER_STOPPED' }).catch(() => {});
    }
  }

  function startPicker() {
    if (pickerActive) return;
    ensureOverlayRoot();
    pickerActive = true;
    pickerOverlay = document.createElement('div');
    pickerMarginBox = document.createElement('div');
    pickerMarginBox.className = 'bm-margin';
    pickerPaddingBox = document.createElement('div');
    pickerPaddingBox.className = 'bm-padding';
    pickerContentBox = document.createElement('div');
    pickerContentBox.className = 'bm-content';
    pickerTooltip = document.createElement('div');
    pickerTooltip.className = 'picker-tip';
    pickerOverlay.append(pickerMarginBox, pickerPaddingBox, pickerContentBox, pickerTooltip);
    overlayShadow.appendChild(pickerOverlay);

    document.addEventListener('mousemove', onPickerMove, true);
    document.addEventListener('click', onPickerClick, true);
    document.addEventListener('keydown', onPickerKeyDown, true);
  }

  function stopPicker() {
    if (!pickerActive) return;
    pickerActive = false;
    pickerHoverEl = null;
    pickerOverlay?.remove();
    pickerOverlay = null;
    document.removeEventListener('mousemove', onPickerMove, true);
    document.removeEventListener('click', onPickerClick, true);
    document.removeEventListener('keydown', onPickerKeyDown, true);
  }

  // ---------------------------------------------------------------------------
  // Message Listener
  // ---------------------------------------------------------------------------
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string') return false;

    if (msg.type === 'AEM_SCAN_PAGE') {
      try {
        sendResponse({ ok: true, report: scanPage() });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || String(err) });
      }
      return false;
    }

    if (msg.type === 'AEM_INSPECT_UID') {
      const el = elementRegistry.get(msg.uid);
      if (!el || !document.contains(el)) {
        sendResponse({ ok: false, error: 'Element not found in DOM.' });
        return false;
      }
      const detail = buildDeepElementReport(el);
      highlightElement(msg.uid, detail.aem.isAem ? detail.aem.name : detail.selector, msg.scroll !== false);
      sendResponse({ ok: true, detail });
      return false;
    }

    if (msg.type === 'AEM_HIGHLIGHT_ELEMENT') {
      sendResponse(highlightElement(msg.uid, msg.label, msg.scroll !== false));
      return false;
    }

    if (msg.type === 'AEM_CLEAR_HIGHLIGHT') {
      clearSingleHighlight();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'AEM_TOGGLE_ALL_OVERLAY') {
      (async () => {
        if (msg.enabled) {
          allOverlayEnabled = true;
          await renderAllOverlays(msg.items || []);
        } else {
          clearAllOverlays();
        }
        sendResponse({ ok: true, enabled: allOverlayEnabled });
      })();
      return true;
    }

    if (msg.type === 'AEM_TOGGLE_GRID_OVERLAY') {
      (async () => {
        if (msg.enabled) {
          gridOverlayEnabled = true;
          await renderGridOverlays();
        } else {
          clearGridOverlays();
        }
        sendResponse({ ok: true, enabled: gridOverlayEnabled });
      })();
      return true;
    }

    if (msg.type === 'AEM_TOGGLE_PICKER') {
      if (msg.enabled) startPicker();
      else stopPicker();
      sendResponse({ ok: true, active: pickerActive });
      return false;
    }

    return false;
  });
})();
