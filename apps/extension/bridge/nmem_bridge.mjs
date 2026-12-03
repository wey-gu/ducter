#!/usr/bin/env node
/**
 * Chrome Native Messaging host for Ducter Browser Extension.
 * Responsibilities (all strictly local, zero secrets exposed to Chrome):
 * 1. nMem search & health check (direct HTTP via ~/.nowledge-mem/config.json fast path + CLI fallback)
 * 2. Local Ducter daemon status & explicit POST /api/share escalation (loopback via:"local", no Origin 403)
 * 3. Read-only listing of local user skills (~/.pi/agent/skills & ~/.agents/skills) for Options import
 *
 * Framing protocol: 4-byte uint32 LE length header + UTF-8 JSON payload.
 */

import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

let cachedLocalConfig = null;
let cachedLocalConfigAt = 0;

const TOOL_SKILL_HINT_RE = /\b(bash|shell|exec|cli|curl|gh\s+|git\s+|adb|frida|mcp|ego-browser|1password|op\s+|sqlite|duckdb|python3?|node\s+|ssh|scp|launchctl|osascript)\b/i;

export function normalizeLoopbackBaseUrl(rawUrl, fallback = 'http://127.0.0.1:7777') {
  const candidate = String(rawUrl || fallback).trim().replace(/\/+$/, '');
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      throw new Error('仅支持 http/https 本机地址');
    }
    const host = u.hostname.toLowerCase();
    if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]') {
      throw new Error('安全限制：本机轻桥仅允许访问 loopback (127.0.0.1 / localhost) 的 Ducter 服务');
    }
    return `${u.protocol}//${u.host}`;
  } catch (err) {
    if (err?.message?.includes('安全限制') || err?.message?.includes('仅支持')) throw err;
    return fallback;
  }
}

export function readLocalNmemConfig() {
  const now = Date.now();
  if (cachedLocalConfig && now - cachedLocalConfigAt < 30_000) {
    return cachedLocalConfig;
  }
  const cfgPath = join(homedir(), '.nowledge-mem', 'config.json');
  if (!existsSync(cfgPath)) return null;
  try {
    const raw = JSON.parse(readFileSync(cfgPath, 'utf8'));
    const apiUrl = String(raw.apiUrl || raw.api_url || raw.remote_url || '').replace(/\/+$/, '');
    const apiKey = String(raw.apiKey || raw.api_key || raw.remote_api_key || '');
    if (apiUrl && /^https?:\/\//i.test(apiUrl)) {
      cachedLocalConfig = { apiUrl, apiKey };
      cachedLocalConfigAt = now;
      return cachedLocalConfig;
    }
  } catch {
    // ignore malformed config and fall back to CLI
  }
  return null;
}

export function resolveNmemBinary() {
  const home = homedir();
  const candidates = [
    process.env.NMEM_BIN,
    join(home, '.local', 'bin', 'nmem'),
    '/opt/homebrew/bin/nmem',
    '/usr/local/bin/nmem',
    'nmem',
  ].filter(Boolean);
  for (const c of candidates) {
    if (c === 'nmem' || existsSync(c)) return c;
  }
  return 'nmem';
}

