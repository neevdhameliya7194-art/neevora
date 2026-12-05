// Share or save a picture made in Neevora (lyrics cards, your music recap).
// Android app: the phone's share sheet / gallery (SharePlugin.java).
// Browser: the browser's share sheet where it can share files, else a download.
import { registerPlugin } from '@capacitor/core';
import { IS_ANDROID } from './server.js';

const Native = IS_ANDROID ? registerPlugin('NeevoraShare') : null;

const toDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name + '.png';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function shareImage(blob, { name = 'neevora', text = '', title = 'Share' } = {}) {
  if (Native) return Native.shareImage({ data: await toDataUrl(blob), name, text, title });
  const file = new File([blob], name + '.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file], text });
    } catch (e) {
      if (e?.name === 'AbortError') return; // closed the share sheet
    }
  }
  download(blob, name);
}

export async function saveImage(blob, { name = 'neevora' } = {}) {
  if (Native) return Native.saveImage({ data: await toDataUrl(blob), name });
  download(blob, name);
}

export const canvasBlob = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't make the picture"))), 'image/png'));

// A picture for drawing on a canvas, or null if it can't be used (no CORS).
export function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
    setTimeout(() => resolve(null), 6000);
  });
}
