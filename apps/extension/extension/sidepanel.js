import { MSG, extractCommentAnchor, normalizePageUrl } from './lib/types.js';
import { SITE_LABELS, detectSite, hostOf, resolveSkillsForSite } from './lib/skills.js';

const $ = (id) => document.getElementById(id);

const ui = {
  nmemStatus: $('pill-nmem'),
  dotNmem: $('dot-nmem'),
  dotModel: $('dot-model'),
  dotDucter: $('dot-ducter'),
  btnOptions: $('btn-options'),
  presetSelect: $('preset-select'),
  rememberSite: $('remember-site'),
  btnBilingual: $('btn-bilingual'),
  btnEli5: $('btn-eli5'),
  btnEli5Off: $('btn-eli5-off'),
  btnRefresh: $('btn-refresh'),
  sharePartner: $('share-partner'),
  shareNote: $('share-note'),
  btnShare: $('btn-share'),
  shareStatus: $('share-status'),
  ducterStatusText: $('ducter-status'),
  askAnswer: $('ask-answer'),
  askNmem: $('ask-nmem'),
  badgeLinks: $('badge-links'),
  privacyBanner: $('privacy-banner'),
  btnDismissPrivacy: $('btn-dismiss-privacy'),
  siteBadge: $('site-badge'),
  modelBadge: $('model-badge'),
  pageTitle: $('page-title'),
  translateBar: $('translate-bar'),
  errorBanner: $('error-banner'),
  cardDiscussion: $('card-discussion'),
  discussionCount: $('discussion-count'),
  discussionChips: $('discussion-chips'),
  discussionMore: $('discussion-more'),
  discussionMoreSummary: $('discussion-more-summary'),
  discussionMoreList: $('discussion-more-list'),
  guideLoading: $('guide-loading'),
  guideLoadingTitle: $('guide-loading-title'),
  guideLoadingSub: $('guide-loading-sub'),
  cardCommentFocus: $('card-comment-focus'),
  commentFocusHeading: $('comment-focus-heading'),
  commentFocusMeta: $('comment-focus-meta'),
  commentWhatSaid: $('comment-what-said'),
  commentBackground: $('comment-background'),
  commentProblemsWrap: $('comment-problems-wrap'),
  commentProblems: $('comment-problems'),
  commentBroBox: $('comment-bro-box'),
  commentFollowupsWrap: $('comment-followups-wrap'),
  commentFollowups: $('comment-followups'),
  btnCommentLocate: $('btn-comment-locate'),
  btnCommentBro: $('btn-comment-bro'),
  btnCommentDeep: $('btn-comment-deep'),
  cardGuide: $('card-guide'),
  guideProblem: $('guide-problem'),
  guideBridge: $('guide-bridge'),
  guideBroBox: $('guide-bro-box'),
  guideFollowupsWrap: $('guide-followups-wrap'),
  guideFollowups: $('guide-followups'),
  btnGuideBro: $('btn-guide-bro'),
  btnGuideDeep: $('btn-guide-deep'),
  cardDelta: $('card-delta'),
  deltaProvenance: $('delta-provenance'),
  nmemDegradeNote: $('nmem-degrade-note'),
  deltaSummary: $('delta-summary'),
  deltaItems: $('delta-items'),
  nmemEvidenceDetails: $('nmem-evidence-details'),
  nmemEvidenceList: $('nmem-evidence-list'),
  cardConcepts: $('card-concepts'),
  conceptsHeading: $('concepts-heading'),
  conceptCount: $('concept-count'),
  conceptsList: $('concepts-list'),
  linkResultCard: $('link-result-card'),
  linkFetchBadge: $('link-fetch-badge'),
  linkResultTitle: $('link-result-title'),
  linkResultUrl: $('link-result-url'),
  linkLoading: $('link-loading'),
  linkResultBody: $('link-result-body'),
  linkSummary: $('link-summary'),
  linkRelation: $('link-relation'),
  linkTermsWrap: $('link-terms-wrap'),
  linkTerms: $('link-terms'),
  linkWorth: $('link-worth'),
  linkBroBox: $('link-bro-box'),
  btnLinkOpen: $('btn-link-open'),
  btnLinkBro: $('btn-link-bro'),
  pageLinksList: $('page-links-list'),
  askInput: $('ask-input'),
  btnAsk: $('btn-ask'),
  btnAskBro: $('btn-ask-bro'),
  btnAskDeep: $('btn-ask-deep'),
  selectionResultCard: $('selection-result-card'),
  selSourceBadge: $('sel-source-badge'),
  selQuote: $('sel-quote'),
  selLoading: $('sel-loading'),
  selBody: $('sel-body'),
  selTranslation: $('sel-translation'),
  selExplanation: $('sel-explanation'),
  selPersonalWrap: $('sel-personal-wrap'),
  selPersonal: $('sel-personal'),
  selBroBox: $('sel-bro-box'),
  btnSelRewriteBro: $('btn-sel-rewrite-bro'),
  btnSelRetryDeep: $('btn-sel-retry-deep'),
};

let activeTabId = null;
let currentPage = null;
let currentNmem = null;
let currentGuide = null;
let currentComment = null;
// Selected focus: null = auto (follow URL anchor if any), '' = force whole-page guide, 'sec-N' or 'issuecomment-...' = focus specific comment
let selectedFocus = null;
let currentLinkCard = null;
let currentSelectionCard = null;
let eli5Mode = false;
let bilingualApplied = false;
let bilingualVisible = false;
let isTranslating = false;
let isTranslatingAll = false;
let lazyTranslateActive = false;
let loadSeq = 0;
let lastLoadedKey = '';
let settings = null;
let skills = [];
let siteLabel = '';
let siteHost = '';
let activeTabUrl = '';
let activeTabTitle = '';
let skillsKey = '';
let autoRanKey = '';
let ducterStatus = null;
let askSeq = 0;
let askText = '';

function sendBg(payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(payload, (resp) => {
      const err = chrome.runtime.lastError;
      if (err) return reject(new Error(err.message));
      if (!resp) return reject(new Error('后台无响应'));
      if (resp.ok === false) return reject(new Error(resp.error || '操作失败'));
      resolve(resp);
    });
  });
}

function showError(msg) {
  if (!msg) {
    ui.errorBanner.classList.add('hidden');
    ui.errorBanner.textContent = '';
    return;
  }
  ui.errorBanner.textContent = msg;
  ui.errorBanner.classList.remove('hidden');
}

// Legacy view names still flow through render functions (links live in 导读, selection in 问).
const TAB_ALIAS = { links: 'guide', selection: 'ask' };
const TABS = ['guide', 'translate', 'concepts', 'ask'];

function switchTab(tabName) {
  const tab = TAB_ALIAS[tabName] || tabName;
  document.querySelectorAll('.tab').forEach((btn) => {
    const isActive = btn.dataset.tab === tab;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });
  TABS.forEach((name) => {
    const panel = $(`panel-${name}`);
    if (panel) panel.classList.toggle('hidden', name !== tab);
  });
}

function setDot(el, state) {
  if (!el) return;
  el.className = `dot${state ? ` dot-${state}` : ''}`;
}

function renderNmemPill(nmem) {
  if (!nmem) {
    setDot(ui.dotNmem, 'working');
    ui.nmemStatus.textContent = '记忆检索中';
    ui.nmemStatus.title = '';
    return;
  }
  if (nmem.status === 'connected') {
    const count = (nmem.memories?.length || 0) + (nmem.threads?.length || 0);
    setDot(ui.dotNmem, 'done');
    ui.nmemStatus.textContent = count > 0 ? `记忆 ${count} 条` : '记忆已连通';
    ui.nmemStatus.title = `通道：${nmem.via || 'bridge'}，查询词：${nmem.queryUsed || ''}`;
  } else if (nmem.status === 'disabled') {
    setDot(ui.dotNmem, '');
    ui.nmemStatus.textContent = '记忆已关闭';
    ui.nmemStatus.title = nmem.reason || '';
  } else {
    setDot(ui.dotNmem, 'needs');
    ui.nmemStatus.textContent = '记忆降级';
    ui.nmemStatus.title = nmem.reason || '已降级为仅页面模式';
  }
}

function formatSiteLabel(page) {
  if (!page) return '未读取';
  if (page.siteType === 'github-issue') return `GitHub Issue · ${page.repo}#${page.issueNumber}`;
  if (page.siteType === 'github-pr') return `GitHub PR · ${page.repo}#${page.issueNumber}`;
  if (page.siteType === 'github-release') return `GitHub Release · ${page.repo}`;
  if (page.siteType === 'github-generic') return `GitHub · ${page.repo || '页面'}`;
  try {
    return new URL(page.url).hostname;
  } catch {
    return '通用网页';
  }
}

