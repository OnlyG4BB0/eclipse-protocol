import Phaser from 'phaser';
import { addIcon, setIcon, type IconName } from './Icons';
import { Colors, Css, mixColor, TEXT_RES, UITheme } from './Theme';

/** Radial button labels never render smaller than this (game px). */
export const RADIAL_LABEL_MIN_PX = 12;
/** Longest label that fits a secondary radial button at the minimum size. */
export { RADIAL_LABEL_MAX_CHARS } from '../../content/roles';

export type RadialButtonOptions = {
  radius: number;
  icon: IconName;
  label: string;
  hotkey?: string;
  showHotkey?: boolean;
  accent: number;
  primary?: boolean;
  depth?: number;
  onPress: () => void;
};

/**
 * Circular action button with icon, label, cooldown sweep ring and disabled state.
 * Visual state is dirty-checked so Graphics only redraw when something visible changes.
 */
export class RadialActionButton {
  readonly root: Phaser.GameObjects.Container;
  private readonly scene: Phaser.Scene;
  private readonly opts: RadialButtonOptions;
  private readonly base: Phaser.GameObjects.Graphics;
  private readonly ring: Phaser.GameObjects.Graphics;
  private readonly icon: Phaser.GameObjects.Image;
  private readonly label: Phaser.GameObjects.Text;
  private readonly cdText: Phaser.GameObjects.Text;
  private readonly iconSize: number;
  private currentIcon: IconName;
  private prevKey = '';
  private prevRingStep = -1;
  private maxCooldown = 0;
  private lastCooldown = 0;
  private wasEnabled = false;

  constructor(scene: Phaser.Scene, x: number, y: number, opts: RadialButtonOptions) {
    this.scene = scene;
    this.opts = opts;
    this.currentIcon = opts.icon;
    const r = opts.radius;
    const primary = Boolean(opts.primary);

    this.base = scene.add.graphics();
    this.ring = scene.add.graphics();
    this.iconSize = Math.round(r * (primary ? 0.78 : 0.82));
    const iconY = -r * (primary ? 0.12 : 0.1);
    this.icon = addIcon(scene, 0, iconY, opts.icon, this.iconSize, 0xffffff);

    this.label = scene.add
      .text(0, r * (primary ? 0.52 : 0.55), opts.label, {
        fontFamily: UITheme.fontDisplay,
        fontSize: `${Math.max(RADIAL_LABEL_MIN_PX, Math.round(r * (primary ? 0.2 : 0.24)))}px`,
        fontStyle: '800',
        color: Css.textPrimary,
        // Dark outline: the label stays readable over the cooldown pie and the glass body.
        stroke: '#05070f',
        strokeThickness: 3,
        resolution: TEXT_RES,
      })
      .setOrigin(0.5)
      .setLetterSpacing(0.5);

    this.cdText = scene.add
      .text(0, -r * 0.04, '', {
        fontFamily: UITheme.fontDisplay,
        fontSize: `${Math.round(r * (primary ? 0.56 : 0.62))}px`,
        fontStyle: '900',
        color: '#ffffff',
        stroke: '#05070f',
        strokeThickness: 5,
        resolution: TEXT_RES,
      })
      .setOrigin(0.5)
      .setVisible(false);

    this.fitLabel();
    const children: Phaser.GameObjects.GameObject[] = [this.base, this.ring, this.icon, this.label, this.cdText];

    if (opts.hotkey && opts.showHotkey) {
      const a = -Math.PI / 4;
      const kx = Math.cos(a) * r * 0.98;
      const ky = Math.sin(a) * r * 0.98;
      const kg = scene.add.graphics();
      kg.fillStyle(Colors.surface0, 0.96);
      kg.fillRoundedRect(kx - 14, ky - 12, 28, 24, 7);
      kg.lineStyle(1.25, Colors.lineStrong, 1);
      kg.strokeRoundedRect(kx - 14, ky - 12, 28, 24, 7);
      const kt = scene.add
        .text(kx, ky, opts.hotkey, {
          fontFamily: UITheme.fontMono,
          fontSize: '13px',
          fontStyle: '700',
          color: Css.textMuted,
          resolution: TEXT_RES,
        })
        .setOrigin(0.5);
      children.push(kg, kt);
    }

    // generous circular touch target (+12px) for thumbs
    const hitR = r + 12;
    const hit = scene.add
      .zone(0, 0, hitR * 2, hitR * 2)
      .setInteractive(new Phaser.Geom.Circle(hitR, hitR, hitR), Phaser.Geom.Circle.Contains);
    if (hit.input) hit.input.cursor = 'pointer';
    children.push(hit);

    this.root = scene.add.container(x, y, children).setDepth(opts.depth ?? 1800);

    hit.on('pointerdown', () => {
      scene.tweens.killTweensOf(this.root);
      this.root.setScale(1);
      scene.tweens.add({ targets: this.root, scale: 0.9, duration: 70, yoyo: true, ease: 'Quad.easeOut' });
      opts.onPress();
    });

    this.drawBase(false, opts.accent);
  }

