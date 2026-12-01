import Phaser from 'phaser';
import { observeGameViewport } from './canvasResize';
import { MechanicusScene } from './MechanicusScene';

export function createMechanicusGame(parent: string): Phaser.Game {
  const game = new Phaser.Game({
    // 2D Canvas: one textured quad per frame, no need to wake a WebGL context in Phaser
    // (the optional CRT pass uses its own tiny WebGL canvas).
    type: Phaser.CANVAS,
    parent,
    backgroundColor: '#000000',
    disableContextMenu: true,
    // SID sound is produced by our own WebAudio engine; disable Phaser's idle AudioContext.
    audio: {
      noAudio: true,
    },
    render: {
      pixelArt: true,
      antialias: false,
      roundPixels: false,
      powerPreference: 'low-power',
    },
    // The emulator runs at the PAL rate (50.125 Hz) from accumulated real time; the display loop
    // follows the monitor so flipper input is sampled with minimal latency.
    fps: {
      target: 60,
      smoothStep: false,
    },
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.NO_CENTER,
      width: window.innerWidth,
      height: window.innerHeight,
    },
    input: {
      activePointers: 4,
      touch: {
        capture: true,
      },
    },
    scene: [MechanicusScene],
  });
  game.events.once(Phaser.Core.Events.READY, () => {
    const host = document.getElementById(parent);
    if (!host) return;
    const disconnect = observeGameViewport(game, host);
    game.events.once(Phaser.Core.Events.DESTROY, disconnect);
  });
  return game;
}
