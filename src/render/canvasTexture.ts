import Phaser from 'phaser';

/**
 * Registers a finished (never redrawn) canvas as a texture.
 *
 * Phaser's `textures.addCanvas()` builds a CanvasTexture, whose constructor reads the whole canvas
 * back with `getImageData()` (for getPixel / refresh). For the 2048 px world bake chunks that is a
 * ~16 MB synchronous read-back each, the main cause of the frozen frame at match start. Static
 * canvases never need that buffer: a plain Texture uploads the canvas to the GPU directly.
 *
 * Returns null when the key is already taken (same contract as addCanvas).
 */
export function addStaticCanvasTexture(
  scene: Phaser.Scene,
  key: string,
  canvas: HTMLCanvasElement,
): Phaser.Textures.Texture | null {
  const tm = scene.textures;
  if (tm.exists(key)) return null;
  const tex = tm.create(key, canvas, canvas.width, canvas.height);
  if (!tex) return null;
  tex.add('__BASE', 0, 0, 0, canvas.width, canvas.height);
  tm.emit(Phaser.Textures.Events.ADD, key, tex);
  tm.emit(Phaser.Textures.Events.ADD_KEY + key, tex);
  return tex;
}