function updateBilingualButton() {
  if (isTranslating) {
    ui.btnBilingual.disabled = true;
    ui.btnBilingual.textContent = '翻译首屏...';
    return;
  }
  ui.btnBilingual.disabled = false;
  if (!bilingualApplied) {
    ui.btnBilingual.textContent = '双语译文';
  } else {
    ui.btnBilingual.textContent = bilingualVisible ? '隐藏双语' : '显示双语';
  }
}

function renderTranslateBar({ text, showTranslateAll = false }) {
  ui.translateBar.textContent = '';
  if (!text) {
    ui.translateBar.classList.add('hidden');
    return;
  }
  const span = document.createElement('span');
  span.textContent = text;
  ui.translateBar.appendChild(span);
  if (showTranslateAll && !isTranslatingAll) {
    const btn = document.createElement('button');
    btn.className = 'mini-btn';
    btn.textContent = '译完全部';
    btn.title = '立即翻译页面剩余未滚动到的段落';
    btn.addEventListener('click', handleTranslateAllClick);
    ui.translateBar.appendChild(btn);
  }
  ui.translateBar.classList.remove('hidden');
}

function shortModelName(model) {
  return String(model || '')
    .replace(/^remote-magpie\//, '')
    .replace(/^magpie\//, '')
    .replace(/^group\//, '');
}

function getCommentSectionsChronological(page) {
  const list = (page?.sections || []).filter((s) => s && s.kind !== 'opening');
  if (list.length <= 1) return list;
  const allHaveTime = list.every((s) => Boolean(s.timestamp));
  if (!allHaveTime) return list;
  return [...list].sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
}

function formatShortDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts).slice(0, 10);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderDiscussionBar(page, activeSectionId = '') {
  const comments = getCommentSectionsChronological(page);
  const isGithubThread = page?.siteType === 'github-issue' || page?.siteType === 'github-pr';
  if (!isGithubThread || !comments.length) {
    ui.cardDiscussion.classList.add('hidden');
    return;
  }

  ui.cardDiscussion.classList.remove('hidden');
  ui.discussionCount.textContent = `共 ${comments.length} 条回复 · 点击聚焦`;
  ui.discussionChips.textContent = '';
  ui.discussionMoreList.textContent = '';

  // Chip 0: Whole-page guide
  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = `disc-chip${!activeSectionId ? ' active' : ''}`;
  allBtn.textContent = '整页导读';
  allBtn.title = '查看主楼与全部讨论的综合导读';
  allBtn.addEventListener('click', () => {
    selectedFocus = '';
    loadActiveTabAndGuide({ forceRefresh: false });
  });
  ui.discussionChips.appendChild(allBtn);

  // Decide which comments go in the visible chip row (up to 4, always including the active one)
  const MAX_VISIBLE = 4;
  let visibleComments = comments.slice(0, MAX_VISIBLE);
  if (activeSectionId && !visibleComments.some((c) => c.id === activeSectionId)) {
    const activeObj = comments.find((c) => c.id === activeSectionId);
    if (activeObj) {
      visibleComments = [...comments.slice(0, MAX_VISIBLE - 1), activeObj];
    }
  }
  const visibleIds = new Set(visibleComments.map((c) => c.id));
  const extraComments = comments.filter((c) => !visibleIds.has(c.id));

  const commentNumById = new Map(comments.map((c, i) => [c.id, i + 1]));

  for (const c of visibleComments) {
    const num = commentNumById.get(c.id) || 1;
    const chip = document.createElement('button');
    chip.type = 'button';
    const isActive = c.id === activeSectionId;
    chip.className = `disc-chip${isActive ? ' active' : ''}`;
    const who = c.author ? `@${c.author}` : `回复 #${num}`;
    const kindMark = c.kind === 'review-comment' ? '行评' : c.kind === 'review' ? '评审' : `#${num}`;
    chip.textContent = `${who} `;
    const tag = document.createElement('span');
    tag.className = 'disc-chip-tag';
    tag.textContent = kindMark;
    chip.appendChild(tag);
    chip.title = `${who}${c.timestamp ? ` (${formatShortDate(c.timestamp)})` : ''}：${c.preview || ''}`;
    chip.addEventListener('click', () => {
      selectedFocus = c.domId || c.id;
      loadActiveTabAndGuide({ forceRefresh: false });
    });
    ui.discussionChips.appendChild(chip);
  }

  if (extraComments.length) {
    ui.discussionMore.classList.remove('hidden');
    ui.discussionMoreSummary.textContent = `展开其余 ${extraComments.length} 条回复`;
    for (const c of extraComments) {
      const num = commentNumById.get(c.id) || 1;
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `disc-row${c.id === activeSectionId ? ' active' : ''}`;
      const main = document.createElement('div');
      main.className = 'disc-row-main';
      const author = document.createElement('div');
      author.className = 'disc-row-author';
      author.textContent = `#${num} ${c.author ? `@${c.author}` : '评论'}${c.timestamp ? ` · ${formatShortDate(c.timestamp)}` : ''}`;
      const prev = document.createElement('div');
      prev.className = 'disc-row-preview';
      prev.textContent = c.preview || '';
      main.append(author, prev);
      const act = document.createElement('span');
      act.className = 'provenance-tag';
      act.textContent = '聚焦解读';
      row.append(main, act);
      row.addEventListener('click', () => {
        selectedFocus = c.domId || c.id;
        loadActiveTabAndGuide({ forceRefresh: false });
      });
      ui.discussionMoreList.appendChild(row);
    }
  } else {
    ui.discussionMore.classList.add('hidden');
  }
}

function renderPageMeta(page, payloadData, { cached = false, streaming = false, activeSectionId = '' } = {}) {
  ui.siteBadge.textContent = siteLabel || formatSiteLabel(page);
  ui.pageTitle.textContent = page?.title || '未检测到网页标题';
  ui.badgeLinks.textContent = String(page?.links?.length || 0);
  if (streaming) {
    const modeTag = eli5Mode ? 'ELI5 /bro · ' : '';
    setDot(ui.dotModel, 'working');
    ui.modelBadge.textContent = `模型 · ${modeTag}生成中`;
    ui.modelBadge.title = '正在流式接收模型输出';
  } else if (payloadData?.meta?.model) {
    const sec = payloadData.meta.elapsedMs ? `${(payloadData.meta.elapsedMs / 1000).toFixed(1)}s` : '';
    const modeTag = payloadData.meta.eli5 ? 'ELI5 · ' : '';
    const cacheTag = cached ? '缓存 · ' : '';
    setDot(ui.dotModel, 'done');
    ui.modelBadge.textContent = `模型 · ${cacheTag}${modeTag}${shortModelName(payloadData.meta.model)}${sec && !cached ? ` · ${sec}` : ''}`;
    ui.modelBadge.title = `${payloadData.meta.model}${cached ? '（命中本地持久缓存，0 请求）' : ''}`;
  } else {
    setDot(ui.dotModel, '');
    ui.modelBadge.textContent = '模型';
    ui.modelBadge.title = '';
  }
  renderDiscussionBar(page, activeSectionId);
  renderPageLinksList(page?.links || []);
}

function renderPageLinksList(links) {
  ui.pageLinksList.textContent = '';
  if (!links.length) {
    const empty = document.createElement('div');
    empty.className = 'prose muted-prose';
    empty.textContent = '当前页面正文未检测到可解读的外链。';
    ui.pageLinksList.appendChild(empty);
    return;
  }
  for (const link of links) {
    const row = document.createElement('div');
    row.className = 'link-row';

    const info = document.createElement('div');
    info.className = 'link-row-info';

    const t = document.createElement('div');
    t.className = 'link-row-text';
    t.textContent = link.isRelease ? `[Release] ${link.text}` : link.text;
    t.title = link.text;

    const h = document.createElement('div');
    h.className = 'link-row-href';
    h.textContent = link.href;
    h.title = link.href;

    info.append(t, h);

    const btn = document.createElement('button');
    btn.className = 'mini-btn';
    btn.textContent = '先解释';
    btn.addEventListener('click', () => triggerLinkExplain(link.href, link.text));

    row.append(info, btn);
    ui.pageLinksList.appendChild(row);
  }
}

function renderDeltaAndConcepts(data, nmem, { streaming = false, isCommentMode = false } = {}) {
  // Personal Delta
  const delta = data?.personalDelta || null;
  if (delta && (delta.summary || (Array.isArray(delta.items) && delta.items.length) || !streaming)) {
    ui.cardDelta.classList.remove('hidden');
    ui.deltaSummary.textContent = delta.summary || '';
    if (nmem?.status === 'degraded' || nmem?.status === 'disabled') {
      ui.nmemDegradeNote.textContent = `当前为仅页面模式：${nmem.reason || 'nMem 不可达'}。仍可正常翻译与讲解，可在设置中检查 nMem 轻桥。`;
      ui.nmemDegradeNote.classList.remove('hidden');
      ui.deltaProvenance.textContent = '仅页面事实';
    } else if (nmem?.memories?.length || nmem?.threads?.length) {
      ui.nmemDegradeNote.classList.add('hidden');
      ui.deltaProvenance.textContent = `已引用 ${nmem.memories?.length || 0} 条记忆`;
    } else {
      ui.nmemDegradeNote.classList.add('hidden');
      ui.deltaProvenance.textContent = '未命中相关记忆';
    }

    ui.deltaItems.textContent = '';
    for (const item of delta.items || []) {
      if (!item || (!item.text && !item.label)) continue;
      const card = document.createElement('div');
      card.className = 'delta-item';

      const head = document.createElement('div');
      head.className = 'delta-head';

      const tag = document.createElement('span');
      const kindClass = item.kind === 'direct' ? 'delta-direct' : item.kind === 'memory' ? 'delta-memory' : 'delta-new';
      tag.className = `delta-tag ${kindClass}`;
      tag.textContent = item.label || (item.kind === 'direct' ? '你直接提过' : item.kind === 'memory' ? '记忆中接触过' : '本页新增进展');

      head.appendChild(tag);
      if (item.source) {
        if (item.anchorId) {
          const anchorBtn = document.createElement('button');
          anchorBtn.className = 'anchor-link';
          anchorBtn.textContent = `定位: ${item.source}`;
          anchorBtn.addEventListener('click', () => highlightAnchor(item.anchorId));
          head.appendChild(anchorBtn);
        } else {
          const src = document.createElement('span');
          src.className = 'provenance-tag';
          src.textContent = item.source;
          head.appendChild(src);
        }
      }

      const p = document.createElement('p');
      p.className = 'prose';
      p.textContent = item.text || '';

      card.append(head, p);
      ui.deltaItems.appendChild(card);
    }

    const allMemories = nmem?.memories || [];
    ui.nmemEvidenceList.textContent = '';
    if (allMemories.length) {
      ui.nmemEvidenceDetails.classList.remove('hidden');
      for (const m of allMemories) {
        const box = document.createElement('div');
        box.className = 'evidence-item';
        const title = document.createElement('div');
        title.className = 'evidence-item-title';
        title.textContent = `[${String(m.id).slice(0, 8)}] ${m.title || '无标题'} (${m.createdAt || ''})`;
        const body = document.createElement('div');
        const raw = String(m.content || '').trim();
        body.textContent = raw.length > 220 ? `${raw.slice(0, 220)}…` : raw;
        box.append(title, body);
        ui.nmemEvidenceList.appendChild(box);
      }
    } else {
      ui.nmemEvidenceDetails.classList.add('hidden');
    }
  }

  // /teach Concept Chain (or Terms to Learn for Focused Comment)
  const concepts = Array.isArray(data?.concepts) ? data.concepts.filter((c) => c && (c.term || c.shortDef)) : [];
  if (ui.conceptsHeading) { 
    ui.conceptsHeading.innerHTML = isCommentMode
      ? '需要补充的专业词汇与概念 <span class="sub-tag">/teach</span>'
      : '概念串讲 <span class="sub-tag">/teach</span>';
  }
  if (concepts.length) {
    ui.conceptsList.textContent = '';
    ui.cardConcepts.classList.remove('hidden');
    ui.conceptCount.textContent = streaming ? `已生成 ${concepts.length} 个词条...` : `${concepts.length} 个核心词条`;
    concepts.forEach((c, idx) => {
      ui.conceptsList.appendChild(buildConceptCard(c, idx, { streaming }));
    });
  } else if (!streaming) {
    ui.cardConcepts.classList.add('hidden');
  }
}

function renderCommentFocusCards(commentData, nmem, { streaming = false } = {}) {
  if (!commentData) return;
  if (!streaming) currentComment = commentData;
  ui.cardGuide.classList.add('hidden');

  const cg = commentData.commentGuide || {};
  if (cg.whatSaid || cg.background || (Array.isArray(cg.problemsAddressed) && cg.problemsAddressed.length)) {
    ui.cardCommentFocus.classList.remove('hidden');
    const who = commentData.author ? `@${commentData.author}` : '评论作者';
    const kindTxt = commentData.kind === 'review-comment' ? '代码评审回复' : commentData.kind === 'review' ? '评审总结' : '回复解读';
    ui.commentFocusHeading.textContent = `${who} · ${kindTxt}`;

    ui.commentFocusMeta.textContent = '';
    const badge = document.createElement('span');
    badge.className = 'comment-focus-badge';
    badge.textContent = commentData.domId ? `#${commentData.domId}` : (commentData.sectionId || '聚焦评论');
    ui.commentFocusMeta.appendChild(badge);
    if (commentData.timestamp) {
      const t = document.createElement('span');
      t.textContent = formatShortDate(commentData.timestamp);
      ui.commentFocusMeta.appendChild(t);
    }
    if (commentData.filePath) {
      const fp = document.createElement('span');
      fp.textContent = `文件: ${commentData.filePath}`;
      ui.commentFocusMeta.appendChild(fp);
    }

    ui.commentWhatSaid.textContent = cg.whatSaid || '';
    ui.commentBackground.textContent = cg.background || (streaming ? '生成中...' : '');
    if (!streaming) {
      ui.commentBroBox.classList.add('hidden');
      ui.commentBroBox.textContent = '';
    }
    ui.btnCommentBro.disabled = streaming;
    ui.btnCommentDeep.disabled = streaming;
    ui.btnCommentLocate.disabled = !commentData.domId && !commentData.sectionId;

    const probs = Array.isArray(cg.problemsAddressed) ? cg.problemsAddressed.filter(Boolean) : [];
    ui.commentProblems.textContent = '';
    if (probs.length) {
      ui.commentProblemsWrap.classList.remove('hidden');
      for (const p of probs) {
        const li = document.createElement('li');
        li.textContent = p;
        ui.commentProblems.appendChild(li);
      }
    } else {
      ui.commentProblemsWrap.classList.add('hidden');
    }

    const followUps = Array.isArray(cg.followUps) ? cg.followUps.filter(Boolean) : [];
    ui.commentFollowups.textContent = '';
    if (followUps.length) {
      ui.commentFollowupsWrap.classList.remove('hidden');
      for (const q of followUps) {
        const btn = document.createElement('button');
        btn.className = 'followup-btn';
        btn.textContent = q;
        btn.disabled = streaming;
        btn.addEventListener('click', () => {
          switchTab('selection');
          ui.askInput.value = q;
          triggerSelectionExplain(q, { eli5: eli5Mode, deep: false });
        });
        ui.commentFollowups.appendChild(btn);
      }
    } else {
      ui.commentFollowupsWrap.classList.add('hidden');
    }
  }

  renderDeltaAndConcepts(commentData, nmem, { streaming, isCommentMode: true });
}

function renderGuideCards(guideData, nmem, { streaming = false } = {}) {
  if (!guideData) return;
  if (!streaming) currentGuide = guideData;
  ui.cardCommentFocus.classList.add('hidden');

  // 1. One-screen guide
  if (guideData.guide?.problem || guideData.guide?.conceptBridge) {
    ui.cardGuide.classList.remove('hidden');
    ui.guideProblem.textContent = guideData.guide?.problem || '';
    ui.guideBridge.textContent = guideData.guide?.conceptBridge || (streaming ? '生成中...' : '');
    if (!streaming) {
      ui.guideBroBox.classList.add('hidden');
      ui.guideBroBox.textContent = '';
    }
    ui.btnGuideBro.disabled = streaming;
    ui.btnGuideDeep.disabled = streaming;

    const followUps = Array.isArray(guideData.guide?.followUps) ? guideData.guide.followUps.filter(Boolean) : [];
    ui.guideFollowups.textContent = '';
    if (followUps.length) {
      ui.guideFollowupsWrap.classList.remove('hidden');
      for (const q of followUps) {
        const btn = document.createElement('button');
        btn.className = 'followup-btn';
        btn.textContent = q;
        btn.disabled = streaming;
        btn.addEventListener('click', () => {
          switchTab('selection');
          ui.askInput.value = q;
          triggerSelectionExplain(q, { eli5: eli5Mode, deep: false });
        });
        ui.guideFollowups.appendChild(btn);
      }
    } else {
      ui.guideFollowupsWrap.classList.add('hidden');
    }
  }

  renderDeltaAndConcepts(guideData, nmem, { streaming, isCommentMode: false });
}

function buildConceptCard(c, idx, { streaming = false } = {}) {
  const card = document.createElement('div');
  card.className = 'concept-card';

  const header = document.createElement('div');
  header.className = 'concept-header';

  const num = document.createElement('span');
  num.className = 'concept-num';
  num.textContent = String(idx + 1);

  const term = document.createElement('div');
  term.className = 'concept-term';
  term.textContent = c.term || '概念';

  header.append(num, term);

  const def = document.createElement('p');
  def.className = 'prose concept-def';
  def.textContent = c.shortDef || '';

  const inPage = document.createElement('p');
  inPage.className = 'prose concept-inpage';
  inPage.textContent = c.inThisPage ? `在本页的作用：${c.inThisPage}` : '';

  const details = document.createElement('details');
  details.className = 'concept-expand';
  const summary = document.createElement('summary');
  summary.textContent = '展开看机制、边界与 /bro 大白话';
  details.appendChild(summary);

  const deepBody = document.createElement('div');
  deepBody.className = 'concept-deep-body';

  if (c.howItWorks) {
    const hw = document.createElement('div');
    const lbl = document.createElement('div');
    lbl.className = 'field-label';
    lbl.textContent = '它怎么运转';
    const txt = document.createElement('p');
    txt.className = 'prose';
    txt.textContent = c.howItWorks;
    hw.append(lbl, txt);
    deepBody.appendChild(hw);
  }

  if (c.caveat) {
    const cv = document.createElement('div');
    const lbl = document.createElement('div');
    lbl.className = 'field-label';
    lbl.textContent = '边界与注意事项';
    const txt = document.createElement('p');
    txt.className = 'prose';
    txt.textContent = c.caveat;
    cv.append(lbl, txt);
    deepBody.appendChild(cv);
  }

  const broBox = document.createElement('div');
  broBox.className = 'bro-box hidden';
  deepBody.appendChild(broBox);

  const footer = document.createElement('div');
  footer.className = 'concept-footer';

  const broBtn = document.createElement('button');
  broBtn.className = 'mini-btn';
  broBtn.textContent = '/bro 说人话';
  broBtn.disabled = streaming;
  broBtn.addEventListener('click', async () => {
    broBtn.disabled = true;
    broBtn.textContent = '转换中...';
    try {
      const res = await sendBg({
        type: MSG.RUN_BRO_REWRITE,
        title: c.term,
        content: `${c.shortDef}\n在本页：${c.inThisPage}\n机制：${c.howItWorks || ''}\n边界：${c.caveat || ''}`,
        source: c.source || '当前页面',
      });
      renderBroBox(broBox, res.text);
    } catch (err) {
      showError(err.message);
    } finally {
      broBtn.disabled = false;
      broBtn.textContent = '/bro 说人话';
    }
  });
  footer.appendChild(broBtn);

  if (c.source) {
    if (c.anchorId) {
      const anchorBtn = document.createElement('button');
      anchorBtn.className = 'anchor-link';
      anchorBtn.textContent = `定位原文 (${c.source})`;
      anchorBtn.addEventListener('click', () => highlightAnchor(c.anchorId));
      footer.appendChild(anchorBtn);
    } else {
      const src = document.createElement('span');
      src.className = 'provenance-tag';
      src.textContent = `出处：${c.source}`;
      footer.appendChild(src);
    }
  }

  deepBody.appendChild(footer);
  details.appendChild(deepBody);
  card.append(header, def, inPage, details);
  return card;
}

function renderBroBox(boxEl, text) {
  boxEl.textContent = '';
  const t = document.createElement('div');
  t.className = 'bro-box-title';
  t.textContent = '/bro 大白话版本（保留核心事实与限制）';
  const p = document.createElement('div');
  p.textContent = text;
  boxEl.append(t, p);
  boxEl.classList.remove('hidden');
}

function renderLinkCard(card) {
  if (!card) return;
  currentLinkCard = card;
  ui.linkResultCard.classList.remove('hidden');
  ui.linkResultTitle.textContent = card.linkTitle || card.linkText || card.linkUrl;
  ui.linkResultUrl.textContent = card.linkUrl || '';
  ui.linkFetchBadge.textContent = card.fetchedVia === 'github-api'
    ? '已读 GitHub 原文'
    : card.fetchedVia === 'html'
      ? '已抓网页原文'
      : '仅据链接推测';
  ui.linkSummary.textContent = card.summary || '';
  ui.linkRelation.textContent = card.relationToCurrent || '';
  ui.linkWorth.textContent = card.worthOpening || '点击下方按钮在新标签页打开，打开后可在本页继续导读。';

  ui.linkTerms.textContent = '';
  if (card.keyTerms?.length) {
    ui.linkTermsWrap.classList.remove('hidden');
    for (const term of card.keyTerms) {
      const chip = document.createElement('span');
      chip.className = 'term-chip';
      chip.textContent = term;
      ui.linkTerms.appendChild(chip);
    }
  } else {
    ui.linkTermsWrap.classList.add('hidden');
  }
  ui.linkLoading.classList.add('hidden');
  ui.linkResultBody.classList.remove('hidden');
}

function renderSelectionCard(card) {
  if (!card) return;
  currentSelectionCard = card;
  ui.selectionResultCard.classList.remove('hidden');
  ui.selQuote.textContent = card.selectedText || '';
  ui.selSourceBadge.textContent = `${card.source || '当前页面'} · ${shortModelName(card.model || '')}`;
  ui.selTranslation.textContent = card.translation || '';
  ui.selExplanation.textContent = card.explanation || '';
  if (card.personalConnection) {
    ui.selPersonalWrap.classList.remove('hidden');
    ui.selPersonal.textContent = card.personalConnection;
  } else {
    ui.selPersonalWrap.classList.add('hidden');
  }
  ui.selLoading.classList.add('hidden');
  ui.selBody.classList.remove('hidden');
}

async function highlightAnchor(anchorId) {
  if (!activeTabId || !anchorId) return;
  await sendBg({ type: MSG.HIGHLIGHT_ANCHOR, tabId: activeTabId, anchorId }).catch(() => {});
}

function setEli5Ui() {
  ui.btnEli5.setAttribute('aria-selected', eli5Mode ? 'true' : 'false');
  ui.btnEli5.setAttribute('aria-pressed', eli5Mode ? 'true' : 'false');
  ui.btnEli5Off.setAttribute('aria-selected', eli5Mode ? 'false' : 'true');
}

function updateShareLabel(name) {
  ui.btnShare.textContent = `发给 ${name || '伙伴'}`;
}

function showShare(text, kind = '') {
  ui.shareStatus.textContent = text || '';
  ui.shareStatus.className = `state-notice${kind ? ` state-${kind}` : ''}`;
}

function setDucterStatus(res) {
  ducterStatus = res || null;
  const online = Boolean(res?.online);
  const partners = Array.isArray(res?.partners) ? res.partners.filter((p) => p && (p.id || p.name)) : [];

  setDot(ui.dotDucter, online ? 'done' : 'needs');
  ui.ducterStatusText.textContent = online
    ? `Ducter · ${partners.map((p) => p.name).filter(Boolean).join('、') || '在线'}`
    : 'Ducter 未运行';
  ui.ducterStatusText.title = online ? (res.version || '本机 Ducter 在线') : (res?.reason || '本机 Ducter 未运行');

  const prev = ui.sharePartner.value || settings?.ducterPartner || '';
  ui.sharePartner.textContent = '';
  if (!partners.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = online ? '暂无伙伴' : '伙伴未连接';
    ui.sharePartner.appendChild(opt);
    ui.sharePartner.disabled = true;
    ui.btnShare.disabled = true;
    updateShareLabel('伙伴');
    return;
  }

  for (const p of partners) {
    const opt = document.createElement('option');
    opt.value = p.id || p.name;
    opt.textContent = p.name || p.id;
    ui.sharePartner.appendChild(opt);
  }
  const match = partners.find((p) => p.id === prev || p.name === prev) || partners[0];
  ui.sharePartner.value = match.id || match.name;
  ui.sharePartner.disabled = false;
  ui.btnShare.disabled = false;
  updateShareLabel(match.name || match.id);
}

async function refreshDucterStatus(force = false) {
  try {
    const res = await sendBg({ type: MSG.DUCTER_STATUS, force });
    setDucterStatus(res);
  } catch (err) {
    setDucterStatus({ ok: false, online: false, partners: [], reason: err?.message || '本机 Ducter 未运行' });
  }
}

async function loadSkillsForSite(tab) {
  const local = detectSite(tab?.url || '', tab?.title || '');
  let res = null;
  try {
    res = await sendBg({
      type: MSG.GET_SKILLS_FOR_SITE,
      page: { siteType: local.siteType, url: tab?.url || '' },
    });
  } catch {
    // Background skill registry not available yet: fall back to the local registry.
  }

  skills = Array.isArray(res?.skills) && res.skills.length
    ? res.skills
    : resolveSkillsForSite({ siteType: local.siteType, url: tab?.url || '' }, settings?.customSkills || []);
  siteLabel = res?.siteLabel || SITE_LABELS[local.siteType] || '通用网页';
  siteHost = hostOf(tab?.url || '');
  ui.siteBadge.textContent = siteLabel;
  ui.siteBadge.title = siteLabel;

  const remembered = getRememberedSkillId();
  ui.rememberSite.checked = Boolean(remembered);

  ui.presetSelect.textContent = '';
  for (const s of skills) {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.name;
    opt.title = s.desc || '';
    ui.presetSelect.appendChild(opt);
  }
  if (skills.length) {
    const preferred = skills.some((s) => s.id === remembered) ? remembered : skills[0].id;
    ui.presetSelect.value = preferred;
  } else {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '暂无可用技能';
    ui.presetSelect.appendChild(opt);
  }
}

function getRememberedSkillId() {
  if (!siteHost) return '';
  return settings?.siteSkillDefaults?.[siteHost] || '';
}

async function saveSiteDefault(skillId) {
  if (!siteHost) return;
  const next = { ...(settings?.siteSkillDefaults || {}) };
  if (skillId) next[siteHost] = skillId;
  else delete next[siteHost];
  try {
    const res = await sendBg({ type: MSG.SAVE_SKILLS, siteSkillDefaults: next });
    if (res.settings) settings = res.settings;
  } catch (err) {
    showError(`保存站点默认失败：${err?.message || '后台未响应'}`);
  }
}

function maybeAutoRunDefault() {
  const skillId = getRememberedSkillId();
  if (!skillId || skillId === 'guide') return;
  const key = `${siteHost}|${normalizePageUrl(activeTabUrl)}|${skillId}`;
  if (autoRanKey === key) return;
  autoRanKey = key;
  runSkill(skillId, { auto: true });
}

async function runSkill(skillId, { auto = false } = {}) {
  if (!activeTabId || !skillId) return;
  const skill = skills.find((s) => s.id === skillId);
  if (!skill) return;
  ui.presetSelect.value = skillId;

  if (skill.id === 'explain-link' || skill.id === 'explain-selection') {
    switchTab(skill.tab === 'ask' ? 'ask' : 'guide');
    return;
  }
  if (skill.id === 'translate') {
    switchTab('translate');
    await handleBilingualClick();
    return;
  }

  const targetTab = skill.tab === 'ask' ? 'ask' : skill.tab === 'concepts' ? 'concepts' : skill.tab === 'translate' ? 'translate' : 'guide';
  switchTab(targetTab);
  if (!auto) showError('');

  if (skill.tab === 'ask') {
    ui.askAnswer.textContent = '';
    ui.askAnswer.classList.add('hidden');
    ui.askNmem.textContent = '正在按技能生成...';
  }

  ui.presetSelect.disabled = true;
  try {
    const res = await sendBg({
      type: MSG.RUN_SKILL,
      tabId: activeTabId,
      skillId,
      skill: skill.builtin ? undefined : skill,
      eli5: eli5Mode,
    });
    applySkillResult(skill, res || {});
  } catch (err) {
    if (skill.tab === 'ask') {
      ui.askNmem.textContent = `技能「${skill.name}」未返回内容：${err?.message || '后台未响应'}`;
    } else {
      showError(err?.message || `技能「${skill.name}」执行失败`);
    }
  } finally {
    ui.presetSelect.disabled = false;
  }
}

function applySkillResult(skill, res) {
  if (!res) return;
  if (res.page) currentPage = res.page;
  if (res.nmem) {
    currentNmem = res.nmem;
    renderNmemPill(currentNmem);
  }
  if (res.settings) settings = res.settings;

  if (res.guideData) {
    renderPageMeta(currentPage, res.guideData, { cached: Boolean(res.cached), activeSectionId: '' });
    renderGuideCards(res.guideData, currentNmem);
    return;
  }
  if (res.commentData) {
    renderPageMeta(currentPage, res.commentData, { cached: Boolean(res.cached), activeSectionId: res.commentData.sectionId });
    renderCommentFocusCards(res.commentData, currentNmem);
    return;
  }
  if (res.card) {
    if (res.card.linkUrl) renderLinkCard(res.card);
    else renderSelectionCard(res.card);
    return;
  }
  if (res.guide || res.concepts || res.personalDelta) {
    renderGuideCards(res, currentNmem);
    return;
  }
  if (typeof res.text === 'string') {
    renderAskAnswer(res.text);
    renderAskNmem(res);
    return;
  }
  ui.askNmem.textContent = `技能「${skill.name}」没有返回可展示的内容。`;
}

function appendInline(el, text) {
  const parts = String(text || '').split(/(`[^`]+`)/g);
  for (const part of parts) {
    if (!part) continue;
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) {
      const code = document.createElement('code');
      code.textContent = part.slice(1, -1);
      el.appendChild(code);
    } else {
      el.appendChild(document.createTextNode(part));
    }
  }
}

// Model text is rendered with textContent only: no innerHTML on untrusted output.
function renderAskAnswer(text, { streaming = false } = {}) {
  ui.askAnswer.textContent = '';
  let list = null;
  for (const raw of String(text || '').split(/\n/)) {
    const line = raw.trim();
    if (!line) {
      list = null;
      continue;
    }
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    if (bullet) {
      if (!list) {
        list = document.createElement('ul');
        ui.askAnswer.appendChild(list);
      }
      const li = document.createElement('li');
      appendInline(li, bullet[1]);
      list.appendChild(li);
      continue;
    }
    list = null;
    const head = line.match(/^#{1,4}\s+(.*)$/);
    if (head) {
      const h = document.createElement('div');
      h.className = 'ask-h';
      appendInline(h, head[1]);
      ui.askAnswer.appendChild(h);
      continue;
    }
    const p = document.createElement('p');
    appendInline(p, line);
    ui.askAnswer.appendChild(p);
  }
  if (streaming) {
    const caret = document.createElement('span');
    caret.className = 'ask-caret';
    ui.askAnswer.appendChild(caret);
  }
  ui.askAnswer.classList.toggle('hidden', !ui.askAnswer.textContent && !streaming);
}

function renderAskNmem(res) {
  const nmem = res?.nmem;
  if (!nmem) {
    ui.askNmem.textContent = '';
    return;
  }
  if (nmem.status === 'connected') {
    const count = (nmem.memories?.length || 0) + (nmem.threads?.length || 0);
    ui.askNmem.textContent = count > 0 ? `已结合记忆 ${count} 条` : '已检索记忆，未命中';
  } else if (nmem.status === 'disabled') {
    ui.askNmem.textContent = '记忆已关闭，仅基于当前页面回答';
  } else {
    ui.askNmem.textContent = `记忆降级：${nmem.reason || '不可达'}（仅基于当前页面回答）`;
  }
}

async function handleAsk() {
  const question = ui.askInput.value.trim();
  if (!question) {
    ui.askInput.focus();
    return;
  }
  if (!activeTabId) {
    ui.askNmem.textContent = '未找到当前活动标签页';
    return;
  }
  switchTab('ask');
  showError('');
  askText = '';
  ui.askAnswer.textContent = '';
  ui.askAnswer.classList.add('hidden');
  ui.askNmem.textContent = '正在结合本页与记忆...';
  const mySeq = ++askSeq;
  ui.btnAsk.disabled = true;
  try {
    const res = await sendBg({
      type: MSG.RUN_SKILL,
      tabId: activeTabId,
      skillId: 'adhoc',
      question,
      eli5: eli5Mode,
    });
    if (mySeq !== askSeq) return;
    if (typeof res.text === 'string') renderAskAnswer(res.text);
    renderAskNmem(res);
  } catch (err) {
    if (mySeq !== askSeq) return;
    ui.askNmem.textContent = `回答失败：${err?.message || '后台未响应'}`;
  } finally {
    if (mySeq === askSeq) ui.btnAsk.disabled = false;
  }
}

function buildShareText() {
  const note = ui.shareNote.value.trim();
  const pageSummary = [currentGuide?.guide?.problem, currentGuide?.guide?.conceptBridge]
    .filter(Boolean)
    .join('\n\n');
  const body = pageSummary || currentSelectionCard?.selectedText || ui.askInput.value.trim() || currentPage?.title || '';
  return [note, body].filter(Boolean).join('\n\n').trim();
}

async function handleShare() {
  const text = buildShareText();
  if (!text) {
    showShare('还没有可分享的内容：先打开导读或选中一段文字。', 'err');
    return;
  }
  const partner = ui.sharePartner.value || '';
  const name = ui.sharePartner.selectedOptions?.[0]?.textContent || partner || '伙伴';
  ui.btnShare.disabled = true;
  try {
    const res = await sendBg({
      type: MSG.DUCTER_SHARE,
      text,
      note: ui.shareNote.value.trim(),
      url: currentPage?.url || activeTabUrl,
      title: currentPage?.title || activeTabTitle,
      partner,
    });
    showShare(`已发给 ${res.partner || name} · seq ${res.seq ?? '?'}`, 'ok');
  } catch (err) {
    showShare(`未发出：${err?.message || '本机 Ducter 未运行'}。Ducter 未运行或伙伴离线时，本地回答不受影响。`, 'err');
  } finally {
    ui.btnShare.disabled = !ducterStatus?.online;
  }
}

async function resolveTargetTab() {
  const forcedId = Number(new URLSearchParams(location.search).get('tabId') || 0);
  if (forcedId > 0) {
    try {
      return await chrome.tabs.get(forcedId);
    } catch {
      // fallback to active tab
    }
  }
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs?.[0] || null;
}

function syncBilingualStateFromSnapshot(snap) {
  const domCount = snap?.domBilingualCount || 0;
  const total = snap?.totalParagraphs || 0;
  const cachedCount = snap?.cachedTransCount || 0;
  lazyTranslateActive = Boolean(snap?.lazyTranslateEnabled);
  if (domCount > 0) {
    bilingualApplied = true;
    bilingualVisible = Boolean(snap.bilingualVisible);
    if (!bilingualVisible) {
      renderTranslateBar({ text: `页内双语译文已隐藏（已译 ${domCount}/${total} 段）`, showTranslateAll: false });
    } else if (domCount < total) {
      renderTranslateBar({
        text: `已翻译 ${domCount}/${total} 段 · 滚动页面自动按需续译`,
        showTranslateAll: true,
      });
    } else {
      renderTranslateBar({ text: `已完成全部 ${domCount}/${total} 段双语对照`, showTranslateAll: false });
    }
  } else {
    bilingualApplied = false;
    bilingualVisible = false;
    if (cachedCount > 0) {
      renderTranslateBar({ text: `已有 ${cachedCount}/${total} 段本地译文缓存，点上方「双语译文」秒显`, showTranslateAll: false });
    } else {
      renderTranslateBar({ text: '' });
    }
    maybeAutoTranslate(total);
  }
  updateBilingualButton();
}

const autoTranslateTried = new Set();
function maybeAutoTranslate(total) {
  const tabId = activeTabId;
  if (!settings?.bilingualDefaultOn || !tabId || total <= 0 || autoTranslateTried.has(tabId) || isTranslating || bilingualApplied) return;
  autoTranslateTried.add(tabId);
  handleBilingualClick();
}

async function loadActiveTabAndGuide({ forceRefresh = false, useDeepModel = false } = {}) {
  showError('');
  const tab = await resolveTargetTab();
  if (!tab?.id) {
    showError('未找到当前活动标签页');
    return;
  }
  activeTabId = tab.id;
  activeTabUrl = tab.url || '';
  activeTabTitle = tab.title || '';
  if (tab.status === 'loading' && !forceRefresh) {
    ui.siteBadge.textContent = '加载中';
    ui.pageTitle.textContent = tab.title || '网页正在加载，完成后自动导读...';
    return;
  }

  const normUrl = normalizePageUrl(tab.url || '');
  const urlAnchor = extractCommentAnchor(tab.url || '');
  const prevNormUrl = currentPage?.normalizedUrl || '';
  if (prevNormUrl && prevNormUrl !== normUrl) {
    selectedFocus = null;
  }
  if (skillsKey !== normUrl) {
    skillsKey = normUrl;
    await loadSkillsForSite(tab);
  }

  // Determine target focus: explicit user selection overrides URL anchor; null follows URL anchor
  const effectiveFocus = selectedFocus !== null ? selectedFocus : urlAnchor;
  const isSectionIdFocus = Boolean(effectiveFocus && effectiveFocus.startsWith('sec-'));
  const focusAnchor = isSectionIdFocus ? '' : effectiveFocus;
  const focusSectionId = isSectionIdFocus ? effectiveFocus : '';

  const loadKey = `${tab.id}|${normUrl}|${effectiveFocus}|${eli5Mode}|${useDeepModel}`;
  if (!forceRefresh && loadKey === lastLoadedKey && (currentGuide || currentComment || !ui.guideLoading.classList.contains('hidden'))) {
    return;
  }
  const mySeq = ++loadSeq;
  lastLoadedKey = loadKey;

  if (!/^https?:\/\//i.test(tab.url || '')) {
    ui.siteBadge.textContent = '非网页';
    ui.pageTitle.textContent = '请先打开一个普通网页（例如 GitHub Issue 或技术文章）';
    ui.cardDiscussion.classList.add('hidden');
    ui.guideLoading.classList.add('hidden');
    ui.cardCommentFocus.classList.add('hidden');
    ui.cardGuide.classList.add('hidden');
    ui.cardDelta.classList.add('hidden');
    ui.cardConcepts.classList.add('hidden');
    renderTranslateBar({ text: '' });
    return;
  }

  try {
    // Step 0: Zero-network persistent cache snapshot check (instant reopen / tab switch / restart!)
    let pending = null;
    let resolvedFocusSection = null;
    if (!forceRefresh) {
      const snap = await sendBg({
        type: MSG.GET_CACHED_SNAPSHOT,
        tabId: activeTabId,
        eli5: eli5Mode,
        useDeepModel,
        anchor: selectedFocus === '' ? '' : (focusAnchor || undefined),
        sectionId: focusSectionId,
      });
      if (mySeq !== loadSeq) return;

      pending = snap.pendingAction || null;
      currentPage = snap.page;
      resolvedFocusSection = snap.focusedSection || null;
      syncBilingualStateFromSnapshot(snap);
      if (snap.lastLinkCard) renderLinkCard(snap.lastLinkCard);
      if (snap.lastSelectionCard) renderSelectionCard(snap.lastSelectionCard);

      if (pending?.kind === 'comment') {
        selectedFocus = pending.domId || pending.sectionId || '';
        switchTab('guide');
        return await loadActiveTabAndGuide({ forceRefresh: false });
      }

      if (snap.hit && snap.mode === 'comment' && snap.commentData) {
        currentNmem = snap.nmem;
        renderNmemPill(currentNmem);
        renderPageMeta(currentPage, snap.commentData, { cached: true, activeSectionId: snap.commentData.sectionId });
        renderCommentFocusCards(snap.commentData, currentNmem);
        ui.guideLoading.classList.add('hidden');
        handlePendingAuxAction(pending);
        return;
      }

      if (snap.hit && snap.mode === 'guide' && snap.guideData) {
        currentNmem = snap.nmem;
        renderNmemPill(currentNmem);
        renderPageMeta(currentPage, snap.guideData, { cached: true, activeSectionId: '' });
        renderGuideCards(snap.guideData, currentNmem);
        ui.guideLoading.classList.add('hidden');
        handlePendingAuxAction(pending);
        maybeAutoRunDefault();
        return;
      }

      currentNmem = snap.nmem || null;
      renderNmemPill(currentNmem);
      renderPageMeta(currentPage, null, { streaming: true, activeSectionId: resolvedFocusSection?.id || '' });
    }

    // Cache miss or forced refresh
    const willFocusComment = Boolean(resolvedFocusSection || effectiveFocus);
    if (willFocusComment) {
      currentComment = null;
    } else {
      currentGuide = null;
    }
    if (forceRefresh) currentNmem = null;
    ui.guideLoadingTitle.textContent = willFocusComment
      ? (currentNmem ? '正在流式拆解这条回复与专业词汇...' : '正在检索 nMem 记忆并拆解这条回复...')
      : (currentNmem ? '正在流式生成导读与概念串讲...' : '正在检索 nMem 记忆并流式生成导读...');
    ui.guideLoadingSub.textContent = '首字通常 1–3 秒出现，生成后自动持久缓存（不同回复独立缓存）';
    ui.guideLoading.classList.remove('hidden');
    ui.cardCommentFocus.classList.add('hidden');
    ui.cardGuide.classList.add('hidden');
    ui.cardDelta.classList.add('hidden');
    ui.cardConcepts.classList.add('hidden');

    handlePendingAuxAction(pending);

    // Step 1: Ensure nMem evidence if not already cached (or forceRefresh)
    if (!currentNmem || forceRefresh) {
      const evRes = await sendBg({
        type: MSG.PREPARE_EVIDENCE,
        tabId: activeTabId,
        forceRefresh,
      });
      if (mySeq !== loadSeq) return;
      currentPage = evRes.page;
      currentNmem = evRes.nmem;
      renderNmemPill(currentNmem);
      if (!resolvedFocusSection && effectiveFocus) {
        resolvedFocusSection = (currentPage.sections || []).find(
          (s) => (s.domId && s.domId.toLowerCase() === effectiveFocus.toLowerCase()) || s.id === effectiveFocus
        ) || null;
      }
      renderPageMeta(currentPage, null, { streaming: true, activeSectionId: resolvedFocusSection?.id || '' });
      ui.guideLoadingTitle.textContent = resolvedFocusSection
        ? `记忆已就绪，正在拆解 ${resolvedFocusSection.author ? `@${resolvedFocusSection.author}` : '这条回复'}...`
        : '记忆已就绪，正在流式输出一屏导读...';
    }

    // Step 2: Stream either Focused Comment Tutor or Whole-Page Guide
    if (resolvedFocusSection || effectiveFocus) {
      try {
        const res = await sendBg({
          type: MSG.RUN_COMMENT_EXPLAIN,
          tabId: activeTabId,
          sectionId: resolvedFocusSection?.id || focusSectionId,
          anchor: resolvedFocusSection?.domId || focusAnchor,
          eli5: eli5Mode,
          forceRefresh,
          useDeepModel,
          streamSeq: mySeq,
        });
        if (mySeq !== loadSeq) return;
        currentPage = res.page;
        currentNmem = res.nmem;
        renderNmemPill(currentNmem);
        renderPageMeta(currentPage, res.commentData, {
          cached: Boolean(res.cached),
          activeSectionId: res.commentData.sectionId,
        });
        renderCommentFocusCards(res.commentData, currentNmem, { streaming: false });
        return;
      } catch (commentErr) {
        // If a URL anchor wasn't found in DOM, gracefully fall back to whole-page guide with notice
        if (selectedFocus === null && /未在当前页面找到该评论/.test(commentErr?.message || '')) {
          showError(`${commentErr.message}，已先展示整页导读`);
        } else {
          throw commentErr;
        }
      }
    }

    // A remembered site default takes over the first run (guide is the built-in fallback).
    const rememberedSkillId = getRememberedSkillId();
    if (!willFocusComment && rememberedSkillId && rememberedSkillId !== 'guide') {
      autoRanKey = `${siteHost}|${normUrl}|${rememberedSkillId}`;
      ui.guideLoading.classList.add('hidden');
      await runSkill(rememberedSkillId, { auto: true });
      return;
    }

    const res = await sendBg({
      type: MSG.RUN_GUIDE_AND_CONCEPTS,
      tabId: activeTabId,
      eli5: eli5Mode,
      forceRefresh,
      useDeepModel,
      streamSeq: mySeq,
    });
    if (mySeq !== loadSeq) return;
    currentPage = res.page;
    currentNmem = res.nmem;
    renderNmemPill(currentNmem);
    renderPageMeta(currentPage, res.guideData, { cached: Boolean(res.cached), activeSectionId: '' });
    renderGuideCards(res.guideData, currentNmem, { streaming: false });
    maybeAutoRunDefault();
  } catch (err) {
    if (mySeq !== loadSeq) return;
    showError(err?.message || '生成导读内容失败，请检查本机 Magpie 是否运行');
  } finally {
    if (mySeq === loadSeq) ui.guideLoading.classList.add('hidden');
  }
}

function handlePendingAuxAction(pending) {
  if (!pending) return;
  if (pending.kind === 'link') {
    triggerLinkExplain(pending.linkUrl, pending.linkText);
  } else if (pending.kind === 'selection') {
    switchTab('selection');
    ui.askInput.value = pending.selectedText;
    triggerSelectionExplain(pending.selectedText, { eli5: Boolean(pending.eli5), deep: false });
  }
}

async function handleBilingualClick() {
  if (!activeTabId || isTranslating) return;
  showError('');
  if (bilingualApplied) {
    bilingualVisible = !bilingualVisible;
    await sendBg({ type: MSG.TOGGLE_BILINGUAL_ALL, tabId: activeTabId, visible: bilingualVisible });
    updateBilingualButton();
    const total = currentPage?.paragraphs?.length || 0;
    renderTranslateBar({
      text: bilingualVisible
        ? (lazyTranslateActive ? '页内双语译文已显示 · 滚动页面自动按需续译' : '页内双语译文已显示（也可在正文/评论顶部单独开关）')
        : '页内双语译文已暂时隐藏',
      showTranslateAll: bilingualVisible && lazyTranslateActive && total > 0,
    });
    return;
  }

  isTranslating = true;
  updateBilingualButton();
  renderTranslateBar({ text: '正在优先翻译当前屏幕可见段落（代码块自动保护）...', showTranslateAll: false });
  try {
    const res = await sendBg({ type: MSG.RUN_TRANSLATE_PAGE, tabId: activeTabId });
    bilingualApplied = true;
    bilingualVisible = true;
    lazyTranslateActive = Boolean(res.lazy);
    if (res.translatedTotal < res.total) {
      renderTranslateBar({
        text: `已翻译当前视口 ${res.translatedTotal}/${res.total} 段${res.cached ? '（命中缓存）' : ''} · 滚动自动续译`,
        showTranslateAll: true,
      });
    } else {
      renderTranslateBar({
        text: `已完成全部 ${res.translatedTotal}/${res.total} 段双语对照${res.cached ? '（命中本地缓存）' : ''}`,
        showTranslateAll: false,
      });
    }
  } catch (err) {
    showError(err?.message || '页面翻译失败');
    renderTranslateBar({ text: '' });
  } finally {
    isTranslating = false;
    updateBilingualButton();
  }
}

async function handleTranslateAllClick() {
  if (!activeTabId || isTranslatingAll) return;
  isTranslatingAll = true;
  renderTranslateBar({ text: '正在翻译页面剩余全部段落...', showTranslateAll: false });
  try {
    const res = await sendBg({ type: MSG.RUN_TRANSLATE_ALL, tabId: activeTabId });
    lazyTranslateActive = false;
    bilingualApplied = true;
    bilingualVisible = true;
    updateBilingualButton();
    renderTranslateBar({
      text: `已完成全部 ${res.translatedTotal}/${res.total} 段双语对照（已缓存）`,
      showTranslateAll: false,
    });
  } catch (err) {
    showError(err?.message || '全量翻译失败');
  } finally {
    isTranslatingAll = false;
  }
}

async function triggerLinkExplain(linkUrl, linkText) {
  if (!activeTabId || !linkUrl) return;
  switchTab('links');
  showError('');
  ui.linkResultCard.classList.remove('hidden');
  ui.linkResultTitle.textContent = linkText || linkUrl;
  ui.linkResultUrl.textContent = linkUrl;
  ui.linkLoading.classList.remove('hidden');
  ui.linkResultBody.classList.add('hidden');
  ui.linkBroBox.classList.add('hidden');
  ui.linkFetchBadge.textContent = '抓取中';

  try {
    const res = await sendBg({
      type: MSG.RUN_EXPLAIN_LINK,
      tabId: activeTabId,
      linkUrl,
      linkText,
      eli5: eli5Mode,
    });
    renderLinkCard(res.card);
    if (res.cached) {
      ui.linkFetchBadge.textContent += ' · 缓存';
    }
  } catch (err) {
    showError(err?.message || '外链解读失败');
  } finally {
    ui.linkLoading.classList.add('hidden');
  }
}

async function triggerSelectionExplain(selectedText, { eli5 = false, deep = false } = {}) {
  const text = String(selectedText || '').trim();
  if (!activeTabId || !text) return;
  switchTab('selection');
  showError('');
  ui.selectionResultCard.classList.remove('hidden');
  ui.selQuote.textContent = text;
  ui.selLoading.classList.remove('hidden');
  ui.selBody.classList.add('hidden');
  ui.selBroBox.classList.add('hidden');
  ui.selSourceBadge.textContent = deep ? 'Kimi 深度拆解中' : eli5 ? '/bro 解读中' : '/teach 解读中';

  try {
    const res = await sendBg({
      type: MSG.RUN_EXPLAIN_SELECTION,
      tabId: activeTabId,
      selectedText: text,
      eli5,
      deep,
    });
    renderSelectionCard(res.card);
    if (res.cached) {
      ui.selSourceBadge.textContent += ' · 缓存';
    }
  } catch (err) {
    showError(err?.message || '划词讲解失败');
  } finally {
    ui.selLoading.classList.add('hidden');
  }
}

// --- Event bindings ---

document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

ui.btnOptions.addEventListener('click', () => chrome.runtime.openOptionsPage());
ui.btnBilingual.addEventListener('click', handleBilingualClick);

ui.presetSelect.addEventListener('change', () => {
  const skillId = ui.presetSelect.value;
  if (!skillId) return;
  if (ui.rememberSite.checked) saveSiteDefault(skillId);
  runSkill(skillId);
});

ui.rememberSite.addEventListener('change', () => {
  saveSiteDefault(ui.rememberSite.checked ? ui.presetSelect.value : '');
});

document.querySelectorAll('[data-eli5]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const next = btn.dataset.eli5 === '1';
    if (next === eli5Mode) return;
    eli5Mode = next;
    setEli5Ui();
    lastLoadedKey = '';
    loadActiveTabAndGuide({ forceRefresh: false });
  });
});

ui.sharePartner.addEventListener('change', () => {
  updateShareLabel(ui.sharePartner.selectedOptions?.[0]?.textContent || '伙伴');
  showShare('');
});

ui.btnShare.addEventListener('click', handleShare);

ui.btnRefresh.addEventListener('click', () => {
  bilingualApplied = false;
  bilingualVisible = false;
  lazyTranslateActive = false;
  updateBilingualButton();
  renderTranslateBar({ text: '' });
  loadActiveTabAndGuide({ forceRefresh: true });
});

ui.btnGuideBro.addEventListener('click', async () => {
  if (!currentGuide) return;
  ui.btnGuideBro.disabled = true;
  ui.btnGuideBro.textContent = '转换中...';
  try {
    const res = await sendBg({
      type: MSG.RUN_BRO_REWRITE,
      title: currentPage?.title || '本页导读',
      content: `${currentGuide.guide?.problem || ''}\n${currentGuide.guide?.conceptBridge || ''}`,
      source: formatSiteLabel(currentPage),
    });
    renderBroBox(ui.guideBroBox, res.text);
  } catch (err) {
    showError(err.message);
  } finally {
    ui.btnGuideBro.disabled = false;
    ui.btnGuideBro.textContent = '/bro 换大白话';
  }
});

ui.btnGuideDeep.addEventListener('click', () => {
  loadActiveTabAndGuide({ forceRefresh: false, useDeepModel: true });
});

ui.btnCommentLocate.addEventListener('click', () => {
  const target = currentComment?.domId || currentComment?.sectionId;
  if (target) highlightAnchor(target);
});

ui.btnCommentBro.addEventListener('click', async () => {
  if (!currentComment) return;
  ui.btnCommentBro.disabled = true;
  ui.btnCommentBro.textContent = '转换中...';
  try {
    const probs = (currentComment.commentGuide?.problemsAddressed || []).join('\n- ');
    const res = await sendBg({
      type: MSG.RUN_BRO_REWRITE,
      title: `${currentComment.author ? `@${currentComment.author}` : '作者'} 的回复`,
      content: `说了什么：${currentComment.commentGuide?.whatSaid || ''}\n背景：${currentComment.commentGuide?.background || ''}\n针对问题：${probs}`,
      source: currentComment.domId ? `#${currentComment.domId}` : formatSiteLabel(currentPage),
    });
    renderBroBox(ui.commentBroBox, res.text);
  } catch (err) {
    showError(err.message);
  } finally {
    ui.btnCommentBro.disabled = false;
    ui.btnCommentBro.textContent = '/bro 大白话';
  }
});

