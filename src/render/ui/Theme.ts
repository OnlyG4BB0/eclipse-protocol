import Phaser from 'phaser';
import { compactTouchMul, isCompactScreen, isTouchUi, uiFontSize } from '../viewport';
import { addIcon, type IconName } from './Icons';

/**
 * ECLIPSE PROTOCOL — UI design tokens.
 *
 * One accent per semantic state:
 *   primary  (cyan)    → default / crew / navigation / info
 *   danger   (crimson) → Eclissi / kill / leave / destructive
 *   warning  (amber)   → report / vote / alerts / host
 *   success  (emerald) → confirm / start / tasks done
 *   special  (violet)  → abilities / vents / cosmetics / online
 *
 * The legacy keys (bgPanel, borderCyan, cyan…) are kept for every module that already uses them.
 */
export const UITheme = {
  fontDisplay: "'Orbitron', sans-serif",
  fontPixel: "'Silkscreen', monospace",
  fontBody: "'Rajdhani', sans-serif",
  fontMono: "'JetBrains Mono', monospace",

  bgVoid: 0x05070f,
  bgPanel: 0x0a1020,
  bgCard: 0x101829,
  bgCardHover: 0x17223b,
  borderSubtle: 0x22314f,
  borderCyan: 0x00f5d4,
  borderCrimson: 0xff2a6d,
  borderViolet: 0x8b5cf6,
  borderAmber: 0xffb703,

  cyan: '#00f5d4',
  crimson: '#ff2a6d',
  violet: '#a78bfa',
  amber: '#ffb703',
  emerald: '#38ef7d',
  textPrimary: '#eef4ff',
  textMuted: '#a3b3cf',
  textDim: '#62759a',
} as const;

/** Numeric colour tokens (Phaser fills / strokes / tints). */
export const Colors = {
  void: 0x05070f,
  scrim: 0x02040a,
  surface0: 0x0a1020,
  surface1: 0x101829,
  surface2: 0x17223b,
  surface3: 0x1f2d4c,
  line: 0x22314f,
  lineStrong: 0x34476e,
  white: 0xffffff,
  textPrimary: 0xeef4ff,
  textMuted: 0xa3b3cf,
  textDim: 0x62759a,
  disabled: 0x3a4a6b,

  primary: 0x00f5d4,
  danger: 0xff2a6d,
  warning: 0xffb703,
  success: 0x38ef7d,
  special: 0x8b5cf6,
} as const;

/** CSS colour tokens matching {@link Colors}. */
export const Css = {
  textPrimary: '#eef4ff',
  textMuted: '#a3b3cf',
  textDim: '#62759a',
  inverse: '#05070f',
  primary: '#00f5d4',
  danger: '#ff2a6d',
  warning: '#ffb703',
  success: '#38ef7d',
  special: '#a78bfa',
} as const;

/** 8-px spacing grid. */
export const Space = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

/** Text resolution for crisp glyphs on high-DPI / auto-rotated phones. */
export const TEXT_RES = 2;

export type TypeRole = 'display' | 'h1' | 'h2' | 'h3' | 'body' | 'bodySm' | 'label' | 'caption' | 'number';

type TypeSpec = { family: string; size: number; weight: string; spacing?: number; upper?: boolean };

/** Consistent type scale (sizes in 1080p logical pixels). */
export const TypeScale: Record<TypeRole, TypeSpec> = {
  display: { family: UITheme.fontDisplay, size: 68, weight: '900', spacing: 2 },
  h1: { family: UITheme.fontDisplay, size: 32, weight: '900', spacing: 1 },
  h2: { family: UITheme.fontDisplay, size: 23, weight: '800', spacing: 1 },
  h3: { family: UITheme.fontDisplay, size: 18, weight: '800', spacing: 1 },
  body: { family: UITheme.fontBody, size: 24, weight: '600' },
  bodySm: { family: UITheme.fontBody, size: 20, weight: '600' },
  label: { family: UITheme.fontMono, size: 15, weight: '700', spacing: 2, upper: true },
  caption: { family: UITheme.fontMono, size: 13, weight: '500', spacing: 1 },
  number: { family: UITheme.fontDisplay, size: 30, weight: '900' },
};

