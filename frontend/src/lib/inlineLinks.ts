// Inline hyperlinks in proposal text are stored as markdown-style tokens: [Link Text](https://url)
// Renderers turn them into <a> tags; the editor edits them through LinkableField.

const LINK_TOKEN = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;

export interface InlineLinkRange {
  start: number;
  end: number;
  text: string;
  url: string;
}

const SAFE_SCHEME = /^(https?:|mailto:|tel:)/i;

/** Adds https:// to bare domains and rejects unsafe schemes (javascript:, data:, ...). */
export function normalizeLinkUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (SAFE_SCHEME.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return '';
  return `https://${trimmed.replace(/^\/+/, '')}`;
}

/** Converts link tokens in already HTML-escaped text into anchor tags. */
export function renderInlineLinks(escapedText: string): string {
  return escapedText.replace(LINK_TOKEN, (_match, text: string, url: string) => {
    const href = normalizeLinkUrl(url);
    if (!href) return text;
    return `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  });
}

/** Replaces link tokens with their visible text (used for line-height estimates). */
export function stripInlineLinks(text: string): string {
  return (text || '').replace(LINK_TOKEN, '$1');
}

/** Returns the link token that overlaps the given selection, if any. */
export function findLinkAt(text: string, selStart: number, selEnd: number = selStart): InlineLinkRange | null {
  for (const m of (text || '').matchAll(LINK_TOKEN)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (selStart <= end && selEnd >= start) {
      return { start, end, text: m[1], url: m[2] };
    }
  }
  return null;
}

/** Replaces text[start, end) with a link token. */
export function applyLink(text: string, start: number, end: number, linkText: string, url: string): string {
  const label = linkText.replace(/[[\]\n]/g, '').trim();
  const href = normalizeLinkUrl(url);
  const token = label && href ? `[${label}](${href})` : label;
  return text.slice(0, start) + token + text.slice(end);
}

/** Replaces a link token with its plain visible text. */
export function removeLink(text: string, link: InlineLinkRange): string {
  return text.slice(0, link.start) + link.text + text.slice(link.end);
}
