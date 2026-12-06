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

/** True when the device CAN receive touches (touch laptops included). Use {@link isTouchUi} for UI decisions. */
export function isTouchDevice(): boolean {
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0
  );
}

function media(query: string): boolean {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  } catch {
    return false;
  }
}

/**
 * True when the PRIMARY pointer is a finger: phones and tablets, not a Windows laptop that merely has a
 * touch screen (those report maxTouchPoints > 0 but also a fine pointer: mouse / touchpad).
 */
export function isPrimaryTouch(): boolean {
  if (isNativeApp()) return true;
  if (typeof window.matchMedia !== 'function') return navigator.maxTouchPoints > 0;
  return media('(pointer: coarse)') && !media('(any-pointer: fine)');
}

export type InputMode = 'touch' | 'keyboard';
let inputMode: InputMode | null = null;
const inputModeListeners = new Set<(mode: InputMode) => void>();

/**
 * Current control scheme. Starts from the primary pointer, then follows what the player actually uses:
 * a real touch switches to the touch HUD, a key press or a real mouse movement switches back.
 */
export function getInputMode(): InputMode {
  if (inputMode === null) inputMode = isPrimaryTouch() ? 'touch' : 'keyboard';
  return inputMode;
}

/** UI should show touch controls (joystick, big buttons) instead of keyboard hints. */
export function isTouchUi(): boolean {
  return getInputMode() === 'touch';
}

function setInputMode(mode: InputMode): void {
  if (getInputMode() === mode) return;
  inputMode = mode;
  for (const cb of inputModeListeners) cb(mode);
}

/** Subscribes to control-scheme changes; returns the unsubscribe function. */
export function onInputModeChange(cb: (mode: InputMode) => void): () => void {
  inputModeListeners.add(cb);
  return () => inputModeListeners.delete(cb);
}

let compactCache: boolean | null = null;
/**
 * Phone-sized touch screen (CSS short side < 500 px). The 1080p UI is shown at ~36% there, so small
 * text and touch targets are enlarged. Uses the physical screen, so the soft keyboard never flips it.
 */
export function isCompactScreen(): boolean {
  if (compactCache === null) {
    const sw = window.screen?.width || window.innerWidth;
    const sh = window.screen?.height || window.innerHeight;
    compactCache = (isPrimaryTouch() || isTouchDevice()) && Math.min(sw, sh) < 500;
  }
  return compactCache;
}

/** Font size for the 1080p UI: on compact screens small text grows to stay legible (>= ~8.7 CSS px). */
export function uiFontSize(size: number): number {
  if (!isCompactScreen() || size >= 30) return size;
  return Math.min(30, Math.max(24, Math.round(size * 1.35)));
}

/** Multiplier for HUD touch targets on compact screens. */
export function compactTouchMul(): number {
  return isCompactScreen() ? 1.3 : 1;
}

/** Suggested MatchScene camera zoom: +20% on phones so operatives stay readable (base tuned for 1080p). */
export function matchCameraZoom(base = 2.15): number {
  return isCompactScreen() ? Math.round(base * 1.2 * 100) / 100 : base;
}

/** The focused overlay text field (room code, callsign, meeting chat), if any. */
export function focusedOverlayInput(): HTMLInputElement | null {
  const el = document.activeElement;
  return el instanceof HTMLInputElement && el.classList.contains('eclipse-input') ? el : null;
}

/**
 * Replaces keyboard-only hints in role / help copy on touch: "[X]" becomes "il pulsante ABILITÀ".
 * In keyboard mode the text is returned unchanged.
 */
export function controlHint(text: string): string {
  if (!isTouchUi()) return text;
  const names: Record<string, string> = {
    X: 'ABILITÀ',
    Q: 'ASSIMILA',
    V: 'SABOTA',
    E: 'USA',
    R: 'SEGNALA',
    F: 'CONDOTTO',
    C: 'CAMBIA',
    M: 'MAPPA',
    'F/C': 'CONDOTTO',
  };
  const name = (key: string): string => names[key] ?? key;
  return text
    .replace(/\b(premi|attiva|riattiva|usa)\s+\[([A-Z](?:\/[A-Z])?)\]/gi, (_m, verb: string, key: string) =>
      `${verb.toLowerCase() === 'riattiva' ? 'ritocca' : 'tocca'} ${name(key)}`,
    )
    .replace(/\s*\[([A-Z](?:\/[A-Z])?)\]/g, (_m, key: string) => ` (${name(key)})`);
}

/**
 * Re-lays a scene out (usually `scene.restart`) when the game size REALLY changed. Phaser emits RESIZE on
 * every refresh even with an unchanged size, and restarting while a text field is focused (soft keyboard
 * opening) removed the room-code / callsign / chat field mid-typing: that case waits for the blur.
 */
export function bindSceneRelayout(scene: Phaser.Scene, relayout: () => void): void {
  let builtW = scene.scale.width;
  let builtH = scene.scale.height;
  let pending = false;
  const check = (): void => {
    if (!scene.sys.isActive()) return;
    if (scene.scale.width === builtW && scene.scale.height === builtH) {
      pending = false;
      return;
    }
    if (focusedOverlayInput()) {
      pending = true;
      return;
    }
    pending = false;
    builtW = scene.scale.width;
    builtH = scene.scale.height;
    relayout();
  };
  const onBlur = (): void => {
    if (pending) setTimeout(check, 120);
  };
  scene.scale.on(Phaser.Scale.Events.RESIZE, check);
  document.addEventListener('focusout', onBlur);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    scene.scale.off(Phaser.Scale.Events.RESIZE, check);
    document.removeEventListener('focusout', onBlur);
  });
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

