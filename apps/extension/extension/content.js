/**
 * Content script for nMem Page Tutor (v0.2).
 * Responsibilities:
 * 1. Deterministic extraction (GitHub Issue/PR/Release specialized + generic fallback)
 *    with normalized URL fingerprinting (immune to #hash and tracking params).
 * 2. Code/notranslate/link-href preservation with [[CODE_N]] placeholders.
 * 3. Viewport-first + IntersectionObserver lazy bilingual <nmem-bilingual-block> rendering.
 * 4. Floating Ducter bar (shadow DOM, Pebble tokens) with a per-site skill menu, plus a
 *    light-DOM selection chip and non-intrusive hover link chip (never hijacks normal link
 *    clicks, Cmd+Click, middle-click, or GitHub Turbo).
 * 5. GitHub Turbo SPA navigation listener (ignores pure #hash anchor jumps).
 */

(() => {
  if (globalThis.__NMEM_PAGE_TUTOR_LOADED__) return;
  globalThis.__NMEM_PAGE_TUTOR_LOADED__ = true;

  const SKIP_PATTERNS = [
    /^https?:\/\/\S+$/i,
    /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    /^[vV]?\d+(?:\.\d+){1,3}(?:-[\w.-]+)?$/,
    /^[#@][\w./-]+$/,
    /^[\d.,%+$€¥£:\-/\s]+$/,
  ];

  const TRACKING_PARAMS = new Set([
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
    'fbclid', 'gclid', 'mc_cid', 'mc_eid', 'ref', 'ref_src', 'ref_url',
    'notification_referrer_id', 'from', 'spm', '_hsenc', '_hsmi', 's',
  ]);

  function normalizeUrlLocal(rawUrl) {
    try {
      const u = new URL(String(rawUrl || ''));
      u.hash = '';
      u.hostname = u.hostname.toLowerCase();
      if (
        u.hostname === 'github.com' &&
        /^\/[^/]+\/[^/]+\/(?:issues\/\d+|pull\/\d+|releases\/tag\/[^/]+)/.test(u.pathname)
      ) {
        const m = u.pathname.match(/^(\/[^/]+\/[^/]+\/(?:issues\/\d+|pull\/\d+|releases\/tag\/[^/]+))/);
        return `${u.origin}${m[1]}`;
      }
      const kept = [];
      for (const [k, v] of u.searchParams.entries()) {
        const kl = k.toLowerCase();
        if (kl.startsWith('utm_') || TRACKING_PARAMS.has(kl)) continue;
        kept.push([k, v]);
      }
      kept.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
      u.search = '';
      for (const [k, v] of kept) u.searchParams.append(k, v);
      let path = u.pathname;
      if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
      return `${u.origin}${path}${u.search}`;
    } catch {
      return String(rawUrl || '').split('#')[0];
    }
  }

  const COMMENT_ANCHOR_RE = /^(issuecomment-\d+|discussion_r\d+|pullrequestreview-\d+|commitcomment-\d+|r\d+)$/i;

  function extractCommentAnchorLocal(rawUrl) {
    try {
      const u = new URL(String(rawUrl || ''));
      const hash = decodeURIComponent(u.hash.replace(/^#/, '')).trim();
      return COMMENT_ANCHOR_RE.test(hash) ? hash : '';
    } catch {
      const m = String(rawUrl || '').match(/#([^?#]+)$/);
      const hash = m ? m[1].trim() : '';
      return COMMENT_ANCHOR_RE.test(hash) ? hash : '';
    }
  }

  // Map of paragraphId -> { el, tokens, sectionId }
  const blockRegistry = new Map();
  // Map of sectionId -> { containerEl, hidden, domId, author, kind }
  const sectionRegistry = new Map();
  const translatedIds = new Set();
  const requestedIds = new Set();
  let lazyTranslateEnabled = false;
  let allBilingualHidden = false;
  let lazyObserver = null;
  let lazyFlushTimer = null;
  const pendingLazyIds = new Set();
  let lastNormalizedHref = normalizeUrlLocal(location.href);
  let lastCommentAnchor = extractCommentAnchorLocal(location.href);

  function fastHash(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function hasNoTranslate(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.classList?.contains('notranslate')) return true;
    if (el.getAttribute('translate')?.toLowerCase() === 'no') return true;
    if (el.getAttribute('data-notranslate') === 'true') return true;
    return false;
  }

  function shouldSkipText(text) {
    const trimmed = String(text || '').trim();
    if (trimmed.length < 4) return true;
    if (SKIP_PATTERNS.some((re) => re.test(trimmed))) return true;
    const latin = (trimmed.match(/[A-Za-z]/g) || []).length;
    const cjk = (trimmed.match(/[\u4e00-\u9fff]/g) || []).length;
    if (latin < 3) return true;
    if (cjk > 0 && cjk / (cjk + latin) > 0.45) return true;
    return false;
  }

  function serializeTranslatableBlock(el) {
    const tokens = [];
    const parts = [];
    const isListItem = el.tagName === 'LI';

    function walk(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        parts.push(node.nodeValue || '');
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName;
      if (
        tag === 'NMEM-BILINGUAL-BLOCK' ||
        tag === 'NMEM-COMMENT-TRIGGER' ||
        node.classList?.contains('nmem-section-toolbar') ||
        node.classList?.contains('nmem-comment-trigger')
      ) return;
      if (isListItem && (tag === 'UL' || tag === 'OL' || tag === 'BLOCKQUOTE')) return;
      if (tag === 'BR') {
        parts.push('\n');
        return;
      }
      if (tag === 'IMG' || tag === 'PRE' || tag === 'SCRIPT' || tag === 'STYLE' || tag === 'SVG') return;
      if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP' || tag === 'VAR' || hasNoTranslate(node)) {
        const raw = (node.textContent || '').trim();
        if (raw) {
          const idx = tokens.length;
          tokens.push(raw);
          parts.push(`[[CODE_${idx}]]`);
        }
        return;
      }
      for (const child of node.childNodes) {
        walk(child);
      }
    }

    walk(el);
    const maskedText = parts.join('').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    const plainText = maskedText.replace(/\[\[CODE_(\d+)\]\]/g, (_, i) => tokens[Number(i)] ?? '').trim();
    return { maskedText, plainText, tokens };
  }

  function detectSiteInfo() {
    const host = location.hostname;
    const path = location.pathname;
    if (host === 'github.com') {
      const issueMatch = path.match(/^\/([^/]+)\/([^/]+)\/(issues|pull)\/(\d+)/);
      const releaseMatch = path.match(/^\/([^/]+)\/([^/]+)\/releases\/tag\/([^/]+)/);
      const isPrivate = Boolean(
        document.querySelector('[data-testid="repo-visibility-badge"]')?.textContent?.toLowerCase().includes('private') ||
        document.querySelector('.Label--secondary')?.textContent?.toLowerCase().trim() === 'private'
      );
      if (issueMatch) {
        return {
          siteType: issueMatch[3] === 'pull' ? 'github-pr' : 'github-issue',
          repo: `${issueMatch[1]}/${issueMatch[2]}`,
          issueNumber: issueMatch[4],
          isPrivateRepo: isPrivate,
        };
      }
      if (releaseMatch) {
        return {
          siteType: 'github-release',
          repo: `${releaseMatch[1]}/${releaseMatch[2]}`,
          releaseTag: decodeURIComponent(releaseMatch[3]),
          isPrivateRepo: isPrivate,
        };
      }
      const repoMatch = path.match(/^\/([^/]+)\/([^/]+)/);
      return {
        siteType: 'github-generic',
        repo: repoMatch ? `${repoMatch[1]}/${repoMatch[2]}` : '',
        isPrivateRepo: isPrivate,
      };
    }
    return { siteType: 'generic', repo: '', isPrivateRepo: false };
  }

  function findSectionMeta(mdBodyEl, index) {
    const commentBox =
      mdBodyEl.closest('[id^="issuecomment-"], [id^="discussion_r"], [id^="pullrequestreview-"], [id^="commitcomment-"]') ||
      mdBodyEl.closest('[data-testid^="comment-viewer-outer-box-"]') ||
      mdBodyEl.closest('.react-issue-comment, .timeline-comment, .review-comment, article');

    let domId = '';
    if (commentBox?.id && COMMENT_ANCHOR_RE.test(commentBox.id)) {
      domId = commentBox.id;
    } else if (commentBox) {
      const permalink = [...commentBox.querySelectorAll('a[href*="#"]')].find((a) =>
        extractCommentAnchorLocal(a.href)
      );
      if (permalink) domId = extractCommentAnchorLocal(permalink.href);
    }

    const isOpening = index === 0 && !domId;
    if (isOpening) {
      const headerCandidates = [
        ...document.querySelectorAll('[data-testid="issue-body-header-author"], .gh-header-meta a.author, .timeline-comment-header a.author, a[data-testid="avatar-link"], a[data-hovercard-type="user"]'),
      ];
      const authorEl = headerCandidates.find((a) => (a.textContent || '').trim().length > 0) || null;
      const timeEl =
        document.querySelector('[data-testid="issue-body"] relative-time') ||
        document.querySelector('.gh-header-meta relative-time') ||
        document.querySelector('relative-time');
      return {
        role: 'issue-body',
        kind: 'opening',
        domId: '',
        filePath: '',
        author: authorEl?.textContent?.trim() || '',
        timestamp: timeEl?.getAttribute('datetime') || timeEl?.textContent?.trim() || '',
      };
    }

    const authorCandidates = commentBox
      ? [...commentBox.querySelectorAll('a[data-testid="avatar-link"], a[data-hovercard-type="user"], a.author')]
      : [];
    const authorEl = authorCandidates.find((a) => {
      const txt = (a.textContent || '').trim();
      return txt.length > 0 && !txt.startsWith('@');
    }) || authorCandidates.find((a) => (a.textContent || '').trim().length > 0) || null;
    const timeEl = commentBox?.querySelector('relative-time, time[datetime]');

    let kind = 'comment';
    if (/^discussion_r/i.test(domId)) kind = 'review-comment';
    else if (/^pullrequestreview-/i.test(domId)) kind = 'review';

    let filePath = '';
    if (kind === 'review-comment' || kind === 'review') {
      const fileHolder = mdBodyEl.closest('[data-path], .file, .js-comment-container');
      filePath =
        fileHolder?.getAttribute('data-path') ||
        fileHolder?.querySelector('.file-header a[title], .file-info a, summary a')?.textContent?.trim() ||
        '';
    }

    return {
      role: domId ? domId : `comment-${index}`,
      kind,
      domId,
      filePath,
      author: authorEl?.textContent?.trim() || '',
      timestamp: timeEl?.getAttribute('datetime') || timeEl?.textContent?.trim() || '',
    };
  }

  function collectTranslatableBlocksInContainer(container, sectionId) {
    const blocks = [];
    const candidates = container.querySelectorAll('p, li, h1, h2, h3, h4, blockquote > p, td, th');
    const seen = new Set();

    for (const el of candidates) {
      if (seen.has(el)) continue;
      if (el.closest('pre, code, .notranslate, .snippet-clipboard-content, details.details-overlay, nmem-bilingual-block, nmem-comment-trigger')) {
        continue;
      }
      if (el.tagName === 'LI' && el.querySelector(':scope > p')) {
        continue;
      }
      seen.add(el);
      const { maskedText, plainText, tokens } = serializeTranslatableBlock(el);
      if (shouldSkipText(maskedText.replace(/\[\[CODE_\d+\]\]/g, ''))) continue;

      const blockId = `${sectionId}_b${blocks.length}_${fastHash(maskedText).slice(0, 6)}`;
      el.dataset.nmemBlockId = blockId;
      blockRegistry.set(blockId, { el, tokens, sectionId });
      blocks.push({
        id: blockId,
        sectionId,
        tag: el.tagName.toLowerCase(),
        maskedText,
        plainText: plainText.slice(0, 800),
        tokenCount: tokens.length,
      });
    }
    return blocks;
  }

  function collectLinksInContainer(container, sectionId, seenUrls) {
    const links = [];
    const basePageUrl = normalizeUrlLocal(location.href);
    for (const a of container.querySelectorAll('a[href]')) {
      if (a.closest('pre, code, .snippet-clipboard-content')) continue;
      const href = a.href;
      if (!href || !/^https?:\/\//i.test(href)) continue;
      if (normalizeUrlLocal(href) === basePageUrl) continue;
      if (/^https:\/\/github\.com\/[^/]+\/?$/.test(href)) continue;
      const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      if (seenUrls.has(href)) continue;
      seenUrls.add(href);
      links.push({
        href,
        text: text.slice(0, 120),
        sectionId,
        isRelease: /\/releases\/tag\//.test(href),
        isGithubIssue: /github\.com\/[^/]+\/[^/]+\/(issues|pull)\/\d+/.test(href),
      });
    }
    return links;
  }

  function extractCleanPlainText(container) {
    const parts = [];
    function walk(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        parts.push(node.nodeValue || '');
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName;
      if (
        tag === 'NMEM-BILINGUAL-BLOCK' ||
        tag === 'NMEM-COMMENT-TRIGGER' ||
        tag === 'SCRIPT' ||
        tag === 'STYLE' ||
        tag === 'SVG' ||
        node.classList?.contains('nmem-section-toolbar') ||
        node.classList?.contains('nmem-comment-trigger')
      ) return;
      const isBlock = /^(P|DIV|LI|H[1-6]|PRE|BLOCKQUOTE|TR|HR|BR|TABLE|UL|OL)$/.test(tag);
      if (isBlock && parts.length) parts.push('\n');
      for (const child of node.childNodes) walk(child);
      if (isBlock) parts.push('\n');
    }
    walk(container);
    return parts
      .join('')
      .replace(/[ \t]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function ensureCommentTrigger(container, section) {
    if (!container || section.kind === 'opening') return;
    if (container.querySelector(':scope > nmem-comment-trigger')) return;
    const rect = container.getBoundingClientRect();
    if (rect.height < 28) return;

    const wrap = document.createElement('nmem-comment-trigger');
    wrap.className = 'nmem-comment-trigger notranslate';
    wrap.setAttribute('translate', 'no');
    wrap.dataset.sec = section.id;
    if (section.domId) wrap.dataset.domId = section.domId;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Ducter 讲讲这条回复';
    btn.title = '在侧栏聚焦讲解这条回复的内容、背景、针对的问题与专业词汇';
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      chrome.runtime.sendMessage({
        type: 'COMMENT_EXPLAIN_REQUEST',
        sectionId: section.id,
        domId: section.domId || '',
        author: section.author || '',
      });
    });

    wrap.appendChild(btn);
    const toolbar = container.querySelector(`:scope > .nmem-section-toolbar[data-sec="${section.id}"]`);
    if (toolbar) {
      toolbar.after(wrap);
    } else {
      container.prepend(wrap);
    }
  }

  function extractPage() {
    blockRegistry.clear();
    sectionRegistry.clear();

    const site = detectSiteInfo();
    const normalizedUrl = normalizeUrlLocal(location.href);
    const activeAnchor = extractCommentAnchorLocal(location.href);
    const title =
      document.querySelector('[data-testid="issue-title"]')?.textContent?.trim() ||
      document.querySelector('bdi.js-issue-title')?.textContent?.trim() ||
      document.querySelector('h1')?.textContent?.trim() ||
      document.title;

    const sections = [];
    const paragraphs = [];
    const links = [];
    const seenUrls = new Set();

    let containers = [];
    if (site.siteType.startsWith('github-')) {
      const semanticMd = [...document.querySelectorAll('[data-testid="markdown-body"]')];
      const rawMd = semanticMd.length
        ? semanticMd
        : [...document.querySelectorAll('.markdown-body')];
      containers = rawMd.filter((el) => {
        if (el.closest('details.details-overlay, [data-testid="sidebar-section"], [hidden], [aria-hidden="true"], .js-preview-body, form')) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return false;
        if (!(el.innerText || '').trim()) return false;
        return !rawMd.some((other) => other !== el && other.contains(el));
      });
    }

    if (!containers.length) {
      const main = document.querySelector('article, main, [role="main"]') || document.body;
      if (main) containers = [main];
    }

    const anchorTargetEl = activeAnchor ? document.getElementById(activeAnchor) : null;
    let focusedSectionId = '';

    containers.forEach((container, idx) => {
      const sectionId = `sec-${idx}`;
      container.dataset.nmemSectionId = sectionId;

      const meta = site.siteType.startsWith('github-')
        ? findSectionMeta(container, idx)
        : { role: idx === 0 ? 'main-article' : `section-${idx}`, kind: idx === 0 ? 'opening' : 'section', domId: '', filePath: '', author: '', timestamp: '' };

      if (meta.domId) {
        container.dataset.nmemDomId = meta.domId;
      }
      sectionRegistry.set(sectionId, {
        containerEl: container,
        hidden: allBilingualHidden,
        domId: meta.domId,
        author: meta.author,
        kind: meta.kind,
      });

      const blocks = collectTranslatableBlocksInContainer(container, sectionId);
      const secLinks = collectLinksInContainer(container, sectionId, seenUrls);
      links.push(...secLinks);
      paragraphs.push(...blocks);

      const plainText = extractCleanPlainText(container);
      const preview = plainText.replace(/\s+/g, ' ').slice(0, 120);

      const isFocused =
        Boolean(activeAnchor) &&
        ((meta.domId && meta.domId.toLowerCase() === activeAnchor.toLowerCase()) ||
          Boolean(anchorTargetEl && anchorTargetEl.contains(container)));
      if (isFocused) {
        focusedSectionId = sectionId;
      }

      const secObj = {
        id: sectionId,
        index: idx,
        role: meta.role,
        kind: meta.kind,
        domId: meta.domId,
        filePath: meta.filePath,
        author: meta.author,
        timestamp: meta.timestamp,
        preview,
        plainText: plainText.slice(0, 4500),
        paragraphCount: blocks.length,
      };
      sections.push(secObj);

      if ((site.siteType === 'github-issue' || site.siteType === 'github-pr') && meta.kind !== 'opening') {
        ensureCommentTrigger(container, secObj);
      }
    });

    links.sort((a, b) => Number(b.isRelease) - Number(a.isRelease) || Number(b.isGithubIssue) - Number(a.isGithubIssue));

    // Stable fingerprint uses normalizedUrl (no #hash, no tracking params) + section/paragraph ids
    const fingerprint = fastHash(`${normalizedUrl}|${title}|${paragraphs.map((p) => p.id).join(',')}`);

    if (lazyTranslateEnabled) {
      setupLazyObserver();
    }

    return {
      url: location.href,
      normalizedUrl,
      activeAnchor,
      focusedSectionId,
      title,
      ...site,
      fingerprint,
      sections,
      paragraphs,
      links: links.slice(0, 24),
      extractedAt: Date.now(),
    };
  }

  /**
   * Return IDs of untranslated paragraphs currently inside or near the viewport.
   */
  function getViewportParagraphIds({ maxCount = 16, topMargin = 200, bottomMargin = 450, strictOnly = false } = {}) {
    if (blockRegistry.size === 0) {
      extractPage();
    }
    const vh = window.innerHeight || 900;
    const visible = [];
    const fallback = [];

    for (const [id, entry] of blockRegistry.entries()) {
      if (translatedIds.has(id) || requestedIds.has(id)) continue;
      if (!entry.el || !entry.el.isConnected) continue;
      const rect = entry.el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.bottom >= -topMargin && rect.top <= vh + bottomMargin) {
        visible.push({ id, top: rect.top });
      } else if (!strictOnly) {
        fallback.push({ id, dist: Math.min(Math.abs(rect.top), Math.abs(rect.bottom - vh)) });
      }
    }

    visible.sort((a, b) => a.top - b.top);
    if (visible.length) {
      return visible.slice(0, maxCount).map((v) => v.id);
    }
    if (strictOnly) return [];
    fallback.sort((a, b) => a.dist - b.dist);
    return fallback.slice(0, Math.min(8, maxCount)).map((v) => v.id);
  }

  function flushLazyBatch() {
    lazyFlushTimer = null;
    if (!lazyTranslateEnabled || allBilingualHidden) {
      pendingLazyIds.clear();
      return;
    }
    const batch = [];
    for (const id of pendingLazyIds) {
      if (translatedIds.has(id) || requestedIds.has(id)) continue;
      batch.push(id);
      requestedIds.add(id);
      if (batch.length >= 16) break;
    }
    for (const id of batch) pendingLazyIds.delete(id);
    if (!batch.length) return;

    chrome.runtime
      .sendMessage({
        type: 'REQUEST_BATCH_TRANSLATE',
        paragraphIds: batch,
      })
      .catch?.(() => {
        for (const id of batch) requestedIds.delete(id);
      });
  }

  function scheduleLazyFlush() {
    if (lazyFlushTimer) return;
    lazyFlushTimer = setTimeout(flushLazyBatch, 180);
  }

  function teardownLazyObserver() {
    if (lazyObserver) {
      lazyObserver.disconnect();
      lazyObserver = null;
    }
    if (lazyFlushTimer) {
      clearTimeout(lazyFlushTimer);
      lazyFlushTimer = null;
    }
    pendingLazyIds.clear();
  }

  function setupLazyObserver() {
    teardownLazyObserver();
    if (!lazyTranslateEnabled) return;
    if (blockRegistry.size === 0) extractPage();

    lazyObserver = new IntersectionObserver(
      (entries) => {
        if (!lazyTranslateEnabled || allBilingualHidden) return;
        let added = false;
        for (const ent of entries) {
          if (!ent.isIntersecting) continue;
          const id = ent.target?.dataset?.nmemBlockId;
          if (!id || translatedIds.has(id) || requestedIds.has(id)) continue;
          pendingLazyIds.add(id);
          added = true;
        }
        if (added) scheduleLazyFlush();
      },
      { rootMargin: '300px 0px 650px 0px', threshold: 0.01 }
    );

    for (const [id, entry] of blockRegistry.entries()) {
      if (translatedIds.has(id)) continue;
      if (entry.el && entry.el.isConnected) {
        lazyObserver.observe(entry.el);
      }
    }
  }

  function renderTranslatedContent(el, zhText, tokens) {
    el.textContent = '';
    const str = String(zhText || '');
    const regex = /\[\[CODE_(\d+)\]\]/g;
    let lastIdx = 0;
    let match;
    while ((match = regex.exec(str)) !== null) {
      if (match.index > lastIdx) {
        el.appendChild(document.createTextNode(str.slice(lastIdx, match.index)));
      }
      const tokIdx = Number(match[1]);
      const raw = Array.isArray(tokens) && tokens[tokIdx] !== undefined ? tokens[tokIdx] : match[0];
      const codeEl = document.createElement('code');
      codeEl.className = 'nmem-inline-code notranslate';
      codeEl.setAttribute('translate', 'no');
      codeEl.textContent = raw;
      el.appendChild(codeEl);
      lastIdx = regex.lastIndex;
    }
    if (lastIdx < str.length) {
      el.appendChild(document.createTextNode(str.slice(lastIdx)));
    }
  }

  function ensureSectionToolbar(sectionId) {
    const sec = sectionRegistry.get(sectionId);
    if (!sec || !sec.containerEl) return;
    const rect = sec.containerEl.getBoundingClientRect();
    if (rect.height < 36) return;
    const existing = sec.containerEl.querySelector(`:scope > .nmem-section-toolbar[data-sec="${sectionId}"]`);
    if (existing) return;

    const bar = document.createElement('div');
    bar.className = 'nmem-section-toolbar notranslate';
    bar.dataset.sec = sectionId;
    bar.setAttribute('translate', 'no');

    const label = document.createElement('span');
    label.textContent = 'Ducter';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = sec.hidden ? '显示本块译文' : '隐藏本块译文';
    btn.addEventListener('click', () => {
      sec.hidden = !sec.hidden;
      btn.textContent = sec.hidden ? '显示本块译文' : '隐藏本块译文';
      sec.containerEl.querySelectorAll('nmem-bilingual-block').forEach((b) => {
        b.dataset.hidden = sec.hidden ? 'true' : 'false';
      });
    });

    bar.append(label, btn);
    sec.containerEl.prepend(bar);
  }

  function findOrCreateBilingualBlock(target, blockId, sectionId) {
    const tag = target.tagName;
    if (tag === 'TD' || tag === 'TH') {
      let blockEl = target.querySelector(`:scope > nmem-bilingual-block[data-for-block="${blockId}"]`);
      if (!blockEl) {
        blockEl = document.createElement('nmem-bilingual-block');
        blockEl.className = 'notranslate nmem-bilingual-cell';
        blockEl.setAttribute('translate', 'no');
        blockEl.setAttribute('lang', 'zh-CN');
        blockEl.dataset.forBlock = blockId;
        blockEl.dataset.sec = sectionId;
        target.appendChild(blockEl);
      }
      return blockEl;
    }
    if (tag === 'LI') {
      let blockEl = target.querySelector(`:scope > nmem-bilingual-block[data-for-block="${blockId}"]`);
      if (!blockEl) {
        blockEl = document.createElement('nmem-bilingual-block');
        blockEl.className = 'notranslate nmem-bilingual-li';
        blockEl.setAttribute('translate', 'no');
        blockEl.setAttribute('lang', 'zh-CN');
        blockEl.dataset.forBlock = blockId;
        blockEl.dataset.sec = sectionId;
        const nestedList = target.querySelector(':scope > ul, :scope > ol');
        if (nestedList) {
          target.insertBefore(blockEl, nestedList);
        } else {
          target.appendChild(blockEl);
        }
      }
      return blockEl;
    }
    let blockEl = target.nextElementSibling;
    if (!blockEl || blockEl.tagName !== 'NMEM-BILINGUAL-BLOCK' || blockEl.dataset.forBlock !== blockId) {
      blockEl = document.createElement('nmem-bilingual-block');
      blockEl.className = 'notranslate';
      blockEl.setAttribute('translate', 'no');
      blockEl.setAttribute('lang', 'zh-CN');
      blockEl.dataset.forBlock = blockId;
      blockEl.dataset.sec = sectionId;
      target.after(blockEl);
    }
    return blockEl;
  }

  function applyTranslations(translations) {
    const list = translations || [];
    if (list.length) {
      let disconnected = 0;
      for (const item of list) {
        const entry = blockRegistry.get(item.id);
        if (!entry || !entry.el || !entry.el.isConnected) disconnected += 1;
      }
      if (blockRegistry.size === 0 || disconnected === list.length) {
        extractPage();
      }
    }
    let applied = 0;
    const touchedSections = new Set();
    for (const item of list) {
      requestedIds.delete(item.id);
      const entry = blockRegistry.get(item.id);
      if (!entry || !entry.el || !entry.el.isConnected) continue;
      const target = entry.el;
      const blockEl = findOrCreateBilingualBlock(target, item.id, entry.sectionId);
      renderTranslatedContent(blockEl, item.zh, entry.tokens);
      const sec = sectionRegistry.get(entry.sectionId);
      blockEl.dataset.hidden = sec?.hidden ? 'true' : 'false';
      translatedIds.add(item.id);
      if (lazyObserver) lazyObserver.unobserve(target);
      touchedSections.add(entry.sectionId);
      applied += 1;
    }
    for (const secId of touchedSections) {
      ensureSectionToolbar(secId);
    }
    return applied;
  }

  function toggleAllBilingual(visible) {
    allBilingualHidden = !visible;
    for (const [secId, sec] of sectionRegistry.entries()) {
      sec.hidden = !visible;
      const btn = sec.containerEl?.querySelector(`:scope > .nmem-section-toolbar[data-sec="${secId}"] button`);
      if (btn) btn.textContent = visible ? '隐藏本块译文' : '显示本块译文';
    }
    document.querySelectorAll('nmem-bilingual-block').forEach((b) => {
      b.dataset.hidden = visible ? 'false' : 'true';
    });
    if (visible && lazyTranslateEnabled) {
      setupLazyObserver();
    }
  }

  function highlightSectionAnchor(anchorId) {
    if (!anchorId) return false;
    const cleanId = String(anchorId).replace(/^#/, '');
    const el =
      document.querySelector(`[data-nmem-section-id="${cleanId}"]`) ||
      document.querySelector(`[data-nmem-dom-id="${cleanId}"]`) ||
      document.querySelector(`[data-nmem-block-id="${cleanId}"]`) ||
      document.getElementById(cleanId);
    if (!el) return false;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('nmem-anchor-flash');
    setTimeout(() => el.classList.remove('nmem-anchor-flash'), 2200);
    return true;
  }

  function clearInjectedNodes() {
    teardownLazyObserver();
    lazyTranslateEnabled = false;
    allBilingualHidden = false;
    translatedIds.clear();
    requestedIds.clear();
    document.querySelectorAll('nmem-bilingual-block, .nmem-section-toolbar, nmem-comment-trigger').forEach((el) => el.remove());
    blockRegistry.clear();
    sectionRegistry.clear();
  }

  // --- In-page Ducter UI: light-DOM chips (styled by content.css) + shadow-DOM floating bar ---
  const chipsHost = document.createElement('div');
  chipsHost.id = 'nmem-page-tutor-chips';
  chipsHost.className = 'notranslate';
  chipsHost.setAttribute('translate', 'no');
  chipsHost.innerHTML = `
    <div class="nmem-chip" id="nmem-selection-chip">
      <button type="button" class="nmem-chip-btn" id="nmem-sel-teach">Ducter 讲讲这个</button>
    </div>
    <div class="nmem-chip" id="nmem-link-chip">
      <span class="nmem-chip-hint" id="nmem-link-chip-label"></span>
      <button type="button" class="nmem-chip-btn" id="nmem-link-explain">Ducter 先解释</button>
    </div>
  `;
  document.documentElement.appendChild(chipsHost);

  const selChip = chipsHost.querySelector('#nmem-selection-chip');
  const linkChip = chipsHost.querySelector('#nmem-link-chip');
  const linkChipLabel = chipsHost.querySelector('#nmem-link-chip-label');
  let activeSelectionText = '';
  let activeHoverLink = null;
  let linkHideTimer = null;

  chipsHost.addEventListener('mousedown', (ev) => {
    if (ev.target.closest?.('button')) ev.preventDefault();
  });

  chipsHost.querySelector('#nmem-sel-teach').addEventListener('click', () => {
    if (!activeSelectionText) return;
    selChip.style.display = 'none';
    chrome.runtime.sendMessage({
      type: 'SELECTION_EXPLAIN_REQUEST',
      selectedText: activeSelectionText,
      eli5: false,
    });
  });

  chipsHost.querySelector('#nmem-link-explain').addEventListener('click', () => {
    if (!activeHoverLink) return;
    linkChip.style.display = 'none';
    chrome.runtime.sendMessage({
      type: 'LINK_EXPLAIN_REQUEST',
      linkUrl: activeHoverLink.href,
      linkText: activeHoverLink.text,
    });
  });

  linkChip.addEventListener('mouseenter', () => {
    if (linkHideTimer) clearTimeout(linkHideTimer);
  });
  linkChip.addEventListener('mouseleave', () => {
    linkHideTimer = setTimeout(() => { linkChip.style.display = 'none'; }, 240);
  });

  document.addEventListener('mouseup', (ev) => {
    if (ev.target?.closest?.('#nmem-page-tutor-chips')) return;
    setTimeout(() => {
      const sel = window.getSelection();
      const text = sel ? sel.toString().trim() : '';
      if (text.length >= 3 && text.length <= 1500 && sel.rangeCount > 0) {
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          activeSelectionText = text;
          const top = Math.max(10, rect.top - 46);
          const left = Math.min(window.innerWidth - 200, Math.max(10, rect.left));
          selChip.style.top = `${top}px`;
          selChip.style.left = `${left}px`;
          selChip.style.display = 'inline-flex';
          return;
        }
      }
      selChip.style.display = 'none';
    }, 30);
  });

  function formatChipLabel(text, href) {
    const raw = (text || '').trim();
    if (/^https?:\/\//i.test(raw)) {
      try {
        const u = new URL(href || raw);
        const segs = u.pathname.split('/').filter(Boolean);
        const tail = segs.length > 2 ? `…/${segs.slice(-2).join('/')}` : u.pathname;
        const compact = `${u.hostname}${tail}`;
        return compact.length > 32 ? `${compact.slice(0, 31)}…` : compact;
      } catch {
        // fallback
      }
    }
    return raw.length > 28 ? `${raw.slice(0, 27)}…` : raw;
  }

  document.addEventListener('mouseover', (ev) => {
    if (ev.target?.closest?.('#nmem-page-tutor-chips')) return;
    const a = ev.target?.closest?.('[data-testid="markdown-body"] a[href], .markdown-body a[href], article a[href], main a[href]');
    if (!a) return;
    if (a.closest('pre, code, .snippet-clipboard-content')) return;
    const href = a.href;
    if (!href || !/^https?:\/\//i.test(href)) return;
    if (normalizeUrlLocal(href) === normalizeUrlLocal(location.href)) return;
    if (/^https:\/\/github\.com\/[^/]+\/?$/.test(href)) return;
    const text = (a.textContent || '').trim();
    if (!text) return;

    if (linkHideTimer) clearTimeout(linkHideTimer);
    activeHoverLink = { href, text };
    linkChipLabel.textContent = formatChipLabel(text, href);
    const rect = a.getBoundingClientRect();
    const top = Math.min(window.innerHeight - 44, rect.bottom + 6);
    const left = Math.min(window.innerWidth - 280, Math.max(10, rect.left));
    linkChip.style.top = `${top}px`;
    linkChip.style.left = `${left}px`;
    linkChip.style.display = 'inline-flex';
  });

  document.addEventListener('mouseout', (ev) => {
    const a = ev.target?.closest?.('a[href]');
    if (!a) return;
    if (linkHideTimer) clearTimeout(linkHideTimer);
    linkHideTimer = setTimeout(() => { linkChip.style.display = 'none'; }, 380);
  });

  const FALLBACK_SKILLS = [
    { id: 'guide', name: '导读' },
    { id: 'translate', name: '翻译' },
    { id: 'concepts', name: '概念串讲' },
  ];

  const host = document.createElement('div');
  host.id = 'nmem-page-tutor-shadow-host';
  host.className = 'notranslate';
  host.setAttribute('translate', 'no');
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483640;';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      :host {
        --bg: #fff6ea;
        --bg-deep: #fcecd7;
        --surface: #fff;
        --sunken: #f7ebda;
        --surface-raised: #fffbf0;
        --ink: #2b2118;
        --ink-soft: #4a3d30;
        --ink-muted: #75654f;
        --faint: #c7b49a;
        --accent: #ff8a3d;
        --on-accent: #2b2118;
        --line: #e8d9c4;
        --line-2: #e0c9b0;
        --line-soft: #f3e6d3;
        --ease: cubic-bezier(0.22, 1, 0.36, 1);
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
        font-size: 13px;
        color: var(--ink);
      }
      @media (prefers-color-scheme: dark) {
        :host {
          --bg: #17120e;
          --bg-deep: #120e0b;
          --surface: #231c16;
          --sunken: #1d1712;
          --surface-raised: #2a221b;
          --ink: #f6ebdd;
          --ink-soft: #dccbb6;
          --ink-muted: #a8957e;
          --faint: #5a4c3e;
          --line: #3a3027;
          --line-2: #0d0a07;
        }
      }
      .bar {
        position: fixed;
        right: 16px;
        bottom: 16px;
        display: flex;
        flex-wrap: nowrap;
        align-items: center;
        gap: 8px;
        max-width: calc(100vw - 24px);
        padding: 5px 8px 5px 5px;
        border-radius: 999px;
        background: var(--surface);
        border: 1px solid var(--line);
        box-shadow: 0 3px 0 var(--line-2);
        font-family: inherit;
        font-size: 13px;
        line-height: 1.2;
        color: var(--ink);
        pointer-events: auto;
        user-select: none;
        -webkit-user-select: none;
      }
      .orb {
        flex: 0 0 auto;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: var(--accent);
        box-shadow: 0 3px 0 var(--line-2);
        cursor: pointer;
        overflow: hidden;
        transition: transform 70ms var(--ease), box-shadow 70ms var(--ease);
      }
      .orb:active { transform: translateY(3px); box-shadow: none; }
      .orb img { width: 26px; height: 26px; object-fit: contain; display: block; }
      .brand {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 13px;
        font-weight: 600;
        letter-spacing: 0.01em;
        color: var(--ink);
      }
      .menu-btn {
        flex: 0 0 auto;
        padding: 6px 12px;
        border-radius: 10px;
        border: 1px solid var(--line);
        background: var(--surface);
        color: var(--ink-soft);
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        box-shadow: 0 3px 0 var(--line-2);
        transition: transform 70ms var(--ease), box-shadow 70ms var(--ease), background 140ms var(--ease);
      }
      .menu-btn:hover { background: var(--surface-raised); }
      .menu-btn:active { transform: translateY(3px); box-shadow: none; }
      .menu {
        position: absolute;
        right: 0;
        bottom: calc(100% + 8px);
        width: min(232px, calc(100vw - 24px));
        max-height: min(320px, calc(100vh - 140px));
        overflow-y: auto;
        padding: 6px;
        border-radius: 14px;
        background: var(--surface-raised);
        border: 1px solid var(--line);
        box-shadow: 0 3px 0 var(--line-2), 0 12px 32px rgba(43, 33, 24, 0.14);
        display: flex;
        flex-direction: column;
        gap: 2px;
        pointer-events: auto;
      }
      .menu[hidden] { display: none; }
      .menu-head {
        padding: 4px 8px 6px;
        font-size: 13px;
        font-weight: 600;
        color: var(--ink-muted);
      }
      .menu-item {
        all: unset;
        display: block;
        width: 100%;
        box-sizing: border-box;
        padding: 8px 10px;
        border-radius: 8px;
        font-family: inherit;
        font-size: 13px;
        line-height: 1.35;
        color: var(--ink);
        cursor: pointer;
        transition: background 140ms var(--ease);
      }
      .menu-item:hover { background: var(--sunken); }
      .menu-item:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
      .menu-item small {
        display: block;
        margin-top: 2px;
        font-size: 13px;
        font-weight: 400;
        color: var(--ink-muted);
      }
      @media (prefers-reduced-motion: reduce) {
        .orb, .menu-btn, .menu-item { transition: none; }
        .orb:active, .menu-btn:active { transform: none; }
      }
    </style>
    <div class="bar" id="nmem-bar">
      <button type="button" class="orb" id="nmem-orb" aria-label="打开 Ducter 菜单" aria-haspopup="menu" aria-expanded="false">
        <img id="nmem-orb-img" alt="" width="26" height="26" draggable="false">
      </button>
      <span class="brand">Ducter</span>
      <button type="button" class="menu-btn" id="nmem-menu-btn" aria-haspopup="menu" aria-expanded="false">菜单</button>
      <div class="menu" id="nmem-menu" role="menu" aria-label="Ducter 菜单" hidden>
        <div class="menu-head">Ducter</div>
        <div id="nmem-menu-list"></div>
      </div>
    </div>
  `;
  document.documentElement.appendChild(host);

  const orbBtn = shadow.getElementById('nmem-orb');
  const menuBtn = shadow.getElementById('nmem-menu-btn');
  const menuEl = shadow.getElementById('nmem-menu');
  const menuList = shadow.getElementById('nmem-menu-list');
  shadow.getElementById('nmem-orb-img').src = chrome.runtime.getURL('assets/idle.webp');

  let skillsCache = null;
  let skillsCacheKey = '';
  let skillsPending = false;

  function sendToBackground(message) {
    try {
      const pending = chrome.runtime.sendMessage(message);
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch {
      // background unavailable
    }
  }

  function toggleBilingualFromBar() {
    const hasBlocks = document.querySelectorAll('nmem-bilingual-block').length > 0;
    const visible = !(hasBlocks && !allBilingualHidden);
    toggleAllBilingual(visible);
    if (visible) {
      lazyTranslateEnabled = true;
      setupLazyObserver();
    }
  }

  function runSkillFromBar(skill) {
    if (skill.id === 'translate') {
      toggleBilingualFromBar();
      return;
    }
    sendToBackground({ type: 'RUN_SKILL', skillId: skill.id, eli5: false });
    sendToBackground({ type: 'OPEN_SIDEPANEL' });
  }

  function renderMenuItems(skills) {
    menuList.textContent = '';
    for (const skill of skills) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'menu-item';
      item.setAttribute('role', 'menuitem');
      item.dataset.skillId = skill.id;
      item.textContent = skill.name || skill.id;
      if (skill.desc) {
        const desc = document.createElement('small');
        desc.textContent = skill.desc;
        item.appendChild(desc);
      }
      item.addEventListener('click', () => {
        setMenuOpen(false);
        runSkillFromBar(skill);
      });
      menuList.appendChild(item);
    }
    const side = document.createElement('button');
    side.type = 'button';
    side.className = 'menu-item';
    side.setAttribute('role', 'menuitem');
    side.textContent = '打开侧栏';
    side.addEventListener('click', () => {
      setMenuOpen(false);
      sendToBackground({ type: 'OPEN_SIDEPANEL' });
    });
    menuList.appendChild(side);
  }

  function loadSkills() {
    const page = detectSiteInfo();
    const key = page.siteType;
    if (key !== skillsCacheKey) {
      skillsCache = null;
      skillsCacheKey = key;
    }
    renderMenuItems(skillsCache || FALLBACK_SKILLS);
    if (skillsCache || skillsPending) return;
    skillsPending = true;
    try {
      chrome.runtime
        .sendMessage({
          type: 'GET_SKILLS_FOR_SITE',
          page: { siteType: key, url: location.href, repo: page.repo || '', siteInfo: page },
        })
        .then((res) => {
          skillsPending = false;
          const skills = Array.isArray(res?.skills) ? res.skills.filter((s) => s && s.id) : [];
          if (skills.length) {
            skillsCache = skills;
            renderMenuItems(skills);
          }
        })
        .catch(() => {
          skillsPending = false;
        });
    } catch {
      skillsPending = false;
    }
  }

  function setMenuOpen(open) {
    menuEl.hidden = !open;
    orbBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-expanded', String(open));
    if (open) loadSkills();
  }

  orbBtn.addEventListener('click', () => setMenuOpen(menuEl.hidden));
  menuBtn.addEventListener('click', () => setMenuOpen(menuEl.hidden));
  shadow.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') setMenuOpen(false);
  });
  document.addEventListener('pointerdown', (ev) => {
    if (menuEl.hidden) return;
    if (!ev.composedPath().includes(host)) setMenuOpen(false);
  });

  // Handle full page navigations separately from same-page comment anchor jumps
  function checkNavigation() {
    const nextNorm = normalizeUrlLocal(location.href);
    const nextAnchor = extractCommentAnchorLocal(location.href);
    if (nextNorm !== lastNormalizedHref) {
      lastNormalizedHref = nextNorm;
      lastCommentAnchor = nextAnchor;
      clearInjectedNodes();
      chrome.runtime.sendMessage({ type: 'PAGE_NAVIGATED', url: location.href, normalizedUrl: nextNorm, anchor: nextAnchor }).catch?.(() => {});
      return;
    }
    if (nextAnchor !== lastCommentAnchor) {
      lastCommentAnchor = nextAnchor;
      chrome.runtime.sendMessage({ type: 'ANCHOR_CHANGED', url: location.href, normalizedUrl: nextNorm, anchor: nextAnchor }).catch?.(() => {});
    }
  }
  document.addEventListener('turbo:load', checkNavigation);
  window.addEventListener('popstate', checkNavigation);
  window.addEventListener('hashchange', checkNavigation);

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;
    if (msg.type === 'EXTRACT_PAGE') {
      sendResponse({ ok: true, page: extractPage() });
      return;
    }
    if (msg.type === 'GET_VIEWPORT_PARAGRAPHS') {
      const ids = getViewportParagraphIds({
        maxCount: msg.maxCount || 16,
        topMargin: msg.topMargin ?? 200,
        bottomMargin: msg.bottomMargin ?? 450,
        strictOnly: Boolean(msg.strictOnly),
      });
      sendResponse({ ok: true, paragraphIds: ids, totalParagraphs: blockRegistry.size, translatedCount: translatedIds.size });
      return;
    }
    if (msg.type === 'SET_LAZY_TRANSLATE') {
      lazyTranslateEnabled = Boolean(msg.enabled);
      if (lazyTranslateEnabled) {
        allBilingualHidden = false;
        setupLazyObserver();
      } else {
        teardownLazyObserver();
      }
      sendResponse({ ok: true, lazyTranslateEnabled });
      return;
    }
    if (msg.type === 'APPLY_BILINGUAL') {
      const applied = applyTranslations(msg.translations || []);
      sendResponse({ ok: true, applied, translatedCount: translatedIds.size, totalParagraphs: blockRegistry.size });
      return;
    }
    if (msg.type === 'TOGGLE_BILINGUAL_ALL') {
      toggleAllBilingual(Boolean(msg.visible));
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === 'HIGHLIGHT_ANCHOR') {
      const found = highlightSectionAnchor(msg.anchorId);
      sendResponse({ ok: true, found });
      return;
    }
    if (msg.type === 'GET_PAGE_STATUS') {
      const bilingualCount = document.querySelectorAll('nmem-bilingual-block').length;
      sendResponse({
        ok: true,
        url: location.href,
        normalizedUrl: normalizeUrlLocal(location.href),
        activeAnchor: extractCommentAnchorLocal(location.href),
        bilingualCount,
        bilingualVisible: bilingualCount > 0 && !allBilingualHidden,
        translatedCount: translatedIds.size,
        totalParagraphs: blockRegistry.size,
        lazyTranslateEnabled,
      });
    }
  });
})();
