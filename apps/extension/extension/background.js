/**
 * Background service worker for nMem Page Tutor (MV3 v0.2).
 * Orchestrates:
 * - Persistent LRU + TTL cache (chrome.storage.local, survives SW sleep / panel close / restart)
 * - Fast snapshot restore (0 model / 0 nMem requests on cache hit)
 * - Streaming Stage A (Guide + Personal Delta + /teach Concepts) via SSE + partial JSON paint
 * - Viewport-first + scroll-lazy Stage B bilingual translation with incremental per-block cache
 * - On-demand /bro rewrite, external link explanation, and selection explanation (all cached)
 * - In-flight request deduplication & Side Panel / context menu lifecycle
 */

import {
  MSG,
  STORAGE_KEYS,
  buildNmemQueries,
  extractCommentAnchor,
  hashText,
  isPrivateRepoPage,
  normalizeCustomSkills,
  normalizePageUrl,
  normalizeSettings,
} from './lib/types.js';
import { detectSite, SITE_LABELS, resolveSkillsForSite } from './lib/skills.js';
import { fetchDucterStatus, listLocalSkills, makeShareClientId, shareToDucter } from './lib/ducter.js';
import {
  callMagpieChat,
  callMagpieChatStream,
  fetchLinkReadableContent,
  queryNmemSafely,
  testMagpieConnection,
  testNmemConnection,
} from './lib/clients.js';
import {
  buildBroRewriteMessages,
  buildCommentExplainMessages,
  buildCustomSkillMessages,
  buildGuideAndConceptsMessages,
  buildLinkExplainMessages,
  buildSelectionExplainMessages,
  buildTranslateBatchMessages,
  parseModelJson,
} from './lib/prompts.js';
import { createPersistentCache } from './lib/cache.js';
import { parsePartialJsonObject } from './lib/stream_json.js';
import { chunkParagraphs } from './lib/text_mask.js';

const cache = createPersistentCache();

// Per-tab ephemeral runtime state (rehydrated from persistent cache when SW wakes)
const tabStates = new Map();
// Deduplicate concurrent identical LLM calls
const inFlightGuides = new Map();
const inFlightComments = new Map();
// Track per-tab in-flight paragraph translation IDs
const inFlightParagraphsByTab = new Map();

// Runtime request counters for observability & E2E verification
const runtimeMetrics = {
  magpieRequests: 0,
  nmemRequests: 0,
  guideCacheHits: 0,
  commentCacheHits: 0,
  nmemCacheHits: 0,
  transBlockCacheHits: 0,
  totalPromptTokens: 0,
  totalCompletionTokens: 0,
};

function recordUsage(usage) {
  if (!usage) return;
  runtimeMetrics.totalPromptTokens += Number(usage.prompt_tokens || 0);
  runtimeMetrics.totalCompletionTokens += Number(usage.completion_tokens || 0);
}

async function getSettings() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return normalizeSettings(stored?.[STORAGE_KEYS.SETTINGS]);
}

async function saveSettings(partial) {
  const current = await getSettings();
  const next = normalizeSettings({ ...current, ...(partial || {}) });
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  return next;
}

function getOrCreateTabState(tabId) {
  let st = tabStates.get(tabId);
  if (!st) {
    st = {
      tabId,
      url: '',
      normalizedUrl: '',
      page: null,
      nmem: null,
      guideData: null,
      eli5: false,
      bilingualVisible: false,
      lazyTranslateEnabled: false,
      lastLinkCard: null,
      lastSelectionCard: null,
      pendingAction: null,
    };
    tabStates.set(tabId, st);
  }
  return st;
}

function broadcastSidepanelEvent(tabId, event, payload = {}) {
  chrome.runtime
    .sendMessage({
      type: MSG.SIDEPANEL_EVENT,
      tabId,
      event,
      payload,
    })
    .catch(() => {});
}

function buildNmemCacheKey(page, settings) {
  const queries = buildNmemQueries(page);
  return `nmem:${hashText(queries.join('|'))}:${settings.nmemMode}:${settings.maxMemories}:${isPrivateRepoPage(page) ? 'priv' : 'pub'}`;
}

function buildGuideCacheKey(page, { eli5, model, memHash }) {
  return `guide:${page.fingerprint}:${eli5 ? 'eli5' : 'teach'}:${model}:${memHash}`;
}

function buildCommentCacheKey(page, targetSection, { eli5, model, memHash }) {
  const anchorKey = targetSection?.domId || targetSection?.id || 'unknown';
  const bodySig = hashText(String(targetSection?.plainText || '').slice(0, 800));
  return `comment:${hashText(page?.normalizedUrl || '')}:${anchorKey}:${bodySig}:${eli5 ? 'eli5' : 'teach'}:${model}:${memHash}`;
}

function resolveTargetSection(page, { anchor = '', sectionId = '' } = {}) {
  const sections = page?.sections || [];
  if (!sections.length) return null;
  const cleanAnchor = String(anchor || '').replace(/^#/, '').trim().toLowerCase();
  if (cleanAnchor) {
    const byDom = sections.find((s) => s.domId && s.domId.toLowerCase() === cleanAnchor);
    if (byDom) return byDom;
  }
  if (sectionId) {
    const byId = sections.find((s) => s.id === sectionId);
    if (byId) return byId;
  }
  if (page?.focusedSectionId && !anchor && !sectionId) {
    const byFocus = sections.find((s) => s.id === page.focusedSectionId);
    if (byFocus) return byFocus;
  }
  return null;
}

function buildTransMapCacheKey(page, settings) {
  return `transmap:${page.fingerprint}:${settings.translateModel}`;
}

function computeMemHash(nmem) {
  const ids = (nmem?.memories || []).map((m) => m.id).join(',');
  const tids = (nmem?.threads || []).map((t) => t.id).join(',');
  return hashText(`${nmem?.status || ''}|${ids}|${tids}`);
}

async function ensureContentScriptAndExtract(tabId) {
  try {
    const res = await chrome.tabs.sendMessage(tabId, { type: MSG.EXTRACT_PAGE });
    if (res?.ok && res.page) {
      if (!res.page.normalizedUrl) res.page.normalizedUrl = normalizePageUrl(res.page.url);
      return res.page;
    }
  } catch {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['content.css'] });
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    const res = await chrome.tabs.sendMessage(tabId, { type: MSG.EXTRACT_PAGE });
    if (res?.ok && res.page) {
      if (!res.page.normalizedUrl) res.page.normalizedUrl = normalizePageUrl(res.page.url);
      return res.page;
    }
  }
  throw new Error('无法读取当前页面内容（系统页或受限页面不支持）');
}

/**
 * Fast zero-network snapshot check for instant sidepanel reopen / tab switch / restart.
 * Never calls Magpie or nMem.
 */
