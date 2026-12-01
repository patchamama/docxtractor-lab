// Small Markdown renderer for the bundled documentation. All text is escaped first.
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Syntax highlighting for JSON, XML and shell snippets. Input is raw text, output is safe HTML.
export function highlight(code, language = '') {
  const text = escapeHtml(code);
  if (language === 'xml') {
    return text.replace(/(&lt;!--[\s\S]*?--&gt;)|(&lt;\/?[\w:.?!-]+|\??\/?&gt;)|([\w:-]+)(=)(&quot;.*?&quot;)/g, (m, comment, tag, attr, eq, value) => {
      if (comment) return `<span class="t-com">${comment}</span>`;
      if (tag) return `<span class="t-tag">${tag}</span>`;
      return `<span class="t-key">${attr}</span>${eq}<span class="t-str">${value}</span>`;
    });
  }
  if (language === 'json') {
    return text.replace(/(&quot;(?:(?!&quot;).)*?&quot;)(\s*:)?|\b(-?\d+(?:\.\d+)?|true|false|null)\b/g, (m, str, colon, literal) => {
      if (str) return colon ? `<span class="t-key">${str}</span>${colon}` : `<span class="t-str">${str}</span>`;
      return `<span class="t-num">${literal}</span>`;
    });
  }
  if (['bash', 'sh', 'powershell', 'ini', 'env', 'sql', 'text', ''].includes(language)) {
    return text.replace(/(^|\n)(\s*#[^\n]*)/g, '$1<span class="t-com">$2</span>');
  }
  return text;
}

function inline(text) {
  // Code spans are set aside first so their asterisks cannot break emphasis.
  const spans = [];
  const protectedText = escapeHtml(text).replace(/`([^`]+)`/g, (_, code) => `\u0000${spans.push(code) - 1}\u0000`);
  return protectedText
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\u0000(\d+)\u0000/g, (_, index) => `<code>${spans[Number(index)]}</code>`);
}

export function renderMarkdown(source) {
  const lines = source.replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^```(\w*)/);
    if (fence) {
      const body = [];
      for (i += 1; i < lines.length && !lines[i].startsWith('```'); i += 1) body.push(lines[i]);
      i += 1;
      out.push(fence[1] === 'mermaid'
        ? `<div class="mermaid">${escapeHtml(body.join('\n'))}</div>`
        : `<pre><code>${highlight(body.join('\n'), fence[1])}</code></pre>`);
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)/);
    if (heading) {
      out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
      i += 1;
      continue;
    }
    if (line.startsWith('|') && /^\|?\s*:?-{3,}/.test(lines[i + 1] ?? '')) {
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].startsWith('|'); i += 1) rows.push(cells(lines[i]));
      out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    const list = line.match(/^(-|\d+\.)\s+/);
    if (list) {
      const ordered = list[1] !== '-';
      const pattern = ordered ? /^\d+\.\s+/ : /^-\s+/;
      const items = [];
      for (; i < lines.length && pattern.test(lines[i]); i += 1) items.push(`<li>${inline(lines[i].replace(pattern, ''))}</li>`);
      out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
      continue;
    }
    if (line.startsWith('> ')) {
      out.push(`<blockquote>${inline(line.slice(2))}</blockquote>`);
      i += 1;
      continue;
    }
    if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    i += 1;
  }
  return out.join('\n');
}