export function cssHex(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

export function hexToNum(css: string): number {
  return Phaser.Display.Color.HexStringToColor(css).color;
}

/** Mixes two colours (t = 0 → a, t = 1 → b). */
export function mixColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

export type UiTextOverrides = Partial<Phaser.Types.GameObjects.Text.TextStyle> & { size?: number };

/** Creates a text object using the shared type scale. */
export function uiText(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  role: TypeRole = 'body',
  overrides: UiTextOverrides = {},
): Phaser.GameObjects.Text {
  const spec = TypeScale[role];
  const { size, ...rest } = overrides;
  const style: Phaser.Types.GameObjects.Text.TextStyle = {
    fontFamily: spec.family,
    fontSize: `${uiFontSize(size ?? spec.size)}px`,
    fontStyle: spec.weight,
    color: role === 'label' || role === 'caption' ? Css.textMuted : Css.textPrimary,
    resolution: TEXT_RES,
    ...rest,
  };
  const t = scene.add.text(x, y, spec.upper ? text.toUpperCase() : text, style);
  if (spec.spacing) t.setLetterSpacing(spec.spacing);
  return t;
}

/** Draws a clean rounded card (no brackets): used for list rows, tiles and chips. */
export function drawCard(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: {
    fill?: number;
    fillAlpha?: number;
    stroke?: number;
    strokeAlpha?: number;
    strokeWidth?: number;
    radius?: number;
    accentBar?: number;
    shadow?: boolean;
  } = {},
): void {
  const r = opts.radius ?? Radius.md;
  if (opts.shadow) {
    g.fillStyle(0x000000, 0.35);
    g.fillRoundedRect(x, y + 5, w, h, r);
  }
  g.fillStyle(opts.fill ?? Colors.surface1, opts.fillAlpha ?? 0.96);
  g.fillRoundedRect(x, y, w, h, r);
  // subtle top sheen
  g.fillStyle(0xffffff, 0.025);
  g.fillRoundedRect(x + 2, y + 2, w - 4, Math.min(h * 0.45, 40), { tl: r - 2, tr: r - 2, bl: 0, br: 0 });
  if ((opts.strokeWidth ?? 1.5) > 0) {
    g.lineStyle(opts.strokeWidth ?? 1.5, opts.stroke ?? Colors.line, opts.strokeAlpha ?? 1);
    g.strokeRoundedRect(x, y, w, h, r);
  }
  if (opts.accentBar !== undefined) {
    g.fillStyle(opts.accentBar, 1);
    g.fillRoundedRect(x + 6, y + Math.min(14, h * 0.22), 4, h - Math.min(28, h * 0.44), 2);
  }
}

/** Draws the signature HUD panel: soft shadow, glass fill, hairline border, accent top edge + corner ticks. */
export function drawSciFiPanel(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: number = UITheme.borderCyan,
  alpha = 0.93,
  fill: number = UITheme.bgPanel,
): void {
  g.clear();
  const r = Radius.lg;
  // shadow
  g.fillStyle(0x000000, 0.45 * Math.min(1, alpha + 0.1));
  g.fillRoundedRect(x + 2, y + 10, w, h, r);
  // body
  g.fillStyle(fill, alpha);
  g.fillRoundedRect(x, y, w, h, r);
  // accent wash at the top
  const washH = Math.min(64, h * 0.3);
  g.fillStyle(accent, 0.055);
  g.fillRoundedRect(x + 2, y + 2, w - 4, washH, { tl: r - 2, tr: r - 2, bl: 0, br: 0 });
  g.fillStyle(accent, 0.03);
  g.fillRect(x + 2, y + washH * 0.55, w - 4, washH * 0.45);
  // hairline border
  g.lineStyle(1.5, Colors.lineStrong, 0.85);
  g.strokeRoundedRect(x, y, w, h, r);
  // accent top edge
  const edge = Math.min(w - r * 2, Math.max(60, w * 0.22));
  g.fillStyle(accent, 0.95);
  g.fillRoundedRect(x + r + 4, y - 1.5, edge, 3, 1.5);
  g.fillStyle(accent, 0.35);
  g.fillRoundedRect(x + r + 10 + edge, y - 1, Math.min(28, w * 0.05), 2, 1);
  // corner ticks
  const t = Math.min(18, w * 0.08, h * 0.12);
  g.lineStyle(2, accent, 0.8);
  g.beginPath();
  g.moveTo(x + w - t - 4, y + h + 4);
  g.lineTo(x + w + 4, y + h + 4);
  g.lineTo(x + w + 4, y + h - t - 4);
  g.strokePath();
  g.lineStyle(2, accent, 0.45);
  g.beginPath();
  g.moveTo(x - 4, y + h - t - 4);
  g.lineTo(x - 4, y + h + 4);
  g.lineTo(x + t + 4, y + h + 4);
  g.strokePath();
}

export type ButtonVariant = 'default' | 'primary' | 'ghost';

export type SciFiButtonOptions = {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  sublabel?: string;
  accent?: number;
  fill?: number;
  fontSize?: number;
  onClick: () => void;
  onHover?: () => void;
  /** Optional vector icon drawn left of the label (or centred when the label is empty). */
  icon?: IconName;
  /** 'primary' = filled accent CTA, 'ghost' = transparent outline, default = card button. */
  variant?: ButtonVariant;
  /** Persistent "on" state (tabs, toggles, chosen options). */
  selected?: boolean;
  /** Dims the button and ignores input. */
  disabled?: boolean;
  /** Text alignment inside the button. */
  align?: 'center' | 'left';
  radius?: number;
};

/**
 * Standard button. Returns a Container positioned at its centre (backward compatible API).
 * The click only fires when the press both starts and ends on the button.
 */
export function createSciFiButton(scene: Phaser.Scene, opts: SciFiButtonOptions): Phaser.GameObjects.Container {
  const accent = opts.accent ?? UITheme.borderCyan;
  const variant: ButtonVariant = opts.variant ?? 'default';
  const baseFill = opts.fill ?? UITheme.bgCard;
  const w = opts.w;
  const h = opts.h;
  const r = opts.radius ?? Math.min(Radius.md, h / 2);
  const disabled = Boolean(opts.disabled);
  const bg = scene.add.graphics();

  const labelColor = (hovered: boolean): string => {
    if (disabled) return Css.textDim;
    if (variant === 'primary') return Css.inverse;
    if (variant === 'ghost') return hovered ? Css.textPrimary : Css.textMuted;
    return Css.textPrimary;
  };

  const renderState = (hovered: boolean, pressed: boolean): void => {
    bg.clear();
    const yOff = pressed ? 2 : 0;
    const x0 = -w / 2;
    const y0 = -h / 2 + yOff;
    if (variant !== 'ghost' && !pressed) {
      bg.fillStyle(0x000000, 0.4);
      bg.fillRoundedRect(x0 + 1, -h / 2 + 5, w, h, r);
    }
    if (variant === 'primary') {
      const fill = disabled ? Colors.surface2 : hovered ? mixColor(accent, 0xffffff, 0.18) : accent;
      bg.fillStyle(fill, disabled ? 0.9 : 1);
      bg.fillRoundedRect(x0, y0, w, h, r);
      if (!disabled) {
        bg.fillStyle(0xffffff, 0.16);
        bg.fillRoundedRect(x0 + 3, y0 + 3, w - 6, h * 0.42, { tl: r - 3, tr: r - 3, bl: 0, br: 0 });
      }
      bg.lineStyle(1.5, disabled ? Colors.line : mixColor(accent, 0xffffff, 0.35), 1);
      bg.strokeRoundedRect(x0, y0, w, h, r);
      return;
    }
    if (variant === 'ghost') {
      bg.fillStyle(hovered ? accent : 0xffffff, hovered ? 0.1 : 0.02);
      bg.fillRoundedRect(x0, y0, w, h, r);
      bg.lineStyle(1.5, hovered || opts.selected ? accent : Colors.lineStrong, hovered ? 1 : 0.9);
      bg.strokeRoundedRect(x0, y0, w, h, r);
      return;
    }
    const sel = Boolean(opts.selected);
    const fill = hovered && !disabled ? UITheme.bgCardHover : sel ? mixColor(baseFill, accent, 0.14) : baseFill;
    bg.fillStyle(fill, disabled ? 0.6 : 0.97);
    bg.fillRoundedRect(x0, y0, w, h, r);
    bg.fillStyle(0xffffff, 0.03);
    bg.fillRoundedRect(x0 + 2, y0 + 2, w - 4, h * 0.42, { tl: r - 2, tr: r - 2, bl: 0, br: 0 });
    if ((hovered || sel) && !disabled) {
      bg.fillStyle(accent, sel ? 0.1 : 0.08);
      bg.fillRoundedRect(x0 + 2, y0 + 2, w - 4, h - 4, Math.max(2, r - 2));
    }
    const strokeCol = disabled ? Colors.line : hovered || sel ? accent : Colors.lineStrong;
    bg.lineStyle(sel ? 2.5 : 1.5, strokeCol, disabled ? 0.6 : 1);
    bg.strokeRoundedRect(x0, y0, w, h, r);
    if (!disabled && h >= 40) {
      bg.fillStyle(accent, hovered || sel ? 1 : 0.75);
      bg.fillRoundedRect(x0 + 6, y0 + Math.min(12, h * 0.25), 4, h - Math.min(24, h * 0.5), 2);
    }
  };

  renderState(false, false);
  const children: Phaser.GameObjects.GameObject[] = [bg];

  const fontSize = uiFontSize(opts.fontSize ?? 22);
  const leftAlign = opts.align === 'left';
  const iconSize = Math.round(Math.min(h * 0.46, fontSize * 1.35));
  const hasLabel = opts.label.length > 0;

  const mainText = scene.add
    .text(0, opts.sublabel ? -h * 0.14 : 0, opts.label, {
      fontFamily: UITheme.fontDisplay,
      fontSize: `${fontSize}px`,
      fontStyle: '800',
      color: labelColor(false),
      resolution: TEXT_RES,
    })
    .setOrigin(leftAlign ? 0 : 0.5, 0.5)
    .setLetterSpacing(0.5);
  children.push(mainText);

  let sub: Phaser.GameObjects.Text | null = null;
  if (opts.sublabel) {
    sub = scene.add
      .text(0, h * 0.2, opts.sublabel, {
        fontFamily: UITheme.fontBody,
        fontSize: `${uiFontSize(Math.max(15, Math.round((opts.fontSize ?? 22) * 0.74)))}px`,
        fontStyle: '600',
        color: variant === 'primary' ? 'rgba(5,7,15,0.78)' : Css.textMuted,
        resolution: TEXT_RES,
      })
      .setOrigin(leftAlign ? 0 : 0.5, 0.5);
    children.push(sub);
  }

  let icon: Phaser.GameObjects.Image | null = null;
  if (opts.icon) {
    const iconTint = disabled
      ? Colors.textDim
      : variant === 'primary'
        ? Colors.void
        : variant === 'ghost'
          ? Colors.textMuted
          : accent;
    icon = addIcon(scene, 0, 0, opts.icon, iconSize, iconTint);
    children.push(icon);
  }

  // Layout: icon + label group centred (or left aligned with padding)
  const gap = hasLabel && icon ? Math.round(iconSize * 0.45) : 0;
  // Long labels (or the enlarged phone font) shrink to fit instead of spilling out of the button;
  // label and sub-label are fitted separately so a long title never shrinks a short caption.
  const avail = w - (leftAlign ? (variant === 'default' ? 40 : 34) : 28) - (icon ? iconSize + gap : 0);
  if (hasLabel && avail > 0) {
    if (mainText.width > avail) mainText.setScale(avail / mainText.width);
    if (sub && sub.width > avail) sub.setScale(avail / sub.width);
  }
  const textW = Math.max(mainText.displayWidth, sub?.displayWidth ?? 0);
  const groupW = (icon ? iconSize : 0) + gap + (hasLabel ? textW : 0);
  const startX = leftAlign ? -w / 2 + (variant === 'default' ? 22 : 18) : -groupW / 2;
  if (icon) {
    icon.setPosition(startX + iconSize / 2, 0);
  }
  const textX = startX + (icon ? iconSize + gap : 0);
  if (leftAlign) {
    mainText.setX(textX);
    sub?.setX(textX);
  } else {
    const cx = icon ? textX + textW / 2 : 0;
    mainText.setX(cx);
    sub?.setX(cx);
  }

  // Phones: the 1080p layout is shown at ~36%, so the hit area reaches past the drawn edge.
  const compact = isCompactScreen();
  const hitW = compact ? w + 16 : w;
  const hitH = compact ? Math.max(h, Math.min(h + 32, 124)) : h; // +16 per side: never into a neighbour
  const hit = scene.add.rectangle(0, 0, hitW, hitH, 0xffffff, 0);
  if (!disabled) hit.setInteractive({ useHandCursor: true });
  children.push(hit);

  const container = scene.add.container(opts.x, opts.y, children);
  if (disabled) container.setAlpha(0.55);

  let pressed = false;
  let hovered = false;
  // Only the hover-scale tween is ever replaced: killing every tween of the container would also
  // freeze an entry slide-in (staggerIn animates x / y / alpha) half-way if hovered mid-flight.
  let hoverTween: Phaser.Tweens.Tween | null = null;
  const tweenScale = (to: number, duration: number): void => {
    hoverTween?.stop();
    hoverTween = scene.tweens.add({
      targets: container,
      scale: to,
      duration,
      ease: 'Quad.easeOut',
      onComplete: () => {
        hoverTween = null;
      },
    });
  };
  const applyHover = (on: boolean): void => {
    hovered = on;
    mainText.setColor(labelColor(on));
    if (icon && variant === 'ghost') icon.setTint(on ? accent : Colors.textMuted);
  };

  hit.on('pointerover', () => {
    renderState(true, false);
    applyHover(true);
    tweenScale(1.02, 110);
    opts.onHover?.();
  });
  hit.on('pointerout', () => {
    pressed = false;
    renderState(false, false);
    applyHover(false);
    tweenScale(1, 120);
  });
  hit.on('pointerdown', () => {
    pressed = true;
    renderState(true, true);
    hoverTween?.stop();
    hoverTween = null;
    container.setScale(0.98);
  });
  hit.on('pointerup', () => {
    const wasPressed = pressed;
    pressed = false;
    if (!container.active) return;
    renderState(hovered, false);
    hoverTween?.stop();
    hoverTween = null;
    container.setScale(hovered ? 1.02 : 1);
    if (wasPressed) opts.onClick();
  });

  return container;
}

/** Round icon-only button (top bars, HUD utilities). */
export function createIconButton(
  scene: Phaser.Scene,
  opts: {
    x: number;
    y: number;
    size?: number | undefined;
    icon: IconName;
    accent?: number | undefined;
    active?: boolean | undefined;
    tooltip?: string | undefined;
    badge?: string | undefined;
    onClick: () => void;
  },
): Phaser.GameObjects.Container {
  const size = opts.size ?? 56;
  const r = size / 2;
  const accent = opts.accent ?? Colors.primary;
  const g = scene.add.graphics();
  const draw = (hover: boolean, press: boolean): void => {
    g.clear();
    g.fillStyle(0x000000, 0.4);
    g.fillCircle(0, 4, r);
    g.fillStyle(opts.active ? mixColor(Colors.surface1, accent, 0.18) : hover ? Colors.surface2 : Colors.surface1, 0.94);
    g.fillCircle(0, press ? 1.5 : 0, r);
    g.lineStyle(opts.active || hover ? 2 : 1.5, opts.active || hover ? accent : Colors.lineStrong, 1);
    g.strokeCircle(0, press ? 1.5 : 0, r);
  };
  draw(false, false);
  const ic = addIcon(scene, 0, 0, opts.icon, Math.round(size * 0.46), opts.active ? accent : Colors.textPrimary);
  const kids: Phaser.GameObjects.GameObject[] = [g, ic];
  if (opts.tooltip) {
    const tip = scene.add
      .text(0, r + 14, opts.tooltip, {
        fontFamily: UITheme.fontMono,
        fontSize: `${uiFontSize(13)}px`,
        fontStyle: '700',
        color: Css.textMuted,
        resolution: TEXT_RES,
      })
      .setOrigin(0.5, 0)
      .setLetterSpacing(1);
    kids.push(tip);
  }
  if (opts.badge) {
    const bx = r * 0.72;
    const by = -r * 0.72;
    const bg2 = scene.add.graphics();
    bg2.fillStyle(Colors.surface3, 1);
    bg2.fillRoundedRect(bx - 11, by - 10, 22, 20, 6);
    bg2.lineStyle(1, Colors.lineStrong, 1);
    bg2.strokeRoundedRect(bx - 11, by - 10, 22, 20, 6);
    const bt = scene.add
      .text(bx, by, opts.badge, {
        fontFamily: UITheme.fontMono,
        fontSize: '12px',
        fontStyle: '700',
        color: Css.textMuted,
        resolution: TEXT_RES,
      })
      .setOrigin(0.5);
    kids.push(bg2, bt);
  }
  // Invisible hit circle: at least ~120 game px (≈44 CSS px) on phones, the visual stays small.
  const hitD = Math.max(size + 12, isCompactScreen() ? Math.min(120, size * 1.7) : 0);
  const hit = scene.add
    .zone(0, 0, hitD, hitD)
    .setInteractive(new Phaser.Geom.Circle(hitD / 2, hitD / 2, hitD / 2), Phaser.Geom.Circle.Contains);
  if (hit.input) hit.input.cursor = 'pointer';
  kids.push(hit);
  const c = scene.add.container(opts.x, opts.y, kids);
  let pressed = false;
  hit.on('pointerover', () => draw(true, false));
  hit.on('pointerout', () => {
    pressed = false;
    draw(false, false);
  });
  hit.on('pointerdown', () => {
    pressed = true;
    draw(true, true);
  });
  hit.on('pointerup', () => {
    const was = pressed;
    pressed = false;
    if (!c.active) return;
    draw(true, false);
    if (was) opts.onClick();
  });
  return c;
}

/** Small rounded status chip with optional icon. Returns container (origin left-centre). */
export function createChip(
  scene: Phaser.Scene,
  x: number,
  y: number,
  label: string,
  opts: { accent?: number; icon?: IconName; filled?: boolean; size?: number; textColor?: string } = {},
): Phaser.GameObjects.Container {
  const accent = opts.accent ?? Colors.primary;
  const fs = uiFontSize(opts.size ?? 14);
  const h = Math.round(fs * 2);
  const txt = scene.add
    .text(0, 0, label.toUpperCase(), {
      fontFamily: UITheme.fontMono,
      fontSize: `${fs}px`,
      fontStyle: '700',
      color: opts.textColor ?? (opts.filled ? Css.inverse : cssHex(accent)),
      resolution: TEXT_RES,
    })
    .setOrigin(0, 0.5)
    .setLetterSpacing(1);
  const iconSize = Math.round(fs * 1.15);
  const padX = Math.round(fs * 0.8);
  let ic: Phaser.GameObjects.Image | null = null;
  if (opts.icon) ic = addIcon(scene, padX + iconSize / 2, 0, opts.icon, iconSize, opts.filled ? Colors.void : accent);
  txt.setX(padX + (ic ? iconSize + 6 : 0));
  const w = txt.x + txt.width + padX;
  const g = scene.add.graphics();
  g.fillStyle(accent, opts.filled ? 1 : 0.12);
  g.fillRoundedRect(0, -h / 2, w, h, h / 2);
  g.lineStyle(1.25, accent, opts.filled ? 1 : 0.55);
  g.strokeRoundedRect(0, -h / 2, w, h, h / 2);
  const kids: Phaser.GameObjects.GameObject[] = [g, txt];
  if (ic) kids.push(ic);
  const c = scene.add.container(x, y, kids);
  c.setSize(w, h);
  return c;
}

/** Full-screen dim scrim that swallows input. */
export function addScrim(scene: Phaser.Scene, alpha = 0.82, onTap?: () => void): Phaser.GameObjects.Rectangle {
  const { width: w, height: h } = scene.scale;
  const r = scene.add.rectangle(w / 2, h / 2, w, h, Colors.scrim, alpha).setInteractive();
  if (onTap) r.on('pointerdown', onTap);
  return r;
}

/** Cheap pop-in transition for a modal container (alpha + slight scale from its centre). */
export function popIn(scene: Phaser.Scene, target: Phaser.GameObjects.Container, duration = 170): void {
  target.setAlpha(0);
  scene.tweens.add({ targets: target, alpha: 1, duration, ease: 'Quad.easeOut' });
}

/** Staggered entry for a list of objects (slide up + fade). */
export function staggerIn(
  scene: Phaser.Scene,
  targets: readonly {
    x: number;
    y: number;
    setAlpha(value?: number): unknown;
    setPosition(x?: number, y?: number): unknown;
  }[],
  opts: { dy?: number; dx?: number; delay?: number; step?: number; duration?: number } = {},
): void {
  targets.forEach((t, i) => {
    const tx = t.x;
    const ty = t.y;
    t.setAlpha(0);
    t.setPosition(tx + (opts.dx ?? 0), ty + (opts.dy ?? 18));
    scene.tweens.add({
      targets: t,
      x: tx,
      y: ty,
      alpha: 1,
      delay: (opts.delay ?? 0) + i * (opts.step ?? 40),
      duration: opts.duration ?? 260,
      ease: 'Cubic.easeOut',
    });
  });
}

/** Fades the main camera in from the void colour. */
export function fadeInScene(scene: Phaser.Scene, duration = 220): void {
  scene.cameras.main.fadeIn(duration, 5, 7, 15);
}

const leavingCams = new WeakSet<Phaser.Cameras.Scene2D.Camera>();

/** Fades out then starts another scene. Repeated calls during the fade are ignored. */
export function goToScene(scene: Phaser.Scene, key: string, data?: object, duration = 150): void {
  const cam = scene.cameras.main;
  if (leavingCams.has(cam)) return;
  leavingCams.add(cam);
  scene.input.enabled = false;
  cam.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
    scene.input.enabled = true;
    scene.scene.start(key, data);
  });
  cam.fadeOut(duration, 5, 7, 15);
}

/**
 * Close button for modal panels, right-aligned at `rightX`: an "ESC" key cap with a keyboard,
 * an icon + "CHIUDI" on touch (no keyboard there).
 */
export function createModalCloseButton(
  scene: Phaser.Scene,
  rightX: number,
  y: number,
  onClick: () => void,
  accent: number = UITheme.borderCrimson,
): Phaser.GameObjects.Container {
  const touch = isTouchUi();
  const w = touch ? Math.round(168 * Math.min(1.15, compactTouchMul())) : 96;
  return createSciFiButton(scene, {
    x: rightX - w / 2,
    y,
    w,
    h: 54,
    label: touch ? 'CHIUDI' : 'ESC',
    ...(touch ? { icon: 'close' as const } : {}),
    accent,
    fontSize: touch ? 17 : 18,
    onClick,
  });
}