ui.btnCommentDeep.addEventListener('click', () => {
  loadActiveTabAndGuide({ forceRefresh: false, useDeepModel: true });
});

ui.btnLinkOpen.addEventListener('click', () => {
  if (!currentLinkCard?.linkUrl) return;
  chrome.tabs.create({ url: currentLinkCard.linkUrl });
});

ui.btnLinkBro.addEventListener('click', async () => {
  if (!currentLinkCard) return;
  ui.btnLinkBro.disabled = true;
  try {
    const res = await sendBg({
      type: MSG.RUN_BRO_REWRITE,
      title: currentLinkCard.linkTitle,
      content: `${currentLinkCard.summary}\n和本页关系：${currentLinkCard.relationToCurrent}`,
      source: currentLinkCard.linkUrl,
    });
    renderBroBox(ui.linkBroBox, res.text);
  } catch (err) {
    showError(err.message);
  } finally {
    ui.btnLinkBro.disabled = false;
  }
});

ui.btnAsk.addEventListener('click', handleAsk);
ui.btnAskBro.addEventListener('click', () => triggerSelectionExplain(ui.askInput.value, { eli5: true, deep: false }));
ui.btnAskDeep.addEventListener('click', () => triggerSelectionExplain(ui.askInput.value, { eli5: false, deep: true }));

