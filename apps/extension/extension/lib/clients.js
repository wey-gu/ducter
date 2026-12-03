/**
 * Boundary clients for Magpie local gateway (non-streaming + SSE streaming),
 * Nowledge Mem (Native Bridge + HTTP fallback), and safe on-demand link fetching.
 */

import { NATIVE_HOST_NAME } from './types.js';

function fetchWithTimeout(url, options = {}, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

function buildChatBody({ model, messages, temperature, maxTokens, stream, useJsonMode, useReasoning, reasoningEffort, includeUsage = false }) {
  const body = {
    model,
    messages,
    temperature,
    max_tokens: maxTokens,
    stream: Boolean(stream),
  };
  if (stream && includeUsage) {
    body.stream_options = { include_usage: true };
  }
  if (useJsonMode) {
    body.response_format = { type: 'json_object' };
  }
  if (useReasoning && reasoningEffort) {
    body.reasoning_effort = reasoningEffort;
  }
  return JSON.stringify(body);
}

/**
 * Call local Magpie OpenAI-compatible chat completions endpoint (non-streaming).
 */
export async function callMagpieChat({
  baseUrl,
  model,
  messages,
  temperature = 0.2,
  maxTokens = 2400,
  timeoutMs = 60000,
  jsonMode = false,
  reasoningEffort = '',
}) {
  const cleanBase = String(baseUrl || 'http://127.0.0.1:3425/v1').replace(/\/+$/, '');
  const url = `${cleanBase}/chat/completions`;
  const startedAt = Date.now();

  const post = (useJsonMode, useReasoning) =>
    fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer magpie',
        },
        body: buildChatBody({
          model,
          messages,
          temperature,
          maxTokens,
          stream: false,
          useJsonMode,
          useReasoning,
          reasoningEffort,
        }),
      },
      timeoutMs
    );

  let res = await post(jsonMode, Boolean(reasoningEffort));

  if (!res.ok && (jsonMode || reasoningEffort) && (res.status === 400 || res.status === 422)) {
    res = await post(false, false);
  }

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Magpie 请求失败 (${res.status}): ${errBody.slice(0, 200)}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('Magpie 返回结构缺少 message.content');
  }
  return {
    content,
    model: data.model || model,
    finishReason: data?.choices?.[0]?.finish_reason || '',
    usage: data.usage || null,
    elapsedMs: Date.now() - startedAt,
  };
}

/**
 * Call local Magpie OpenAI-compatible chat completions endpoint with SSE streaming.
 * Calls `onDelta(accumulatedContent, { firstTokenMs, elapsedMs })` as content arrives.
 */
