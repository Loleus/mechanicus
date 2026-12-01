export interface LayoutRect { x: number; y: number; width: number; height: number }

/** Fit fixed-aspect artwork into the viewport. Never size the two boards separately. */
export function boardLayout(width: number, height: number, bottomInset = 0) {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const portrait = h > w;
  const top = portrait ? Math.min(44, h * 0.1) : 0;
  const availableHeight = Math.max(1, h - top - Math.max(0, bottomInset));
  // Portrait rearranges two 160x160 frames below the 320x40 HUD,
  // uniformly reduced to 160x20. The HUD is never squeezed into a different aspect.
  const nativeW = portrait ? 160 : 320;
  const nativeH = portrait ? 340 : 200;
  const scale = Math.min(w / nativeW, availableHeight / nativeH);
  const x = (w - nativeW * scale) / 2;
  const y = top + (availableHeight - nativeH * scale) / 2;
  const rect = (rx: number, ry: number, rw: number, rh: number): LayoutRect => ({
    x: x + rx * scale, y: y + ry * scale, width: rw * scale, height: rh * scale,
  });
  return {
    portrait,
    screen: rect(0, 0, nativeW, nativeH),
    hud: portrait ? rect(0, 0, 160, 20) : rect(0, 160, 320, 40),
    targetFrame: portrait ? rect(0, 20, 160, 160) : rect(160, 0, 160, 160),
    playFrame: portrait ? rect(0, 180, 160, 160) : rect(0, 0, 160, 160),
  };
}
