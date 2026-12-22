/**
 * A chart image the reader saves themselves.
 *
 * The picture is the wheel only: no name, birth date, time or place is printed
 * on it, and it is a file rather than a URL, so nothing lands in an address bar,
 * in browser history, in sync or in a link preview. It is drawn from the same
 * SVG the chart page renders, so the image cannot disagree with the screen.
 */

import { WHEEL_DARK_VARS } from '../ui/wheel.js';

const SIZE = 660;
const SCALE = 2;

/**
 * The site's symbol face, as a data URL, so the saved image renders its glyphs
 * with the same monochrome font as the page instead of a color emoji fallback.
 * Fetched once per session; an empty string is fine and just falls back.
 */
let symbolFont = '';
export async function symbolFontDataUrl() {
  if (symbolFont) return symbolFont;
  const response = await fetch('/fonts/noto-sans-symbols-2-400-normal.woff2');
  if (!response.ok) return '';
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  symbolFont = `data:font/woff2;base64,${btoa(binary)}`;
  return symbolFont;
}

/** The rendered wheel wrapped in a standalone SVG document, ready to rasterize. */
export function chartImageSvg(wheel, font = '') {
  const inner = String(wheel || '')
    .replace(/^<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '');
  /* Inline SVG on the page takes its colours from styles.css. A standalone
     file has no page, so the dark wheel palette is written into it here. */
  const vars = Object.entries(WHEEL_DARK_VARS).map(([k, v]) => `${k}:${v}`).join(';');
  const face = font
    ? `<style>:root{${vars}}@font-face{font-family:'Noto Sans Symbols 2';src:url('${font}') format('woff2')}text{font-variant-emoji:text}</style>`
    : `<style>:root{${vars}}text{font-variant-emoji:text}</style>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE * SCALE}" height="${SIZE * SCALE}" viewBox="0 0 ${SIZE} ${SIZE}">
  ${face}
  <rect width="${SIZE}" height="${SIZE}" fill="#0a0e1f" />
  ${inner}
</svg>`;
}

/** A file name that is safe on every platform, with no birth data in it. */
export function chartImageName(profile) {
  const slug = String(profile?.name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `cosmoryth-${slug || 'chart'}.png`;
}

/** Share the image when the platform allows it, otherwise save it as a file. */
export async function shareImageBlob(blob, name) {
  const file = new File([blob], name || 'cosmoryth-chart.png', { type: (blob && blob.type) || 'image/png' });
  if (typeof navigator !== 'undefined' && navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
    try {
      await navigator.share({ files: [file], title: 'Cosmoryth chart' });
      return 'shared';
    } catch (e) {
      // Fall through to a download when the share sheet is dismissed or blocked.
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name || 'cosmoryth-chart.png';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'saved';
}

/** Rasterize the SVG in the browser. Rejects when the platform cannot draw it. */
export async function chartImageBlob(svg) {
  const source = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('the wheel could not be drawn'));
      image.src = source;
    });
    const canvas = document.createElement('canvas');
    canvas.width = SIZE * SCALE;
    canvas.height = SIZE * SCALE;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas is unavailable');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('the image could not be encoded');
    return blob;
  } finally {
    URL.revokeObjectURL(source);
  }
}
