import Phaser from 'phaser';
import { boardLayout, type LayoutRect } from './boardLayout';
import {
  ACCESS_CODES,
  STAGE_PROGRESSION,
  type AccessCodeEntry,
  type HighScoreEntry,
} from '../data/originalLevels';
import { C64_PALETTE, THEME_PALETTES } from '../data/originalTilesets';
import {
  CELL_COUNT,
  DIR_DOWN,
  DIR_LEFT,
  DIR_RIGHT,
  DIR_UP,
  GRID_SIZE,
  NORMAL_FRAMES_PER_TICK,
  SHUFFLE_FRAMES,
  TIMER_MAX_TICKS,
  TIMER_SEGMENTS,
  TIMER_STEPS_PER_SEGMENT,
  applyFireAction,
  buildBonusBoard,
  buildMirroredTarget,
  checkAndClearBonusMatches,
  checkNormalVictory,
  clearAllProgress,
  createDefaultProgress,
  getAccessCodeAfterBonus,
  getBonusPattern,
  getStageInfo,
  isStageUnlocked,
  loadHighScores,
  loadLevelBank,
  loadLevelSource,
  saveLevelSource,
  loadPlayerName,
  loadProgress,
  loadSettings,
  lookupAccessCode,
  recordHighScore,
  resetLevelBank,
  rotateCCW,
  saveLevelBank,
  savePlayerName,
  saveProgress,
  saveSettings,
  scrambleBoard,
  scrambleFrames,
  type RotationEffect,
  type WozzleProgress,
  type WozzleSettings,
} from '../logic/wozzleEngine';
import { sidAudio, type WozzleMusicTrack } from '../audio/sidAudio';
import { WozzleCrtOverlay } from '../graphics/crtShader';
import {
  c64BoardFrameKey,
  c64DigitKey,
  c64HudPanelKey,
  c64ScreenKey,
  c64TileKey,
  c64TimeSegKey,
  cursorFrameKey,
  generateWozzleTextures,
  hdTileKey,
} from './textureFactory';
import {
  INDUSTRIAL_PALETTES,
  ensureHdIndustrialTextures,
  hdBoardFrameKey,
  hdHudPanelKey,
  hdScreenKey,
} from './hdIndustrialTextures';
import {
  wozzleBridge,
  type BannerInfo,
  type WozzleCommand,
  type WozzleMode,
  type WozzleSnapshot,
} from './WozzleBridge';

interface BoardRect {
  x: number;
  y: number;
  size: number;
  cellSize: number;
}

export class WozzleScene extends Phaser.Scene {
  private levels: number[][] = [];
  private levelSource: number[][] = [];
  private testDraft: { board: number[]; dirty: boolean; stageIndex: number } | null = null;
  private highScores: HighScoreEntry[] = [];
  private playerName = 'YOUR NAME';
  private settings: WozzleSettings = loadSettings();
  private savedProgress: WozzleProgress = createDefaultProgress();
  private completedLevels = 0;
  private completedBonuses = 0;

  private mode: WozzleMode = 'title';
  private stageIndex = 0; // 0..118
  private themeIndex = 0;
  private score = 0;
  private lives = 3;
  private shuffleFramesLeft = 0;
  private shuffle: ReturnType<typeof scrambleFrames> | null = null;
  private timerTicks = TIMER_MAX_TICKS;
  private frameAccumulatorMs = 0;
  private framesUntilTick = NORMAL_FRAMES_PER_TICK;

  private moveHistory: Array<{ board: number[]; effects: RotationEffect[] }> = [];
  private playBoard: number[] = new Array<number>(CELL_COUNT).fill(0);
  private solvedBoard: number[] = new Array<number>(CELL_COUNT).fill(0);
  private targetDisplayBoard: number[] = new Array<number>(CELL_COUNT).fill(0);
  private isBonus = false;
  private currentBonusIndex = 0;

  private cursorX = 0;
  private cursorY = 0;
  private cursorAnimFrame = 0;
  private cursorAnimAccumMs = 0;

  // Editor state ($1986-$198A, $1404-$1405)
  private isTestPlay = false;
  private editorReturnStageIndex = 0;
  private editorBufferPiece = 0;
  private editorLevelClipboard: number[] | null = null;
  private editorDirty = false;
  private editorToolbarHeight = 0;
  private editorBrushMask: number | null = null;

  private banner: BannerInfo | null = null;
  private pendingAfterBanner: (() => void) | null = null;
  private lastAccessCodeUnlocked: AccessCodeEntry | null = null;
  private drainPointsCount = 0;
  private drainAccumMs = 0;

  // Phaser Display Objects
  private bgGfx!: Phaser.GameObjects.Graphics;
  private frameGfx!: Phaser.GameObjects.Graphics;
  private hintGfx!: Phaser.GameObjects.Graphics;
  private hudGfx!: Phaser.GameObjects.Graphics;
  private playSprites: Phaser.GameObjects.Image[] = [];
  private targetSprites: Phaser.GameObjects.Image[] = [];
  private cursorSprite!: Phaser.GameObjects.Image;
  private cursorBoxGfx!: Phaser.GameObjects.Graphics;
  private playLabel!: Phaser.GameObjects.Text;
  private targetLabel!: Phaser.GameObjects.Text;
  private hudLevelText!: Phaser.GameObjects.Text;
  private hudScoreText!: Phaser.GameObjects.Text;
  private hudLivesText!: Phaser.GameObjects.Text;
  private hudTimerLabel!: Phaser.GameObjects.Text;
  private bonusFrameGfx!: Phaser.GameObjects.Graphics;

  // Authentic C64 Screen & HUD Sprites ($3800-$3BE7 + $2000-$2FFF charsets)
  private c64ScreenSprite!: Phaser.GameObjects.Image;
  private c64HudSprite!: Phaser.GameObjects.Image;
  private c64PlayFrameSprite!: Phaser.GameObjects.Image;
  private c64TargetFrameSprite!: Phaser.GameObjects.Image;
  private c64RoundDigits: Phaser.GameObjects.Image[] = [];
  private c64ScoreDigits: Phaser.GameObjects.Image[] = [];
  private c64LivesDigits: Phaser.GameObjects.Image[] = [];
  private c64TimeSegSprites: Phaser.GameObjects.Image[] = [];
  private c64LastTimeFills: number[] = new Array<number>(TIMER_SEGMENTS).fill(-1);
  private c64LastTimeTheme = -1;
  private c64LastHudKey = '';
  private c64HudGeom = { x: 0, y: 0, scale: 1 };

  private playRect: BoardRect = { x: 0, y: 0, size: 256, cellSize: 32 };
  private targetRect: BoardRect = { x: 0, y: 0, size: 256, cellSize: 32 };
  private isPortrait = false;

  private unsubCommand: (() => void) | null = null;
  private keydownHandler: ((e: KeyboardEvent) => void) | null = null;
  private visibilityHandler: (() => void) | null = null;
  private postRenderHandler: (() => void) | null = null;
  private crtOverlay: WozzleCrtOverlay | null = null;
  private readonly sceneAudioToken = {};

  // Power management & HUD text caching
  private uiPaused = false;
  private visibilityPaused = false;
  private justResumedFromPause = false;
  private pendingSleepAfterFrame = false;
  private hudLastLvl = '';
  private hudLastScore = '';
  private hudLastLives = '';
  private hudLastColor = '';
  private hudLastFontSize = -1;
  private hudLastLayoutKey = '';
  private barGeom = { x: 0, y: 0, w: 0, h: 0 };

  constructor() {
    super('WozzleScene');
  }