export function buildSafeEnv() {
  const home = homedir();
  const extraPath = [
    join(home, '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
  ].join(':');
  return {
    ...process.env,
    HOME: home,
    PATH: `${extraPath}:${process.env.PATH || ''}`,
  };
}

export function encodeNativeMessage(obj) {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  return Buffer.concat([header, payload]);
}

export function decodeNativeMessages(buffer) {
  const messages = [];
  let offset = 0;
  while (offset + 4 <= buffer.length) {
    const len = buffer.readUInt32LE(offset);
    if (len > 10 * 1024 * 1024) {
      throw new Error(`Invalid native message length: ${len}`);
    }
    if (offset + 4 + len > buffer.length) break;
    const jsonStr = buffer.subarray(offset + 4, offset + 4 + len).toString('utf8');
    messages.push(JSON.parse(jsonStr));
    offset += 4 + len;
  }
  return { messages, remaining: buffer.subarray(offset) };
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text().catch(() => '');
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const errMsg = data?.error || text.slice(0, 180) || `HTTP ${res.status}`;
      const err = new Error(errMsg);
      err.status = res.status;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function runNmemJson(args, timeoutMs = 5000) {
  const bin = resolveNmemBinary();
  const { stdout } = await execFileAsync(bin, ['--json', ...args], {
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    env: buildSafeEnv(),
  });
  return JSON.parse(stdout);
}

function sanitizeMemory(m) {
  return {
    id: String(m.id || ''),
    title: String(m.title || '').slice(0, 140),
    content: String(m.content || '').slice(0, 480),
    score: typeof m.score === 'number' ? Number(m.score.toFixed(3)) : null,
    importance: typeof m.importance === 'number' ? m.importance : null,
    unitType: String(m.unit_type || ''),
    labels: Array.isArray(m.labels) ? m.labels.slice(0, 6) : [],
    createdAt: String(m.created_at || '').slice(0, 10),
    sourceThreadTitle: m.source_pointer?.thread_title || '',
  };
}

function sanitizeThread(t) {
  const firstMatch = Array.isArray(t.matched_messages) ? t.matched_messages[0] : null;
  return {
    id: String(t.id || t.thread_id || ''),
    title: String(t.title || '').slice(0, 140),
    lastActivity: String(t.last_activity || '').slice(0, 10),
    snippet: String(firstMatch?.snippet || t.summary || '').slice(0, 260),
  };
}

function collectMemoriesAndThreads(data, memMap, threadMap) {
  if (Array.isArray(data?.memories)) {
    for (const m of data.memories) {
      const clean = sanitizeMemory(m);
      if (clean.id && !memMap.has(clean.id)) {
        memMap.set(clean.id, clean);
      }
    }
  }
  if (Array.isArray(data?.threads)) {
    for (const t of data.threads) {
      const clean = sanitizeThread(t);
      if (/^<(?:what_i_know|system|context)/i.test(clean.title)) continue;
      if (clean.id && !threadMap.has(clean.id)) {
        threadMap.set(clean.id, clean);
      }
    }
  }
}

async function searchViaDirectHttp(cfg, queries, limit, timeoutMs) {
  const headers = { Accept: 'application/json' };
  if (cfg.apiKey) {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
    headers['X-NMEM-API-Key'] = cfg.apiKey;
  }
  const primaryQuery = queries[0];
  const memUrl = `${cfg.apiUrl}/memories/search?q=${encodeURIComponent(primaryQuery)}&limit=${encodeURIComponent(limit)}`;
  const threadUrl = `${cfg.apiUrl}/threads/search?query=${encodeURIComponent(primaryQuery)}&limit=2`;

  const results = await Promise.allSettled([
    fetchJsonWithTimeout(memUrl, { method: 'GET', headers }, timeoutMs),
    fetchJsonWithTimeout(threadUrl, { method: 'GET', headers }, timeoutMs),
  ]);

  const memMap = new Map();
  const threadMap = new Map();
  let anySuccess = false;
  let firstError = '';

  for (const res of results) {
    if (res.status === 'fulfilled') {
      anySuccess = true;
      collectMemoriesAndThreads(res.value, memMap, threadMap);
    } else if (!firstError) {
      firstError = res.reason?.message || String(res.reason || 'direct search failed');
    }
  }

  if (anySuccess && memMap.size < 2 && queries[1]) {
    const fallbackUrl = `${cfg.apiUrl}/memories/search?q=${encodeURIComponent(queries[1])}&limit=${encodeURIComponent(limit)}`;
    const sec = await fetchJsonWithTimeout(fallbackUrl, { method: 'GET', headers }, Math.max(1500, timeoutMs - 500)).catch(() => null);
    if (sec) collectMemoriesAndThreads(sec, memMap, threadMap);
  }

  if (!anySuccess) {
    throw new Error(firstError || 'nMem HTTP 检索失败');
  }

  return {
    ok: true,
    via: 'bridge-http',
    queryUsed: primaryQuery,
    memories: [...memMap.values()].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, limit),
    threads: [...threadMap.values()].slice(0, 2),
  };
}

async function checkDucterStatus(rawBaseUrl, timeoutMs) {
  const baseUrl = normalizeLoopbackBaseUrl(rawBaseUrl);
  const effectiveTimeout = Math.min(timeoutMs, 3500);
  try {
    const [health, me] = await Promise.all([
      fetchJsonWithTimeout(`${baseUrl}/health`, { method: 'GET', headers: { Accept: 'application/json' } }, effectiveTimeout),
      fetchJsonWithTimeout(`${baseUrl}/api/me`, { method: 'GET', headers: { Accept: 'application/json' } }, effectiveTimeout),
    ]);
    const partners = Array.isArray(me?.partners)
      ? me.partners.map((p) => ({
          id: String(p.id || 'default'),
          name: String(p.name || me.personaName || '伙伴'),
          look: String(p.look || 'pebble'),
        }))
      : [{ id: 'default', name: String(me?.personaName || '伙伴'), look: 'pebble' }];
    return {
      ok: true,
      online: Boolean(health?.ok),
      baseUrl,
      version: String(me?.version || health?.version || ''),
      personaName: String(me?.personaName || partners[0]?.name || '伙伴'),
      partners,
    };
  } catch (err) {
    return {
      ok: true,
      online: false,
      baseUrl,
      error: err?.name === 'AbortError' ? '连接本机 Ducter 超时' : (err?.message || '本机 Ducter 未运行'),
    };
  }
}

async function shareToLocalDucter(req, timeoutMs) {
  const baseUrl = normalizeLoopbackBaseUrl(req?.ducterBaseUrl);
  const clientId = String(req?.clientId || '').trim().slice(0, 64);
  if (!clientId) {
    return { ok: false, offline: false, error: '缺少 clientId' };
  }
  const payload = {
    clientId,
    from: 'chrome-extension',
  };
  if (req?.partner && req.partner !== 'default') payload.partner = String(req.partner).slice(0, 64);
  if (req?.note) payload.note = String(req.note).slice(0, 2000);
  if (req?.url) payload.url = String(req.url).slice(0, 2048);
  if (req?.title) payload.title = String(req.title).slice(0, 300);
  if (req?.text) payload.text = String(req.text).slice(0, 6000);

  if (!payload.note && !payload.url && !payload.text) {
    return { ok: false, offline: false, error: '没有可发送的内容' };
  }

  try {
    const data = await fetchJsonWithTimeout(
      `${baseUrl}/api/share`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      },
      Math.min(timeoutMs, 6000)
    );
    return {
      ok: true,
      seq: data?.seq ?? null,
      partner: data?.partner || payload.partner || 'default',
      ducterUrl: `${baseUrl}/`,
    };
  } catch (err) {
    const msg = err?.message || String(err);
    const offline = err?.name === 'AbortError' || /ECONNREFUSED|fetch failed|network|ENOTFOUND/i.test(msg);
    return {
      ok: false,
      offline,
      error: offline ? '本机 Ducter 未运行' : msg,
    };
  }
}