async function getCachedSnapshot(tabId, { eli5 = false, useDeepModel = false, anchor = null, sectionId = '' } = {}) {
  const settings = await getSettings();
  const state = getOrCreateTabState(tabId);
  const pending = state.pendingAction;
  state.pendingAction = null;

  const page = await ensureContentScriptAndExtract(tabId);
  const samePage = state.page && state.page.fingerprint === page.fingerprint;
  state.url = page.url;
  state.normalizedUrl = page.normalizedUrl;
  state.page = page;
  if (!samePage) {
    state.guideData = null;
    state.nmem = null;
    state.bilingualVisible = false;
    state.lazyTranslateEnabled = false;
  }

  let pageStatus = { bilingualCount: 0, bilingualVisible: false, translatedCount: 0, totalParagraphs: page.paragraphs?.length || 0, lazyTranslateEnabled: false };
  try {
    const st = await chrome.tabs.sendMessage(tabId, { type: MSG.GET_PAGE_STATUS });
    if (st?.ok) pageStatus = st;
  } catch {
    // ignore
  }

  // 1. Check persistent nMem cache
  let nmem = samePage && state.nmem ? state.nmem : null;
  let nmemCached = Boolean(nmem);
  if (!nmem) {
    if (isPrivateRepoPage(page) && !settings.allowPrivateRepoMemory) {
      nmem = {
        status: 'disabled',
        via: 'privacy-guard',
        memories: [],
        threads: [],
        reason: '当前为私有仓库，已按隐私保护默认关闭 nMem 检索（可在设置中手动放行）',
      };
      nmemCached = true;
    } else if (settings.nmemMode === 'off') {
      nmem = { status: 'disabled', via: 'off', memories: [], threads: [], reason: '已手动切换为仅页面模式' };
      nmemCached = true;
    } else {
      const nmemKey = buildNmemCacheKey(page, settings);
      const cachedNmem = await cache.get(nmemKey, { kind: 'nmem' });
      if (cachedNmem) {
        nmem = cachedNmem;
        nmemCached = true;
        runtimeMetrics.nmemCacheHits += 1;
      }
    }
  }
  if (nmem) state.nmem = nmem;

  // 2. Determine whether a specific comment anchor/section is focused
  const effectiveAnchor = anchor !== null ? anchor : (page.activeAnchor || extractCommentAnchor(page.url));
  let focusedSection = null;
  if (sectionId) {
    focusedSection = resolveTargetSection(page, { sectionId });
  } else if (effectiveAnchor) {
    focusedSection = resolveTargetSection(page, { anchor: effectiveAnchor });
  }
  if (focusedSection && focusedSection.kind === 'opening') {
    focusedSection = null;
  }

  // 3. Check persistent Guide / Comment cache
  const model = useDeepModel ? settings.deepExplainModel : settings.explainModel;
  let guideData = null;
  let commentData = null;
  if (nmem) {
    const memHash = computeMemHash(nmem);
    if (focusedSection) {
      const commentKey = buildCommentCacheKey(page, focusedSection, { eli5, model, memHash });
      commentData = await cache.get(commentKey, { kind: 'comment' });
      if (commentData) {
        runtimeMetrics.commentCacheHits += 1;
      }
    } else {
      const guideKey = buildGuideCacheKey(page, { eli5, model, memHash });
      guideData = await cache.get(guideKey, { kind: 'guide' });
      if (guideData) {
        state.guideData = guideData;
        state.eli5 = Boolean(eli5);
        runtimeMetrics.guideCacheHits += 1;
      }
    }
  }

  // 4. Check cached translation count for this page
  const transKey = buildTransMapCacheKey(page, settings);
  const cachedTransMap = await cache.get(transKey, { kind: 'trans' });
  const cachedTransCount = cachedTransMap && typeof cachedTransMap === 'object'
    ? Object.keys(cachedTransMap).length
    : 0;

  return {
    ok: true,
    hit: focusedSection ? Boolean(nmem && commentData) : Boolean(nmem && guideData),
    mode: focusedSection ? 'comment' : 'guide',
    focusedSection,
    nmemCached,
    page,
    nmem,
    guideData,
    commentData,
    pendingAction: pending,
    domBilingualCount: pageStatus.bilingualCount || 0,
    translatedCount: pageStatus.translatedCount || 0,
    totalParagraphs: page.paragraphs?.length || 0,
    cachedTransCount,
    bilingualVisible: Boolean(pageStatus.bilingualVisible),
    lazyTranslateEnabled: Boolean(pageStatus.lazyTranslateEnabled),
    lastLinkCard: samePage ? state.lastLinkCard : null,
    lastSelectionCard: samePage ? state.lastSelectionCard : null,
  };
}

/**
 * Content scripts only classify GitHub pages. For X (and any GitHub page the
 * extractor left generic) fill in siteType so skill presets resolve correctly.
 */
function ensureSiteType(page) {
  if (!page || !page.url) return page;
  if (page.siteType && page.siteType !== 'generic') return page;
  const detected = detectSite(page.url, page.title);
  if (detected.siteType && detected.siteType !== 'generic') {
    page.siteType = detected.siteType;
    if (!page.repo && detected.repo) page.repo = detected.repo;
  }
  return page;
}

async function prepareEvidenceForTab(tabId, { forceRefresh = false } = {}) {
  const settings = await getSettings();
  const state = getOrCreateTabState(tabId);
  const recentPage = !forceRefresh && state.page && Date.now() - (state.page.extractedAt || 0) < 15000;
  const page = recentPage ? state.page : await ensureContentScriptAndExtract(tabId);
  ensureSiteType(page);

  if (!forceRefresh && state.page && state.page.fingerprint === page.fingerprint && state.nmem) {
    return { page: state.page, nmem: state.nmem, settings, nmemCached: true };
  }

  state.url = page.url;
  state.normalizedUrl = page.normalizedUrl;
  state.page = page;
  if (forceRefresh) {
    state.guideData = null;
  }

  let nmem;
  let nmemCached = false;
  if (isPrivateRepoPage(page) && !settings.allowPrivateRepoMemory) {
    nmem = {
      status: 'disabled',
      via: 'privacy-guard',
      memories: [],
      threads: [],
      reason: '当前为私有仓库，已按隐私保护默认关闭 nMem 检索（可在设置中手动放行）',
    };
    nmemCached = true;
  } else if (settings.nmemMode === 'off') {
    nmem = { status: 'disabled', via: 'off', memories: [], threads: [], reason: '已手动切换为仅页面模式' };
    nmemCached = true;
  } else {
    const nmemKey = buildNmemCacheKey(page, settings);
    if (!forceRefresh) {
      const cached = await cache.get(nmemKey, { kind: 'nmem' });
      if (cached) {
        nmem = cached;
        nmemCached = true;
        runtimeMetrics.nmemCacheHits += 1;
      }
    }
    if (!nmem) {
      const queries = buildNmemQueries(page);
      runtimeMetrics.nmemRequests += 1;
      nmem = await queryNmemSafely(settings, queries);
      const ttlMs = nmem.status === 'degraded' ? 2 * 60 * 1000 : 0;
      await cache.set(nmemKey, nmem, { kind: 'nmem', ttlMs });
    }
  }

  state.nmem = nmem;
  return { page, nmem, settings, nmemCached };
}

function normalizeGuidePayload(parsed, nmem, { model, elapsedMs, firstTokenMs, eli5, usage }) {
  return {
    guide: {
      problem: String(parsed?.guide?.problem || ''),
      conceptBridge: String(parsed?.guide?.conceptBridge || ''),
      followUps: Array.isArray(parsed?.guide?.followUps) ? parsed.guide.followUps.slice(0, 4) : [],
    },
    personalDelta: {
      hasMemory: Boolean(parsed?.personalDelta?.hasMemory && (nmem.memories?.length || nmem.threads?.length)),
      summary: String(parsed?.personalDelta?.summary || ''),
      items: Array.isArray(parsed?.personalDelta?.items) ? parsed.personalDelta.items.slice(0, 3) : [],
    },
    concepts: Array.isArray(parsed?.concepts) ? parsed.concepts.slice(0, 6) : [],
    meta: {
      model,
      elapsedMs,
      firstTokenMs: firstTokenMs || elapsedMs,
      eli5: Boolean(eli5),
      usage: usage || null,
      generatedAt: Date.now(),
    },
  };
}