/** Follows the control scheme actually in use (touch laptops, tablets with keyboards, hybrids). */
function installInputModeTracking(): void {
  if (!isPrimaryTouch()) document.body.classList.add('fine-pointer');
  window.addEventListener('touchstart', () => setInputMode('touch'), { capture: true, passive: true });
  window.addEventListener(
    'keydown',
    (e) => {
      // Soft keyboards also emit keydown (often key "Unidentified" / keyCode 229) while typing.
      if (e.isComposing || e.keyCode === 229 || e.key === 'Unidentified') return;
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
      setInputMode('keyboard');
    },
    { capture: true },
  );
  let mouseTravel = 0;
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      mouseTravel += Math.abs(e.movementX) + Math.abs(e.movementY);
      if (mouseTravel > 40) {
        mouseTravel = 0;
        setInputMode('keyboard');
      }
    },
    { capture: true, passive: true },
  );
  window.addEventListener('touchend', () => {
    mouseTravel = 0;
  }, { capture: true, passive: true });
}

export function installViewportAndRotation(game: Phaser.Game): void {
  installInputModeTracking();
  // The flex container (#game-root) already centres the canvas. Phaser's own auto-centre computes its
  // margins from the UNROTATED parent bounds, which pushed the canvas off-screen under CSS
  // force-landscape and offset it by ~15 px on phones (double centring).
  game.scale.autoCenter = Phaser.Scale.Center.NO_CENTER;
  const clearCanvasMargins = (): void => {
    if (!game.canvas) return;
    game.canvas.style.marginLeft = '0px';
    game.canvas.style.marginTop = '0px';
  };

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
    // Desktop with a touch screen: the splash also accepts Enter / Space.
    const onGateKey = (e: KeyboardEvent): void => {
      if (document.body.classList.contains('play-ready')) {
        window.removeEventListener('keydown', onGateKey);
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        window.removeEventListener('keydown', onGateKey);
        enterGame();
      }
    };
    window.addEventListener('keydown', onGateKey);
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

  // 4. Soft keyboard handling: while an overlay text field is focused and only the height shrank,
  // keep the stage at its last size (no refit to a tiny box, no RESIZE that restarts the scene and
  // removes the field) and slide the stage up so the field stays above the keyboard.
  const stage = document.getElementById('viewport-stage');
  let stable: { vw: number; vh: number; stageW: number; stageH: number } | null = null;
  let keyboardLocked = false;
  let liftPx = 0;
  const viewportDims = (): { vw: number; vh: number } => {
    const vv = window.visualViewport;
    return { vw: vv ? vv.width : window.innerWidth, vh: vv ? vv.height : window.innerHeight };
  };
  const releaseKeyboardLock = (): void => {
    if (!keyboardLocked || !stage) return;
    keyboardLocked = false;
    liftPx = 0;
    stage.style.width = '';
    stage.style.height = '';
    stage.style.transform = '';
  };
  const handleSoftKeyboard = (): boolean => {
    const input = focusedOverlayInput();
    if (!input || !stable || !stage) return false;
    const { vw, vh } = viewportDims();
    const sameWidth = Math.abs(vw - stable.vw) < 2;
    if (!sameWidth || vh >= stable.vh - 40) {
      // keyboard closed (or a real rotation): leave the lock to the normal refresh
      if (keyboardLocked && sameWidth && vh >= stable.vh - 40) {
        releaseKeyboardLock();
        return false;
      }
      return keyboardLocked && sameWidth;
    }
    if (!keyboardLocked) {
      keyboardLocked = true;
      stage.style.width = `${stable.stageW}px`;
      stage.style.height = `${stable.stageH}px`;
    }
    if (!isForceLandscape()) {
      const vv = window.visualViewport;
      const visibleBottom = (vv ? vv.offsetTop + vv.height : window.innerHeight) - 8;
      const rect = input.getBoundingClientRect();
      const overflow = rect.bottom - visibleBottom;
      liftPx = Math.max(0, Math.min(stable.stageH * 0.75, liftPx + overflow));
      stage.style.transform = liftPx > 0 ? `translateY(${-Math.round(liftPx)}px)` : '';
    }
    game.scale.updateBounds(); // pointer mapping follows the lifted canvas
    return true;
  };

  // 5. Unified responsive refresh handler
  const refreshViewport = (): void => {
    if (handleSoftKeyboard()) return;
    releaseKeyboardLock();
    applyOrientationClasses();
    const { width, height } = computeFullHdSize();
    let refreshed = false;
    if (Math.abs(game.scale.width - width) > 4 || game.scale.height !== height) {
      game.scale.setGameSize(width, height); // refreshes (and emits RESIZE) itself
      refreshed = true;
    }
    // Only refit when the parent really changed: refresh() always emits RESIZE, and every RESIZE
    // used to restart the menu / lobby / HUD scenes.
    if (game.scale.getParentBounds() && !refreshed) game.scale.refresh();
    clearCanvasMargins();
    game.scale.updateBounds();
    syncOverlayBox(game);
    if (stage) {
      const { vw, vh } = viewportDims();
      stable = { vw, vh, stageW: stage.offsetWidth, stageH: stage.offsetHeight };
    }
  };

  document.addEventListener('focusout', (e) => {
    if (!(e.target instanceof HTMLInputElement) || !e.target.classList.contains('eclipse-input')) return;
    setTimeout(() => {
      if (focusedOverlayInput()) return;
      if (keyboardLocked) {
        releaseKeyboardLock();
        refreshViewport();
      }
    }, 60);
  });

  applyOrientationClasses();
  game.events.on(Phaser.Core.Events.READY, () => {
    clearCanvasMargins();
    refreshViewport();
    setTimeout(refreshViewport, 100);
  });
  game.scale.on(Phaser.Scale.Events.RESIZE, () => {
    clearCanvasMargins();
    syncOverlayBox(game);
  });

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