function parseSkillFrontMatter(raw) {
  const text = String(raw || '');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { meta: {}, body: text.trim() };
  }
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    meta[key] = val;
  }
  return { meta, body: match[2].trim() };
}

export function listLocalReadOnlySkills(limit = 40) {
  const home = homedir();
  const roots = [
    join(home, '.pi', 'agent', 'skills'),
    join(home, '.agents', 'skills'),
  ];
  const seen = new Set();
  const skills = [];

  for (const root of roots) {
    if (!existsSync(root)) continue;
    let entries = [];
    try {
      entries = readdirSync(root);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.startsWith('.')) continue;
      const skillFile = join(root, entry, 'SKILL.md');
      if (!existsSync(skillFile)) continue;
      try {
        const st = statSync(skillFile);
        if (!st.isFile() || st.size > 256 * 1024) continue;
        const raw = readFileSync(skillFile, 'utf8');
        const { meta, body } = parseSkillFrontMatter(raw);
        const name = String(meta.name || entry).trim().slice(0, 64);
        if (!name || seen.has(name)) continue;
        seen.add(name);
        const description = String(meta.description || '').trim().slice(0, 220);
        const sample = `${description}\n${body.slice(0, 1200)}`;
        const needsTools = TOOL_SKILL_HINT_RE.test(sample);
        skills.push({
          id: `local:${name}`,
          name,
          label: name,
          description,
          channel: needsTools ? 'partner' : 'local',
          instruction: body.slice(0, 600),
          sourceDir: root.includes('.pi') ? '~/.pi/agent/skills' : '~/.agents/skills',
        });
        if (skills.length >= limit) break;
      } catch {
        // skip unreadable skill
      }
    }
    if (skills.length >= limit) break;
  }

  skills.sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, skills };
}