export async function callMagpieChatStream({
  baseUrl,
  model,
  messages,
  temperature = 0.2,
  maxTokens = 4096,
  timeoutMs = 65000,
  jsonMode = false,
  reasoningEffort = '',
  onDelta = null,
}) {
  const cleanBase = String(baseUrl || 'http://127.0.0.1:3425/v1').replace(/\/+$/, '');
  const url = `${cleanBase}/chat/completions`;
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const post = (useJsonMode, useReasoning, includeUsage) =>
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer magpie',
      },
      body: buildChatBody({
        model,
        messages,
        temperature,
        maxTokens,
        stream: true,
        useJsonMode,
        useReasoning,
        reasoningEffort,
        includeUsage,
      }),
      signal: controller.signal,
    });

  try {
    let res = await post(jsonMode, Boolean(reasoningEffort), true);
    if (!res.ok && (res.status === 400 || res.status === 422)) {
      res = await post(jsonMode, Boolean(reasoningEffort), false);
    }
    if (!res.ok && (jsonMode || reasoningEffort) && (res.status === 400 || res.status === 422)) {
      res = await post(false, false, false);
    }
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Magpie 流式请求失败 (${res.status}): ${errBody.slice(0, 200)}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.body || contentType.includes('application/json')) {
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content || '';
      if (!content) throw new Error('Magpie 返回结构缺少 message.content');
      const elapsedMs = Date.now() - startedAt;
      if (onDelta) onDelta(content, { firstTokenMs: elapsedMs, elapsedMs });
      return {
        content,
        model: data.model || model,
        finishReason: data?.choices?.[0]?.finish_reason || '',
        usage: data.usage || null,
        firstTokenMs: elapsedMs,
        elapsedMs,
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    let resolvedModel = model;
    let finishReason = '';
    let usage = null;
    let firstTokenMs = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const chunk = JSON.parse(payload);
          if (chunk.model) resolvedModel = chunk.model;
          if (chunk.usage) usage = chunk.usage;
          const choice = chunk.choices?.[0];
          if (choice?.finish_reason) finishReason = choice.finish_reason;
          const delta = choice?.delta?.content;
          if (delta) {
            if (!firstTokenMs) firstTokenMs = Date.now() - startedAt;
            content += delta;
            if (onDelta) {
              onDelta(content, { firstTokenMs, elapsedMs: Date.now() - startedAt });
            }
          }
        } catch {
          // ignore malformed SSE keepalive frames
        }
      }
    }

    if (!content) {
      throw new Error('Magpie 流式输出为空');
    }
    return {
      content,
      model: resolvedModel,
      finishReason,
      usage,
      firstTokenMs: firstTokenMs || Date.now() - startedAt,
      elapsedMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function testMagpieConnection(baseUrl) {
  const cleanBase = String(baseUrl || 'http://127.0.0.1:3425/v1').replace(/\/+$/, '');
  const startedAt = Date.now();
  try {
    const res = await fetchWithTimeout(`${cleanBase}/models`, { method: 'GET' }, 5000);
    if (!res.ok) {
      return { ok: false, status: res.status, error: `HTTP ${res.status}`, elapsedMs: Date.now() - startedAt };
    }
    const data = await res.json();
    const models = Array.isArray(data?.data) ? data.data.map((m) => m.id).filter(Boolean) : [];
    return {
      ok: true,
      status: res.status,
      modelCount: models.length,
      models,
      elapsedMs: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.name === 'AbortError' ? '连接超时 (5s)' : err?.message || '无法连接本机 Magpie',
      elapsedMs: Date.now() - startedAt,
    };
  }
}

/**
 * Send one request to Chrome Native Messaging host with timeout.
 */
export function sendNativeMessageWithTimeout(hostName, payload, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendNativeMessage) {
      reject(new Error('当前环境不支持 Native Messaging'));
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`nMem 本机轻桥超时 (${timeoutMs}ms)`));
      }
    }, timeoutMs);

    try {
      chrome.runtime.sendNativeMessage(hostName, payload, (response) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const lastErr = chrome.runtime.lastError;
        if (lastErr) {
          reject(new Error(lastErr.message || '未安装本机轻桥'));
          return;
        }
        resolve(response);
      });
    } catch (err) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    }
  });
}

async function searchNmemViaHttp({ apiUrl, apiKey, queries, limit, timeoutMs }) {
  if (!apiKey) {
    throw new Error('直连模式未填写 nMem API Key');
  }
  const cleanBase = String(apiUrl || '').replace(/\/+$/, '');
  const q = queries[0] || '';
  if (!q) return { memories: [], threads: [], queryUsed: '' };

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'X-NMEM-API-Key': apiKey,
    Accept: 'application/json',
  };

  const memUrl = `${cleanBase}/memories/search?q=${encodeURIComponent(q)}&limit=${encodeURIComponent(limit)}`;
  const threadUrl = `${cleanBase}/threads/search?query=${encodeURIComponent(q)}&limit=2`;

  const [memRes, threadRes] = await Promise.allSettled([
    fetchWithTimeout(memUrl, { method: 'GET', headers }, timeoutMs),
    fetchWithTimeout(threadUrl, { method: 'GET', headers }, timeoutMs),
  ]);

  if (memRes.status !== 'fulfilled') {
    throw memRes.reason || new Error('nMem HTTP 请求失败');
  }
  if (!memRes.value.ok) {
    const st = memRes.value.status;
    if (st === 502 || st === 530) {
      throw new Error(`HTTP ${st}（可能是 macOS 系统 PAC / Clash 拦截了远端 nMem，请改用本机轻桥或在代理中放行该域名）`);
    }
    if (st === 401 || st === 403) {
      throw new Error(`HTTP ${st}（nMem 鉴权失败，请核对 API Key 或改用本机轻桥）`);
    }
    throw new Error(`HTTP ${st}`);
  }

  const memJson = await memRes.value.json();
  const rawMemories = Array.isArray(memJson?.memories) ? memJson.memories : [];
  const memories = rawMemories.slice(0, limit).map((m) => ({
    id: String(m.id || ''),
    title: String(m.title || '').slice(0, 140),
    content: String(m.content || '').slice(0, 480),
    score: typeof m.score === 'number' ? Number(m.score.toFixed(3)) : null,
    unitType: String(m.unit_type || ''),
    labels: Array.isArray(m.labels) ? m.labels.slice(0, 6) : [],
    createdAt: String(m.created_at || '').slice(0, 10),
  }));

  let threads = [];
  if (threadRes.status === 'fulfilled' && threadRes.value.ok) {
    const tJson = await threadRes.value.json().catch(() => ({}));
    const rawThreads = Array.isArray(tJson?.threads) ? tJson.threads : [];
    threads = rawThreads.slice(0, 2).map((t) => ({
      id: String(t.id || t.thread_id || ''),
      title: String(t.title || '').slice(0, 140),
      lastActivity: String(t.last_activity || '').slice(0, 10),
      snippet: String(t.matched_messages?.[0]?.snippet || t.summary || '').slice(0, 260),
    }));
  }

  return { memories, threads, queryUsed: q };
}

