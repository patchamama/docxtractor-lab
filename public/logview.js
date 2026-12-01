// Colours one log line: errors, warnings, times, and the text that was searched for.
import { escapeHtml } from './markdown.js';

export function colorLog(line, needle) {
  const level = /(\d[EF]\d\d:\d\d:\d\d)|error|fehler|exception|assert/i.test(line) ? 'log-error' : /\dW\d\d:\d\d:\d\d|warn/i.test(line) ? 'log-warn' : '';
  let html = escapeHtml(line).replace(/(\d\d:\d\d:\d\d(\.\d+)?|\d{4}-\d\d-\d\dT[\d:]+)/g, '<span class="log-time">$1</span>');
  if (needle) {
    const pattern = new RegExp(escapeHtml(needle).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    html = html.split(/(<[^>]+>)/).map((part) => (part.startsWith('<') ? part : part.replace(pattern, '<mark>$&</mark>'))).join('');
  }
  return `<span class="${level}">${html}</span>`;
}