async function runGuideAndConcepts(tabId, { eli5 = false, forceRefresh = false, useDeepModel = false, streamSeq = 0 } = {}) {
  const { page, nmem, settings } = await prepareEvidenceForTab(tabId, { forceRefresh });
  const state = getOrCreateTabState(tabId);
  state.eli5 = Boolean(eli5);

  const model = useDeepModel ? settings.deepExplainModel : settings.explainModel;
  const memHash = computeMemHash(nmem);
  const cacheKey = buildGuideCacheKey(page, { eli5, model, memHash });

  if (!forceRefresh) {
    const cached = await cache.get(cacheKey, { kind: 'guide' });
    if (cached) {
      state.guideData = cached;
      runtimeMetrics.guideCacheHits += 1;
      return { ok: true, cached: true, page, nmem, guideData: cached, model: cached.meta?.model || model };
    }
    // Deduplicate concurrent identical guide requests
    if (inFlightGuides.has(cacheKey)) {
      const result = await inFlightGuides.get(cacheKey);
      state.guideData = result.guideData;
      return { ...result, page, nmem };
    }
  }

  const work = (async () => {
    const evidence = {
      page,
      memories: nmem.memories || [],
      threads: nmem.threads || [],
    };
    const messages = buildGuideAndConceptsMessages(evidence, { eli5 });

    let lastEmitAt = 0;
    const emitPartial = (accumulated, timing) => {
      const now = Date.now();
      if (now - lastEmitAt < 140) return;
      const partial = parsePartialJsonObject(accumulated);
      if (!partial) return;
      if (!partial.guide?.problem && !partial.personalDelta?.summary && !partial.concepts?.length) return;
      lastEmitAt = now;
      broadcastSidepanelEvent(tabId, 'GUIDE_STREAM_PARTIAL', {
        streamSeq,
        partial,
        firstTokenMs: timing.firstTokenMs,
        elapsedMs: timing.elapsedMs,
        model,
        eli5: Boolean(eli5),
      });
    };

    const attemptStreamCall = async (targetModel, temp, maxTok, effort) => {
      runtimeMetrics.magpieRequests += 1;
      const res = await callMagpieChatStream({
        baseUrl: settings.magpieBaseUrl,
        model: targetModel,
        messages,
        temperature: temp,
        maxTokens: maxTok,
        timeoutMs: useDeepModel ? 95000 : 60000,
        jsonMode: true,
        reasoningEffort: effort,
        onDelta: emitPartial,
      });
      recordUsage(res.usage);
      const parsed = parseModelJson(res.content);
      if (!parsed.guide || !Array.isArray(parsed.concepts)) {
        throw new Error('导读 JSON 缺少 guide 或 concepts 字段');
      }
      return { chatRes: res, parsed };
    };

    const attemptNonStreamCall = async (targetModel, temp, maxTok, effort) => {
      runtimeMetrics.magpieRequests += 1;
      const res = await callMagpieChat({
        baseUrl: settings.magpieBaseUrl,
        model: targetModel,
        messages,
        temperature: temp,
        maxTokens: maxTok,
        timeoutMs: useDeepModel ? 95000 : 65000,
        jsonMode: true,
        reasoningEffort: effort,
      });
      recordUsage(res.usage);
      const parsed = parseModelJson(res.content);
      if (!parsed.guide || !Array.isArray(parsed.concepts)) {
        throw new Error('导读 JSON 缺少 guide 或 concepts 字段');
      }
      return { chatRes: res, parsed };
    };

    let chatRes;
    let parsed;
    try {
      // Fast zero-reasoning streaming call on flash; medium effort on deep model
      ({ chatRes, parsed } = await attemptStreamCall(
        model,
        0.2,
        useDeepModel ? 6144 : 3600,
        useDeepModel ? 'medium' : 'none'
      ));
    } catch (err) {
      try {
        ({ chatRes, parsed } = await attemptNonStreamCall(model, 0.1, 6144, 'low'));
      } catch (err2) {
        if (settings.backupExplainModel && settings.backupExplainModel !== model) {
          ({ chatRes, parsed } = await attemptNonStreamCall(settings.backupExplainModel, 0.1, 4096, ''));
        } else {
          throw err2 || err;
        }
      }
    }

    const normalized = normalizeGuidePayload(parsed, nmem, {
      model: chatRes.model,
      elapsedMs: chatRes.elapsedMs,
      firstTokenMs: chatRes.firstTokenMs || chatRes.elapsedMs,
      eli5,
      usage: chatRes.usage,
    });
    state.guideData = normalized;
    await cache.set(cacheKey, normalized, { kind: 'guide' });
    return { ok: true, cached: false, page, nmem, guideData: normalized, model: chatRes.model };
  })();

  inFlightGuides.set(cacheKey, work);
  try {
    return await work;
  } finally {
    inFlightGuides.delete(cacheKey);
  }
}

function normalizeCommentPayload(parsed, targetSection, nmem, { model, elapsedMs, firstTokenMs, eli5, usage }) {
  const cg = parsed?.commentGuide || {};
  return {
    sectionId: targetSection.id,
    domId: targetSection.domId || '',
    author: targetSection.author || '',
    timestamp: targetSection.timestamp || '',
    kind: targetSection.kind || 'comment',
    filePath: targetSection.filePath || '',
    preview: targetSection.preview || '',
    commentGuide: {
      whatSaid: String(cg.whatSaid || ''),
      background: String(cg.background || ''),
      problemsAddressed: Array.isArray(cg.problemsAddressed) ? cg.problemsAddressed.filter(Boolean).slice(0, 6) : [],
      followUps: Array.isArray(cg.followUps) ? cg.followUps.filter(Boolean).slice(0, 4) : [],
    },
    personalDelta: {
      hasMemory: Boolean(parsed?.personalDelta?.hasMemory && (nmem.memories?.length || nmem.threads?.length)),
      summary: String(parsed?.personalDelta?.summary || ''),
      items: Array.isArray(parsed?.personalDelta?.items) ? parsed.personalDelta.items.slice(0, 3) : [],
    },
    concepts: Array.isArray(parsed?.concepts) ? parsed.concepts.slice(0, 6) : [],
    meta: {
      model,
      elapsedMs,
      firstTokenMs: firstTokenMs || elapsedMs,
      eli5: Boolean(eli5),
      usage: usage || null,
      generatedAt: Date.now(),
    },
  };
}