/**
 * Search nMem with clean timeout & degradation metadata.
 * Never throws; returns { status: 'connected' | 'degraded' | 'disabled', memories, threads, reason }.
 */
export async function queryNmemSafely(settings, queries) {
  if (settings.nmemMode === 'off') {
    return { status: 'disabled', via: 'off', memories: [], threads: [], reason: '已手动切换为仅页面模式' };
  }
  if (!queries || !queries.length) {
    return { status: 'connected', via: settings.nmemMode, memories: [], threads: [], reason: '本页无检索关键词' };
  }

  const timeoutMs = settings.nmemTimeoutMs || 5000;
  const limit = settings.maxMemories || 3;
  let lastErr = null;

  try {
    if (settings.nmemMode === 'bridge') {
      const resp = await sendNativeMessageWithTimeout(
        NATIVE_HOST_NAME,
        { action: 'search', queries, limit, timeoutMs: Math.max(1500, timeoutMs - 300) },
        timeoutMs
      );
      if (resp && resp.ok) {
        return {
          status: 'connected',
          via: resp.via || 'bridge',
          memories: Array.isArray(resp.memories) ? resp.memories : [],
          threads: Array.isArray(resp.threads) ? resp.threads : [],
          queryUsed: resp.queryUsed || queries[0],
          reason: '',
        };
      }
      throw new Error(resp?.error || '本机轻桥返回异常');
    }
    const data = await searchNmemViaHttp({
      apiUrl: settings.nmemApiUrl,
      apiKey: settings.nmemApiKey,
      queries,
      limit,
      timeoutMs,
    });
    return {
      status: 'connected',
      via: 'http',
      memories: data.memories,
      threads: data.threads,
      queryUsed: data.queryUsed,
      reason: '',
    };
  } catch (err) {
    lastErr = err;
  }

  if (settings.nmemMode === 'bridge' && settings.nmemApiKey) {
    try {
      const data = await searchNmemViaHttp({
        apiUrl: settings.nmemApiUrl,
        apiKey: settings.nmemApiKey,
        queries,
        limit,
        timeoutMs,
      });
      return {
        status: 'connected',
        via: 'http-fallback',
        memories: data.memories,
        threads: data.threads,
        queryUsed: data.queryUsed,
        reason: '',
      };
    } catch (fallbackErr) {
      lastErr = fallbackErr;
    }
  }

  return {
    status: 'degraded',
    via: settings.nmemMode,
    memories: [],
    threads: [],
    reason: lastErr?.message || 'nMem 暂不可达，已降级为仅页面模式',
  };
}

