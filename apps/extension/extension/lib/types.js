/**
 * Core domain data shapes and constants shared across content script,
 * service worker, side panel, and options page.
 */

export const NATIVE_HOST_NAME = 'com.nmem.page_tutor_bridge';

export const DEFAULT_SETTINGS = Object.freeze({
  magpieBaseUrl: 'http://127.0.0.1:3425/v1',
  translateModel: 'group/klsz-deepseek-flash',
  explainModel: 'group/klsz-deepseek-flash',
  deepExplainModel: 'group/klsz-kimi-k3-1-pro',
  backupExplainModel: 'group/gap-neon',
  nmemMode: 'bridge', // 'bridge' | 'http' | 'off'
  nmemApiUrl: 'http://127.0.0.1:14242',
  nmemApiKey: '',
  nmemTimeoutMs: 5000,
  maxMemories: 3,
  allowPrivateRepoMemory: false,
  privacyConsentConfirmed: false,
  bilingualDefaultOn: true,
  ducterBaseUrl: 'http://127.0.0.1:7777',
  ducterPartner: '',
  siteSkillDefaults: {}, // host -> skillId
  customSkills: [], // { id, name, site: '*'|siteType, prompt, model: 'explain'|'deep', inputs: {page,selection,nmem} }
  eli5Default: false,
});

export const STORAGE_KEYS = Object.freeze({
  SETTINGS: 'nmem_tutor_settings_v1',
  CACHE_PREFIX: 'nmem_tutor_cache_v1:',
  FEEDBACK_PREFIX: 'nmem_tutor_feedback_v1:',
});

/**
 * Message types exchanged via chrome.runtime.sendMessage / chrome.tabs.sendMessage
 */
export const MSG = Object.freeze({
  // Content <-> Background
  EXTRACT_PAGE: 'EXTRACT_PAGE',
  APPLY_BILINGUAL: 'APPLY_BILINGUAL',
  TOGGLE_BILINGUAL_ALL: 'TOGGLE_BILINGUAL_ALL',
  HIGHLIGHT_ANCHOR: 'HIGHLIGHT_ANCHOR',
  LINK_EXPLAIN_REQUEST: 'LINK_EXPLAIN_REQUEST',
  SELECTION_EXPLAIN_REQUEST: 'SELECTION_EXPLAIN_REQUEST',
  COMMENT_EXPLAIN_REQUEST: 'COMMENT_EXPLAIN_REQUEST',
  PAGE_NAVIGATED: 'PAGE_NAVIGATED',
  ANCHOR_CHANGED: 'ANCHOR_CHANGED',
  GET_PAGE_STATUS: 'GET_PAGE_STATUS',
  GET_VIEWPORT_PARAGRAPHS: 'GET_VIEWPORT_PARAGRAPHS',
  SET_LAZY_TRANSLATE: 'SET_LAZY_TRANSLATE',
  REQUEST_BATCH_TRANSLATE: 'REQUEST_BATCH_TRANSLATE',
  GET_SKILLS_FOR_SITE: 'GET_SKILLS_FOR_SITE',
  OPEN_SIDEPANEL: 'OPEN_SIDEPANEL',

  // SidePanel <-> Background
  RUN_SKILL: 'RUN_SKILL',
  SAVE_SKILLS: 'SAVE_SKILLS',
  DUCTER_STATUS: 'DUCTER_STATUS',
  DUCTER_SHARE: 'DUCTER_SHARE',
  LIST_LOCAL_SKILLS: 'LIST_LOCAL_SKILLS',
  GET_CACHED_SNAPSHOT: 'GET_CACHED_SNAPSHOT',
  PREPARE_EVIDENCE: 'PREPARE_EVIDENCE',
  RUN_GUIDE_AND_CONCEPTS: 'RUN_GUIDE_AND_CONCEPTS',
  RUN_COMMENT_EXPLAIN: 'RUN_COMMENT_EXPLAIN',
  RUN_TRANSLATE_PAGE: 'RUN_TRANSLATE_PAGE',
  RUN_TRANSLATE_ALL: 'RUN_TRANSLATE_ALL',
  RUN_BRO_REWRITE: 'RUN_BRO_REWRITE',
  RUN_EXPLAIN_LINK: 'RUN_EXPLAIN_LINK',
  RUN_EXPLAIN_SELECTION: 'RUN_EXPLAIN_SELECTION',
  TEST_CONNECTIONS: 'TEST_CONNECTIONS',
  GET_SETTINGS: 'GET_SETTINGS',
  SAVE_SETTINGS: 'SAVE_SETTINGS',
  CLEAR_CACHE: 'CLEAR_CACHE',
  GET_CACHE_STATS: 'GET_CACHE_STATS',
  GET_TAB_STATE: 'GET_TAB_STATE',
  SIDEPANEL_EVENT: 'SIDEPANEL_EVENT',
});