async function runCommentExplain(tabId, { sectionId = '', anchor = '', eli5 = false, forceRefresh = false, useDeepModel = false, streamSeq = 0 } = {}) {
  const { page, nmem, settings } = await prepareEvidenceForTab(tabId, { forceRefresh });
  const state = getOrCreateTabState(tabId);
  state.eli5 = Boolean(eli5);

  let targetSection = resolveTargetSection(page, { anchor, sectionId });
  if (!targetSection) {
    // Re-extract once in case comments finished lazy-loading
    const freshPage = await ensureContentScriptAndExtract(tabId);
    state.page = freshPage;
    targetSection = resolveTargetSection(freshPage, { anchor, sectionId });
  }
  if (!targetSection) {
    throw new Error(`未在当前页面找到该评论（${anchor || sectionId || 'unknown'}），可能尚未加载或已被折叠`);
  }

  const activePage = state.page || page;
  const model = useDeepModel ? settings.deepExplainModel : settings.explainModel;
  const memHash = computeMemHash(nmem);
  const cacheKey = buildCommentCacheKey(activePage, targetSection, { eli5, model, memHash });

  if (!forceRefresh) {
    const cached = await cache.get(cacheKey, { kind: 'comment' });
    if (cached) {
      runtimeMetrics.commentCacheHits += 1;
      return { ok: true, cached: true, page: activePage, nmem, commentData: cached, model: cached.meta?.model || model };
    }
    if (inFlightComments.has(cacheKey)) {
      const result = await inFlightComments.get(cacheKey);
      return { ...result, page: activePage, nmem };
    }
  }

  const work = (async () => {
    const openingSection = (activePage.sections || []).find((s) => s.kind === 'opening') || activePage.sections?.[0] || null;
    const siblingSections = (activePage.sections || []).filter((s) => s.id !== targetSection.id && (!openingSection || s.id !== openingSection.id));
    const messages = buildCommentExplainMessages({
      targetSection,
      openingSection,
      siblingSections,
      page: activePage,
      memories: nmem.memories || [],
      threads: nmem.threads || [],
      eli5,
      deep: useDeepModel,
    });

    let lastEmitAt = 0;
    const emitPartial = (accumulated, timing) => {
      const now = Date.now();
      if (now - lastEmitAt < 140) return;
      const partial = parsePartialJsonObject(accumulated);
      if (!partial) return;
      if (!partial.commentGuide?.whatSaid && !partial.commentGuide?.background && !partial.concepts?.length) return;
      lastEmitAt = now;
      broadcastSidepanelEvent(tabId, 'COMMENT_STREAM_PARTIAL', {
        streamSeq,
        sectionId: targetSection.id,
        domId: targetSection.domId || '',
        author: targetSection.author || '',
        timestamp: targetSection.timestamp || '',
        kind: targetSection.kind || 'comment',
        filePath: targetSection.filePath || '',
        partial,
        firstTokenMs: timing.firstTokenMs,
        elapsedMs: timing.elapsedMs,
        model,
        eli5: Boolean(eli5),
      });
    };

    const attemptStream = async (targetModel, temp, maxTok, effort) => {
      runtimeMetrics.magpieRequests += 1;
      const res = await callMagpieChatStream({
        baseUrl: settings.magpieBaseUrl,
        model: targetModel,
        messages,
        temperature: temp,
        maxTokens: maxTok,
        timeoutMs: useDeepModel ? 95000 : 60000,
        jsonMode: true,
        reasoningEffort: effort,
        onDelta: emitPartial,
      });
      recordUsage(res.usage);
      const parsed = parseModelJson(res.content);
      if (!parsed.commentGuide || !Array.isArray(parsed.concepts)) {
        throw new Error('评论讲解 JSON 缺少 commentGuide 或 concepts 字段');
      }
      return { chatRes: res, parsed };
    };

    const attemptNonStream = async (targetModel, temp, maxTok, effort) => {
      runtimeMetrics.magpieRequests += 1;
      const res = await callMagpieChat({
        baseUrl: settings.magpieBaseUrl,
        model: targetModel,
        messages,
        temperature: temp,
        maxTokens: maxTok,
        timeoutMs: useDeepModel ? 95000 : 65000,
        jsonMode: true,
        reasoningEffort: effort,
      });
      recordUsage(res.usage);
      const parsed = parseModelJson(res.content);
      if (!parsed.commentGuide || !Array.isArray(parsed.concepts)) {
        throw new Error('评论讲解 JSON 缺少 commentGuide 或 concepts 字段');
      }
      return { chatRes: res, parsed };
    };

    let chatRes;
    let parsed;
    try {
      ({ chatRes, parsed } = await attemptStream(
        model,
        0.2,
        useDeepModel ? 6144 : 4000,
        useDeepModel ? 'medium' : 'none'
      ));
    } catch (err) {
      try {
        ({ chatRes, parsed } = await attemptNonStream(model, 0.1, 6144, 'low'));
      } catch (err2) {
        if (settings.backupExplainModel && settings.backupExplainModel !== model) {
          ({ chatRes, parsed } = await attemptNonStream(settings.backupExplainModel, 0.1, 4096, ''));
        } else {
          throw err2 || err;
        }
      }
    }

    const normalized = normalizeCommentPayload(parsed, targetSection, nmem, {
      model: chatRes.model,
      elapsedMs: chatRes.elapsedMs,
      firstTokenMs: chatRes.firstTokenMs || chatRes.elapsedMs,
      eli5,
      usage: chatRes.usage,
    });
    await cache.set(cacheKey, normalized, { kind: 'comment' });
    return { ok: true, cached: false, page: activePage, nmem, commentData: normalized, model: chatRes.model };
  })();

  inFlightComments.set(cacheKey, work);
  try {
    return await work;
  } finally {
    inFlightComments.delete(cacheKey);
  }
}

/**
 * Translate a specific subset of paragraphs (using incremental persistent cache).
 */
async function translateParagraphSubset(tabId, paragraphIds, { forceRefresh = false } = {}) {
  const settings = await getSettings();
  const state = getOrCreateTabState(tabId);
  const page = state.page || (await ensureContentScriptAndExtract(tabId));
  state.page = page;
  state.url = page.url;
  state.normalizedUrl = page.normalizedUrl;

  const allParagraphs = page.paragraphs || [];
  if (!allParagraphs.length) {
    return { ok: true, total: 0, translatedNow: 0, translatedTotal: 0, cachedCount: 0, networkBatches: 0 };
  }

  const byId = new Map(allParagraphs.map((p) => [p.id, p]));
  const targetIds = Array.isArray(paragraphIds) && paragraphIds.length
    ? paragraphIds.filter((id) => byId.has(id))
    : allParagraphs.map((p) => p.id);

  const transKey = buildTransMapCacheKey(page, settings);
  let transMap = (!forceRefresh ? await cache.get(transKey, { kind: 'trans' }) : null) || {};
  if (typeof transMap !== 'object' || Array.isArray(transMap)) transMap = {};

  let tabInFlight = inFlightParagraphsByTab.get(tabId);
  if (!tabInFlight) {
    tabInFlight = new Set();
    inFlightParagraphsByTab.set(tabId, tabInFlight);
  }

  const readyFromCache = [];
  const missing = [];
  for (const id of targetIds) {
    if (!forceRefresh && transMap[id]) {
      readyFromCache.push({ id, zh: transMap[id] });
    } else if (!tabInFlight.has(id)) {
      missing.push(byId.get(id));
      tabInFlight.add(id);
    }
  }

  if (readyFromCache.length) {
    runtimeMetrics.transBlockCacheHits += readyFromCache.length;
    await chrome.tabs
      .sendMessage(tabId, { type: MSG.APPLY_BILINGUAL, translations: readyFromCache })
      .catch(() => {});
  }

  let translatedFromNet = 0;
  let networkBatches = 0;

  try {
    if (missing.length) {
      const glossaryTerms = (state.guideData?.concepts || []).map((c) => c.term).filter(Boolean);
      const batches = chunkParagraphs(missing, { maxItems: 12, maxChars: 2600 });
      const concurrency = 4;

      const translateBatch = async (batch) => {
        const messages = buildTranslateBatchMessages(batch, {
          pageTitle: page.title,
          glossaryTerms,
        });
        const runOnce = async (temp, effort) => {
          runtimeMetrics.magpieRequests += 1;
          networkBatches += 1;
          const res = await callMagpieChat({
            baseUrl: settings.magpieBaseUrl,
            model: settings.translateModel,
            messages,
            temperature: temp,
            maxTokens: 2600,
            timeoutMs: 35000,
            jsonMode: true,
            reasoningEffort: effort,
          });
          recordUsage(res.usage);
          const parsed = parseModelJson(res.content);
          const list = Array.isArray(parsed?.translations) ? parsed.translations : [];
          return list.filter((x) => x && x.id && x.zh);
        };
        try {
          return await runOnce(0.15, 'none');
        } catch {
          return await runOnce(0.05, 'low');
        }
      };

      for (let i = 0; i < batches.length; i += concurrency) {
        const slice = batches.slice(i, i + concurrency);
        const settled = await Promise.allSettled(slice.map(translateBatch));
        const newlyReady = [];
        for (const s of settled) {
          if (s.status === 'fulfilled' && Array.isArray(s.value)) {
            for (const item of s.value) {
              transMap[item.id] = item.zh;
              newlyReady.push(item);
            }
          }
        }
        if (newlyReady.length) {
          translatedFromNet += newlyReady.length;
          await chrome.tabs
            .sendMessage(tabId, { type: MSG.APPLY_BILINGUAL, translations: newlyReady })
            .catch(() => {});
          const doneCount = Object.keys(transMap).length;
          broadcastSidepanelEvent(tabId, 'TRANSLATE_PROGRESS', {
            done: doneCount,
            total: allParagraphs.length,
            lazy: state.lazyTranslateEnabled,
          });
        }
      }

      if (translatedFromNet > 0) {
        await cache.set(transKey, transMap, { kind: 'trans' });
      }
    }
  } finally {
    for (const p of missing) tabInFlight.delete(p.id);
  }

  state.bilingualVisible = true;
  const translatedTotal = Object.keys(transMap).length;
  return {
    ok: true,
    total: allParagraphs.length,
    translatedNow: readyFromCache.length + translatedFromNet,
    translatedTotal,
    cachedCount: readyFromCache.length,
    networkBatches,
    cached: networkBatches === 0,
    model: settings.translateModel,
  };
}

