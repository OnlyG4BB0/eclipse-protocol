import Phaser from 'phaser';

const scenePools = new WeakMap<Phaser.Scene, ParticlePool>();

/**
 * Zero-allocation particle pool.
 *
 * All Image objects are pre-allocated once; `emit()` takes positional arguments
 * (no per-particle object literals) and `update()` integrates motion manually
 * (no tweens, no closures), so steady-state gameplay produces no garbage.
 * When the pool is full the oldest particle is recycled.
 *
 * Use `ParticlePool.forScene(scene)` to share one auto-updating pool per scene
 * (it is destroyed automatically on scene shutdown).
 */
export class ParticlePool {
  private readonly images: Phaser.GameObjects.Image[] = [];
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly alpha0: Float32Array;
  private readonly scale0: Float32Array;
  private readonly scale1: Float32Array;
  private readonly gravity: Float32Array;
  private readonly drag: Float32Array;
  private readonly alive: Uint8Array;
  private readonly capacity: number;
  private readonly defaultDepth: number;
  private cursor = 0;
  private activeCount = 0;
  private destroyed = false;

  /**
   * Returns the shared pool of `scene`, creating it on first use. The shared pool updates
   * itself on the scene UPDATE event and is destroyed on scene SHUTDOWN, so callers only emit.
   */
  static forScene(scene: Phaser.Scene, capacity = 320, defaultDepth = 292): ParticlePool {
    const existing = scenePools.get(scene);
    if (existing && !existing.destroyed) return existing;

    const pool = new ParticlePool(scene, capacity, defaultDepth);
    scenePools.set(scene, pool);
    const onUpdate = (_time: number, delta: number): void => {
      pool.update(Math.min(0.05, delta / 1000));
    };
    scene.events.on(Phaser.Scenes.Events.UPDATE, onUpdate);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      scene.events.off(Phaser.Scenes.Events.UPDATE, onUpdate);
      if (scenePools.get(scene) === pool) scenePools.delete(scene);
      pool.destroy();
    });
    return pool;
  }

  constructor(scene: Phaser.Scene, capacity = 256, defaultDepth = 292) {
    this.capacity = capacity;
    this.defaultDepth = defaultDepth;
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.alpha0 = new Float32Array(capacity);
    this.scale0 = new Float32Array(capacity);
    this.scale1 = new Float32Array(capacity);
    this.gravity = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.alive = new Uint8Array(capacity);
    const initialKey = scene.textures.exists('fx_pixel') ? 'fx_pixel' : '__DEFAULT';
    for (let i = 0; i < capacity; i++) {
      const img = scene.add.image(0, 0, initialKey).setDepth(defaultDepth).setVisible(false).setActive(false);
      this.images.push(img);
    }
  }

  /**
   * Emits one particle. Positional args only so callers never allocate.
   * @param endScale scale at end of life (defaults to `scale`)
   * @param depth optional explicit depth (defaults to the pool's depth)
   * @param drag  linear velocity damping per second (0 = none)
   */
  emit(
    texture: string,
    x: number,
    y: number,
    vx: number,
    vy: number,
    lifeSec: number,
    tint: number,
    alpha: number,
    scale: number,
    gravity = 0,
    endScale = scale,
    depth = -1,
    drag = 0,
    blendAdd = false,
  ): void {
    if (this.destroyed || lifeSec <= 0) return;
    // Find a free slot starting at cursor; recycle the cursor slot if full.
    let idx = -1;
    for (let n = 0; n < this.capacity; n++) {
      const k = (this.cursor + n) % this.capacity;
      if (this.alive[k] === 0) {
        idx = k;
        break;
      }
    }
    if (idx < 0) idx = this.cursor;
    this.cursor = (idx + 1) % this.capacity;
    if (this.alive[idx] === 0) this.activeCount++;

    const img = this.images[idx]!;
    if (img.texture.key !== texture) img.setTexture(texture);
    img.setTint(tint);
    img.setAlpha(alpha);
    img.setScale(scale);
    img.setPosition(x, y);
    // Depth changes trigger a display-list re-sort, so only touch it when it really differs
    // (and fall back to the pool default instead of keeping the last explicit depth).
    const wantDepth = depth >= 0 ? depth : this.defaultDepth;
    if (img.depth !== wantDepth) img.setDepth(wantDepth);
    const wantBlend = blendAdd ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL;
    if (img.blendMode !== wantBlend) img.setBlendMode(wantBlend);
    img.setVisible(true).setActive(true);

    this.x[idx] = x;
    this.y[idx] = y;
    this.vx[idx] = vx;
    this.vy[idx] = vy;
    this.life[idx] = lifeSec;
    this.maxLife[idx] = lifeSec;
    this.alpha0[idx] = alpha;
    this.scale0[idx] = scale;
    this.scale1[idx] = endScale;
    this.gravity[idx] = gravity;
    this.drag[idx] = drag;
    this.alive[idx] = 1;
  }

  update(dt: number): void {
    if (this.activeCount === 0 || this.destroyed) return;
    for (let i = 0; i < this.capacity; i++) {
      if (this.alive[i] === 0) continue;
      const l = this.life[i]! - dt;
      const img = this.images[i]!;
      if (l <= 0) {
        this.alive[i] = 0;
        this.activeCount--;
        img.setVisible(false).setActive(false);
        continue;
      }
      this.life[i] = l;
      const d = this.drag[i]!;
      if (d > 0) {
        const k = Math.max(0, 1 - d * dt);
        this.vx[i] = this.vx[i]! * k;
        this.vy[i] = this.vy[i]! * k;
      }
      this.vy[i] = this.vy[i]! + this.gravity[i]! * dt;
      this.x[i] = this.x[i]! + this.vx[i]! * dt;
      this.y[i] = this.y[i]! + this.vy[i]! * dt;
      const t = 1 - l / this.maxLife[i]!;
      img.setPosition(this.x[i]!, this.y[i]!);
      img.setAlpha(this.alpha0[i]! * (1 - t));
      const s0 = this.scale0[i]!;
      const s1 = this.scale1[i]!;
      if (s0 !== s1) img.setScale(s0 + (s1 - s0) * t);
    }
  }

  get active(): number {
    return this.activeCount;
  }

  clear(): void {
    if (this.destroyed) return;
    for (let i = 0; i < this.capacity; i++) {
      if (this.alive[i] === 1) {
        this.alive[i] = 0;
        this.images[i]!.setVisible(false).setActive(false);
      }
    }
    this.activeCount = 0;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const img of this.images) img.destroy();
    this.images.length = 0;
    this.alive.fill(0);
    this.activeCount = 0;
  }
}
