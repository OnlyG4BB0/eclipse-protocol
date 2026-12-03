import Phaser from 'phaser';
import { SoundEngine } from '../audio/SoundEngine';

/**
 * Full HD 1080p aspect-matched viewport manager + automatic mobile landscape rotation
 * (hardware orientation lock + CSS force-landscape fallback with exact touch remapping).
 */
export const FULL_HD_HEIGHT = 1080;
export const MIN_HD_WIDTH = 1728; // 16:10
export const MAX_HD_WIDTH = 2280; // ~21:9 ultrawide phones

export function isNativeApp(): boolean {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export function isTouchDevice(): boolean {
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0
  );
}

export function isPortraitViewport(): boolean {
  const vv = window.visualViewport;
  const w = vv ? vv.width : window.innerWidth;
  const h = vv ? vv.height : window.innerHeight;
  return h > w * 1.03;
}

export function isForceLandscape(): boolean {
  return document.body.classList.contains('force-landscape');
}

export function computeFullHdSize(): { width: number; height: number } {
  const vv = window.visualViewport;
  const vw = Math.max(320, vv ? vv.width : window.innerWidth);
  const vh = Math.max(320, vv ? vv.height : window.innerHeight);
  // Always compute landscape ratio so auto-rotated phones fill edge-to-edge in 1080p!
  const longSide = Math.max(vw, vh);
  const shortSide = Math.min(vw, vh);
  const aspect = longSide / shortSide;
  const width = Math.round(Math.max(MIN_HD_WIDTH, Math.min(MAX_HD_WIDTH, FULL_HD_HEIGHT * aspect)));
  return { width, height: FULL_HD_HEIGHT };
}

/** Syncs #ui-overlay to the exact display rectangle of the Phaser canvas inside #viewport-stage. */
export function syncOverlayBox(game: Phaser.Game): void {
  const overlay = document.getElementById('ui-overlay');
  const canvas = game.canvas;
  if (!overlay || !canvas) return;
  overlay.style.left = `${canvas.offsetLeft}px`;
  overlay.style.top = `${canvas.offsetTop}px`;
  overlay.style.width = `${canvas.offsetWidth}px`;
  overlay.style.height = `${canvas.offsetHeight}px`;
}

/**
 * Places an HTML input in exact logical Phaser coordinates (percentage-based),
 * so it stays perfectly aligned across desktop, mobile, and 90deg CSS auto-rotation!
 */
export function positionOverlayInput(
  el: HTMLInputElement,
  gameX: number,
  gameY: number,
  gameW: number,
  gameH: number,
  scene: Phaser.Scene,
): void {
  const sw = scene.scale.width;
  const sh = scene.scale.height;
  el.style.left = `${(gameX / sw) * 100}%`;
  el.style.top = `${(gameY / sh) * 100}%`;
  el.style.width = `${(gameW / sw) * 100}%`;
  el.style.height = `${(gameH / sh) * 100}%`;
  syncOverlayBox(scene.game);
}

/** Applies automatic CSS landscape rotation whenever a mobile/touch screen is held vertically. */
function applyOrientationClasses(): boolean {
  if (isNativeApp()) {
    document.body.classList.remove('force-landscape');
    return false;
  }
  const mobile = isTouchDevice() || Math.min(window.innerWidth, window.innerHeight) <= 920;
  const portrait = isPortraitViewport();
  const shouldRotate = mobile && portrait;
  const wasRotated = document.body.classList.contains('force-landscape');

  if (shouldRotate) {
    document.body.classList.add('force-landscape');
  } else {
    document.body.classList.remove('force-landscape');
  }
  return shouldRotate !== wasRotated;
}

