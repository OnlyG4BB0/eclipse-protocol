import Phaser from 'phaser';
import { loadPrefs } from '../../config';
import { isTouchDevice } from '../viewport';
import { addIcon } from './Icons';
import { Colors } from './Theme';

/**
 * Floating virtual joystick (bottom-left). Public API unchanged: `dx`, `dy` in [-1, 1] and `destroy()`.
 * Visuals are static Graphics drawn once; moving the stick only changes positions (zero redraws).
 */
export class TouchControls {
  private readonly scene: Phaser.Scene;
  private readonly base: Phaser.GameObjects.Container;
  private readonly thumb: Phaser.GameObjects.Container;
  private readonly arrows: Phaser.GameObjects.Image[] = [];
  private readonly enabled: boolean;
  private pointerId: number | null = null;
  private readonly homeX: number;
  private readonly homeY: number;
  private originX: number;
  private originY: number;
  private readonly maxRadius: number;
  dx = 0;
  dy = 0;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.enabled = isTouchDevice() || scene.sys.game.device.input.touch;
    const scale = loadPrefs().touchScale;
    this.maxRadius = Math.round(86 * scale);
    this.homeX = Math.round(70 + this.maxRadius + 24 * scale);
    this.homeY = scene.scale.height - Math.round(70 + this.maxRadius + 14 * scale);
    this.originX = this.homeX;
    this.originY = this.homeY;

    const R = this.maxRadius;
    const g = scene.add.graphics();
    g.fillStyle(0x000000, 0.28);
    g.fillCircle(0, 6, R + 10);
    g.fillStyle(Colors.surface0, 0.55);
    g.fillCircle(0, 0, R + 10);
    g.lineStyle(2, Colors.lineStrong, 0.9);
    g.strokeCircle(0, 0, R + 10);
    g.lineStyle(1.5, Colors.primary, 0.22);
    g.strokeCircle(0, 0, R * 0.55);
    // 12 dial ticks, cardinal ones longer
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const card = i % 3 === 0;
      const r0 = R + 4;
      const r1 = R - (card ? 10 : 4);
      g.lineStyle(card ? 2.5 : 1.5, Colors.primary, card ? 0.5 : 0.28);
      g.lineBetween(Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r1, Math.sin(a) * r1);
    }
    const baseKids: Phaser.GameObjects.GameObject[] = [g];
    const arrowDist = R * 0.78;
    const dirs: [number, number, number][] = [
      [0, -1, -90],
      [1, 0, 0],
      [0, 1, 90],
      [-1, 0, 180],
    ];
    for (const [ux, uy, deg] of dirs) {
      const a = addIcon(scene, ux * arrowDist, uy * arrowDist, 'chevronRight', Math.round(22 * scale), Colors.primary)
        .setAngle(deg)
        .setAlpha(0.45);
      this.arrows.push(a);
      baseKids.push(a);
    }
    this.base = scene.add.container(this.originX, this.originY, baseKids).setScrollFactor(0).setDepth(1900);

    const tg = scene.add.graphics();
    const tr = Math.round(38 * scale);
    tg.fillStyle(0x000000, 0.35);
    tg.fillCircle(0, 5, tr);
    tg.fillStyle(Colors.surface2, 0.95);
    tg.fillCircle(0, 0, tr);
    tg.fillStyle(Colors.primary, 0.22);
    tg.fillCircle(0, 0, tr);
    tg.fillStyle(0xffffff, 0.1);
    tg.fillCircle(0, -tr * 0.25, tr * 0.7);
    tg.lineStyle(3, Colors.primary, 0.95);
    tg.strokeCircle(0, 0, tr);
    tg.fillStyle(Colors.primary, 0.9);
    tg.fillCircle(0, 0, tr * 0.22);
    this.thumb = scene.add.container(this.originX, this.originY, [tg]).setScrollFactor(0).setDepth(1901);

    this.setIdleLook(true);
    this.base.setVisible(this.enabled);
    this.thumb.setVisible(this.enabled);

    if (this.enabled) {
      scene.input.on('pointerdown', this.onDown, this);
      scene.input.on('pointermove', this.onMove, this);
      scene.input.on('pointerup', this.onUp, this);
      scene.input.on('pointerupoutside', this.onUp, this);
    }
  }

  private setIdleLook(idle: boolean): void {
    this.base.setAlpha(idle ? 0.6 : 1);
    this.thumb.setAlpha(idle ? 0.75 : 1);
  }

  private onDown(p: Phaser.Input.Pointer): void {
    if (this.pointerId !== null) return;
    if (p.x > this.scene.scale.width * 0.42 || p.y < this.scene.scale.height * 0.34) return;
    // never steal a touch that landed on a HUD button
    if (this.scene.input.hitTestPointer(p).length > 0) return;
    this.pointerId = p.id;
    this.originX = p.x;
    this.originY = p.y;
    this.base.setPosition(p.x, p.y).setVisible(true);
    this.thumb.setPosition(p.x, p.y).setVisible(true);
    this.setIdleLook(false);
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
    // light up the arrow facing the drag direction
    const facing = [this.dy < -0.35, this.dx > 0.35, this.dy > 0.35, this.dx < -0.35];
    for (let i = 0; i < 4; i++) this.arrows[i]!.setAlpha(facing[i] ? 1 : 0.35);
  }

  private onUp(p: Phaser.Input.Pointer): void {
    if (p.id !== this.pointerId) return;
    this.pointerId = null;
    this.dx = 0;
    this.dy = 0;
    this.originX = this.homeX;
    this.originY = this.homeY;
    this.base.setPosition(this.originX, this.originY);
    this.thumb.setPosition(this.originX, this.originY);
    for (const a of this.arrows) a.setAlpha(0.45);
    this.setIdleLook(true);
  }

  destroy(): void {
    this.scene.input.off('pointerdown', this.onDown, this);
    this.scene.input.off('pointermove', this.onMove, this);
    this.scene.input.off('pointerup', this.onUp, this);
    this.scene.input.off('pointerupoutside', this.onUp, this);
    this.base.destroy(true);
    this.thumb.destroy(true);
  }
}
