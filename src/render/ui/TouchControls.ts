import Phaser from 'phaser';
import { loadPrefs } from '../../config';
import { isTouchDevice } from '../viewport';

export class TouchControls {
  private readonly scene: Phaser.Scene;
  private readonly base: Phaser.GameObjects.Arc;
  private readonly innerRing: Phaser.GameObjects.Arc;
  private readonly thumb: Phaser.GameObjects.Arc;
  private pointerId: number | null = null;
  private originX = 185;
  private originY = 0;
  private readonly maxRadius = 86;
  dx = 0;
  dy = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    const isTouch = isTouchDevice() || scene.sys.game.device.input.touch;
    const scale = loadPrefs().touchScale;
    this.originY = scene.scale.height - 175;

    this.base = scene.add
      .circle(this.originX, this.originY, this.maxRadius * scale, 0x091122, 0.52)
      .setStrokeStyle(3, 0x00f5d4, 0.65)
      .setScrollFactor(0)
      .setDepth(1900)
      .setVisible(isTouch);

    this.innerRing = scene.add
      .circle(this.originX, this.originY, this.maxRadius * 0.48 * scale, 0x00f5d4, 0.08)
      .setStrokeStyle(2, 0x00f5d4, 0.25)
      .setScrollFactor(0)
      .setDepth(1900)
      .setVisible(isTouch);

    this.thumb = scene.add
      .circle(this.originX, this.originY, 36 * scale, 0x00f5d4, 0.78)
      .setStrokeStyle(3, 0xffffff, 0.85)
      .setScrollFactor(0)
      .setDepth(1901)
      .setVisible(isTouch);

    if (isTouch) {
      scene.input.on('pointerdown', this.onDown, this);
      scene.input.on('pointermove', this.onMove, this);
      scene.input.on('pointerup', this.onUp, this);
      scene.input.on('pointerupoutside', this.onUp, this);
    }
  }

  private onDown(p: Phaser.Input.Pointer): void {
    if (this.pointerId !== null) return;
    if (p.x > this.scene.scale.width * 0.42 || p.y < this.scene.scale.height * 0.34) return;
    this.pointerId = p.id;
    this.originX = p.x;
    this.originY = p.y;
    this.base.setPosition(p.x, p.y).setVisible(true);
    this.innerRing.setPosition(p.x, p.y).setVisible(true);
    this.thumb.setPosition(p.x, p.y).setVisible(true);
    this.dx = 0;
    this.dy = 0;
  }

  private onMove(p: Phaser.Input.Pointer): void {
    if (p.id !== this.pointerId) return;
    const vx = p.x - this.originX;
    const vy = p.y - this.originY;
    const dist = Math.hypot(vx, vy);
    const clamped = Math.min(dist, this.maxRadius);
    const ang = Math.atan2(vy, vx);
    this.thumb.setPosition(this.originX + Math.cos(ang) * clamped, this.originY + Math.sin(ang) * clamped);
    if (dist > 10) {
      this.dx = (vx / dist) * (clamped / this.maxRadius);
      this.dy = (vy / dist) * (clamped / this.maxRadius);
    } else {
      this.dx = 0;
      this.dy = 0;
    }
  }

  private onUp(p: Phaser.Input.Pointer): void {
    if (p.id !== this.pointerId) return;
    this.pointerId = null;
    this.dx = 0;
    this.dy = 0;
    this.originX = 185;
    this.originY = this.scene.scale.height - 175;
    this.base.setPosition(this.originX, this.originY);
    this.innerRing.setPosition(this.originX, this.originY);
    this.thumb.setPosition(this.originX, this.originY);
  }

  destroy(): void {
    this.scene.input.off('pointerdown', this.onDown, this);
    this.scene.input.off('pointermove', this.onMove, this);
    this.scene.input.off('pointerup', this.onUp, this);
    this.scene.input.off('pointerupoutside', this.onUp, this);
    this.base.destroy();
    this.innerRing.destroy();
    this.thumb.destroy();
  }
}