  private fitLabel(): void {
    const maxW = this.opts.radius * (this.opts.primary ? 1.3 : 1.55);
    const fit = this.label.width > maxW ? maxW / this.label.width : 1;
    // Never shrink below a legible size: labels are kept short (<= RADIAL_LABEL_MAX_CHARS) instead.
    const basePx = parseFloat(String(this.label.style.fontSize)) || 12;
    this.label.setScale(Math.min(1, Math.max(RADIAL_LABEL_MIN_PX / basePx, fit)));
  }

  setPosition(x: number, y: number): void {
    this.root.setPosition(x, y);
  }

  setVisible(v: boolean): void {
    this.root.setVisible(v);
  }

  /** Same contract as the old ActionButtonWidget.setState (plus optional icon override). */
  setState(enabled: boolean, cooldown: number, accent: number, labelOverride?: string, iconOverride?: IconName): void {
    // Track the cooldown's starting value to draw a proportional sweep.
    if (cooldown > this.lastCooldown + 0.25 || (this.maxCooldown <= 0 && cooldown > 0)) {
      this.maxCooldown = cooldown;
    }
    if (cooldown <= 0.05) this.maxCooldown = 0;
    this.lastCooldown = cooldown;

    const cdInt = cooldown > 0.1 ? Math.ceil(cooldown) : 0;
    const label = labelOverride ?? this.opts.label;
    const icon = iconOverride ?? this.opts.icon;
    const stateKey = `${enabled ? 1 : 0}|${cdInt > 0 ? 1 : 0}|${accent}|${label}|${icon}`;

    if (stateKey !== this.prevKey) {
      this.prevKey = stateKey;
      if (label !== this.label.text) {
        this.label.setText(label);
        this.fitLabel();
      }
      if (icon !== this.currentIcon) {
        this.currentIcon = icon;
        setIcon(this.icon, icon, this.iconSize);
      }
      this.drawBase(enabled && cdInt === 0, accent);
      const onCd = cdInt > 0;
      this.icon.setTint(enabled && !onCd ? 0xffffff : onCd ? mixColor(accent, 0xffffff, 0.4) : Colors.textDim);
      this.icon.setAlpha(onCd ? 0.22 : enabled ? 1 : 0.7);
      // While cooling down the label stays readable (which button is which), only the icon dims.
      this.label.setColor(enabled && !onCd ? Css.textPrimary : onCd ? Css.textMuted : Css.textDim);
      this.label.setAlpha(onCd ? 0.8 : 1);
      this.root.setAlpha(enabled || onCd ? 1 : 0.78);

      const nowReady = enabled && !onCd;
      if (nowReady && !this.wasEnabled && this.root.visible) this.pulseReady(accent);
      this.wasEnabled = nowReady;
    }

    if (cdInt > 0) {
      if (this.cdText.text !== `${cdInt}`) this.cdText.setText(`${cdInt}`);
      this.cdText.setVisible(true);
      const frac = this.maxCooldown > 0 ? Phaser.Math.Clamp(cooldown / this.maxCooldown, 0, 1) : 1;
      const step = Math.round(frac * 120);
      if (step !== this.prevRingStep) {
        this.prevRingStep = step;
        this.drawCooldown(step / 120, accent);
      }
    } else if (this.cdText.visible || this.prevRingStep !== -1) {
      this.cdText.setVisible(false);
      this.prevRingStep = -1;
      this.ring.clear();
    }
  }

