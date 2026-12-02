// A window with the preview PDF the Textreader made (the one ELO clients show), or the PDF itself.
import { documentViewer } from './viewer.js';

export function openPreviewModal({ h, name, base64, note }) {
  const dialog = h('dialog', { class: 'file-modal' });
  const close = () => { dialog.close(); dialog.remove(); };
  const download = () => {
    const link = h('a', { href: URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'application/pdf' })), download: name });
    link.click();
    URL.revokeObjectURL(link.href);
  };
  dialog.append(
    h('h2', {}, name),
    note ? h('p', { class: 'hint' }, note) : null,
    h('div', { class: 'row' }, h('button', { onclick: download }, 'Download'), h('button', { onclick: close }, 'Close')),
    documentViewer({ name, base64 }));
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}
