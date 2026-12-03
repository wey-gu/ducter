/**
 * Site adapters + declarative skill presets.
 * Built-in skills map to existing run* paths in background.js; custom skills
 * carry a user prompt and run through the same Magpie + nMem evidence lane.
 */
import { normalizeCustomSkills } from './types.js';

export const SITE = Object.freeze({
  GITHUB_ISSUE: 'github-issue',
  GITHUB_PR: 'github-pr',
  GITHUB_RELEASE: 'github-release',
  GITHUB_OTHER: 'github-other',
  X_STATUS: 'x-status',
  X_OTHER: 'x-other',
  GENERIC: 'generic',
});

export const SITE_LABELS = Object.freeze({
  [SITE.GITHUB_ISSUE]: 'GitHub Issue',
  [SITE.GITHUB_PR]: 'GitHub PR',
  [SITE.GITHUB_RELEASE]: 'GitHub Release',
  [SITE.GITHUB_OTHER]: 'GitHub',
  [SITE.X_STATUS]: 'X 帖子',
  [SITE.X_OTHER]: 'X',
  [SITE.GENERIC]: '网页',
});

/**
 * @param {string} rawUrl
 * @param {string} [title]
 */
export function detectSite(rawUrl, title = '') {
  let u;
  try {
    u = new URL(String(rawUrl || ''));
  } catch {
    return { siteType: SITE.GENERIC, repo: '', isPrivateRepo: false };
  }
  const host = u.hostname.toLowerCase();
  const path = u.pathname;
  if (host === 'github.com' || host.endsWith('.github.com')) {
    const m = path.match(/^\/([^/]+)\/([^/]+)\/(issues|pull)\/(\d+)/);
    if (m) {
      return {
        siteType: m[3] === 'pull' ? SITE.GITHUB_PR : SITE.GITHUB_ISSUE,
        repo: `${m[1]}/${m[2]}`,
        issueNumber: m[4],
        isPrivateRepo: false,
      };
    }
    if (/\/releases\/tag\//.test(path)) return { siteType: SITE.GITHUB_RELEASE, repo: path.split('/').slice(1, 3).join('/'), isPrivateRepo: false };
    return { siteType: SITE.GITHUB_OTHER, repo: path.split('/').slice(1, 3).join('/'), isPrivateRepo: false };
  }
  if (host === 'x.com' || host === 'twitter.com') {
    const t = path.match(/^\/([^/]+)\/status\/(\d+)/);
    if (t) return { siteType: SITE.X_STATUS, repo: '', author: t[1], tweetId: t[2], isPrivateRepo: false };
    return { siteType: SITE.X_OTHER, repo: '', isPrivateRepo: false };
  }
  return { siteType: SITE.GENERIC, repo: '', isPrivateRepo: false };
}

/**
 * Built-in skills. `run` names the background path; `tab` is where results land.
 */
export const BUILTIN_SKILLS = Object.freeze([
  { id: 'guide', name: '导读', desc: '这页在讲什么，结合你的记忆', run: 'guide', tab: 'guide', trigger: 'menu', sites: '*' },
  { id: 'translate', name: '翻译', desc: '逐段中文，术语保留英文', run: 'translate', tab: 'translate', trigger: 'menu', sites: '*' },
  { id: 'concepts', name: '概念串讲', desc: '把术语串成一串讲义', run: 'guide', tab: 'concepts', trigger: 'menu', sites: '*' },
  { id: 'bro', name: '/bro 换个说法', desc: '更口语、更直接', run: 'guide', tab: 'guide', trigger: 'menu', sites: '*', variant: 'bro' },
  { id: 'explain-link', name: '先解释这个链接', desc: '去哪儿、跟本页什么关系', run: 'link', tab: 'guide', trigger: 'link', sites: '*' },
  { id: 'explain-selection', name: '讲讲选中的内容', desc: '翻译加讲解', run: 'selection', tab: 'guide', trigger: 'selection', sites: '*' },
]);

export const SITE_PRESETS = Object.freeze({
  '*': ['guide', 'translate', 'concepts', 'bro'],
  [SITE.GITHUB_ISSUE]: ['guide', 'concepts', 'translate', 'bro'],
  [SITE.GITHUB_PR]: ['guide', 'concepts', 'translate', 'bro'],
  [SITE.GITHUB_RELEASE]: ['guide', 'translate', 'concepts'],
  [SITE.GITHUB_OTHER]: ['guide', 'translate'],
  [SITE.X_STATUS]: ['guide', 'bro', 'translate'],
  [SITE.X_OTHER]: ['guide', 'translate'],
  [SITE.GENERIC]: ['guide', 'translate', 'concepts'],
});

/**
 * Resolve the ordered skill list for a page: site preset + custom skills that match.
 * @param {{ siteType: string, url?: string }} page
 * @param {object[]} customSkills
 */
export function resolveSkillsForSite(page, customSkills = []) {
  const siteType = page?.siteType || SITE.GENERIC;
  const order = SITE_PRESETS[siteType] || SITE_PRESETS['*'];
  const builtins = order.map((id) => BUILTIN_SKILLS.find((s) => s.id === id)).filter(Boolean);
  const customs = normalizeCustomSkills(customSkills).map((s) => ({ ...s, builtin: false, run: 'custom', tab: 'ask', trigger: s.inputs.selection ? 'selection-or-menu' : 'menu' }));
  return [...builtins.map((s) => ({ ...s, builtin: true })), ...customs];
}

/**
 * @param {string} rawUrl
 */
export function hostOf(rawUrl) {
  try {
    return new URL(String(rawUrl || '')).hostname.toLowerCase();
  } catch {
    return '';
  }
}