/**
 * Viewport-first bilingual activation:
 * 1. Immediately apply all already-cached paragraphs for this page (0 requests).
 * 2. Translate only the currently visible viewport paragraphs (1-2 fast batches).
 * 3. Enable IntersectionObserver scroll-lazy translation for the rest.
 */
async function runTranslateViewportFirst(tabId, { forceRefresh = false } = {}) {
  const settings = await getSettings();
  const state = getOrCreateTabState(tabId);
  const page = state.page || (await ensureContentScriptAndExtract(tabId));
  state.page = page;
  state.url = page.url;
  state.normalizedUrl = page.normalizedUrl;

  const allParagraphs = page.paragraphs || [];
  if (!allParagraphs.length) {
    return { ok: true, total: 0, translatedTotal: 0, cached: true, lazy: false };
  }

  // Step 1: Apply all already-cached translations immediately (0 model calls)
  const transKey = buildTransMapCacheKey(page, settings);
  let transMap = (!forceRefresh ? await cache.get(transKey, { kind: 'trans' }) : null) || {};
  if (typeof transMap !== 'object' || Array.isArray(transMap)) transMap = {};
  const cachedList = Object.entries(transMap)
    .filter(([, zh]) => Boolean(zh))
    .map(([id, zh]) => ({ id, zh }));
  if (cachedList.length) {
    runtimeMetrics.transBlockCacheHits += cachedList.length;
    await chrome.tabs
      .sendMessage(tabId, { type: MSG.APPLY_BILINGUAL, translations: cachedList })
      .catch(() => {});
  }

  // Step 2: Query untranslated paragraphs currently in/near the viewport
  // If we already restored cached paragraphs, only check strictly visible viewport
  // so reopening/reloading a cached page uses 0 network calls until the user scrolls.
  let vpIds = [];
  try {
    const vpRes = await chrome.tabs.sendMessage(tabId, {
      type: MSG.GET_VIEWPORT_PARAGRAPHS,
      maxCount: 16,
      topMargin: cachedList.length > 0 ? 0 : 200,
      bottomMargin: cachedList.length > 0 ? 80 : 450,
      strictOnly: cachedList.length > 0,
    });
    if (vpRes?.ok && Array.isArray(vpRes.paragraphIds)) {
      vpIds = vpRes.paragraphIds;
    }
  } catch {
    vpIds = cachedList.length > 0 ? [] : allParagraphs.slice(0, 14).map((p) => p.id);
  }

  let result = {
    ok: true,
    total: allParagraphs.length,
    translatedNow: cachedList.length,
    translatedTotal: cachedList.length,
    cachedCount: cachedList.length,
    networkBatches: 0,
    cached: true,
    model: settings.translateModel,
  };

  if (vpIds.length) {
    result = await translateParagraphSubset(tabId, vpIds, { forceRefresh });
  }

  // Step 3: Turn on IntersectionObserver lazy scroll translation if any paragraphs remain
  const hasRemaining = result.translatedTotal < allParagraphs.length;
  state.lazyTranslateEnabled = hasRemaining;
  state.bilingualVisible = true;
  await chrome.tabs
    .sendMessage(tabId, { type: MSG.SET_LAZY_TRANSLATE, enabled: hasRemaining })
    .catch(() => {});

  return { ...result, lazy: hasRemaining };
}

async function runTranslateAllRemaining(tabId) {
  const state = getOrCreateTabState(tabId);
  const page = state.page || (await ensureContentScriptAndExtract(tabId));
  state.page = page;
  const allIds = (page.paragraphs || []).map((p) => p.id);
  const res = await translateParagraphSubset(tabId, allIds, { forceRefresh: false });
  state.lazyTranslateEnabled = false;
  await chrome.tabs.sendMessage(tabId, { type: MSG.SET_LAZY_TRANSLATE, enabled: false }).catch(() => {});
  return { ...res, lazy: false };
}

async function runBroRewrite({ title, content, source }) {
  const settings = await getSettings();
  const cacheKey = `bro:${hashText(`${title || ''}|${content || ''}`)}:${settings.translateModel}`;
  const cached = await cache.get(cacheKey, { kind: 'bro' });
  if (cached) {
    return { ok: true, cached: true, ...cached };
  }

  const messages = buildBroRewriteMessages({ title, content, source });
  runtimeMetrics.magpieRequests += 1;
  const res = await callMagpieChat({
    baseUrl: settings.magpieBaseUrl,
    model: settings.translateModel,
    messages,
    temperature: 0.25,
    maxTokens: 1200,
    timeoutMs: 30000,
    reasoningEffort: 'none',
  });
  recordUsage(res.usage);
  const payload = { text: res.content.trim(), model: res.model, elapsedMs: res.elapsedMs };
  await cache.set(cacheKey, payload, { kind: 'bro' });
  return { ok: true, cached: false, ...payload };
}