const TRACKING_PARAMS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'fbclid', 'gclid', 'mc_cid', 'mc_eid', 'ref', 'ref_src', 'ref_url',
  'notification_referrer_id', 'from', 'spm', '_hsenc', '_hsmi', 's',
]);

const COMMENT_ANCHOR_RE = /^(issuecomment-\d+|discussion_r\d+|pullrequestreview-\d+|commitcomment-\d+|r\d+)$/i;

/**
 * Extract a meaningful GitHub comment/review anchor from a URL hash.
 * Returns '' when the URL has no comment anchor (or has a non-comment anchor).
 * @param {string} rawUrl
 */
export function extractCommentAnchor(rawUrl) {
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

/**
 * Normalize a page URL into a stable base-page cache key (shared across anchors for nMem & translations):
 * - removes #hash fragments
 * - strips tracking & notification query params
 * - normalizes GitHub issue/PR/release paths cleanly
 * @param {string} rawUrl
 */
export function normalizePageUrl(rawUrl) {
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

/**
 * Sanitize and merge user settings with defaults.
 * @param {Partial<typeof DEFAULT_SETTINGS> | undefined} raw
 */
export function normalizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS, ...(raw || {}) };
  s.magpieBaseUrl = String(s.magpieBaseUrl || DEFAULT_SETTINGS.magpieBaseUrl).replace(/\/+$/, '');
  s.nmemApiUrl = String(s.nmemApiUrl || DEFAULT_SETTINGS.nmemApiUrl).replace(/\/+$/, '');
  if (!['bridge', 'http', 'off'].includes(s.nmemMode)) {
    s.nmemMode = 'bridge';
  }
  s.nmemTimeoutMs = Math.max(1500, Math.min(15000, Number(s.nmemTimeoutMs) || 5000));
  s.maxMemories = Math.max(1, Math.min(5, Number(s.maxMemories) || 3));
  s.ducterBaseUrl = String(s.ducterBaseUrl || DEFAULT_SETTINGS.ducterBaseUrl).replace(/\/+$/, '');
  s.siteSkillDefaults = s.siteSkillDefaults && typeof s.siteSkillDefaults === 'object' ? s.siteSkillDefaults : {};
  s.customSkills = normalizeCustomSkills(s.customSkills);
  return s;
}

export function normalizeCustomSkills(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s) => s && typeof s.prompt === 'string' && s.prompt.trim())
    .slice(0, 20)
    .map((s, i) => ({
      id: String(s.id || `custom-${i + 1}`).slice(0, 40),
      name: String(s.name || `自定义 ${i + 1}`).slice(0, 24),
      site: typeof s.site === 'string' ? s.site : '*',
      prompt: String(s.prompt).slice(0, 2000),
      model: s.model === 'deep' ? 'deep' : 'explain',
      inputs: {
        page: s.inputs?.page !== false,
        selection: Boolean(s.inputs?.selection),
        nmem: s.inputs?.nmem !== false,
      },
    }));
}

/**
 * Simple fast non-cryptographic hash for content/cache keys.
 * @param {string} input
 */
export function hashText(input) {
  let h = 2166136261;
  const str = String(input || '');
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Check if a GitHub page is likely a private repo from extracted metadata.
 * @param {{ isPrivateRepo?: boolean }} page
 */
export function isPrivateRepoPage(page) {
  return Boolean(page && page.isPrivateRepo);
}

/**
 * Build deterministic nMem search queries from extracted page metadata.
 * @param {object} page
 * @returns {string[]}
 */
export function buildNmemQueries(page) {
  const queries = [];
  if (page?.siteType === 'github-issue' || page?.siteType === 'github-pr') {
    if (page.repo && page.issueNumber) {
      queries.push(`${page.repo} #${page.issueNumber}`);
      const repoShort = page.repo.split('/').pop();
      if (repoShort) queries.push(`${repoShort} ${page.issueNumber}`);
    }
    if (page.repo) queries.push(page.repo);
  }
  if (page?.title) {
    const cleanedTitle = page.title
      .replace(/^\[[^\]]+\]\s*/g, '')
      .replace(/\s*[·|—-]\s*GitHub.*$/i, '')
      .trim()
      .slice(0, 80);
    if (cleanedTitle) queries.push(cleanedTitle);
  }
  return [...new Set(queries.filter(Boolean))].slice(0, 2);
}
