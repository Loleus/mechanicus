// Fits the PAL screen into the viewport (full height; only the touch controls reserve space).

export interface ScreenSource {
  /** Visible part of the 384x272 frame. */
  cropX: number;
  cropY: number;
  width: number;
  height: number;
}

export const FULL_BORDER: ScreenSource = { cropX: 0, cropY: 0, width: 384, height: 272 };
/**
 * Default view (as WOZZLE: no empty top/side border, the floating header lies over the picture):
 * the 320x200 display window plus the open lower border, where the tables print their messages
 * ("GET READY PLAYER 1", bonus counts) with sprites on raster lines 259-270, and a few lines of
 * margin below them so the text never touches the edge of the window.
 */
export const TRIMMED_BORDER: ScreenSource = { cropX: 32, cropY: 32, width: 320, height: 232 };

export interface ScreenLayout {
  /** Top-left of the visible (cropped) image, CSS px. */
  x: number;
  y: number;
  /** CSS px per C64 pixel. */
  scale: number;
  width: number;
  height: number;
}

/**
 * Largest fit keeping the PAL pixel aspect square. It always fills the available height (or width)
 * completely, like WOZZLE; an integer scale is only used when it is practically the same size.
 */
export function computeScreenLayout(
  viewW: number,
  viewH: number,
  src: ScreenSource,
  reservedTop = 0,
  reservedBottom = 0,
): ScreenLayout {
  const availW = Math.max(1, viewW);
  const availH = Math.max(1, viewH - reservedTop - reservedBottom);
  let scale = Math.min(availW / src.width, availH / src.height);
  const snapped = Math.floor(scale);
  if (snapped >= 1 && snapped / scale >= 0.995) scale = snapped;
  scale = Math.max(0.25, scale);
  const width = src.width * scale;
  const height = src.height * scale;
  const x = Math.round((viewW - width) / 2);
  const y = Math.round(reservedTop + (availH - height) / 2);
  return { x, y, scale, width, height };
}
