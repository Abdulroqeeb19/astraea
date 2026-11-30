/**
 * A chart image the reader saves themselves.
 *
 * The picture is the wheel only: no name, birth date, time or place is printed
 * on it, and it is a file rather than a URL, so nothing lands in an address bar,
 * in browser history, in sync or in a link preview. It is drawn from the same
 * SVG the chart page renders, so the image cannot disagree with the screen.
 */

const SIZE = 660;
const SCALE = 2;

/** The rendered wheel wrapped in a standalone SVG document, ready to rasterize. */
export function chartImageSvg(wheel) {
  const inner = String(wheel || '')
    .replace(/^<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE * SCALE}" height="${SIZE * SCALE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <rect width="${SIZE}" height="${SIZE}" fill="#07060d" />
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
  return `astraea-${slug || 'chart'}.png`;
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
