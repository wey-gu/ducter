import { MSG } from './lib/types.js';

const $ = (id) => document.getElementById(id);
const FIELDS = [
  'magpieBaseUrl',
  'translateModel',
  'explainModel',
  'deepExplainModel',
  'backupExplainModel',
  'nmemMode',
  'nmemApiUrl',
  'nmemApiKey',
  'nmemTimeoutMs',
  'maxMemories',
  'ducterBaseUrl',
];

const SITE_OPTIONS = [
  ['*', '所有站点'],
  ['github-issue', 'GitHub Issue'],
  ['github-pr', 'GitHub PR'],
  ['github-release', 'GitHub Release'],
  ['github-other', 'GitHub 其他页'],
  ['x-status', 'X 帖子'],
  ['x-other', 'X 其他页'],
  ['generic', '通用网页'],
];

const MODEL_OPTIONS = [
  ['explain', '默认导读模型'],
  ['deep', '深度拆解模型'],
];

let customSkills = [];
let localSkills = [];
let partners = [];
let pendingPartner = '';

function sendBg(payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(payload, (resp) => {
      const err = chrome.runtime.lastError;
      if (err) return reject(new Error(err.message));
      if (!resp || resp.ok === false) return reject(new Error(resp?.error || '请求失败'));
      resolve(resp);
    });
  });
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function select(options, value) {
  const node = document.createElement('select');
  for (const [v, label] of options) {
    const opt = document.createElement('option');
    opt.value = v;
    opt.textContent = label;
    node.append(opt);
  }
  node.value = value;
  return node;
}

function updateHttpVisibility() {
  $('http-fields').style.display = $('nmemMode').value === 'http' ? 'flex' : 'none';
}

function readForm() {
  const out = {};
  for (const k of FIELDS) {
    const node = $(k);
    out[k] = node.type === 'number' ? Number(node.value) : node.value.trim();
  }
  out.allowPrivateRepoMemory = $('allowPrivateRepoMemory').checked;
  out.ducterPartner = $('ducterPartner').value;
  out.eli5Default = $('eli5Default').checked;
  return out;
}

function fillForm(settings) {
  for (const k of FIELDS) {
    if (settings[k] !== undefined) $(k).value = settings[k];
  }
  $('allowPrivateRepoMemory').checked = Boolean(settings.allowPrivateRepoMemory);
  $('eli5Default').checked = Boolean(settings.eli5Default);
  pendingPartner = settings.ducterPartner || '';
  customSkills = Array.isArray(settings.customSkills) ? settings.customSkills : [];
  renderSkills();
  updateHttpVisibility();
}

// ---- 技能 ----

function skillRow(skill, index) {
  const row = el('div', 'skill-row');
  row.dataset.index = String(index);
  row.dataset.id = skill.id || `custom-${index + 1}`;

  const head = el('div', 'row');
  const nameField = el('label', 'field', '名称');
  const name = el('input', 'skill-name');
  name.type = 'text';
  name.maxLength = 24;
  name.placeholder = '例如：对照实验';
  name.value = skill.name || '';
  nameField.append(name);
  const siteField = el('label', 'field', '适用站点');
  siteField.append(select(SITE_OPTIONS, skill.site || '*'));
  siteField.querySelector('select').className = 'skill-site';
  head.append(nameField, siteField);

  const promptField = el('label', 'field', '提示词');
  const prompt = el('textarea', 'skill-prompt');
  prompt.rows = 3;
  prompt.maxLength = 2000;
  prompt.placeholder = '告诉模型要做什么，例如：列出本页的四个关键论断，并各给一条反例。';
  prompt.value = skill.prompt || '';
  promptField.append(prompt);

  const meta = el('div', 'row');
  const modelField = el('label', 'field', '模型');
  modelField.append(select(MODEL_OPTIONS, skill.model === 'deep' ? 'deep' : 'explain'));
  modelField.querySelector('select').className = 'skill-model';
  const inputs = el('div', 'field');
  const inputsHead = el('span', 'field-label', '输入');
  const inputsRow = el('div', 'skill-inputs');
  const checks = [
    ['skill-input-page', '页面正文', skill.inputs?.page !== false],
    ['skill-input-selection', '选中内容', Boolean(skill.inputs?.selection)],
    ['skill-input-nmem', '个人记忆', skill.inputs?.nmem !== false],
  ];
  for (const [cls, label, checked] of checks) {
    const wrap = el('label', 'check');
    const box = el('input');
    box.type = 'checkbox';
    box.className = cls;
    box.checked = checked;
    wrap.append(box, document.createTextNode(` ${label}`));
    inputsRow.append(wrap);
  }
  inputs.append(inputsHead, inputsRow);
  meta.append(modelField, inputs);

  const actions = el('div', 'actions');
  const remove = el('button', 'btn text skill-remove', '删除');
  remove.type = 'button';
  remove.addEventListener('click', () => {
    customSkills = collectSkills();
    customSkills.splice(index, 1);
    renderSkills();
  });
  actions.append(remove);

  row.append(head, promptField, meta, actions);
  return row;
}