ui.askInput.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault();
    handleAsk();
  }
});

ui.btnSelRewriteBro.addEventListener('click', async () => {
  if (!currentSelectionCard) return;
  ui.btnSelRewriteBro.disabled = true;
  try {
    const res = await sendBg({
      type: MSG.RUN_BRO_REWRITE,
      title: '划词讲解',
      content: `${currentSelectionCard.translation}\n${currentSelectionCard.explanation}`,
      source: currentSelectionCard.source,
    });
    renderBroBox(ui.selBroBox, res.text);
  } catch (err) {
    showError(err.message);
  } finally {
    ui.btnSelRewriteBro.disabled = false;
  }
});

ui.btnSelRetryDeep.addEventListener('click', () => {
  if (!currentSelectionCard?.selectedText) return;
  triggerSelectionExplain(currentSelectionCard.selectedText, { eli5: false, deep: true });
});

ui.btnDismissPrivacy.addEventListener('click', async () => {
  ui.privacyBanner.classList.add('hidden');
  await sendBg({ type: MSG.SAVE_SETTINGS, settings: { privacyConsentConfirmed: true } }).catch(() => {});
});

// Live updates from background (streaming partial guide, lazy translate progress, chips, SPA nav)
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.type !== MSG.SIDEPANEL_EVENT) return;
  if (activeTabId && msg.tabId && msg.tabId !== activeTabId) return;
  if (msg.event === 'GUIDE_STREAM_PARTIAL') {
    const { streamSeq, partial, firstTokenMs } = msg.payload || {};
    if (streamSeq && streamSeq !== loadSeq) return;
    if (!partial) return;
    ui.guideLoading.classList.add('hidden');
    if (firstTokenMs) {
      ui.modelBadge.textContent = `模型 · ${eli5Mode ? 'ELI5 · ' : ''}流式输出 (${(firstTokenMs / 1000).toFixed(1)}s 首字)`;
    }
    renderGuideCards(partial, currentNmem, { streaming: true });
  } else if (msg.event === 'COMMENT_STREAM_PARTIAL') {
    const { streamSeq, partial, firstTokenMs, sectionId, domId, author, timestamp, kind, filePath } = msg.payload || {};
    if (streamSeq && streamSeq !== loadSeq) return;
    if (!partial) return;
    ui.guideLoading.classList.add('hidden');
    if (firstTokenMs) {
      ui.modelBadge.textContent = `模型 · ${eli5Mode ? 'ELI5 · ' : ''}流式拆解 (${(firstTokenMs / 1000).toFixed(1)}s 首字)`;
    }
    renderCommentFocusCards(
      { ...partial, sectionId, domId, author, timestamp, kind, filePath },
      currentNmem,
      { streaming: true }
    );
  } else if (msg.event === 'SKILL_STREAM_PARTIAL') {
    const { text } = msg.payload || {};
    if (typeof text !== 'string' || !text) return;
    askText = text;
    renderAskAnswer(text, { streaming: true });
  } else if (msg.event === 'SKILL_RESULT') {
    const payload = msg.payload || {};
    if (typeof payload.text === 'string') renderAskAnswer(payload.text);
    else if (askText) renderAskAnswer(askText);
    renderAskNmem(payload);
  } else if (msg.event === 'TRANSLATE_PROGRESS') {
    const { done, total, lazy } = msg.payload || {};
    lazyTranslateActive = Boolean(lazy && done < total);
    if (done < total) {
      renderTranslateBar({
        text: `已翻译 ${done}/${total} 段${lazy ? ' · 滚动自动续译' : '...'}`,
        showTranslateAll: Boolean(lazy),
      });
    } else {
      renderTranslateBar({ text: `已完成全部 ${done}/${total} 段双语对照（已缓存）`, showTranslateAll: false });
    }
  } else if (msg.event === 'TRIGGER_LINK_EXPLAIN') {
    triggerLinkExplain(msg.payload?.linkUrl, msg.payload?.linkText);
  } else if (msg.event === 'TRIGGER_SELECTION_EXPLAIN') {
    switchTab('selection');
    ui.askInput.value = msg.payload?.selectedText || '';
    triggerSelectionExplain(msg.payload?.selectedText, { eli5: Boolean(msg.payload?.eli5), deep: false });
  } else if (msg.event === 'TRIGGER_COMMENT_EXPLAIN') {
    selectedFocus = msg.payload?.domId || msg.payload?.sectionId || '';
    switchTab('guide');
    loadActiveTabAndGuide({ forceRefresh: false });
  } else if (msg.event === 'ANCHOR_CHANGED') {
    selectedFocus = null;
    switchTab('guide');
    loadActiveTabAndGuide({ forceRefresh: false });
  } else if (msg.event === 'PAGE_NAVIGATED') {
    selectedFocus = null;
    bilingualApplied = false;
    bilingualVisible = false;
    lazyTranslateActive = false;
    updateBilingualButton();
    renderTranslateBar({ text: '' });
    loadActiveTabAndGuide({ forceRefresh: false });
  }
});

chrome.tabs.onActivated.addListener(() => {
  selectedFocus = null;
  loadActiveTabAndGuide({ forceRefresh: false });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (tabId !== activeTabId) return;
  if (changeInfo.status === 'complete') {
    selectedFocus = null;
    loadActiveTabAndGuide({ forceRefresh: false });
  } else if (changeInfo.url) {
    const nextAnchor = extractCommentAnchor(changeInfo.url);
    const prevAnchor = currentPage?.activeAnchor || '';
    if (nextAnchor !== prevAnchor) {
      selectedFocus = null;
      loadActiveTabAndGuide({ forceRefresh: false });
    }
  }
});

// Init
(async function init() {
  try {
    const res = await sendBg({ type: MSG.GET_SETTINGS });
    settings = res.settings || null;
    if (!settings?.privacyConsentConfirmed) {
      ui.privacyBanner.classList.remove('hidden');
    }
  } catch {
    // ignore
  }
  eli5Mode = Boolean(settings?.eli5Default);
  setEli5Ui();
  refreshDucterStatus(false);
  await loadActiveTabAndGuide({ forceRefresh: false });
})();
