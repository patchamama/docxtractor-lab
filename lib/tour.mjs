// Guided tour: pure helpers for the step report and for reading the workflow state.

const escape = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Only plain screenshot names are served or linked, never a path.
export const tourFile = (name) => (/^[\w-]{1,60}\.(png|json|html)$/.test(String(name)) ? String(name) : null);

// Person tasks that were entered and not left yet: where the workflow is waiting.
export function openTasks(flow) {
  return flow.nodes
    .filter((n) => n.type === 2 && n.enterDateIso && !n.exitDateIso)
    .map((n) => ({ flowId: flow.id, nodeId: n.id, name: n.name, user: n.userName ?? '' }));
}

export function reportHtml({ title, language = 'en', startedAt, steps }) {
  const cards = steps.map((step, i) => `  <article>
    <header><span class="n">${i + 1}</span><h2>${escape(step.title)}</h2><time>${escape(step.time)}</time></header>
    <p>${escape(step.text)}</p>
    ${step.facts?.length ? `<dl>${step.facts.map(([k, v]) => `<dt>${escape(k)}</dt><dd>${escape(v)}</dd>`).join('')}</dl>` : ''}
    ${step.image ? `<img src="${escape(step.image)}" alt="${escape(step.title)}" loading="lazy">` : ''}
  </article>`).join('\n');
  return `<!doctype html>
<html lang="${escape(language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>
:root { --bg: #f5f6f8; --card: #fff; --text: #1c2430; --muted: #66707e; --line: #dde1e7; --accent: #1565c0; }
@media (prefers-color-scheme: dark) { :root { --bg: #12161c; --card: #1b212a; --text: #e4e8ee; --muted: #98a3b3; --line: #303947; --accent: #6cb0ff; } }
body { margin: 0; padding: 16px; background: var(--bg); color: var(--text); font: 15px/1.5 system-ui, sans-serif; }
main { max-width: 1100px; margin: 0 auto; }
h1 { font-size: 22px; } h2 { font-size: 17px; margin: 0; flex: 1; }
article { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 14px; margin: 14px 0; }
header { display: flex; gap: 10px; align-items: center; }
.n { background: var(--accent); color: #fff; border-radius: 99px; min-width: 28px; height: 28px; display: grid; place-items: center; font-weight: 700; }
time, dt { color: var(--muted); }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 14px; margin: 8px 0; font-size: 13px; }
dd { margin: 0; font-family: ui-monospace, Consolas, monospace; word-break: break-word; }
img { max-width: 100%; border: 1px solid var(--line); border-radius: 6px; margin-top: 8px; }
</style>
</head>
<body>
<main>
  <h1>${escape(title)}</h1>
  <p class="hint">${escape(startedAt)}</p>
${cards}
</main>
</body>
</html>
`;
}