async function runExplainLink(tabId, { linkUrl, linkText, eli5 = false }) {
  const settings = await getSettings();
  const state = getOrCreateTabState(tabId);
  const page = state.page || (await ensureContentScriptAndExtract(tabId).catch(() => null));
  const normLink = normalizePageUrl(linkUrl);
  const cacheKey = `link:${hashText(normLink)}:${page?.fingerprint || 'na'}:${eli5 ? 'eli5' : 'teach'}`;
  const cached = await cache.get(cacheKey, { kind: 'link' });
  if (cached) {
    state.lastLinkCard = cached;
    return { ok: true, cached: true, card: cached };
  }

  let fetched = { title: linkText || linkUrl, excerpt: '', via: 'unavailable' };
  let fetchError = '';
  try {
    fetched = await fetchLinkReadableContent(linkUrl, 8000);
  } catch (err) {
    fetchError = err?.message || '无法抓取目标网页';
  }

  const currentSummary = state.guideData?.guide?.problem || page?.sections?.[0]?.plainText?.slice(0, 500) || '';
  const messages = buildLinkExplainMessages({
    linkText,
    linkUrl,
    linkTitle: fetched.title,
    linkExcerpt: fetched.excerpt,
    currentPageTitle: page?.title || '',
    currentPageSummary: currentSummary,
    eli5,
  });

  runtimeMetrics.magpieRequests += 1;
  const res = await callMagpieChat({
    baseUrl: settings.magpieBaseUrl,
    model: settings.explainModel,
    messages,
    temperature: 0.2,
    maxTokens: 1600,
    timeoutMs: 35000,
    jsonMode: true,
    reasoningEffort: 'none',
  });
  recordUsage(res.usage);
  const parsed = parseModelJson(res.content);
  const card = {
    linkUrl,
    linkText: linkText || fetched.title,
    linkTitle: fetched.title,
    fetchedVia: fetched.via,
    fetchError,
    summary: String(parsed?.summary || ''),
    relationToCurrent: String(parsed?.relationToCurrent || ''),
    keyTerms: Array.isArray(parsed?.keyTerms) ? parsed.keyTerms.slice(0, 6) : [],
    worthOpening: String(parsed?.worthOpening || ''),
    eli5: Boolean(eli5),
    model: res.model,
    elapsedMs: res.elapsedMs,
  };
  state.lastLinkCard = card;
  await cache.set(cacheKey, card, { kind: 'link' });
  return { ok: true, cached: false, card };
}

async function runExplainSelection(tabId, { selectedText, eli5 = false, deep = false }) {
  const { page, nmem, settings } = await prepareEvidenceForTab(tabId, { forceRefresh: false });
  const state = getOrCreateTabState(tabId);
  const model = deep ? settings.deepExplainModel : settings.explainModel;
  const cacheKey = `sel:${hashText(selectedText)}:${page?.fingerprint || 'na'}:${eli5 ? 'eli5' : 'teach'}:${deep ? 'deep' : 'fast'}`;
  const cached = await cache.get(cacheKey, { kind: 'sel' });
  if (cached) {
    state.lastSelectionCard = cached;
    return { ok: true, cached: true, card: cached };
  }

  const messages = buildSelectionExplainMessages({
    selectedText,
    evidence: { page, memories: nmem.memories || [], threads: nmem.threads || [] },
    eli5,
    deep,
  });
  runtimeMetrics.magpieRequests += 1;
  const res = await callMagpieChat({
    baseUrl: settings.magpieBaseUrl,
    model,
    messages,
    temperature: 0.2,
    maxTokens: deep ? 3000 : 1800,
    timeoutMs: deep ? 60000 : 35000,
    jsonMode: true,
    reasoningEffort: deep ? 'medium' : 'none',
  });
  recordUsage(res.usage);
  const parsed = parseModelJson(res.content);
  const card = {
    selectedText,
    translation: String(parsed?.translation || ''),
    explanation: String(parsed?.explanation || ''),
    personalConnection: String(parsed?.personalConnection || ''),
    source: String(parsed?.source || '当前页面'),
    eli5: Boolean(eli5),
    deep: Boolean(deep),
    model: res.model,
    elapsedMs: res.elapsedMs,
  };
  state.lastSelectionCard = card;
  await cache.set(cacheKey, card, { kind: 'sel' });
  return { ok: true, cached: false, card };
}

// --- Skill dispatch (built-in presets + custom/adhoc) & Ducter partner bridge ---

const BUILTIN_SKILL_RUN = Object.freeze({
  guide: { run: 'guide', tab: 'guide' },
  concepts: { run: 'guide', tab: 'concepts' },
  bro: { run: 'guide', tab: 'guide' },
  translate: { run: 'translate', tab: 'translate' },
  'explain-link': { run: 'link', tab: 'guide' },
  'explain-selection': { run: 'selection', tab: 'guide' },
});

async function runBuiltinSkill(tabId, msg) {
  const spec = BUILTIN_SKILL_RUN[msg.skillId];
  if (!spec) return null;
  try {
    let res;
    if (spec.run === 'guide') {
      res = await runGuideAndConcepts(tabId, {
        eli5: Boolean(msg.eli5),
        useDeepModel: false,
        streamSeq: Number(msg.streamSeq || 0),
      });
    } else if (spec.run === 'translate') {
      res = await runTranslateViewportFirst(tabId, { forceRefresh: Boolean(msg.forceRefresh) });
    } else if (spec.run === 'link') {
      getOrCreateTabState(tabId).pendingAction = null;
      res = await runExplainLink(tabId, {
        linkUrl: msg.linkUrl,
        linkText: msg.linkText,
        eli5: Boolean(msg.eli5),
      });
    } else {
      getOrCreateTabState(tabId).pendingAction = null;
      res = await runExplainSelection(tabId, {
        selectedText: msg.selectedText,
        eli5: Boolean(msg.eli5),
      });
    }
    return { ...res, tab: spec.tab };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), tab: spec.tab };
  }
}

async function runCustomSkill(tabId, { skillId, skill, question = '', selectedText = '', eli5 = false, forceRefresh = false, streamSeq = 0 } = {}) {
  const { page, nmem, settings } = await prepareEvidenceForTab(tabId, { forceRefresh });
  const model = skill?.model === 'deep' ? settings.deepExplainModel : settings.explainModel;
  const memories = Array.isArray(nmem?.memories) ? nmem.memories : [];
  const cacheKey = `skill:${skillId || 'adhoc'}:${page.fingerprint}:${hashText(`${question}|${selectedText}`)}`;

  if (!forceRefresh) {
    const cached = await cache.get(cacheKey, { kind: 'skill' });
    if (cached) {
      return {
        ok: true,
        cached: true,
        text: String(cached.text || ''),
        memories: Array.isArray(cached.memories) ? cached.memories : memories,
        model: cached.model || model,
        elapsedMs: cached.elapsedMs || 0,
        nmem,
        page,
      };
    }
  }

  const activeSkill = skill && skill.prompt
    ? skill
    : { name: skill?.name || '临时提问', prompt: '直接回答用户的问题。' };
  const messages = buildCustomSkillMessages(activeSkill, {
    evidence: { page, memories, threads: nmem?.threads || [] },
    selectedText,
    question,
  });

  let lastEmitAt = 0;
  const onDelta = (text, timing) => {
    const now = Date.now();
    if (now - lastEmitAt < 140) return;
    lastEmitAt = now;
    broadcastSidepanelEvent(tabId, 'SKILL_STREAM_PARTIAL', {
      streamSeq,
      skillId,
      text,
      elapsedMs: timing?.elapsedMs || 0,
    });
  };

  let res;
  try {
    runtimeMetrics.magpieRequests += 1;
    res = await callMagpieChatStream({
      baseUrl: settings.magpieBaseUrl,
      model,
      messages,
      temperature: 0.3,
      maxTokens: 1800,
      timeoutMs: 45000,
      reasoningEffort: 'none',
      onDelta,
    });
  } catch (streamErr) {
    try {
      runtimeMetrics.magpieRequests += 1;
      res = await callMagpieChat({
        baseUrl: settings.magpieBaseUrl,
        model,
        messages,
        temperature: 0.2,
        maxTokens: 1800,
        timeoutMs: 45000,
        reasoningEffort: 'none',
      });
    } catch (err2) {
      return {
        ok: false,
        error: err2?.message || streamErr?.message || '技能运行失败',
        nmem,
        page,
      };
    }
  }

  recordUsage(res.usage);
  const text = String(res.content || '').trim();
  const payload = { text, memories, model: res.model || model, elapsedMs: res.elapsedMs || 0 };
  await cache.set(cacheKey, payload, { kind: 'skill' });
  broadcastSidepanelEvent(tabId, 'SKILL_RESULT', {
    streamSeq,
    skillId,
    text,
    model: payload.model,
    elapsedMs: payload.elapsedMs,
    cached: false,
  });
  return { ok: true, cached: false, ...payload, nmem, page };
}