function renderSkills() {
  const list = $('custom-skills-list');
  list.textContent = '';
  if (!customSkills.length) {
    list.append(el('p', 'empty', '还没有自定义技能。内置技能（导读、翻译、概念、/bro、解释链接）已随扩展提供。'));
    return;
  }
  customSkills.forEach((skill, index) => list.append(skillRow(skill, index)));
}

function collectSkills() {
  return [...$('custom-skills-list').querySelectorAll('.skill-row')].map((row, i) => ({
    id: row.dataset.id || customSkills[i]?.id || `custom-${i + 1}`,
    name: row.querySelector('.skill-name').value.trim() || `自定义 ${i + 1}`,
    site: row.querySelector('.skill-site').value,
    prompt: row.querySelector('.skill-prompt').value.trim(),
    model: row.querySelector('.skill-model').value === 'deep' ? 'deep' : 'explain',
    inputs: {
      page: row.querySelector('.skill-input-page').checked,
      selection: row.querySelector('.skill-input-selection').checked,
      nmem: row.querySelector('.skill-input-nmem').checked,
    },
  }));
}

function renderLocalSkills() {
  const box = $('local-skills');
  const list = $('local-skills-list');
  box.classList.remove('hidden');
  list.textContent = '';
  if (!localSkills.length) {
    list.append(el('p', 'empty', '本机没有 channel=local 的技能。'));
    return;
  }
  for (const skill of localSkills) {
    const row = el('div', 'skill-row');
    const head = el('div', 'row');
    head.append(el('div', 'field', skill.name));
    const add = el('button', 'btn secondary', '加入');
    add.type = 'button';
    add.addEventListener('click', () => {
      customSkills.push({
        id: `local-${skill.name}`.slice(0, 40),
        name: skill.name.slice(0, 24),
        site: '*',
        prompt: `按技能 /${skill.name} 的做法处理本页内容`,
        model: 'explain',
        inputs: { page: true, selection: false, nmem: true },
      });
      renderSkills();
    });
    head.append(add);
    row.append(head, el('p', 'hint', skill.summary || skill.source || ''));
    list.append(row);
  }
}

$('btn-add-skill').addEventListener('click', () => {
  customSkills = collectSkills();
  customSkills.push({
    id: `custom-${Date.now().toString(36)}`,
    name: '',
    site: '*',
    prompt: '',
    model: 'explain',
    inputs: { page: true, selection: false, nmem: true },
  });
  renderSkills();
});

$('btn-import-skills').addEventListener('click', async () => {
  const box = $('status-box');
  try {
    const res = await sendBg({ type: MSG.LIST_LOCAL_SKILLS });
    localSkills = (res.skills || []).filter((s) => s.channel === 'local');
    renderLocalSkills();
    box.className = 'status';
    box.textContent = `发现 ${localSkills.length} 个本机技能，点「加入」逐个添加。`;
  } catch (err) {
    box.className = 'status err';
    box.textContent = `读取本机技能失败：${err.message}`;
  }
});