export async function testNmemConnection(settings) {
  const startedAt = Date.now();
  if (settings.nmemMode === 'off') {
    return { ok: true, mode: 'off', message: '已关闭（仅页面模式）', elapsedMs: 0 };
  }
  if (settings.nmemMode === 'bridge') {
    try {
      const resp = await sendNativeMessageWithTimeout(NATIVE_HOST_NAME, { action: 'ping', timeoutMs: 4000 }, 4500);
      if (resp && resp.ok) {
        return {
          ok: true,
          mode: 'bridge',
          message: `本机轻桥已连通（${resp.mode || 'bridge'} · ${resp.apiHost || ''}）`,
          elapsedMs: Date.now() - startedAt,
        };
      }
      return {
        ok: false,
        mode: 'bridge',
        message: resp?.error || '本机轻桥探测失败',
        elapsedMs: Date.now() - startedAt,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'bridge',
        message: `${err?.message || '未注册本机轻桥'}（请运行 ./bridge/install-bridge.sh 或切到 HTTP 直连）`,
        elapsedMs: Date.now() - startedAt,
      };
    }
  }
  try {
    const data = await searchNmemViaHttp({
      apiUrl: settings.nmemApiUrl,
      apiKey: settings.nmemApiKey,
      queries: ['ducter'],
      limit: 1,
      timeoutMs: 4500,
    });
    return {
      ok: true,
      mode: 'http',
      message: `HTTP 直连已连通（测试命中 ${data.memories.length} 条记忆）`,
      elapsedMs: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      ok: false,
      mode: 'http',
      message: err?.message || 'HTTP 直连失败',
      elapsedMs: Date.now() - startedAt,
    };
  }
}

/**
 * Fetch a target external link in Service Worker and strip HTML to readable plain text.
 * Uses GitHub public REST API when link is a GitHub release/issue/PR for clean, fast text.
 */
export async function fetchLinkReadableContent(rawUrl, timeoutMs = 8000) {
  const parsed = new URL(rawUrl);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('仅支持 http/https 链接');
  }

  if (parsed.hostname === 'github.com') {
    const relMatch = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/releases\/tag\/([^/]+)/);
    if (relMatch) {
      const [, owner, repo, tag] = relMatch;
      const apiUrl = `https://api.github.com/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(tag)}`;
      const res = await fetchWithTimeout(apiUrl, { headers: { Accept: 'application/vnd.github+json' } }, timeoutMs);
      if (res.ok) {
        const rel = await res.json();
        return {
          title: `${owner}/${repo} Release ${rel.tag_name || tag}${rel.name ? `: ${rel.name}` : ''}`,
          excerpt: `发布日期: ${(rel.published_at || '').slice(0, 10)}\n\n${rel.body || ''}`.slice(0, 4200),
          via: 'github-api',
        };
      }
    }
    const issueMatch = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/(issues|pull)\/(\d+)/);
    if (issueMatch) {
      const [, owner, repo, , num] = issueMatch;
      const apiUrl = `https://api.github.com/repos/${owner}/${repo}/issues/${num}`;
      const res = await fetchWithTimeout(apiUrl, { headers: { Accept: 'application/vnd.github+json' } }, timeoutMs);
      if (res.ok) {
        const iss = await res.json();
        return {
          title: `${owner}/${repo}#${num}: ${iss.title || ''}`,
          excerpt: `状态: ${iss.state} | 作者: @${iss.user?.login || ''}\n\n${iss.body || ''}`.slice(0, 4200),
          via: 'github-api',
        };
      }
    }
  }

  const res = await fetchWithTimeout(
    rawUrl,
    { method: 'GET', headers: { Accept: 'text/html, text/plain;q=0.9' } },
    timeoutMs
  );
  if (!res.ok) {
    throw new Error(`抓取链接失败 (HTTP ${res.status})`);
  }
  const contentType = res.headers.get('content-type') || '';
  if (contentType.startsWith('image/')) {
    return { title: parsed.pathname.split('/').pop() || rawUrl, excerpt: `这是一张图片资源（${contentType}），地址：${rawUrl}`, via: 'image' };
  }
  const html = await res.text();
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeBasicEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : parsed.hostname;

  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    title,
    excerpt: decodeBasicEntities(stripped).slice(0, 4000),
    via: 'html',
  };
}

function decodeBasicEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}
