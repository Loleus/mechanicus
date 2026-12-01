// Fits the emulated PAL screen into the viewport (between the header and the touch controls).

export interface ScreenSource {
  /** Visible part of the 384x272 frame. */
  cropX: number;
  cropY: number;
  width: number;
  height: number;
}

export const FULL_BORDER: ScreenSource = { cropX: 0, cropY: 0, width: 384, height: 272 };
/** Trimmed view: 16 px of border left/right, 20 px top/bottom around the 320x200 display. */
export const TRIMMED_BORDER: ScreenSource = { cropX: 16, cropY: 20, width: 352, height: 232 };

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
 * Largest fit keeping the PAL pixel aspect square; snaps to an integer scale when that loses
 * less than 8 % of the size (crisper pixels without the CRT shader).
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
  if (snapped >= 1 && snapped / scale >= 0.92) scale = snapped;
  scale = Math.max(0.25, scale);
  const width = src.width * scale;
  const height = src.height * scale;
  const x = Math.round((viewW - width) / 2);
  const y = Math.round(reservedTop + (availH - height) / 2);
  return { x, y, scale, width, height };
}
