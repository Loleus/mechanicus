import { useEffect, useRef } from 'react';
import type { HighScoreEntry } from '../data/originalLevels';
import type { WozzleSettings } from '../logic/wozzleEngine';
import { WozzleCrtOverlay } from '../graphics/crtShader';
import { renderIntroRowCanvas } from './WozzleIntroOverlay';

export function WozzleScoresOverlay({ settings, highScores, onClose }: {
  settings: WozzleSettings;
  highScores: HighScoreEntry[];
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 320, 200);
    // Share the original C64 text palette (blue / light blue / purple), not UI colors.
    const row = (text: string, y: number) => ctx.drawImage(renderIntroRowCanvas(text), 0, y);
    row('     HIGHSCORES', 8);
    highScores.slice(0, 8).forEach((entry, index) => {
      const name = entry.name.toUpperCase().slice(0, 11).padEnd(12, ' ');
      const score = String(Math.max(0, Math.floor(entry.score))).padStart(8, ' ');
      row(`${name}${score}`, 38 + index * 18);
    });
    const crt = new WozzleCrtOverlay(host, canvas, {
      enabled: settings.crtEnabled,
      antialiasing: settings.crtAntialiasing,
      colorMode: settings.crtColorMode,
      rasterWidth: settings.crtRasterWidth,
      intensity: settings.crtIntensity,
      c64PixelSize: canvas.getBoundingClientRect().height / 200,
    });
    const resize = new ResizeObserver(() => crt.updateParams({
      c64PixelSize: canvas.getBoundingClientRect().height / 200,
    }));
    resize.observe(canvas);
    crt.render();
    return () => { resize.disconnect(); crt.destroy(); };
  }, [highScores, settings.crtEnabled, settings.crtAntialiasing, settings.crtColorMode,
    settings.crtRasterWidth, settings.crtIntensity]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter' || event.code === 'Space') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  return (
    <div onClick={onClose} role="dialog" aria-modal="true" aria-label="C64 Highscores"
      className="fixed inset-0 z-50 flex cursor-pointer items-center justify-center bg-transparent select-none">
      <div ref={hostRef} className="relative overflow-hidden bg-black"
        style={{ width: 'min(100vw, 160dvh)', aspectRatio: '8 / 5' }}>
        <canvas ref={canvasRef} width={320} height={200}
          aria-label={highScores.map((entry, index) => `${index + 1}. ${entry.name}: ${entry.score}`).join('; ')}
          className="block h-full w-full bg-black" style={{ imageRendering: 'pixelated' }} />
      </div>
    </div>
  );
}
