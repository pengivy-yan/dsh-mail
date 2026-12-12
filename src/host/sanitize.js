const MAX_HTML = 500_000

export function htmlToText(html) {
  return String(html)
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Defangs untrusted mail HTML for display inside a sandboxed, CSP-restricted
 * iframe. Remote resources, scripts, forms and event handlers never survive.
 */
export function sanitizeHtml(html) {
  if (typeof html !== 'string' || html.trim() === '') return null
  let out = html.slice(0, MAX_HTML)
  out = out.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
  out = out.replace(/<(script|iframe|frame|frameset|object|embed|link|meta|base|form|input|textarea|button|select|option|video|audio|source|track)\b[^>]*>/gi, '')
  out = out.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  out = out.replace(/\s(?:src|srcset|poster|background)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (match, a, b, c) => {
    const value = String(a ?? b ?? c ?? '').trim()
    return /^data:/i.test(value) ? match : ''
  })
  out = out.replace(/\s(href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (match, attr, a, b, c) => {
    const value = String(a ?? b ?? c ?? '').trim()
    return /^(?:#|mailto:)/i.test(value) ? match : ' href="#"'
  })
  return out
}

export { MAX_HTML }
