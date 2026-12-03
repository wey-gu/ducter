/**
 * Incremental partial-JSON parser for SSE streaming LLM outputs.
 * Auto-closes open strings, arrays, and objects so UI cards can render live
 * while the model is still streaming tokens.
 */

/**
 * Attempt to parse a possibly-incomplete JSON object prefix.
 * Returns the parsed object if recoverable, otherwise null.
 * @param {string} raw
 * @returns {object | null}
 */
export function parsePartialJsonObject(raw) {
  let text = String(raw || '').trim();
  if (!text) return null;

  if (text.startsWith('```')) {
    const nl = text.indexOf('\n');
    if (nl === -1) return null;
    text = text.slice(nl + 1).trim();
  }
  const start = text.indexOf('{');
  if (start === -1) return null;
  text = text.slice(start);

  try {
    const done = JSON.parse(text);
    if (done && typeof done === 'object' && !Array.isArray(done)) return done;
  } catch {
    // Continue to partial close
  }

  const stack = [];
  let inString = false;
  let escaped = false;
  let out = '';

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        out += '\\r';
      } else if (ch === '\t') {
        out += '\\t';
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') {
        inString = true;
        out += ch;
      } else if (ch === '{') {
        stack.push('}');
        out += ch;
      } else if (ch === '[') {
        stack.push(']');
        out += ch;
      } else if (ch === '}' || ch === ']') {
        if (stack.length && stack[stack.length - 1] === ch) {
          stack.pop();
        }
        out += ch;
      } else {
        out += ch;
      }
    }
  }

  if (escaped) {
    out = out.slice(0, -1);
  }
  if (inString) {
    out += '"';
  }

  const closeWithStack = (candidate) => {
    const s = [];
    let str = false;
    let esc = false;
    for (let i = 0; i < candidate.length; i += 1) {
      const c = candidate[i];
      if (str) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') str = false;
      } else if (c === '"') str = true;
      else if (c === '{') s.push('}');
      else if (c === '[') s.push(']');
      else if (c === '}' || c === ']') {
        if (s.length && s[s.length - 1] === c) s.pop();
      }
    }
    return candidate + s.reverse().join('');
  };

  let trimmed = out.trimEnd();
  for (let attempt = 0; attempt < 6; attempt += 1) {
    let cand = trimmed.replace(/,\s*$/, '');
    if (/:\s*$/.test(cand)) {
      cand = `${cand}null`;
    }
    if (/([{,]\s*"(?:[^"\\]|\\.)*")\s*$/.test(cand)) {
      cand = cand.replace(/([{,])\s*"(?:[^"\\]|\\.)*"\s*$/, '$1').replace(/,\s*$/, '');
    }
    cand = cand.replace(/([:,\[]\s*)(?:t|tr|tru|f|fa|fal|fals|n|nu|nul|-)\s*$/, '$1null');

    try {
      const parsed = JSON.parse(closeWithStack(cand));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      const lastComma = trimmed.lastIndexOf(',');
      const lastBrace = trimmed.lastIndexOf('{');
      const lastBracket = trimmed.lastIndexOf('[');
      const cut = Math.max(lastComma, lastBrace, lastBracket);
      if (cut <= 0) break;
      trimmed = trimmed.slice(0, cut).trimEnd();
    }
  }

  return null;
}