export async function handleRequest(req) {
  const action = req?.action;
  const timeoutMs = Math.max(1500, Math.min(14000, Number(req?.timeoutMs) || 5000));

  if (action === 'ping') {
    const cfg = readLocalNmemConfig();
    if (cfg) {
      try {
        const headers = { Accept: 'application/json' };
        if (cfg.apiKey) {
          headers.Authorization = `Bearer ${cfg.apiKey}`;
          headers['X-NMEM-API-Key'] = cfg.apiKey;
        }
        const health = await fetchJsonWithTimeout(`${cfg.apiUrl}/health`, { method: 'GET', headers }, Math.min(timeoutMs, 3000));
        return {
          ok: true,
          mode: 'remote-direct',
          version: health?.version || 'http',
          apiHost: new URL(cfg.apiUrl).host,
        };
      } catch {
        // fall through to CLI ping
      }
    }
    try {
      const st = await runNmemJson(['status'], timeoutMs);
      return {
        ok: true,
        mode: st.mode || 'unknown',
        version: st.version || '',
        apiHost: st.api_url ? new URL(st.api_url).host : '',
      };
    } catch (err) {
      return {
        ok: false,
        error: err?.message || 'nmem CLI 不可达',
      };
    }
  }

  if (action === 'search') {
    const queries = Array.isArray(req?.queries)
      ? req.queries.map((q) => String(q || '').trim()).filter(Boolean).slice(0, 2)
      : [];
    const limit = Math.max(1, Math.min(5, Number(req?.limit) || 3));
    if (!queries.length) {
      return { ok: true, memories: [], threads: [], queryUsed: '' };
    }

    const cfg = readLocalNmemConfig();
    if (cfg) {
      try {
        return await searchViaDirectHttp(cfg, queries, limit, timeoutMs);
      } catch {
        // fall back to CLI if direct HTTP failed
      }
    }

    const primaryQuery = queries[0];
    const tasks = [
      runNmemJson(['m', 'search', primaryQuery, '-n', String(limit)], timeoutMs),
      runNmemJson(['t', 'search', primaryQuery, '-n', '2'], timeoutMs),
    ];

    const results = await Promise.allSettled(tasks);
    const memMap = new Map();
    const threadMap = new Map();
    let anySuccess = false;
    let firstError = '';

    for (const res of results) {
      if (res.status === 'fulfilled') {
        anySuccess = true;
        collectMemoriesAndThreads(res.value, memMap, threadMap);
      } else if (!firstError) {
        firstError = res.reason?.message || String(res.reason || 'search failed');
      }
    }

    if (anySuccess && memMap.size < 2 && queries[1]) {
      const sec = await runNmemJson(['m', 'search', queries[1], '-n', String(limit)], timeoutMs).catch(() => null);
      if (sec) collectMemoriesAndThreads(sec, memMap, threadMap);
    }

    if (!anySuccess) {
      return { ok: false, error: firstError || 'nmem 检索失败' };
    }

    return {
      ok: true,
      via: 'bridge-cli',
      queryUsed: primaryQuery,
      memories: [...memMap.values()].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, limit),
      threads: [...threadMap.values()].slice(0, 2),
    };
  }

  if (action === 'ducter_status') {
    return await checkDucterStatus(req?.ducterBaseUrl, timeoutMs);
  }

  if (action === 'ducter_share') {
    return await shareToLocalDucter(req, timeoutMs);
  }

  if (action === 'list_local_skills') {
    const limit = Math.max(1, Math.min(60, Number(req?.limit) || 40));
    return listLocalReadOnlySkills(limit);
  }

  return { ok: false, error: `Unknown action: ${String(action)}` };
}

// Run stdio loop only when invoked directly as Native Messaging host
const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  let buf = Buffer.alloc(0);
  process.stdin.on('data', async (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    try {
      const { messages, remaining } = decodeNativeMessages(buf);
      buf = remaining;
      for (const msg of messages) {
        const reply = await handleRequest(msg);
        process.stdout.write(encodeNativeMessage(reply));
      }
    } catch (err) {
      process.stdout.write(encodeNativeMessage({ ok: false, error: err?.message || 'Bridge protocol error' }));
    }
  });
  process.stdin.resume();
}