  private drawBase(active: boolean, accent: number): void {
    const g = this.base;
    const r = this.opts.radius;
    const primary = Boolean(this.opts.primary);
    g.clear();
    // drop shadow
    g.fillStyle(0x000000, 0.42);
    g.fillCircle(0, 5, r);
    // glass body
    g.fillStyle(active ? mixColor(Colors.surface0, accent, primary ? 0.2 : 0.14) : Colors.surface0, active ? 0.9 : 0.72);
    g.fillCircle(0, 0, r);
    // inner bevel highlight
    g.fillStyle(0xffffff, active ? 0.06 : 0.03);
    g.fillCircle(0, -r * 0.22, r * 0.78);
    g.fillStyle(active ? mixColor(Colors.surface0, accent, 0.08) : Colors.surface0, active ? 0.75 : 0.6);
    g.fillCircle(0, 0, r * 0.8);
    // outer ring
    if (active) {
      g.lineStyle(primary ? 9 : 7, accent, 0.16);
      g.strokeCircle(0, 0, r + 1);
    }
    g.lineStyle(primary ? 4 : 3, active ? accent : Colors.disabled, active ? 1 : 0.8);
    g.strokeCircle(0, 0, r - 1.5);
    // tick marks on the primary button for a "dial" feel
    if (primary) {
      g.lineStyle(2, active ? accent : Colors.line, active ? 0.55 : 0.6);
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const r0 = r * 0.86;
        const r1 = r * (i % 6 === 0 ? 0.78 : 0.82);
        g.lineBetween(Math.cos(a) * r0, Math.sin(a) * r0, Math.cos(a) * r1, Math.sin(a) * r1);
      }
    }
  }

  private drawCooldown(frac: number, accent: number): void {
    const g = this.ring;
    const r = this.opts.radius;
    g.clear();
    if (frac <= 0) return;
    const start = -Math.PI / 2;
    const end = start + Math.PI * 2 * frac;
    // dark pie of the remaining time
    g.fillStyle(0x000000, 0.5);
    g.slice(0, 0, r - 3, start, end, false);
    g.fillPath();
    // bright remaining-time arc on the rim
    g.lineStyle(this.opts.primary ? 5 : 4, accent, 0.95);
    g.beginPath();
    g.arc(0, 0, r - 1.5, start, end, false);
    g.strokePath();
  }

  private pulseReady(accent: number): void {
    const r = this.opts.radius;
    const ring = this.scene.add.circle(0, 0, r, accent, 0).setStrokeStyle(4, accent, 0.9);
    this.root.addAt(ring, 1);
    this.scene.tweens.add({
      targets: ring,
      scale: 1.35,
      alpha: 0,
      duration: 420,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  destroy(): void {
    this.root.destroy(true);
  }
}

export type RadialSlot = { x: number; y: number };

/**
 * Computes arc slots around a primary button: an inner ring (left → up) and an outer ring
 * interleaved between the inner slots, so 1–5 secondary buttons never overlap.
 */
export function computeRadialSlots(
  cx: number,
  cy: number,
  primaryR: number,
  secondaryR: number,
  gap: number,
): RadialSlot[] {
  const inner = primaryR + secondaryR + gap;
  const outer = inner + secondaryR * 2 + gap * 0.6;
  const deg = Math.PI / 180;
  const at = (radius: number, angDeg: number): RadialSlot => ({
    x: cx + Math.cos(angDeg * deg) * radius,
    y: cy - Math.sin(angDeg * deg) * radius,
  });
  return [at(inner, 180), at(inner, 135), at(inner, 90), at(outer, 157.5), at(outer, 112.5)];
}