const DUCTER_STATUS_TTL_MS = 15000;
let ducterStatusCache = { at: 0, value: null };

async function getDucterStatus({ force = false } = {}) {
  if (!force && ducterStatusCache.value && Date.now() - ducterStatusCache.at < DUCTER_STATUS_TTL_MS) {
    return ducterStatusCache.value;
  }
  const settings = await getSettings();
  const st = await fetchDucterStatus(settings);
  const value = {
    ok: Boolean(st.online),
    online: Boolean(st.online),
    partners: Array.isArray(st.partners) ? st.partners : [],
    version: st.version || '',
    reason: st.reason || '',
  };
  ducterStatusCache = { at: Date.now(), value };
  return value;
}

// --- Lifecycle & Chrome UI integration ---

let uiSetupPromise = null;
function ensureChromeUiSetup() {
  if (uiSetupPromise) return uiSetupPromise;
  uiSetupPromise = (async () => {
    if (chrome.sidePanel?.setPanelBehavior) {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
    }
    if (chrome.contextMenus) {
      await new Promise((resolve) => {
        chrome.contextMenus.removeAll(() => {
          chrome.contextMenus.create(
            {
              id: 'ducter-explain-link',
              title: 'Ducter：先解释这个链接',
              contexts: ['link'],
            },
            () => void chrome.runtime.lastError
          );
          chrome.contextMenus.create(
            {
              id: 'ducter-explain-selection',
              title: 'Ducter：翻译讲解选中内容',
              contexts: ['selection'],
            },
            () => {
              void chrome.runtime.lastError;
              resolve();
            }
          );
        });
      });
    }
  })().catch(() => {});
  return uiSetupPromise;
}

chrome.runtime.onInstalled.addListener(() => {
  uiSetupPromise = null;
  ensureChromeUiSetup();
});

chrome.runtime.onStartup.addListener(() => {
  uiSetupPromise = null;
  ensureChromeUiSetup();
});

ensureChromeUiSetup();

