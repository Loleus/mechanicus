import Phaser from 'phaser';
import { observeGameViewport } from './canvasResize';
import { WozzleScene } from './WozzleScene';

export function createWozzleGame(parent: string): Phaser.Game {
  const game = new Phaser.Game({
    // 2D Canvas avoids waking discrete GPUs & heavy WebGL contexts for a crisp 8x8 tile board
    type: Phaser.CANVAS,
    parent,
    backgroundColor: '#05070d',
    disableContextMenu: true,
    // We synthesize SID sound via our own WebAudio engine; disable Phaser's idle AudioContext
    audio: {
      noAudio: true,
    },
    render: {
      pixelArt: true,
      antialias: false,
      roundPixels: true,
      powerPreference: 'low-power',
    },
    // Cap at 30 FPS — plenty for 20Hz C64 cursor & 140ms rotation tweens while halving/quartering CPU on 60–144Hz screens
    fps: {
      target: 30,
      limit: 30,
      smoothStep: false,
    },
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.NO_CENTER,
      width: window.innerWidth,
      height: window.innerHeight,
    },
    input: {
      activePointers: 3,
      touch: {
        capture: true,
      },
    },
    scene: [WozzleScene],
  });
  game.events.once(Phaser.Core.Events.READY, () => {
    const host = document.getElementById(parent);
    if (!host) return;
    const disconnect = observeGameViewport(game, host);
    game.events.once(Phaser.Core.Events.DESTROY, disconnect);
  });
  return game;
}
