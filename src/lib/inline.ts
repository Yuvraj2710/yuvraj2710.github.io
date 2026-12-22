// Tiny inline formatter for the content file: escapes HTML, then supports
// *italic* and [text](https://..., mailto:... or #anchor).

const escape = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function inline(text: string): string {
  return escape(text)
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:|#)[^)\s]+)\)/g, (_m, label: string, href: string) => {
      const external = href.startsWith('http');
      return `<a href="${href}"${external ? ' rel="noopener"' : ''}>${label}</a>`;
    })
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

/** Character references for an email address: readable in the browser, a little harder for scrapers. */
export function entities(text: string): string {
  return [...text].map((ch) => `&#${ch.codePointAt(0)};`).join('');
}