chrome.action.onClicked.addListener(async (tab) => {
  if (tab?.id && chrome.sidePanel?.open) {
    await chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;
  const state = getOrCreateTabState(tab.id);
  if (info.menuItemId === 'ducter-explain-link' && info.linkUrl) {
    state.pendingAction = {
      kind: 'link',
      linkUrl: info.linkUrl,
      linkText: info.selectionText || info.linkUrl,
    };
    if (chrome.sidePanel?.open) {
      await chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
    }
    broadcastSidepanelEvent(tab.id, 'TRIGGER_LINK_EXPLAIN', state.pendingAction);
  } else if (info.menuItemId === 'ducter-explain-selection' && info.selectionText) {
    state.pendingAction = {
      kind: 'selection',
      selectedText: info.selectionText,
      eli5: false,
    };
    if (chrome.sidePanel?.open) {
      await chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
    }
    broadcastSidepanelEvent(tab.id, 'TRIGGER_SELECTION_EXPLAIN', state.pendingAction);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabStates.delete(tabId);
  inFlightParagraphsByTab.delete(tabId);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  const handle = async () => {
    const tabId = msg.tabId ?? sender?.tab?.id;

    switch (msg.type) {
      case MSG.GET_SETTINGS:
        return { ok: true, settings: await getSettings() };

      case MSG.SAVE_SETTINGS:
        return { ok: true, settings: await saveSettings(msg.settings) };

      case MSG.CLEAR_CACHE: {
        const cleared = await cache.clear();
        tabStates.clear();
        return { ok: true, cleared };
      }

      case MSG.GET_CACHE_STATS: {
        const stats = await cache.getStats();
        return { ok: true, stats, metrics: { ...runtimeMetrics } };
      }

      case MSG.GET_SKILLS_FOR_SITE: {
        const settings = await getSettings();
        const rawPage = msg.page || {};
        const detected = rawPage.siteType && rawPage.siteType !== 'generic'
          ? { siteType: rawPage.siteType }
          : detectSite(rawPage.url, rawPage.title);
        const siteType = detected.siteType || 'generic';
        const skills = resolveSkillsForSite({ ...rawPage, siteType }, settings.customSkills);
        return { ok: true, skills, siteLabel: SITE_LABELS[siteType] || SITE_LABELS.generic };
      }

      case MSG.RUN_SKILL: {
        if (!tabId) return { ok: false, error: '缺少 tabId' };
        const builtin = await runBuiltinSkill(tabId, msg);
        if (builtin) return builtin;
        return await runCustomSkill(tabId, {
          skillId: msg.skillId || 'adhoc',
          skill: msg.skill || null,
          question: msg.question || '',
          selectedText: msg.selectedText || '',
          eli5: Boolean(msg.eli5),
          forceRefresh: Boolean(msg.forceRefresh),
          streamSeq: Number(msg.streamSeq || 0),
        });
      }

      case MSG.SAVE_SKILLS: {
        const partial = { customSkills: normalizeCustomSkills(msg.customSkills) };
        if (msg.siteSkillDefaults && typeof msg.siteSkillDefaults === 'object') {
          partial.siteSkillDefaults = msg.siteSkillDefaults;
        }
        return { ok: true, settings: await saveSettings(partial) };
      }

      case MSG.DUCTER_STATUS:
        return await getDucterStatus({ force: Boolean(msg.force) });

      case MSG.DUCTER_SHARE: {
        const settings = await getSettings();
        const resp = await shareToDucter(settings, {
          text: String(msg.text || ''),
          note: msg.note || '',
          url: msg.url || '',
          title: msg.title || '',
          partner: msg.partner || settings.ducterPartner,
          clientId: makeShareClientId(),
        });
        return { ok: true, seq: resp.seq, partner: resp.partner };
      }

      case MSG.LIST_LOCAL_SKILLS:
        return await listLocalSkills();

      case MSG.OPEN_SIDEPANEL: {
        if (!tabId || !chrome.sidePanel?.open) {
          return { ok: false, error: '当前浏览器不支持侧边栏或缺少 tabId' };
        }
        try {
          await chrome.sidePanel.open({ tabId });
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err?.message || String(err) };
        }
      }

      case MSG.TEST_CONNECTIONS: {
        const settings = msg.settings ? normalizeSettings(msg.settings) : await getSettings();
        const [magpie, nmem] = await Promise.all([
          testMagpieConnection(settings.magpieBaseUrl),
          testNmemConnection(settings),
        ]);
        return { ok: true, magpie, nmem };
      }

      case MSG.GET_CACHED_SNAPSHOT:
        if (!tabId) return { ok: false, error: '缺少 tabId' };
        return await getCachedSnapshot(tabId, {
          eli5: Boolean(msg.eli5),
          useDeepModel: Boolean(msg.useDeepModel),
          anchor: msg.anchor !== undefined ? msg.anchor : null,
          sectionId: msg.sectionId || '',
        });

      case MSG.GET_TAB_STATE: {
        if (!tabId) return { ok: false, error: '缺少 tabId' };
        const st = getOrCreateTabState(tabId);
        const pending = st.pendingAction;
        st.pendingAction = null;
        let domBilingualCount = 0;
        try {
          const pageSt = await chrome.tabs.sendMessage(tabId, { type: MSG.GET_PAGE_STATUS });
          domBilingualCount = pageSt?.bilingualCount || 0;
        } catch {
          // ignore
        }
        return { ok: true, state: { ...st, pendingAction: pending, domBilingualCount } };
      }

      case MSG.PREPARE_EVIDENCE: {
        if (!tabId) return { ok: false, error: '缺少 tabId' };
        const res = await prepareEvidenceForTab(tabId, { forceRefresh: Boolean(msg.forceRefresh) });
        return { ok: true, page: res.page, nmem: res.nmem, nmemCached: res.nmemCached };
      }

      case MSG.RUN_GUIDE_AND_CONCEPTS:
        if (!tabId) return { ok: false, error: '缺少 tabId' };
        return await runGuideAndConcepts(tabId, {
          eli5: Boolean(msg.eli5),
          forceRefresh: Boolean(msg.forceRefresh),
          useDeepModel: Boolean(msg.useDeepModel),
          streamSeq: Number(msg.streamSeq || 0),
        });

      case MSG.RUN_COMMENT_EXPLAIN:
        if (!tabId) return { ok: false, error: '缺少 tabId' };
        return await runCommentExplain(tabId, {
          sectionId: msg.sectionId || '',
          anchor: msg.anchor || '',
          eli5: Boolean(msg.eli5),
          forceRefresh: Boolean(msg.forceRefresh),
          useDeepModel: Boolean(msg.useDeepModel),
          streamSeq: Number(msg.streamSeq || 0),
        });

      case MSG.RUN_TRANSLATE_PAGE:
        if (!tabId) return { ok: false, error: '缺少 tabId' };
        return await runTranslateViewportFirst(tabId, { forceRefresh: Boolean(msg.forceRefresh) });

      case MSG.RUN_TRANSLATE_ALL:
        if (!tabId) return { ok: false, error: '缺少 tabId' };
        return await runTranslateAllRemaining(tabId);

      case MSG.REQUEST_BATCH_TRANSLATE:
        if (!tabId) return { ok: false, error: '缺少 tabId' };
        return await translateParagraphSubset(tabId, msg.paragraphIds || [], { forceRefresh: false });

      case MSG.TOGGLE_BILINGUAL_ALL: {
        if (!tabId) return { ok: false, error: '缺少 tabId' };
        const st = getOrCreateTabState(tabId);
        st.bilingualVisible = Boolean(msg.visible);
        await chrome.tabs.sendMessage(tabId, {
          type: MSG.TOGGLE_BILINGUAL_ALL,
          visible: st.bilingualVisible,
        });
        return { ok: true, visible: st.bilingualVisible };
      }

      case MSG.HIGHLIGHT_ANCHOR:
        if (!tabId) return { ok: false, error: '缺少 tabId' };
        return await chrome.tabs.sendMessage(tabId, {
          type: MSG.HIGHLIGHT_ANCHOR,
          anchorId: msg.anchorId,
        });

      case MSG.RUN_BRO_REWRITE:
        return await runBroRewrite({
          title: msg.title,
          content: msg.content,
          source: msg.source,
        });

      case MSG.RUN_EXPLAIN_LINK:
        if (!tabId) return { ok: false, error: '缺少 tabId' };
        getOrCreateTabState(tabId).pendingAction = null;
        return await runExplainLink(tabId, {
          linkUrl: msg.linkUrl,
          linkText: msg.linkText,
          eli5: Boolean(msg.eli5),
        });

      case MSG.RUN_EXPLAIN_SELECTION:
        if (!tabId) return { ok: false, error: '缺少 tabId' };
        getOrCreateTabState(tabId).pendingAction = null;
        return await runExplainSelection(tabId, {
          selectedText: msg.selectedText,
          eli5: Boolean(msg.eli5),
          deep: Boolean(msg.deep),
        });

      case MSG.LINK_EXPLAIN_REQUEST: {
        if (!sender?.tab?.id) return { ok: false };
        const st = getOrCreateTabState(sender.tab.id);
        st.pendingAction = {
          kind: 'link',
          linkUrl: msg.linkUrl,
          linkText: msg.linkText,
        };
        if (chrome.sidePanel?.open) {
          await chrome.sidePanel.open({ tabId: sender.tab.id }).catch(() => {});
        }
        broadcastSidepanelEvent(sender.tab.id, 'TRIGGER_LINK_EXPLAIN', st.pendingAction);
        return { ok: true };
      }

      case MSG.SELECTION_EXPLAIN_REQUEST: {
        if (!sender?.tab?.id) return { ok: false };
        const st = getOrCreateTabState(sender.tab.id);
        st.pendingAction = {
          kind: 'selection',
          selectedText: msg.selectedText,
          eli5: Boolean(msg.eli5),
        };
        if (chrome.sidePanel?.open) {
          await chrome.sidePanel.open({ tabId: sender.tab.id }).catch(() => {});
        }
        broadcastSidepanelEvent(sender.tab.id, 'TRIGGER_SELECTION_EXPLAIN', st.pendingAction);
        return { ok: true };
      }

      case MSG.COMMENT_EXPLAIN_REQUEST: {
        if (!sender?.tab?.id) return { ok: false };
        const st = getOrCreateTabState(sender.tab.id);
        st.pendingAction = {
          kind: 'comment',
          sectionId: msg.sectionId || '',
          domId: msg.domId || '',
          author: msg.author || '',
        };
        if (chrome.sidePanel?.open) {
          await chrome.sidePanel.open({ tabId: sender.tab.id }).catch(() => {});
        }
        broadcastSidepanelEvent(sender.tab.id, 'TRIGGER_COMMENT_EXPLAIN', st.pendingAction);
        return { ok: true };
      }

      case MSG.ANCHOR_CHANGED: {
        if (!sender?.tab?.id) return { ok: false };
        broadcastSidepanelEvent(sender.tab.id, 'ANCHOR_CHANGED', {
          url: msg.url,
          normalizedUrl: msg.normalizedUrl,
          anchor: msg.anchor || '',
        });
        return { ok: true };
      }

      case MSG.PAGE_NAVIGATED: {
        if (!sender?.tab?.id) return { ok: false };
        tabStates.delete(sender.tab.id);
        inFlightParagraphsByTab.delete(sender.tab.id);
        broadcastSidepanelEvent(sender.tab.id, 'PAGE_NAVIGATED', { url: msg.url, normalizedUrl: msg.normalizedUrl, anchor: msg.anchor || '' });
        return { ok: true };
      }

      default:
        return { ok: false, error: `未知消息类型: ${msg.type}` };
    }
  };

  handle()
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
  return true;
});
