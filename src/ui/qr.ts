// QR codes for join links (Phone + Phone, Party). The encoder is loaded on
// demand so it stays out of the main bundle.
import { h } from './dom';
import { tr } from '../core/text';

export function qrSvg(text: string, size = 220): HTMLElement {
  const box = h('div', { class: 'qr', role: 'img', 'aria-label': tr('QR code with the join link'), style: `width:${size + 16}px;height:${size + 16}px` });
  import('qrcode-generator').then(({ default: qrcode }) => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    const quiet = 2;
    const total = n + quiet * 2;
    let path = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) if (q.isDark(r, c)) path += `M${c + quiet},${r + quiet}h1v1h-1z`;
    }
    box.innerHTML = `<svg viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#fff"/><path d="${path}" fill="#050611"/></svg>`;
  }).catch(() => { box.textContent = text; });
  return box;
}

/** Link to this app with a hash route, safe for sharing. */
export const appLink = (hashPath: string) => `${location.origin}${location.pathname}#${hashPath}`;