$('btn-save-skills').addEventListener('click', async () => {
  const box = $('status-box');
  try {
    const skills = collectSkills().filter((s) => s.prompt);
    const res = await sendBg({ type: MSG.SAVE_SKILLS, customSkills: skills });
    customSkills = res.settings?.customSkills || skills;
    renderSkills();
    box.className = 'status ok';
    box.textContent = `已保存 ${customSkills.length} 个技能。回到侧栏刷新即可看到。`;
  } catch (err) {
    box.className = 'status err';
    box.textContent = `保存技能失败：${err.message}`;
  }
});

// ---- Ducter ----

function renderPartners() {
  const node = $('ducterPartner');
  const current = node.value || pendingPartner;
  node.textContent = '';
  if (!partners.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Ducter 未运行';
    node.append(opt);
  } else {
    for (const p of partners) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name || p.id;
      node.append(opt);
    }
  }
  if (current) node.value = current;
  pendingPartner = node.value;
}

async function loadDucter(force) {
  const line = $('ducter-status');
  try {
    const res = await sendBg({ type: MSG.DUCTER_STATUS, force });
    partners = res.partners || [];
    renderPartners();
    line.className = 'sub';
    line.textContent = res.online
      ? `已连通${res.version ? ` · v${res.version}` : ''} · ${partners.map((p) => p.name).join('、') || '暂无伙伴'}`
      : `未运行${res.reason ? `：${res.reason}` : ''}`;
    return res;
  } catch (err) {
    partners = [];
    renderPartners();
    line.className = 'sub';
    line.textContent = `未运行：${err.message}`;
    return null;
  }
}

$('btn-test-ducter').addEventListener('click', () => loadDucter(true));

// ---- 保存与连通性 ----

$('nmemMode').addEventListener('change', updateHttpVisibility);

$('btn-save').addEventListener('click', async () => {
  const box = $('status-box');
  try {
    const res = await sendBg({ type: MSG.SAVE_SETTINGS, settings: readForm() });
    fillForm(res.settings);
    box.className = 'status ok';
    box.textContent = '设置已保存。回到网页点击侧栏「刷新」即可生效。';
  } catch (err) {
    box.className = 'status err';
    box.textContent = `保存失败：${err.message}`;
  }
});

$('btn-test').addEventListener('click', async () => {
  const box = $('status-box');
  box.className = 'status';
  box.textContent = '正在探测本机 Magpie 与 nMem...';
  try {
    const res = await sendBg({ type: MSG.TEST_CONNECTIONS, settings: readForm() });
    const mLine = res.magpie.ok
      ? `Magpie: 已连通 (${res.magpie.modelCount} 个路由组, ${res.magpie.elapsedMs}ms)`
      : `Magpie: 失败 (${res.magpie.error})`;
    const nLine = res.nmem.ok
      ? `nMem: ${res.nmem.message} (${res.nmem.elapsedMs}ms)`
      : `nMem: 降级/未连通 (${res.nmem.message})`;
    box.className = res.magpie.ok && res.nmem.ok ? 'status ok' : 'status err';
    box.textContent = `${mLine}\n${nLine}`;
  } catch (err) {
    box.className = 'status err';
    box.textContent = `测试异常：${err.message}`;
  }
});

async function refreshCacheStats() {
  const node = $('cache-stats');
  if (!node) return;
  try {
    const res = await sendBg({ type: MSG.GET_CACHE_STATS });
    const s = res.stats || {};
    node.textContent = `当前本地持久缓存：${s.entries || 0} 条记录（约 ${s.totalKB || 0} KB，自动 LRU 淘汰，上限 120 条 / 4 MB；导读与译文保留 7 天，nMem 保留 6 小时）。`;
  } catch {
    node.textContent = '本地持久缓存已启用。';
  }
}

$('btn-clear-cache').addEventListener('click', async () => {
  const box = $('status-box');
  try {
    const res = await sendBg({ type: MSG.CLEAR_CACHE });
    box.className = 'status ok';
    box.textContent = `已清空 ${res.cleared} 条本地缓存记录。`;
    await refreshCacheStats();
  } catch (err) {
    box.className = 'status err';
    box.textContent = `清空失败：${err.message}`;
  }
});

(async function init() {
  const res = await sendBg({ type: MSG.GET_SETTINGS });
  fillForm(res.settings);
  await refreshCacheStats();
  await loadDucter(false);
})();