  public create(): void {
    sidAudio.registerScene(this.sceneAudioToken);
    this.levels = loadLevelBank();
    this.levelSource = loadLevelSource();
    this.highScores = loadHighScores();
    this.playerName = loadPlayerName();
    this.settings = loadSettings();
    this.savedProgress = loadProgress();
    this.score = this.savedProgress.score;
    this.lives = this.savedProgress.lives;
    this.completedLevels = this.savedProgress.completedLevels;
    this.completedBonuses = this.savedProgress.completedBonuses;
    if (this.savedProgress.updatedAt > 0 && this.savedProgress.playerName) {
      this.playerName = this.savedProgress.playerName;
    }
    sidAudio.setAudioConfig(
      this.settings.soundEnabled,
      this.settings.musicEnabled,
      this.settings.sfxEnabled,
      this.settings.sidProfile,
    );

    generateWozzleTextures(this);

    this.bgGfx = this.add.graphics().setDepth(0);
    this.c64ScreenSprite = this.add
      .image(0, 0, c64ScreenKey(0))
      .setOrigin(0, 0)
      .setDepth(1)
      .setVisible(false);
    this.c64HudSprite = this.add
      .image(0, 0, c64HudPanelKey(0))
      .setOrigin(0, 0)
      .setDepth(1)
      .setVisible(false);
    this.c64PlayFrameSprite = this.add
      .image(0, 0, c64BoardFrameKey(0))
      .setOrigin(0, 0)
      .setDepth(1)
      .setVisible(false);
    this.c64TargetFrameSprite = this.add
      .image(0, 0, c64BoardFrameKey(0))
      .setOrigin(0, 0)
      .setDepth(1)
      .setVisible(false);

    for (let i = 0; i < 3; i++) {
      this.c64RoundDigits.push(
        this.add.image(0, 0, c64DigitKey(0, 0)).setOrigin(0, 0).setDepth(22).setVisible(false),
      );
    }
    for (let i = 0; i < 5; i++) {
      this.c64ScoreDigits.push(
        this.add.image(0, 0, c64DigitKey(0, 0)).setOrigin(0, 0).setDepth(22).setVisible(false),
      );
    }
    for (let i = 0; i < 3; i++) {
      this.c64LivesDigits.push(
        this.add.image(0, 0, c64DigitKey(0, 0)).setOrigin(0, 0).setDepth(22).setVisible(false),
      );
    }
    for (let i = 0; i < TIMER_SEGMENTS; i++) {
      this.c64TimeSegSprites.push(
        this.add.image(0, 0, c64TimeSegKey(0, 8)).setOrigin(0, 0).setDepth(22).setVisible(false),
      );
    }

    this.frameGfx = this.add.graphics().setDepth(2);
    this.bonusFrameGfx = this.add.graphics().setDepth(4);
    this.hintGfx = this.add.graphics().setDepth(12);
    this.cursorBoxGfx = this.add.graphics().setDepth(15);
    this.hudGfx = this.add.graphics().setDepth(20);

    // Create 64 sprites for Playable board and 64 sprites for Target board
    for (let i = 0; i < CELL_COUNT; i++) {
      const pImg = this.add.image(0, 0, c64TileKey(0, 0)).setDepth(6);
      this.playSprites.push(pImg);
      const tImg = this.add.image(0, 0, c64TileKey(0, 0)).setDepth(6);
      this.targetSprites.push(tImg);
    }

    this.cursorSprite = this.add.image(0, 0, cursorFrameKey(0)).setDepth(18);

    const labelStyle: Phaser.Types.GameObjects.Text.TextStyle = {
      fontFamily: '"Press Start 2P", "Courier New", monospace',
      fontSize: '10px',
      color: '#94a3b8',
      letterSpacing: 1,
    };
    this.playLabel = this.add.text(0, 0, 'PLAY', labelStyle).setOrigin(0.5, 1).setDepth(10);
    this.targetLabel = this.add.text(0, 0, 'TARGET (MIRROR)', labelStyle).setOrigin(0.5, 1).setDepth(10);

    const hudStyle: Phaser.Types.GameObjects.Text.TextStyle = {
      fontFamily: '"Press Start 2P", "Courier New", monospace',
      fontSize: '12px',
      color: '#edf171',
    };
    this.hudLevelText = this.add.text(0, 0, 'LVL 001', hudStyle).setDepth(22);
    this.hudScoreText = this.add.text(0, 0, 'SCR 00000', hudStyle).setDepth(22);
    this.hudLivesText = this.add.text(0, 0, 'LIV 003', hudStyle).setDepth(22);
    this.hudTimerLabel = this.add
      .text(0, 0, 'TIME', {
        fontFamily: '"Press Start 2P", "Courier New", monospace',
        fontSize: '9px',
        color: '#94a3b8',
      })
      .setDepth(22);

    // Direct pointer/touch interaction on the playable board
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      sidAudio.unlock();
      if (this.uiPaused) return;
      if (this.mode !== 'playing' && this.mode !== 'editor') return;
      const cell = this.pointerToPlayCell(pointer.x, pointer.y);
      if (!cell) return;
      this.cursorX = cell.x;
      this.cursorY = cell.y;
      if (this.mode === 'playing') {
        this.performPlayFire();
      } else if (this.mode === 'editor') {
        if (this.editorBrushMask !== null) {
          this.setEditorCell(cell.x, cell.y, this.editorBrushMask);
        } else {
          this.cycleEditorCell();
        }
      }
      this.updateCursorVisuals();
      this.emitState();
    });

    // Hovering over a tile during active play immediately highlights it and shows neighbor hints
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (this.uiPaused || this.visibilityPaused) return;
      if (this.mode !== 'playing') {
        if (this.game.canvas.style.cursor !== '') {
          this.game.canvas.style.cursor = '';
        }
        return;
      }
      if (pointer.wasTouch) return;
      const cell = this.pointerToPlayCell(pointer.x, pointer.y);
      const nextCursor = cell ? 'pointer' : '';
      if (this.game.canvas.style.cursor !== nextCursor) {
        this.game.canvas.style.cursor = nextCursor;
      }
      if (!cell) return;
      if (cell.x !== this.cursorX || cell.y !== this.cursorY) {
        this.cursorX = cell.x;
        this.cursorY = cell.y;
        this.updateCursorVisuals();
        this.emitState();
      }
    });

    // Keyboard input (game + 100% original C64 WOZZEDIT shortcuts)
    this.keydownHandler = (e: KeyboardEvent) => this.handleKeyDown(e);
    window.addEventListener('keydown', this.keydownHandler);

    // Pause rendering & audio completely when tab is hidden
    this.visibilityHandler = () => {
      this.visibilityPaused = document.hidden;
      sidAudio.setBackgroundPaused(this.visibilityPaused);
      this.syncLoopPowerState(false);
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);

    // Attach lightweight on-demand WebGL CRT raster shader overlay (renders only on POST_RENDER)
    const canvasParent = this.game.canvas?.parentElement;
    if (canvasParent && this.game.canvas) {
      this.crtOverlay = new WozzleCrtOverlay(canvasParent, this.game.canvas, {
        enabled: this.settings.crtEnabled,
        antialiasing: this.settings.crtAntialiasing,
        colorMode: this.settings.crtColorMode,
        rasterWidth: this.settings.crtRasterWidth,
        intensity: this.settings.crtIntensity,
      });
    }

    // Render CRT post-process & sleep game loop right after the final frame renders when idle
    this.postRenderHandler = () => {
      this.crtOverlay?.render();
      if (this.pendingSleepAfterFrame && !this.shouldLoopRun()) {
        this.pendingSleepAfterFrame = false;
        if (this.game.loop.running) {
          this.game.loop.sleep();
        }
      }
    };
    this.game.events.on(Phaser.Core.Events.POST_RENDER, this.postRenderHandler);

    // Finish all ScaleManager listeners (camera/renderer resize) before waking.
    // wake() ticks synchronously; doing it inside the resize event can render
    // the CRT overlay with the previous viewport and then immediately sleep.
    this.scale.on('resize', () => {
      this.relayout();
      requestAnimationFrame(() => {
        if (this.sys.isActive()) this.syncLoopPowerState(true);
      });
    });

    // Bridge subscription
    wozzleBridge.registerLevelBankGetter(() => this.copyLevelBankForExport());
    this.unsubCommand = wozzleBridge.onCommand((cmd) => this.handleCommand(cmd));

    // Load current progress level (or Level 1) as background demo on title screen + queue authentic title SID track
    this.loadStageForTitlePreview(this.savedProgress.stageIndex);
    sidAudio.playMusic('title');
    this.relayout();
    this.emitState();

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.cleanup();
    });
    this.events.once(Phaser.Scenes.Events.DESTROY, () => {
      this.cleanup();
    });
  }

  private cleanup(): void {
    if (this.unsubCommand) {
      this.unsubCommand();
      this.unsubCommand = null;
    }
    if (this.keydownHandler) {
      window.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = null;
    }
    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.postRenderHandler) {
      this.game.events.off(Phaser.Core.Events.POST_RENDER, this.postRenderHandler);
      this.postRenderHandler = null;
    }
    if (this.crtOverlay) {
      this.crtOverlay.destroy();
      this.crtOverlay = null;
    }
    sidAudio.unregisterScene(this.sceneAudioToken);
  }

  private desiredMusicForCurrentMode(): WozzleMusicTrack {
    switch (this.mode) {
      case 'title':
        return 'title';
      case 'shuffling':
      case 'playing':
      case 'draining':
        return this.isBonus ? 'bonus' : 'game';
      case 'editor':
        return 'game';
      case 'victory':
        return 'highscore';
      case 'gameover':
        return 'timeout';
      case 'banner':
        if (this.banner?.kind === 'bonus_intro') return 'bonus_intro';
        if (this.banner?.kind === 'access_code') return 'bonus';
        if (this.banner?.kind === 'level_complete') return 'game';
        if (this.banner?.kind === 'timeout') return 'timeout';
        return 'title';
    }
  }

  private shouldLoopRun(): boolean {
    if (this.visibilityPaused || this.uiPaused) return false;
    return this.mode === 'shuffling' || this.mode === 'playing' || this.mode === 'draining' || this.mode === 'editor';
  }

  private syncLoopPowerState(renderOneFrameIfIdle = true): void {
    if (this.shouldLoopRun()) {
      this.pendingSleepAfterFrame = false;
      if (!this.game.loop.running) {
        this.game.loop.wake();
      }
    } else {
      if (this.visibilityPaused) {
        this.pendingSleepAfterFrame = false;
        if (this.game.loop.running) {
          this.game.loop.sleep();
        }
      } else if (renderOneFrameIfIdle) {
        // Wake briefly to flush the updated canvas (e.g. title background / banner / resize), then sleep
        this.pendingSleepAfterFrame = true;
        if (!this.game.loop.running) {
          this.game.loop.wake();
        }
      } else {
        this.pendingSleepAfterFrame = false;
        if (this.game.loop.running) {
          this.game.loop.sleep();
        }
      }
    }
  }

  public update(_time: number, delta: number): void {
    if (this.visibilityPaused || this.uiPaused) return;
    let dt = Math.min(delta, 100);
    if (this.justResumedFromPause) {
      this.justResumedFromPause = false;
      dt = 0;
    }

    // Animate original 16-frame C64 cursor sprite ONLY during active play or editing (never in menu/banners)
    if (this.mode === 'playing' || this.mode === 'editor') {
      this.cursorAnimAccumMs += dt;
      if (this.cursorAnimAccumMs >= 50) {
        this.cursorAnimAccumMs %= 50;
        this.cursorAnimFrame = (this.cursorAnimFrame + 1) & 15;
        this.cursorSprite.setTexture(cursorFrameKey(this.cursorAnimFrame));
      }
    }

    // A single PAL accumulator preserves the exact shuffle -> timer boundary,
    // including leftover frames within a 30 FPS render update.
    if (this.mode === 'shuffling' || this.mode === 'playing') {
      this.frameAccumulatorMs += dt;
      let changed = false;
      while (this.frameAccumulatorMs >= 20) {
        this.frameAccumulatorMs -= 20;
        if (this.mode === 'shuffling') {
          const frame = this.shuffle!.next();
          if (!frame.done && frame.value.effects.length > 0) {
            this.playBoard = frame.value.board;
            this.cursorX = frame.value.x;
            this.cursorY = frame.value.y;
            this.refreshAllTileTextures();
            this.animateRotationEffects(frame.value.effects);
          }
          // Generator returns on the next call; count yielded frames explicitly.
          if (--this.shuffleFramesLeft === 0) {
            this.shuffle = null;
            this.mode = 'playing';
            this.cursorX = this.cursorY = 0;
            this.updateCursorVisuals();
            this.emitState();
          }
          continue;
        }
        if (this.settings.trainer.infiniteTime) continue;
        if (--this.framesUntilTick > 0) continue;
        this.framesUntilTick = this.currentFramesPerTick();
        // $0F9B checks the already-empty bar: interval 249 triggers Timeout.
        if (this.timerTicks === 0) {
          this.handleTimeOut();
          return;
        }
        this.timerTicks--;
        changed = true;
      }
      if (changed) this.drawTimeBarOnly();
    }

    // Timer drain into score after completing a normal level ($0FFF-$100C: 1 PAL frame = 20ms per tick)
    if (this.mode === 'draining') {
      this.drainAccumMs += dt;
      let drained = false;
      while (this.drainAccumMs >= 20) {
        this.drainAccumMs -= 20;
        if (this.timerTicks > 0) {
          this.timerTicks--;
          this.score++;
          this.drainPointsCount++;
          drained = true;
          if (this.drainPointsCount % 3 === 0) {
            sidAudio.sfxScoreTick(this.drainPointsCount);
          }
        } else {
          this.drawHud();
          this.finishLevelCompleteDrain();
          return;
        }
      }
      if (drained) {
        this.drawHud();
      }
    }
  }

  private currentFramesPerTick(): number {
    if (!this.isBonus) return NORMAL_FRAMES_PER_TICK; // 30 PAL frames/tick = 149.4s
    // Authentic C64 $0FEE=1 * 2 frames/loop = 2 PAL frames/tick (~10s) vs comfortable mode (~20s)
    return this.settings.authenticBonusSpeed ? 2 : 4;
  }

  private handleCommand(cmd: WozzleCommand): void {
    sidAudio.unlock();
    switch (cmd.type) {
      case 'start_game': {
        if (cmd.playerName !== undefined) {
          this.playerName = savePlayerName(cmd.playerName);
        }
        sidAudio.sfxStart();
        this.isTestPlay = false;
        this.lastAccessCodeUnlocked = null;
        const requestedStage = Math.max(
          0,
          Math.min(STAGE_PROGRESSION.length - 1, cmd.stageIndex ?? this.savedProgress.stageIndex),
        );
        // Enforce unlock boundary unless starting via explicit access code (cmd.resumeProgress === false/undefined with code)
        const targetStage =
          cmd.resumeProgress && !isStageUnlocked(requestedStage, this.savedProgress)
            ? this.savedProgress.maxUnlockedStageIndex
            : requestedStage;

        const isContinuingActiveRun =
          Boolean(cmd.resumeProgress) &&
          targetStage === this.savedProgress.stageIndex &&
          this.savedProgress.score > 0;

        if (isContinuingActiveRun) {
          this.stageIndex = targetStage;
          this.score = this.savedProgress.score;
          this.lives = Math.max(1, this.savedProgress.lives);
          this.completedLevels = this.savedProgress.completedLevels;
          this.completedBonuses = this.savedProgress.completedBonuses;
        } else {
          // Starting fresh from 0 points (e.g. after Game Over, choosing another unlocked level, or fresh run)
          this.stageIndex = targetStage;
          this.score = 0;
          this.lives = 3;
          this.completedLevels = this.savedProgress.completedLevels;
          this.completedBonuses = this.savedProgress.completedBonuses;
          // Remember chosen start level while keeping all unlocked levels intact
          this.savedProgress = saveProgress({
            ...this.savedProgress,
            stageIndex: targetStage,
            maxUnlockedStageIndex: Math.max(
              this.savedProgress.maxUnlockedStageIndex,
              cmd.resumeProgress ? 0 : targetStage,
            ),
            score: 0,
            lives: 3,
            playerName: this.playerName,
            updatedAt: Date.now(),
          });
        }
        this.startCurrentStage(true);
        break;
      }
      case 'preview_stage': {
        if (this.mode !== 'title') return;
        const clamped = Math.max(
          0,
          Math.min(STAGE_PROGRESSION.length - 1, Math.floor(cmd.stageIndex)),
        );
        if (!isStageUnlocked(clamped, this.savedProgress)) return;
        this.loadStageForTitlePreview(clamped);
        this.relayout();
        this.syncLoopPowerState(true);
        break;
      }
      case 'set_unlock_all_levels': {
        const nextStage = !cmd.unlocked
          ? Math.min(this.savedProgress.stageIndex, this.savedProgress.maxUnlockedStageIndex)
          : this.savedProgress.stageIndex;
        this.savedProgress = saveProgress({
          ...this.savedProgress,
          allLevelsUnlocked: cmd.unlocked,
          stageIndex: nextStage,
          updatedAt: Date.now(),
        });
        if (this.mode === 'title' && !isStageUnlocked(this.stageIndex, this.savedProgress)) {
          this.loadStageForTitlePreview(nextStage);
          this.relayout();
        }
        sidAudio.sfxUiClick();
        this.emitState();
        break;
      }
      case 'reset_progress': {
        clearAllProgress();
        this.savedProgress = createDefaultProgress(this.playerName);
        this.highScores = loadHighScores();
        this.score = 0;
        this.lives = 3;
        this.completedLevels = 0;
        this.completedBonuses = 0;
        this.stageIndex = 0;
        this.lastAccessCodeUnlocked = null;
        if (this.mode === 'title') {
          this.loadStageForTitlePreview(0);
          this.relayout();
        }
        sidAudio.sfxUiClick();
        this.emitState();
        break;
      }
      case 'enter_editor': {
        sidAudio.sfxStart();
        this.isTestPlay = false;
        this.lives = 3;
        this.stageIndex = Math.max(0, Math.min(STAGE_PROGRESSION.length - 1, cmd.stageIndex ?? 0));
        // Ensure we land on a normal level in editor (just like $13EC/$13F8)
        const st = getStageInfo(this.stageIndex);
        if (st?.kind === 'bonus') {
          this.stageIndex = Math.max(0, this.stageIndex - 1);
        }
        this.enterEditorAtCurrentStage();
        break;
      }
      case 'apply_access_code': {
        const match = lookupAccessCode(cmd.code);
        if (!match) return;
        if (match.isEditor) {
          this.handleCommand({ type: 'enter_editor', stageIndex: 0 });
        } else {
          this.handleCommand({ type: 'start_game', stageIndex: match.stageIndex });
        }
        break;
      }
      case 'return_title': {
        this.testDraft = null;
        this.shuffle = null;
        this.shuffleFramesLeft = 0;
        this.frameAccumulatorMs = 0;
        this.mode = 'title';
        this.banner = null;
        this.pendingAfterBanner = null;
        this.isTestPlay = false;
        sidAudio.playMusic('title');
        // Keep the board as it was when leaving play; menu must not shuffle it.
        this.relayout();
        this.emitState();
        break;
      }
      case 'continue_banner': {
        if (this.mode === 'banner' && this.pendingAfterBanner) {
          const fn = this.pendingAfterBanner;
          this.pendingAfterBanner = null;
          this.banner = null;
          fn();
        }
        break;
      }
      case 'restart_level': {
        if (this.mode === 'playing' || this.mode === 'shuffling') {
          this.startCurrentStage(false);
        }
        break;
      }
      case 'undo_move': {
        this.undoMove();
        break;
      }
      case 'move_cursor': {
        if (this.uiPaused) return;
        if (this.mode !== 'playing' && this.mode !== 'editor') return;
        this.moveCursor(cmd.dx, cmd.dy);
        break;
      }
      case 'fire': {
        if (this.uiPaused) return;
        if (this.mode === 'banner') {
          this.handleCommand({ type: 'continue_banner' });
        } else if (this.mode === 'playing') {
          this.performPlayFire();
        } else if (this.mode === 'editor') {
          this.rotateEditorCell();
        }
        break;
      }
      case 'set_paused': {
        const wasPaused = this.uiPaused;
        this.uiPaused = cmd.paused;
        if (wasPaused && !cmd.paused) {
          this.justResumedFromPause = true;
        }
        this.syncLoopPowerState(false);
        break;
      }
      case 'update_settings': {
        const prevSfx = this.settings.sfxEnabled;
        const nextSound =
          cmd.patch.soundEnabled !== undefined
            ? cmd.patch.soundEnabled
            : this.settings.soundEnabled;

        // Turning SOUND ON does NOT auto-enable MUSIC or FX — user enables them separately.
        // Turning SOUND OFF forces both MUSIC and FX to OFF.
        // MUSIC and FX are mutually exclusive (authentic C64: either music, or FX, or silence).
        let nextMusic = nextSound
          ? (cmd.patch.musicEnabled !== undefined
              ? cmd.patch.musicEnabled
              : this.settings.musicEnabled)
          : false;
        let nextSfx = nextSound
          ? (cmd.patch.sfxEnabled !== undefined
              ? cmd.patch.sfxEnabled
              : this.settings.sfxEnabled)
          : false;

        if (cmd.patch.sfxEnabled === true) {
          nextMusic = false;
        } else if (cmd.patch.musicEnabled === true) {
          nextSfx = false;
        } else if (nextMusic && nextSfx) {
          nextSfx = false;
        }

        this.settings = {
          ...this.settings,
          ...cmd.patch,
          soundEnabled: nextSound,
          musicEnabled: nextMusic,
          sfxEnabled: nextSfx,
          trainer: {
            ...this.settings.trainer,
            ...(cmd.patch.trainer ?? {}),
          },
        };
        saveSettings(this.settings);
        sidAudio.setAudioConfig(
          this.settings.soundEnabled,
          this.settings.musicEnabled,
          this.settings.sfxEnabled,
          this.settings.sidProfile,
        );
        if (this.settings.soundEnabled && this.settings.musicEnabled) {
          sidAudio.playMusic(this.desiredMusicForCurrentMode());
        }
        if (this.settings.soundEnabled && this.settings.sfxEnabled && !prevSfx) {
          sidAudio.sfxUiClick();
        }
        this.crtOverlay?.updateParams({
          enabled: this.settings.crtEnabled,
          antialiasing: this.settings.crtAntialiasing,
          colorMode: this.settings.crtColorMode,
          rasterWidth: this.settings.crtRasterWidth,
          intensity: this.settings.crtIntensity,
        });
        this.refreshAllTileTextures();
        this.relayout();
        this.emitState();
        break;
      }
      // --- Editor commands ---
      case 'editor_cycle_piece':
        if (this.mode === 'editor') this.cycleEditorCell();
        break;
      case 'editor_set_piece':
        if (this.mode === 'editor') this.setEditorCell(this.cursorX, this.cursorY, cmd.mask);
        break;
      case 'editor_set_brush':
        this.editorBrushMask = cmd.mask;
        this.emitState();
        break;
      case 'editor_copy_piece':
        if (this.mode === 'editor') {
          this.editorBufferPiece = this.playBoard[this.cursorY * GRID_SIZE + this.cursorX] & 0x0f;
          sidAudio.sfxEditorClick();
          this.emitState();
        }
        break;
      case 'editor_paste_piece':
        if (this.mode === 'editor') {
          this.setEditorCell(this.cursorX, this.cursorY, this.editorBufferPiece);
        }
        break;
      case 'editor_delete_piece':
        if (this.mode === 'editor') {
          this.setEditorCell(this.cursorX, this.cursorY, 0);
        }
        break;
      case 'editor_rotate_piece':
        if (this.mode === 'editor') this.rotateEditorCell();
        break;
      case 'editor_clear_board':
        if (this.mode === 'editor') {
          this.playBoard.fill(0);
          this.editorDirty = true;
          this.targetDisplayBoard = buildMirroredTarget(this.playBoard);
          this.refreshAllTileTextures();
          sidAudio.sfxEditorClick();
          this.emitState();
        }
        break;
      case 'editor_copy_level':
        if (this.mode === 'editor') {
          this.editorLevelClipboard = this.playBoard.slice();
          sidAudio.sfxEditorClick();
          this.emitState();
        }
        break;
      case 'editor_paste_level':
        if (this.mode === 'editor' && this.editorLevelClipboard) {
          this.playBoard = this.editorLevelClipboard.slice();
          this.editorDirty = true;
          this.targetDisplayBoard = buildMirroredTarget(this.playBoard);
          this.refreshAllTileTextures();
          sidAudio.sfxEditorClick();
          this.emitState();
        }
        break;
      case 'editor_toolbar_height': {
        const height = Math.max(0, Math.ceil(cmd.height));
        if (Number.isFinite(height) && height !== this.editorToolbarHeight) {
          this.editorToolbarHeight = height;
          if (this.mode === 'editor') this.relayout();
        }
        break;
      }
      case 'editor_restore_level':
        if (this.mode === 'editor') {
          const source = this.levelSource[this.currentEditorLevelIndex()];
          if (!source) break;
          this.playBoard = source.slice();
          this.targetDisplayBoard = buildMirroredTarget(this.playBoard);
          this.editorDirty = this.playBoard.some((mask, index) =>
            mask !== this.levels[this.currentEditorLevelIndex()][index]);
          this.refreshAllTileTextures();
          this.emitState();
        }
        break;
      case 'editor_save_level':
        if (this.mode === 'editor') {
          this.saveCurrentEditorLevel();
          sidAudio.sfxBonusClear();
          this.emitState();
        }
        break;
      case 'editor_step_level':
        if (this.mode === 'editor') {
          this.stepEditorLevel(cmd.delta);
        }
        break;
      case 'editor_jump_level':
        if (this.mode === 'editor') {
          const targetIdx = STAGE_PROGRESSION.findIndex(
            (s) => s.kind === 'level' && s.index === cmd.levelIndex,
          );
          if (targetIdx >= 0) {
            this.stageIndex = targetIdx;
            this.enterEditorAtCurrentStage();
          }
        }
        break;
      case 'editor_test_play':
        if (this.mode === 'editor') {
          this.testDraft = { board: this.playBoard.slice(), dirty: this.editorDirty, stageIndex: this.stageIndex };
          this.isTestPlay = true;
          this.editorReturnStageIndex = this.stageIndex;
          this.lives = 3;
          this.startCurrentStage(false);
        }
        break;
      case 'editor_stop_test_play':
        if (this.isTestPlay) {
          this.isTestPlay = false;
          this.stageIndex = this.editorReturnStageIndex;
          this.enterEditorAtCurrentStage();
        }
        break;
      case 'editor_reset_originals':
        this.levels = resetLevelBank();
        this.levelSource = this.levels.map((board) => board.slice());
        this.restoreBankProgress();
        this.testDraft = null;
        if (this.mode === 'editor') {
          this.enterEditorAtCurrentStage();
        }
        sidAudio.sfxEditorClick();
        this.emitState();
        break;
      case 'editor_import_levels':
        this.levels = cmd.levels.map((row) => row.slice());
        this.levelSource = cmd.levels.map((row) => row.slice());
        saveLevelSource(this.levelSource);
        this.restoreBankProgress();
        this.testDraft = null;
        saveLevelBank(this.levels);
        if (this.mode === 'editor') {
          this.enterEditorAtCurrentStage();
        }
        sidAudio.sfxBonusClear();
        this.emitState();
        break;
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    // Do not intercept typing inside HTML inputs/modals
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (this.uiPaused) return;

    if (this.mode === 'banner') {
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        this.handleCommand({ type: 'continue_banner' });
      }
      return;
    }

    if (this.mode !== 'playing' && this.mode !== 'editor') return;

    // Cursor movement (Arrow keys + WASD in playing mode)
    if (e.code === 'ArrowUp' || (this.mode === 'playing' && e.code === 'KeyW')) {
      e.preventDefault();
      this.moveCursor(0, -1);
      return;
    }
    if (e.code === 'ArrowDown' || (this.mode === 'playing' && e.code === 'KeyS')) {
      e.preventDefault();
      this.moveCursor(0, 1);
      return;
    }
    if (e.code === 'ArrowLeft' || (this.mode === 'playing' && e.code === 'KeyA')) {
      e.preventDefault();
      this.moveCursor(-1, 0);
      return;
    }
    if (e.code === 'ArrowRight' || (this.mode === 'playing' && e.code === 'KeyD')) {
      e.preventDefault();
      this.moveCursor(1, 0);
      return;
    }

    if (this.mode === 'playing') {
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        this.performPlayFire();
      } else if (e.code === 'KeyE' && this.isTestPlay) {
        e.preventDefault();
        this.handleCommand({ type: 'editor_stop_test_play' });
      }
      return;
    }

    // --- Editor keyboard shortcuts (100% C64 WOZZEDIT table $12D6) ---
    if (this.mode === 'editor') {
      if (e.code === 'KeyZ') {
        e.preventDefault();
        this.cycleEditorCell();
      } else if (e.key === '^' || (e.code === 'Digit6' && e.shiftKey)) {
        e.preventDefault();
        this.handleCommand({ type: 'editor_copy_piece' });
      } else if (e.code === 'Enter') {
        e.preventDefault();
        this.handleCommand({ type: 'editor_paste_piece' });
      } else if (e.code === 'Backspace' || e.code === 'Delete') {
        e.preventDefault();
        this.handleCommand({ type: 'editor_delete_piece' });
      } else if (e.code === 'Space') {
        e.preventDefault();
        this.rotateEditorCell();
      } else if (e.code === 'F1') {
        e.preventDefault();
        this.handleCommand({ type: 'editor_save_level' });
      } else if (e.code === 'KeyP' && !e.shiftKey) {
        e.preventDefault();
        this.handleCommand({ type: 'editor_test_play' });
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        this.stepEditorLevel(1);
      } else if (e.key === '-') {
        e.preventDefault();
        this.stepEditorLevel(-1);
      } else if (e.code === 'BracketRight') {
        e.preventDefault();
        this.stepEditorLevel(5);
      } else if (e.code === 'BracketLeft') {
        e.preventDefault();
        this.stepEditorLevel(-5);
      } else if (e.code === 'KeyM' && e.shiftKey) {
        e.preventDefault();
        this.handleCommand({ type: 'editor_copy_level' });
      } else if (e.code === 'KeyC' && e.shiftKey) {
        e.preventDefault();
        this.handleCommand({ type: 'editor_paste_level' });
      } else if (e.code === 'Home') {
        e.preventDefault();
        this.handleCommand({ type: 'editor_clear_board' });
      }
    }
  }

  private moveCursor(dx: number, dy: number): void {
    const nx = Math.max(0, Math.min(GRID_SIZE - 1, this.cursorX + dx));
    const ny = Math.max(0, Math.min(GRID_SIZE - 1, this.cursorY + dy));
    if (nx !== this.cursorX || ny !== this.cursorY) {
      this.cursorX = nx;
      this.cursorY = ny;
      sidAudio.sfxMove();
      this.updateCursorVisuals();
      this.emitState();
    }
  }

  private loadStageForTitlePreview(stageIdx: number): void {
    const clamped = Math.max(0, Math.min(STAGE_PROGRESSION.length - 1, stageIdx));
    const st = getStageInfo(clamped) ?? STAGE_PROGRESSION[0];
    this.stageIndex = clamped;
    this.themeIndex = st.theme % THEME_PALETTES.length;
    this.isBonus = st.kind === 'bonus';
    if (this.isBonus) {
      this.currentBonusIndex = st.index;
      const pattern = getBonusPattern(st.index);
      const baseBoard = buildBonusBoard(pattern);
      this.solvedBoard = baseBoard.slice();
      this.playBoard = baseBoard.slice();
      this.targetDisplayBoard = new Array<number>(CELL_COUNT).fill(0);
      this.targetDisplayBoard[3 * GRID_SIZE + 3] = pattern[0];
      this.targetDisplayBoard[3 * GRID_SIZE + 4] = pattern[1];
      this.targetDisplayBoard[4 * GRID_SIZE + 4] = pattern[2];
      this.targetDisplayBoard[4 * GRID_SIZE + 3] = pattern[3];
    } else {
      this.solvedBoard = (this.levels[st.index] ?? this.levels[0]).slice();
      this.playBoard = this.solvedBoard.slice();
      this.targetDisplayBoard = buildMirroredTarget(this.solvedBoard);
    }
    this.timerTicks = TIMER_MAX_TICKS;
    this.refreshAllTileTextures();
  }

  private startCurrentStage(allowBonusIntro: boolean): void {
    this.shuffle = null;
    const st = getStageInfo(this.stageIndex);
    if (!st) {
      // Completed all 119 stages (all 100 levels)!
      this.highScores = recordHighScore(this.playerName, this.score);
      this.mode = 'victory';
      this.banner = {
        kind: 'victory',
        title: 'CONGRATULATIONS!',
        subtitle: `ALL 100 LEVELS CLEARED! SCORE: ${this.score}`,
      };
      sidAudio.playMusic('highscore');
      this.emitState();
      return;
    }

    this.themeIndex = st.theme % THEME_PALETTES.length;
    this.isBonus = st.kind === 'bonus';
    this.cursorX = 0;
    this.cursorY = 0;

    if (this.isBonus) {
      this.currentBonusIndex = st.index;
      const pattern = getBonusPattern(st.index);
      const baseBoard = buildBonusBoard(pattern);
      this.solvedBoard = baseBoard.slice();
      this.playBoard = baseBoard.slice();
      // Right board displays the centered 2x2 target pattern (exact $0D8C behavior!)
      this.targetDisplayBoard = new Array<number>(CELL_COUNT).fill(0);
      this.targetDisplayBoard[3 * GRID_SIZE + 3] = pattern[0];
      this.targetDisplayBoard[3 * GRID_SIZE + 4] = pattern[1];
      this.targetDisplayBoard[4 * GRID_SIZE + 4] = pattern[2];
      this.targetDisplayBoard[4 * GRID_SIZE + 3] = pattern[3];

      this.timerTicks = TIMER_MAX_TICKS;
      this.framesUntilTick = this.currentFramesPerTick();
      this.frameAccumulatorMs = 0;

      if (allowBonusIntro) {
        this.mode = 'banner';
        this.banner = {
          kind: 'bonus_intro',
          title: 'BONUSROUND',
          subtitle: 'FIGHT FOR LIVES!',
        };
        this.pendingAfterBanner = () => {
          this.beginStageShuffle();
          sidAudio.playMusic('bonus');
          this.relayout();
          this.refreshAllTileTextures();
          this.emitState();
        };
        // Original C64 $155F: LDA #$01 / JMP $1955 (Track 1 plays on BONUSROUND banner)
        sidAudio.playMusic('bonus_intro');
        this.relayout();
        this.refreshAllTileTextures();
        this.emitState();
        return;
      }

      this.beginStageShuffle();
      sidAudio.playMusic('bonus');
    } else {
      const lvlData = this.isTestPlay && this.testDraft
        ? this.testDraft.board : (this.levels[st.index] ?? this.levels[0]);
      this.solvedBoard = lvlData.slice();
      this.playBoard = this.solvedBoard.slice();
      this.targetDisplayBoard = buildMirroredTarget(this.solvedBoard);
      this.timerTicks = TIMER_MAX_TICKS;
      this.framesUntilTick = this.currentFramesPerTick();
      this.frameAccumulatorMs = 0;
      this.beginStageShuffle();
      sidAudio.playMusic('game');
    }

    this.relayout();
    this.refreshAllTileTextures();
    this.emitState();
  }

  private beginStageShuffle(): void {
    this.moveHistory = [];
    this.frameAccumulatorMs = 0;
    this.framesUntilTick = this.currentFramesPerTick();
    if (this.settings.animateShuffle) {
      this.playBoard = this.solvedBoard.slice();
      this.shuffle = scrambleFrames(this.solvedBoard);
      this.shuffleFramesLeft = SHUFFLE_FRAMES;
      this.mode = 'shuffling';
    } else {
      this.playBoard = scrambleBoard(this.solvedBoard, this.isBonus);
      this.mode = 'playing';
    }
  }

  private rememberMove(before: number[], effects: RotationEffect[]): void {
    if (before.some((mask, index) => mask !== this.playBoard[index])) {
      this.moveHistory.push({ board: before, effects });
    }
  }

  private undoMove(): void {
    if (this.mode !== 'playing' || this.uiPaused || this.visibilityPaused) return;
    const previous = this.moveHistory.pop();
    if (!previous) return;
    this.playBoard = previous.board;
    for (const sprite of this.playSprites) {
      this.tweens.killTweensOf(sprite);
      sprite.angle = 0;
    }
    // Board only: no changes to timer/prescaler, score, lives or cursor.
    this.refreshAllTileTextures();
    this.animateRotationEffects(previous.effects.map((effect) => ({
      ...effect,
      direction: effect.direction === 'cw' ? 'ccw' : 'cw',
      oldMask: effect.newMask,
      newMask: effect.oldMask,
    })));
    this.emitState();
  }

  private performPlayFire(): void {
    const before = this.playBoard.slice();
    const result = applyFireAction(this.playBoard, this.cursorX, this.cursorY);
    this.playBoard = result.board;
    const neighborCount = result.effects.filter((ef) => ef.direction === 'cw').length;
    sidAudio.sfxRotate(neighborCount);
    this.animateRotationEffects(result.effects);

    if (this.isBonus) {
      const pattern = getBonusPattern(this.currentBonusIndex);
      const bonusRes = checkAndClearBonusMatches(this.playBoard, pattern);
      if (bonusRes.clearedBlocks.length > 0) {
        this.playBoard = bonusRes.board;
        this.lives += bonusRes.clearedBlocks.length;
        sidAudio.sfxBonusClear();
        this.flashBonusClears(bonusRes.clearedBlocks);
      }
      this.rememberMove(before, result.effects);
      this.refreshAllTileTextures();
      this.drawHud();
      this.emitState();
      return;
    }

    this.rememberMove(before, result.effects);
    this.refreshAllTileTextures();

    // Check victory ($11C7)
    if (checkNormalVictory(this.playBoard, this.solvedBoard)) {
      if (this.isTestPlay) {
        // Test play won -> return cleanly to Editor ($0B3E) without interrupting music
        this.mode = 'banner';
        this.banner = {
          kind: 'level_complete',
          title: 'TEST PASSED!',
          subtitle: 'RETURNING TO LEVEL EDITOR',
        };
        this.pendingAfterBanner = () => {
          this.isTestPlay = false;
          this.stageIndex = this.editorReturnStageIndex;
          this.enterEditorAtCurrentStage();
        };
        this.emitState();
        return;
      }

      // Start authentic C64 timer-to-score drain ($0FFF) — game music continues uninterrupted
      this.mode = 'draining';
      this.drainPointsCount = 0;
      this.drainAccumMs = 0;
      this.emitState();
      return;
    }

    this.emitState();
  }

  private finishLevelCompleteDrain(): void {
    const earned = this.drainPointsCount;
    // Always save player progress right after completing a level (works identically with or without Trainer +2)
    if (!this.isTestPlay) {
      const nextStageIdx = Math.min(STAGE_PROGRESSION.length - 1, this.stageIndex + 1);
      const nextMaxUnlocked = this.stageIndex <= this.savedProgress.maxUnlockedStageIndex
        ? Math.max(this.savedProgress.maxUnlockedStageIndex, nextStageIdx)
        : this.savedProgress.maxUnlockedStageIndex;
      this.completedLevels = Math.min(100, this.completedLevels + 1);
      this.savedProgress = saveProgress({
        ...this.savedProgress,
        maxUnlockedStageIndex: nextMaxUnlocked,
        stageIndex: nextStageIdx,
        score: this.score,
        lives: Math.max(1, this.lives),
        completedLevels: this.completedLevels,
        completedBonuses: this.completedBonuses,
        playerName: this.playerName,
        updatedAt: Date.now(),
      });
    }
    this.mode = 'banner';
    this.banner = {
      kind: 'level_complete',
      title: 'LEVEL COMPLETED',
      subtitle: `+${earned} TIME BONUS POINTS`,
      pointsEarned: earned,
    };
    this.pendingAfterBanner = () => {
      this.stageIndex++;
      this.startCurrentStage(true);
    };
    // Original C64 $1533: LEVEL COMPLETED banner does NOT interrupt or change the gameplay music!
    this.emitState();
  }

  private handleTimeOut(): void {
    if (this.isBonus) {
      // Bonus round ends with NO life loss ($0FAB) and shows the Access Code ($1569) for next 5 levels!
      // Original C64 $0FD2/$1569 keeps bonus music playing during ACCESS CODE, then switches back to game track on continue.
      if (!this.isTestPlay) {
        const nextStageIdx = Math.min(STAGE_PROGRESSION.length - 1, this.stageIndex + 1);
        const nextMaxUnlocked = this.stageIndex <= this.savedProgress.maxUnlockedStageIndex
        ? Math.max(this.savedProgress.maxUnlockedStageIndex, nextStageIdx)
        : this.savedProgress.maxUnlockedStageIndex;
        this.completedBonuses = Math.min(19, this.completedBonuses + 1);
        this.savedProgress = saveProgress({
          ...this.savedProgress,
          maxUnlockedStageIndex: nextMaxUnlocked,
          stageIndex: nextStageIdx,
          score: this.score,
          lives: Math.max(1, this.lives),
          completedLevels: this.completedLevels,
          completedBonuses: this.completedBonuses,
          playerName: this.playerName,
          updatedAt: Date.now(),
        });
      }
      const nextCode = getAccessCodeAfterBonus(this.currentBonusIndex);
      this.lastAccessCodeUnlocked = nextCode;
      this.mode = 'banner';
      this.banner = {
        kind: 'access_code',
        title: 'ACCESS CODE',
        subtitle: nextCode ? `SAVE THIS CODE FOR ${nextCode.label}:` : 'NEXT STAGE READY',
        accessCode: nextCode?.code,
        nextLabel: nextCode?.label,
      };
      this.pendingAfterBanner = () => {
        this.stageIndex++;
        this.startCurrentStage(true);
      };
      this.emitState();
      return;
    }

    if (this.isTestPlay) {
      sidAudio.sfxTimeOut();
      this.mode = 'banner';
      this.banner = {
        kind: 'timeout',
        title: 'TIME OUT',
        subtitle: 'RETURNING TO LEVEL EDITOR',
      };
      this.pendingAfterBanner = () => {
        this.isTestPlay = false;
        this.stageIndex = this.editorReturnStageIndex;
        this.enterEditorAtCurrentStage();
      };
      this.emitState();
      return;
    }

    // Normal level timeout ($0FB0-$0FC5)
    if (!this.settings.trainer.infiniteLives) {
      this.lives = Math.max(0, this.lives - 1);
    }
    sidAudio.sfxTimeOut();
    this.drawHud();

    if (this.lives <= 0) {
      this.highScores = recordHighScore(this.playerName, this.score);
      // After losing all 3 lives: reset run score to 0 & lives to 3,
      // while KEEPING all unlocked levels (every completed level + next one)!
      this.savedProgress = saveProgress({
        ...this.savedProgress,
        maxUnlockedStageIndex: this.savedProgress.maxUnlockedStageIndex,
        stageIndex: this.stageIndex,
        score: 0,
        lives: 3,
        playerName: this.playerName,
        updatedAt: Date.now(),
      });
      this.mode = 'gameover';
      this.banner = {
        kind: 'gameover',
        title: 'GAME OVER',
        subtitle: `FINAL SCORE: ${this.score}`,
      };
      sidAudio.playMusic('timeout');
      this.emitState();
      return;
    }

    // Still alive after timeout: persist remaining lives on the active run
    this.savedProgress = saveProgress({
      ...this.savedProgress,
      maxUnlockedStageIndex: this.savedProgress.maxUnlockedStageIndex,
      stageIndex: this.stageIndex,
      score: this.score,
      lives: Math.max(1, this.lives),
      playerName: this.playerName,
      updatedAt: Date.now(),
    });

    this.mode = 'banner';
    this.banner = {
      kind: 'timeout',
      title: 'TIME OUT',
      subtitle: 'TRY IT AGAIN',
    };
    this.pendingAfterBanner = () => {
      this.startCurrentStage(false);
    };
    sidAudio.playMusic('timeout');
    this.emitState();
  }

  // --- Level Editor ($129B-$1405) ---

  private enterEditorAtCurrentStage(): void {
    const st = getStageInfo(this.stageIndex) ?? STAGE_PROGRESSION[0];
    const lvlIdx = st.kind === 'level' ? st.index : 0;
    this.themeIndex = st.theme % THEME_PALETTES.length;
    this.isBonus = false;
    this.mode = 'editor';
    this.banner = null;
    this.pendingAfterBanner = null;
    const draft = this.testDraft?.stageIndex === this.stageIndex ? this.testDraft : null;
    this.playBoard = (draft?.board ?? this.levels[lvlIdx]).slice();
    this.testDraft = null;
    this.solvedBoard = this.playBoard.slice();
    this.targetDisplayBoard = buildMirroredTarget(this.playBoard);
    this.timerTicks = TIMER_MAX_TICKS;
    this.editorDirty = draft?.dirty ?? false;
    sidAudio.playMusic('game');
    this.relayout();
    this.refreshAllTileTextures();
    this.emitState();
  }

  private currentEditorLevelIndex(): number {
    const st = getStageInfo(this.stageIndex);
    return st && st.kind === 'level' ? st.index : 0;
  }

  private setEditorCell(x: number, y: number, mask: number): void {
    this.playBoard[y * GRID_SIZE + x] = mask & 0x0f;
    this.editorDirty = true;
    this.targetDisplayBoard = buildMirroredTarget(this.playBoard);
    sidAudio.sfxEditorClick();
    this.refreshAllTileTextures();
    this.emitState();
  }

  private cycleEditorCell(): void {
    const idx = this.cursorY * GRID_SIZE + this.cursorX;
    const nextMask = ((this.playBoard[idx] & 0x0f) + 1) & 0x0f;
    this.setEditorCell(this.cursorX, this.cursorY, nextMask);
  }

  private rotateEditorCell(): void {
    const idx = this.cursorY * GRID_SIZE + this.cursorX;
    const nextMask = rotateCCW(this.playBoard[idx] & 0x0f);
    this.setEditorCell(this.cursorX, this.cursorY, nextMask);
  }

  private restoreBankProgress(): void {
    this.savedProgress = loadProgress();
    this.score = this.savedProgress.score;
    this.lives = this.savedProgress.lives;
    this.completedLevels = this.savedProgress.completedLevels;
    this.completedBonuses = this.savedProgress.completedBonuses;
    this.isTestPlay = false;
    this.lastAccessCodeUnlocked = null;
    if (this.mode !== 'editor') {
      this.mode = 'title';
      this.banner = null;
      this.pendingAfterBanner = null;
      this.shuffle = null;
      this.loadStageForTitlePreview(Math.min(this.savedProgress.stageIndex,
        this.savedProgress.allLevelsUnlocked ? STAGE_PROGRESSION.length - 1 : this.savedProgress.maxUnlockedStageIndex));
      this.relayout();
    }
  }

  private copyLevelBankForExport(): number[][] {
    const bank = this.levels.map((board) => board.slice());
    if (this.mode === 'editor') {
      bank[this.currentEditorLevelIndex()] = this.playBoard.slice();
    }
    return bank;
  }

  private saveCurrentEditorLevel(): void {
    const lvlIdx = this.currentEditorLevelIndex();
    this.levels[lvlIdx] = this.playBoard.slice();
    this.solvedBoard = this.playBoard.slice();
    this.targetDisplayBoard = buildMirroredTarget(this.playBoard);
    this.editorDirty = false;
    saveLevelBank(this.levels);
    this.refreshAllTileTextures();
  }

  private stepEditorLevel(delta: number): void {
    const curLvl = this.currentEditorLevelIndex();
    const nextLvl = Math.max(0, Math.min(99, curLvl + delta));
    const nextStageIdx = STAGE_PROGRESSION.findIndex(
      (s) => s.kind === 'level' && s.index === nextLvl,
    );
    if (nextStageIdx >= 0) {
      this.stageIndex = nextStageIdx;
      sidAudio.sfxMove();
      this.enterEditorAtCurrentStage();
    }
  }

  // --- Visual Layout & Rendering ---

  private activeVisualTheme(): number {
    return this.settings.lockBlueViolet
      ? 0
      : this.themeIndex % THEME_PALETTES.length;
  }

  private relayout(): void {
    const w = this.scale.width;
    const h = this.scale.height;
    this.isPortrait = h > w;
    const layout = boardLayout(w, h, this.getBottomReserve(w, h));
    const place = (sprite: Phaser.GameObjects.Image, rect: LayoutRect, visible: boolean) => {
      sprite.setPosition(rect.x, rect.y).setDisplaySize(rect.width, rect.height).setVisible(visible);
    };
    place(this.c64ScreenSprite, layout.screen, !layout.portrait);
    place(this.c64HudSprite, layout.hud, layout.portrait);
    place(this.c64PlayFrameSprite, layout.playFrame, layout.portrait);
    place(this.c64TargetFrameSprite, layout.targetFrame, layout.portrait);
    const boardRect = (frame: LayoutRect): BoardRect => {
      const scale = frame.width / 160;
      return { x: frame.x + 16 * scale, y: frame.y + 16 * scale,
        size: 128 * scale, cellSize: 16 * scale };
    };
    this.playRect = boardRect(layout.playFrame);
    this.targetRect = boardRect(layout.targetFrame);
    this.c64HudGeom = { x: layout.hud.x, y: layout.hud.y, scale: layout.hud.width / 320 };

    this.c64LastHudKey = '';
    this.c64LastTimeTheme = -1;
    this.hudLastLayoutKey = '';
    this.positionAllElements();
    this.drawBackgroundAndFrames();
    this.refreshAllTileTextures();
    this.updateCursorVisuals();
    this.drawHud();

    // Sync CRT raster pitch & vertical phase directly to native C64 pixel rows (zero moire!)
    const c64PixelSize = Math.max(2.5, this.playRect.cellSize / 16);
    const c64OriginY = !this.isPortrait ? this.c64ScreenSprite.y : this.playRect.y;
    this.crtOverlay?.updateParams({
      enabled: this.settings.crtEnabled,
      antialiasing: this.settings.crtAntialiasing,
      colorMode: this.settings.crtColorMode,
      rasterWidth: this.settings.crtRasterWidth,
      intensity: this.settings.crtIntensity,
      c64PixelSize,
      c64OriginY,
    });
  }

  private getBottomReserve(_w: number, h: number): number {
    if (this.mode === 'editor') {
      return this.editorToolbarHeight || (this.isPortrait ? Math.min(180, h * 0.24) : 92);
    }
    if (this.settings.showDpad === 'on') {
      return 144;
    }
    return 0;
  }

  private positionAllElements(): void {
    const isC64 = this.settings.visualStyle === 'c64';

    // Position playable & target board tile sprites
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        const idx = y * GRID_SIZE + x;
        const p = this.playSprites[idx];
        p.setPosition(
          this.playRect.x + x * this.playRect.cellSize + this.playRect.cellSize / 2,
          this.playRect.y + y * this.playRect.cellSize + this.playRect.cellSize / 2,
        );
        p.setDisplaySize(this.playRect.cellSize, this.playRect.cellSize);

        const t = this.targetSprites[idx];
        t.setPosition(
          this.targetRect.x + x * this.targetRect.cellSize + this.targetRect.cellSize / 2,
          this.targetRect.y + y * this.targetRect.cellSize + this.targetRect.cellSize / 2,
        );
        t.setDisplaySize(this.targetRect.cellSize, this.targetRect.cellSize);
      }
    }

    if (isC64) {
      this.playLabel.setVisible(false);
      this.targetLabel.setVisible(false);

      // Position authentic 8x8 HIRES C64 HUD digit sprites & 31 timer tube segments
      const { x, y, scale: s } = this.c64HudGeom;
      const cellPx = 8 * s;
      for (let i = 0; i < 3; i++) {
        this.c64RoundDigits[i]
          .setPosition(x + (9 + i) * cellPx, y + cellPx)
          .setDisplaySize(cellPx, cellPx)
          .setVisible(true);
      }
      for (let i = 0; i < 5; i++) {
        this.c64ScoreDigits[i]
          .setPosition(x + (21 + i) * cellPx, y + cellPx)
          .setDisplaySize(cellPx, cellPx)
          .setVisible(true);
      }
      for (let i = 0; i < 3; i++) {
        this.c64LivesDigits[i]
          .setPosition(x + (35 + i) * cellPx, y + cellPx)
          .setDisplaySize(cellPx, cellPx)
          .setVisible(true);
      }
      for (let i = 0; i < TIMER_SEGMENTS; i++) {
        this.c64TimeSegSprites[i]
          .setPosition(x + (7 + i) * cellPx, y + 3 * cellPx)
          .setDisplaySize(cellPx, cellPx)
          .setVisible(true);
      }
    } else {
      // HD Industrial console has stamped steel nameplates built into the top frame
      this.playLabel.setVisible(false);
      this.targetLabel.setVisible(false);

      for (const spr of this.c64RoundDigits) spr.setVisible(false);
      for (const spr of this.c64ScoreDigits) spr.setVisible(false);
      for (const spr of this.c64LivesDigits) spr.setVisible(false);
      for (const spr of this.c64TimeSegSprites) spr.setVisible(false);
    }
  }

  private drawBackgroundAndFrames(): void {
    const w = this.scale.width;
    const h = this.scale.height;
    const theme = this.activeVisualTheme();
    const pal = THEME_PALETTES[theme];
    const darkCol = Phaser.Display.Color.HexStringToColor(C64_PALETTE[pal.d022]).color;
    const isC64 = this.settings.visualStyle === 'c64';

    this.bgGfx.clear();
    this.bgGfx.fillStyle(isC64 ? 0x000000 : 0x090b0e, 1);
    this.bgGfx.fillRect(0, 0, w, h);

    this.frameGfx.clear();
    if (!isC64) {
      // Lazily generate HD Industrial steel/pipe/valve console & bottom panels
      ensureHdIndustrialTextures(this, theme);
    }

    // ALWAYS re-apply setDisplaySize immediately after setTexture(), because C64 (320x200 / 160x160)
    // and HD Industrial (1280x800 / 640x640) textures have 4x different native resolutions!
    if (!this.isPortrait) {
      const s = this.c64HudGeom.scale;
      this.c64ScreenSprite
        .setTexture(isC64 ? c64ScreenKey(theme) : hdScreenKey(theme))
        .setDisplaySize(320 * s, 200 * s);
    } else {
      const hudScale = this.c64HudGeom.scale;
      const playFrameSize = (this.playRect.size * 160) / 128;
      const targetFrameSize = (this.targetRect.size * 160) / 128;
      this.c64HudSprite
        .setTexture(isC64 ? c64HudPanelKey(theme) : hdHudPanelKey(theme))
        .setDisplaySize(320 * hudScale, 40 * hudScale);
      this.c64PlayFrameSprite
        .setTexture(isC64 ? c64BoardFrameKey(theme) : hdBoardFrameKey(theme))
        .setDisplaySize(playFrameSize, playFrameSize);
      this.c64TargetFrameSprite
        .setTexture(isC64 ? c64BoardFrameKey(theme) : hdBoardFrameKey(theme))
        .setDisplaySize(targetFrameSize, targetFrameSize);
    }

    // Subtle grid helper lines inside the playable board in Editor mode only
    if (this.mode === 'editor') {
      this.frameGfx.lineStyle(1, isC64 ? darkCol : 0x5c6876, 0.45);
      for (let i = 1; i < GRID_SIZE; i++) {
        this.frameGfx.lineBetween(
          this.playRect.x + i * this.playRect.cellSize,
          this.playRect.y,
          this.playRect.x + i * this.playRect.cellSize,
          this.playRect.y + this.playRect.size,
        );
        this.frameGfx.lineBetween(
          this.playRect.x,
          this.playRect.y + i * this.playRect.cellSize,
          this.playRect.x + this.playRect.size,
          this.playRect.y + i * this.playRect.cellSize,
        );
      }
    }

    // Highlight centered 2x2 box on target board during Bonus Round
    this.bonusFrameGfx.clear();
    if (this.isBonus) {
      const bx = this.targetRect.x + 3 * this.targetRect.cellSize;
      const by = this.targetRect.y + 3 * this.targetRect.cellSize;
      const bs = 2 * this.targetRect.cellSize;
      this.bonusFrameGfx.lineStyle(2, 0xedf171, 0.9);
      this.bonusFrameGfx.strokeRect(bx - 2, by - 2, bs + 4, bs + 4);
    }
  }

  private refreshAllTileTextures(): void {
    const useHd = this.settings.visualStyle === 'hd';
    const theme = this.activeVisualTheme();
    if (useHd) {
      ensureHdIndustrialTextures(this, theme);
    }
    for (let i = 0; i < CELL_COUNT; i++) {
      const pMask = this.playBoard[i] & 0x0f;
      const tMask = this.targetDisplayBoard[i] & 0x0f;

      const pKey = useHd ? hdTileKey(theme, pMask) : c64TileKey(theme, pMask);
      const tKey = useHd ? hdTileKey(theme, tMask) : c64TileKey(theme, tMask);

      const pSpr = this.playSprites[i];
      pSpr.setTexture(pKey).setVisible(pMask !== 0);
      pSpr.setDisplaySize(this.playRect.cellSize, this.playRect.cellSize);

      const tSpr = this.targetSprites[i];
      tSpr.setTexture(tKey).setVisible(tMask !== 0);
      tSpr.setDisplaySize(this.targetRect.cellSize, this.targetRect.cellSize);
    }
    this.updateCursorVisuals();
  }

  private updateCursorVisuals(): void {
    const showCursor = this.mode === 'playing' || this.mode === 'editor';
    this.cursorSprite.setVisible(showCursor);
    this.cursorBoxGfx.clear();
    this.hintGfx.clear();

    if (!showCursor) {
      if (this.game?.canvas && this.game.canvas.style.cursor !== '') {
        this.game.canvas.style.cursor = '';
      }
      return;
    }

    const cx = this.playRect.x + this.cursorX * this.playRect.cellSize + this.playRect.cellSize / 2;
    const cy = this.playRect.y + this.cursorY * this.playRect.cellSize + this.playRect.cellSize / 2;

    this.cursorSprite.setPosition(cx, cy);
    const sprScale = (this.playRect.cellSize * 1.15) / 48;
    this.cursorSprite.setScale(sprScale);

    // Crisp selection box around active cell
    const cellX = this.playRect.x + this.cursorX * this.playRect.cellSize;
    const cellY = this.playRect.y + this.cursorY * this.playRect.cellSize;
    this.cursorBoxGfx.lineStyle(2, 0xedf171, 0.95);
    this.cursorBoxGfx.strokeRect(cellX + 1, cellY + 1, this.playRect.cellSize - 2, this.playRect.cellSize - 2);

    // Optional subtle neighbor-propagation hints (shows which neighbors will rotate CW!)
    if (this.settings.showHints && this.mode === 'playing') {
      const mask = this.playBoard[this.cursorY * GRID_SIZE + this.cursorX] & 0x0f;
      if (mask !== 0) {
        const dirs: Array<[number, number, number]> = [
          [DIR_UP, 0, -1],
          [DIR_RIGHT, 1, 0],
          [DIR_DOWN, 0, 1],
          [DIR_LEFT, -1, 0],
        ];
        this.hintGfx.lineStyle(2, 0x75cec8, 0.55);
        for (const [bit, dx, dy] of dirs) {
          if ((mask & bit) === 0) continue;
          const nx = this.cursorX + dx;
          const ny = this.cursorY + dy;
          if (nx < 0 || nx >= GRID_SIZE || ny < 0 || ny >= GRID_SIZE) continue;
          const nMask = this.playBoard[ny * GRID_SIZE + nx] & 0x0f;
          if (nMask === 0) continue;
          const bx = this.playRect.x + nx * this.playRect.cellSize;
          const by = this.playRect.y + ny * this.playRect.cellSize;
          this.hintGfx.strokeRect(bx + 3, by + 3, this.playRect.cellSize - 6, this.playRect.cellSize - 6);
        }
      }
    }
  }

  private animateRotationEffects(effects: RotationEffect[]): void {
    for (const ef of effects) {
      const idx = ef.y * GRID_SIZE + ef.x;
      const spr = this.playSprites[idx];
      if (!spr) continue;
      this.tweens.killTweensOf(spr);
      // Compensate for the new texture without snapping an in-flight rotation.
      spr.angle += (ef.direction === 'cw' ? -90 : 90) * (ef.quarterTurns ?? 1);
      this.tweens.add({
        targets: spr,
        angle: 0,
        duration: 115,
        ease: 'Quad.easeOut',
      });
    }
  }

  private flashBonusClears(blocks: Array<{ x: number; y: number }>): void {
    for (const blk of blocks) {
      const x = this.playRect.x + blk.x * this.playRect.cellSize;
      const y = this.playRect.y + blk.y * this.playRect.cellSize;
      const size = this.playRect.cellSize * 2;
      const rect = this.add.rectangle(x + size / 2, y + size / 2, size, size, 0xedf171, 0.7).setDepth(25);
      const txt = this.add
        .text(x + size / 2, y + size / 2, '+1 LIFE!', {
          fontFamily: '"Press Start 2P", monospace',
          fontSize: '11px',
          color: '#ffffff',
          stroke: '#000000',
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setDepth(26);
      this.tweens.add({
        targets: [rect, txt],
        alpha: 0,
        y: y + size / 2 - 24,
        duration: 650,
        ease: 'Cubic.easeOut',
        onComplete: () => {
          rect.destroy();
          txt.destroy();
        },
      });
    }
  }

  private drawHud(): void {
    const isC64 = this.settings.visualStyle === 'c64';
    const st = getStageInfo(this.stageIndex);
    const lvlNum = st ? st.index + 1 : 1;
    const theme = this.activeVisualTheme();

    if (isC64) {
      // Hide modern text HUD & vector bar; update authentic C64 HIRES digit sprites + 3D timer tube
      this.hudLevelText.setVisible(false);
      this.hudScoreText.setVisible(false);
      this.hudLivesText.setVisible(false);
      this.hudTimerLabel.setVisible(false);
      this.hudGfx.clear();

      const roundDigits = String(Math.min(999, Math.max(0, lvlNum))).padStart(3, '0');
      const scoreDigits = String(Math.min(99999, Math.max(0, this.score))).padStart(5, '0');
      const livesVal = this.settings.trainer.infiniteLives
        ? 999
        : Math.min(999, Math.max(0, this.lives));
      const livesDigits = String(livesVal).padStart(3, '0');

      const hudKey = `${theme}:${roundDigits}:${scoreDigits}:${livesDigits}`;
      if (hudKey !== this.c64LastHudKey) {
        for (let i = 0; i < 3; i++) {
          this.c64RoundDigits[i].setTexture(c64DigitKey(theme, roundDigits.charCodeAt(i) - 48));
        }
        for (let i = 0; i < 5; i++) {
          this.c64ScoreDigits[i].setTexture(c64DigitKey(theme, scoreDigits.charCodeAt(i) - 48));
        }
        for (let i = 0; i < 3; i++) {
          this.c64LivesDigits[i].setTexture(c64DigitKey(theme, livesDigits.charCodeAt(i) - 48));
        }
        this.c64LastHudKey = hudKey;
      }

      this.drawTimeBarOnly();
      return;
    }

    // HD Industrial mode HUD: digits rendered cleanly inside the 3 recessed glass gauge windows
    // of the bottom industrial control panel (exact 320x40 coordinate mapping matching C64!)
    this.hudLevelText.setVisible(true);
    this.hudScoreText.setVisible(true);
    this.hudLivesText.setVisible(true);
    this.hudTimerLabel.setVisible(false);

    const lvlStr = this.isBonus
      ? `B${String(lvlNum).padStart(2, '0')}`
      : String(lvlNum).padStart(3, '0');
    const scoreStr = String(this.score).padStart(5, '0');
    const livesStr = this.settings.trainer.infiniteLives
      ? 'INF'
      : String(this.lives).padStart(3, '0');

    const indPal = INDUSTRIAL_PALETTES[theme % INDUSTRIAL_PALETTES.length];
    const gaugeColorHex = indPal.gaugeGlow;
    const { x: hudX, y: hudY, scale: s } = this.c64HudGeom;

    const layoutKey = `HD_IND:${this.isPortrait ? 'P' : 'L'}:${Math.round(hudX)}:${Math.round(hudY)}:${s.toFixed(3)}`;
    const layoutChanged = layoutKey !== this.hudLastLayoutKey;
    const colorChanged = gaugeColorHex !== this.hudLastColor;
    const fontSize = Math.max(8, Math.round(6.6 * s));
    const fontChanged = fontSize !== this.hudLastFontSize;

    if (lvlStr !== this.hudLastLvl) {
      this.hudLevelText.setText(lvlStr);
      this.hudLastLvl = lvlStr;
    }
    if (scoreStr !== this.hudLastScore) {
      this.hudScoreText.setText(scoreStr);
      this.hudLastScore = scoreStr;
    }
    if (livesStr !== this.hudLastLives) {
      this.hudLivesText.setText(livesStr);
      this.hudLastLives = livesStr;
    }
    if (colorChanged) {
      this.hudLevelText.setColor(gaugeColorHex);
      this.hudScoreText.setColor('#f0c45a'); // Warm nixie/brass amber glow for SCORE
      this.hudLivesText.setColor(gaugeColorHex);
      this.hudLastColor = gaugeColorHex;
    }
    if (fontChanged) {
      this.hudLevelText.setFontSize(fontSize);
      this.hudScoreText.setFontSize(fontSize);
      this.hudLivesText.setFontSize(fontSize);
      this.hudLastFontSize = fontSize;
    }
    if (layoutChanged) {
      // Exact centers of the 3 recessed glass windows in hdIndustrialTextures.ts (1280x160 / 4):
      // ROUND window: x=206..384 (center 295 -> 73.75), y=28..72 (center 50 -> 12.5)
      // SCORE window: x=558..838 (center 698 -> 174.5), y=28..72 (center 50 -> 12.5)
      // LIVES window: x=1004..1178 (center 1091 -> 272.75), y=28..72 (center 50 -> 12.5)
      this.hudLevelText.setOrigin(0.5, 0.5).setPosition(hudX + 73.75 * s, hudY + 12.5 * s);
      this.hudScoreText.setOrigin(0.5, 0.5).setPosition(hudX + 174.5 * s, hudY + 12.5 * s);
      this.hudLivesText.setOrigin(0.5, 0.5).setPosition(hudX + 272.75 * s, hudY + 12.5 * s);

      // TIME pressure tube trough: x=188..1224 (47..306), y=104..136 (26..34)
      this.barGeom = {
        x: hudX + 47.75 * s,
        y: hudY + 26.75 * s,
        w: 257.5 * s,
        h: Math.max(4, 6.5 * s),
      };
      this.hudLastLayoutKey = layoutKey;
    }

    this.drawTimeBarOnly();
  }

  private drawTimeBarOnly(): void {
    const theme = this.activeVisualTheme();

    if (this.settings.visualStyle === 'c64') {
      const infTime = this.settings.trainer.infiniteTime && this.mode === 'playing';
      const themeChanged = theme !== this.c64LastTimeTheme;
      let remaining = infTime ? TIMER_MAX_TICKS : this.timerTicks;

      for (let s = 0; s < TIMER_SEGMENTS; s++) {
        const segFill = Math.max(0, Math.min(TIMER_STEPS_PER_SEGMENT, remaining));
        remaining -= TIMER_STEPS_PER_SEGMENT;
        if (themeChanged || this.c64LastTimeFills[s] !== segFill) {
          this.c64TimeSegSprites[s].setTexture(c64TimeSegKey(theme, segFill));
          this.c64LastTimeFills[s] = segFill;
        }
      }
      this.c64LastTimeTheme = theme;
      return;
    }

    const { x, y, w: totalW, h } = this.barGeom;
    if (totalW <= 0) return;
    const indPal = INDUSTRIAL_PALETTES[theme % INDUSTRIAL_PALETTES.length];
    const ratio = this.timerTicks / TIMER_MAX_TICKS;
    const barColor =
      this.settings.trainer.infiniteTime && this.mode === 'playing'
        ? 0x7eb8c9
        : ratio < 0.2
          ? 0xc4543c // Warning oxide-red pressure alert
          : ratio < 0.45
            ? 0xd49448 // Warm brass/amber pressure warning
            : Phaser.Display.Color.HexStringToColor(indPal.gaugeGlow).color;
    this.hudGfx.clear();
    this.drawSegmentedTimeBar(x, y, totalW, h, barColor, 0x0b0f14);
  }

  private drawSegmentedTimeBar(
    x: number,
    y: number,
    totalW: number,
    h: number,
    fillCol: number,
    bgCol: number,
  ): void {
    // Dark pressure tube interior
    this.hudGfx.fillStyle(bgCol, 0.92);
    this.hudGfx.fillRect(x, y, totalW, h);

    const infTime = this.settings.trainer.infiniteTime && this.mode === 'playing';
    const innerX = x + 1;
    const innerY = y + 1;
    const innerW = Math.max(1, totalW - 2);
    const innerH = Math.max(2, h - 2);

    if (infTime) {
      this.hudGfx.fillStyle(fillCol, 0.88);
      this.hudGfx.fillRect(innerX, innerY, innerW, innerH);
    } else {
      const segW = innerW / TIMER_SEGMENTS;
      let remaining = this.timerTicks;
      for (let s = 0; s < TIMER_SEGMENTS; s++) {
        const segFill = Math.max(0, Math.min(TIMER_STEPS_PER_SEGMENT, remaining));
        remaining -= TIMER_STEPS_PER_SEGMENT;
        if (segFill > 0) {
          const wPx = Math.max(1, ((segW - 1) * segFill) / TIMER_STEPS_PER_SEGMENT);
          this.hudGfx.fillStyle(fillCol, 0.92);
          this.hudGfx.fillRect(innerX + s * segW, innerY, wPx, innerH);
        }
      }
    }

    // Industrial cylindrical glass specular highlight along upper edge + dark underside shadow
    this.hudGfx.fillStyle(0xe8f4ff, 0.34);
    this.hudGfx.fillRect(innerX, innerY, innerW, Math.max(1, innerH * 0.32));
    this.hudGfx.fillStyle(0x000000, 0.35);
    this.hudGfx.fillRect(innerX, innerY + innerH * 0.72, innerW, Math.max(1, innerH * 0.28));
  }

  private pointerToPlayCell(px: number, py: number): { x: number; y: number } | null {
    const { x, y, size, cellSize } = this.playRect;
    if (px < x || py < y || px >= x + size || py >= y + size) return null;
    const cx = Math.floor((px - x) / cellSize);
    const cy = Math.floor((py - y) / cellSize);
    if (cx < 0 || cx >= GRID_SIZE || cy < 0 || cy >= GRID_SIZE) return null;
    return { x: cx, y: cy };
  }

  private emitState(): void {
    const st = getStageInfo(this.stageIndex);
    const snapshot: WozzleSnapshot = {
      mode: this.mode,
      stageIndex: this.stageIndex,
      levelNumber: st ? st.index + 1 : 100,
      isBonus: this.isBonus,
      isTestPlay: this.isTestPlay,
      themeIndex: this.themeIndex,
      score: this.score,
      lives: this.lives,
      canUndo: this.mode === 'playing' && this.moveHistory.length > 0,
      timerTicks: this.timerTicks,
      timerMaxTicks: TIMER_MAX_TICKS,
      cursorX: this.cursorX,
      cursorY: this.cursorY,
      selectedCellMask: this.playBoard[this.cursorY * GRID_SIZE + this.cursorX] & 0x0f,
      editorBufferPiece: this.editorBufferPiece,
      editorHasLevelClipboard: this.editorLevelClipboard !== null,
      editorDirty: this.editorDirty,
      editorBrushMask: this.editorBrushMask,
      banner: this.banner,
      playerName: this.playerName,
      highScores: this.highScores,
      settings: this.settings,
      progress: { ...this.savedProgress },
      isPortrait: this.isPortrait,
      lastAccessCodeUnlocked: this.lastAccessCodeUnlocked,
    };
    wozzleBridge.emitState(snapshot);
    this.syncLoopPowerState(true);
  }
}

export { ACCESS_CODES };
