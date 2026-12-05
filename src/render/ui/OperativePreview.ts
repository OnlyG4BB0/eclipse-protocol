import Phaser from 'phaser';
import type { SuitLook } from '../../types';
import {
  ensureOperativeTextures,
  operativeAnimKey,
  operativeFrame,
  type OperativeAnim,
} from '../pixel/SpriteForge';

export type { OperativeAnim };

/**
 * Resolves one frame of an operative animation for UI previews. Delegates to SpriteForge's
 * atlas layout (texture `${baseKey}`, frames `${anim}_${i}`) and falls back to the legacy
 * per-frame texture keys (`${baseKey}_${anim}_${i}`) if an older texture is still around.
 */
export function operativeFrameRef(
  scene: Phaser.Scene,
  baseKey: string,
  anim: OperativeAnim,
  index = 0,
): { key: string; frame?: string } {
  if (scene.textures.exists(baseKey)) {
    const frameName = `${anim}_${index}`;
    if (scene.textures.get(baseKey).has(frameName)) return { key: baseKey, frame: frameName };
  }
  return { key: `${baseKey}_${anim}_${index}` };
}

/** Plays an operative animation if registered, otherwise just shows its first frame. */
export function playOperative(
  sprite: Phaser.GameObjects.Sprite,
  baseKey: string,
  anim: OperativeAnim,
  ignoreIfPlaying = true,
): void {
  const animKey = operativeAnimKey(baseKey, anim);
  if (sprite.scene.anims.exists(animKey)) {
    sprite.play(animKey, ignoreIfPlaying);
    return;
  }
  const ref = operativeFrameRef(sprite.scene, baseKey, anim);
  sprite.setTexture(ref.key, ref.frame);
}

/** Creates an operative sprite (bottom-anchored like in-world actors) and starts the animation. */
export function addOperativeSprite(
  scene: Phaser.Scene,
  x: number,
  y: number,
  look: SuitLook,
  anim: OperativeAnim = 'idle',
  scale = 2,
): { sprite: Phaser.GameObjects.Sprite; baseKey: string } {
  const f = operativeFrame(scene, look, anim, 0);
  const sprite = scene.add.sprite(x, y, f.key, f.frame).setOrigin(0.5, 0.88).setScale(scale);
  playOperative(sprite, f.key, anim);
  return { sprite, baseKey: f.key };
}

/** Switches an existing preview sprite to a (possibly new) look + animation. */
export function setOperativeLook(
  sprite: Phaser.GameObjects.Sprite,
  look: SuitLook,
  anim: OperativeAnim,
): string {
  const baseKey = ensureOperativeTextures(sprite.scene, look);
  playOperative(sprite, baseKey, anim, false);
  return baseKey;
}