export function installViewportAndRotation(game: Phaser.Game): void {
  // 1. Setup touch gate on mobile web (skipped automatically inside native Android APK!)
  const mobile = isTouchDevice() && !isNativeApp();
  if (mobile) {
    document.body.classList.add('needs-orient-gate');
    const enterBtn = document.getElementById('orient-enter');
    const gate = document.getElementById('orient-gate');

    const enterGame = (): void => {
      SoundEngine.unlock();
      document.body.classList.add('play-ready');
      document.body.classList.remove('needs-orient-gate');

      const docEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      const fsPromise = docEl.requestFullscreen?.() ?? docEl.webkitRequestFullscreen?.();
      if (fsPromise) {
        fsPromise
          .then(() => {
            const orient = screen.orientation as ScreenOrientation & {
              lock?: (mode: string) => Promise<void>;
            };
            return orient?.lock?.('landscape');
          })
          .catch(() => {
            // Fallback CSS force-landscape handles iOS / locked OS orientation seamlessly
          });
      } else {
        const orient = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        orient?.lock?.('landscape')?.catch(() => {
          // ignore
        });
      }

      refreshViewport();
      setTimeout(refreshViewport, 120);
      setTimeout(refreshViewport, 420);
    };

    enterBtn?.addEventListener('click', enterGame);
    gate?.addEventListener('click', (e) => {
      if (e.target === gate) enterGame();
    });
  } else {
    document.body.classList.add('play-ready');
  }

  // 2. Patch ScaleManager.getParentBounds so CSS rotate(90deg) measures pre-transform landscape clientWidth/clientHeight!
  const scaleMgr = game.scale as Phaser.Scale.ScaleManager & {
    getParentBounds: () => boolean;
    parent: HTMLElement | null;
    parentSize: Phaser.Structs.Size;
    canvasBounds: Phaser.Geom.Rectangle;
  };
  const origGetParentBounds = scaleMgr.getParentBounds.bind(scaleMgr);
  scaleMgr.getParentBounds = function patchedGetParentBounds(): boolean {
    if (isForceLandscape() && this.parent) {
      const w = this.parent.clientWidth;
      const h = this.parent.clientHeight;
      if (w > 0 && h > 0 && (this.parentSize.width !== w || this.parentSize.height !== h)) {
        this.parentSize.setSize(w, h);
        return true;
      }
      return false;
    }
    return origGetParentBounds();
  };

  // 3. Patch InputManager.transformPointer for mathematically exact 90deg clockwise CSS rotation touch mapping!
  const inputMgr = game.input;
  const origTransform = inputMgr.transformPointer.bind(inputMgr);
  inputMgr.transformPointer = function patchedTransformPointer(
    pointer: Phaser.Input.Pointer,
    pageX: number,
    pageY: number,
    wasMove: boolean,
  ): void {
    if (!isForceLandscape() || !game.canvas) {
      origTransform(pointer, pageX, pageY, wasMove);
      return;
    }

    const rect = game.canvas.getBoundingClientRect();
    const clientX = pageX - window.scrollX;
    const clientY = pageY - window.scrollY;
    const u = (clientX - rect.left) / Math.max(1, rect.width);
    const v = (clientY - rect.top) / Math.max(1, rect.height);

    // 90deg clockwise rotation: phone top (v=0) -> game left (x=0); phone right (u=1) -> game top (y=0)
    const gx = v * game.scale.width;
    const gy = (1 - u) * game.scale.height;

    const p0 = pointer.position;
    const p1 = pointer.prevPosition;
    p1.x = p0.x;
    p1.y = p0.y;
    const a = pointer.smoothFactor;
    if (!wasMove || a === 0) {
      p0.x = gx;
      p0.y = gy;
    } else {
      p0.x = gx * a + p1.x * (1 - a);
      p0.y = gy * a + p1.y * (1 - a);
    }
  };

  // 4. Unified responsive refresh handler
  const refreshViewport = (): void => {
    applyOrientationClasses();
    const { width, height } = computeFullHdSize();
    if (Math.abs(game.scale.width - width) > 4 || game.scale.height !== height) {
      game.scale.setGameSize(width, height);
    }
    game.scale.getParentBounds();
    game.scale.refresh();
    syncOverlayBox(game);
  };

  applyOrientationClasses();
  game.events.on(Phaser.Core.Events.READY, () => {
    refreshViewport();
    setTimeout(refreshViewport, 100);
  });
  game.scale.on(Phaser.Scale.Events.RESIZE, () => syncOverlayBox(game));

  window.addEventListener('resize', () => {
    refreshViewport();
    setTimeout(refreshViewport, 120);
  });
  window.addEventListener('orientationchange', () => {
    refreshViewport();
    setTimeout(refreshViewport, 180);
    setTimeout(refreshViewport, 450);
  });
  window.visualViewport?.addEventListener('resize', refreshViewport);
  document.addEventListener('fullscreenchange', () => {
    refreshViewport();
    setTimeout(refreshViewport, 150);
  });
}
