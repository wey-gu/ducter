/**
 * Pure utilities for protecting inline code, versions, mentions, and links
 * during paragraph translation, plus HTML-safe rendering helpers.
 * Shared by background worker and unit tests.
 */

export const PROTECTED_TAGS = new Set([
  'HEAD', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME', 'INPUT', 'TEXTAREA',
  'SELECT', 'OPTION', 'MATH', 'SVG', 'CANVAS', 'AUDIO', 'VIDEO', 'OBJECT',
  'TEMPLATE', 'XMP', 'PRE', 'CODE', 'KBD', 'SAMP', 'VAR', 'TIME', 'BUTTON',
]);

const SKIP_PATTERNS = [
  /^https?:\/\/\S+$/i,
  /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i,
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  /^[vV]?\d+(?:\.\d+){1,3}(?:-[\w.-]+)?$/,
  /^[#@][\w./-]+$/,
  /^[\d.,%+$€¥£:\-/\s]+$/,
];

/**
 * Return true when text is pure code/identifier/punctuation or already mostly Chinese.
 */
export function shouldSkipTranslation(text) {
  const trimmed = String(text || '').trim();
  if (trimmed.length < 4) return true;
  if (SKIP_PATTERNS.some((re) => re.test(trimmed))) return true;
  const latinCount = (trimmed.match(/[A-Za-z]/g) || []).length;
  const cjkCount = (trimmed.match(/[\u4e00-\u9fff]/g) || []).length;
  if (latinCount < 3) return true;
  if (cjkCount > 0 && cjkCount / (cjkCount + latinCount) > 0.45) return true;
  return false;
}

/**
 * Replace inline tokens (backtick code, URLs, version tags) with [[CODE_N]] placeholders
 * so LLM translation cannot corrupt them.
 */
export function maskInlineTokens(text) {
  const tokens = [];
  const add = (val) => {
    const idx = tokens.length;
    tokens.push(val);
    return `[[CODE_${idx}]]`;
  };

  let masked = String(text || '');
  masked = masked.replace(/`[^`]+`/g, (m) => add(m));
  masked = masked.replace(/https?:\/\/[^\s)\]>"']+/g, (m) => add(m));
  return { maskedText: masked, tokens };
}

/**
 * Restore [[CODE_N]] placeholders back to their original protected strings.
 */
export function unmaskInlineTokens(translated, tokens) {
  let out = String(translated || '');
  if (!Array.isArray(tokens) || !tokens.length) return out;
  for (let i = 0; i < tokens.length; i += 1) {
    const re = new RegExp(`\\[\\[CODE_${i}\\]\\]`, 'g');
    out = out.replace(re, () => tokens[i]);
  }
  return out;
}

/**
 * Batch paragraphs into bounded character chunks for fast parallel translation.
 */
export function chunkParagraphs(items, { maxItems = 8, maxChars = 2200 } = {}) {
  const batches = [];
  let current = [];
  let chars = 0;
  for (const item of items || []) {
    const len = String(item.maskedText || item.text || '').length;
    if (current.length > 0 && (current.length >= maxItems || chars + len > maxChars)) {
      batches.push(current);
      current = [];
      chars = 0;
    }
    current.push(item);
    chars += len;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}
