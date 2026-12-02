import type Phaser from 'phaser';

/** Resize the backing canvas even when Phaser's PRE_STEP loop is sleeping.
 * CSS and backing dimensions must agree: the CRT canvas fills this same host.
 */
export function observeGameViewport(game: Phaser.Game, host: HTMLElement): () => void {
  const resize = () => {
    if (!game.isBooted || !game.canvas) return;
    const bounds = host.getBoundingClientRect();
    const width = Math.max(1, Math.floor(bounds.width));
    const height = Math.max(1, Math.floor(bounds.height));
    // RESIZE at zoom=1 does not always clear an earlier inline CSS size.
    // Set both axes explicitly so neither canvas can stretch the old viewport.
    game.canvas.style.width = `${width}px`;
    game.canvas.style.height = `${height}px`;
    game.canvas.style.marginLeft = '0px';
    game.canvas.style.marginTop = '0px';
    if (game.scale.width !== width || game.scale.height !== height) {
      // RESIZE mode derives gameSize from parentSize during refresh(). Calling
      // resize() alone leaves parentSize stale and restores the PREVIOUS width.
      game.scale.setParentSize(width, height);
    } else {
      game.scale.updateBounds();
    }
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  return () => observer.disconnect();
}
