import type Phaser from 'phaser';

/** Any display object that can fade and has a world position. */
export type AlphaObject = Phaser.GameObjects.GameObject &
  Phaser.GameObjects.Components.AlphaSingle &
  Phaser.GameObjects.Components.Visible &
  Phaser.GameObjects.Components.Transform;

/** Shared opacity multiplier (x-ray fade of a tall prop and all of its live overlays). */
export type FadeRef = { v: number };

/**
 * Live (non-baked) world animations. Everything static is baked into canvas textures;
 * only the entries below are touched per frame, and only while on screen.
 * All positions are world coordinates (used for camera culling).
 */
export type AnimatedWorldItem = (
  | { kind: 'pulse'; obj: AlphaObject; baseAlpha: number; speed: number; phase?: number }
  | { kind: 'spin'; obj: Phaser.GameObjects.Graphics | Phaser.GameObjects.Container | Phaser.GameObjects.Image; speed: number }
  | { kind: 'reactor_arcs'; gfx: Phaser.GameObjects.Graphics; cx: number; cy: number; r: number; color: number }
  | { kind: 'led_blink'; rects: Phaser.GameObjects.Rectangle[]; phase: number }
  | { kind: 'bubble_box'; x: number; y: number; w: number; h: number; color: number; timer: number; depth?: number }
  | { kind: 'flicker'; obj: AlphaObject; baseAlpha: number; phase: number }
  | { kind: 'sway'; obj: Phaser.GameObjects.Image; base: number; amp: number; speed: number; phase: number; baseAlpha: number }
) & { fade?: FadeRef };

/** Approximate world position of an animated item (for culling). */
export function animatedItemPos(item: AnimatedWorldItem): { x: number; y: number } {
  switch (item.kind) {
    case 'pulse':
    case 'spin':
    case 'flicker':
    case 'sway':
      return { x: item.obj.x, y: item.obj.y };
    case 'reactor_arcs':
      return { x: item.cx, y: item.cy };
    case 'led_blink': {
      const r = item.rects[0];
      return r ? { x: r.x, y: r.y } : { x: 0, y: 0 };
    }
    case 'bubble_box':
      return { x: item.x + item.w * 0.5, y: item.y };
  }
}

/** Shows / hides every display object owned by an item (camera culling). */
export function setItemVisible(item: AnimatedWorldItem, visible: boolean): void {
  switch (item.kind) {
    case 'pulse':
    case 'spin':
    case 'flicker':
    case 'sway':
      if (item.obj.visible !== visible) item.obj.setVisible(visible);
      return;
    case 'reactor_arcs':
      if (item.gfx.visible !== visible) item.gfx.setVisible(visible);
      return;
    case 'led_blink':
      for (let i = 0; i < item.rects.length; i++) {
        const r = item.rects[i]!;
        if (r.visible !== visible) r.setVisible(visible);
      }
      return;
    case 'bubble_box':
      return;
  }
}
