import Phaser from 'phaser';

export const UITheme = {
  fontDisplay: "'Orbitron', sans-serif",
  fontPixel: "'Silkscreen', monospace",
  fontBody: "'Rajdhani', sans-serif",
  fontMono: "'JetBrains Mono', monospace",

  bgVoid: 0x05070f,
  bgPanel: 0x0b1020,
  bgCard: 0x111930,
  bgCardHover: 0x182444,
  borderSubtle: 0x243456,
  borderCyan: 0x00f5d4,
  borderCrimson: 0xff2a6d,
  borderViolet: 0x8b5cf6,
  borderAmber: 0xffb703,

  cyan: '#00f5d4',
  crimson: '#ff2a6d',
  violet: '#a855f7',
  amber: '#ffb703',
  emerald: '#38ef7d',
  textPrimary: '#e8f1ff',
  textMuted: '#8ca0bf',
  textDim: '#566987',
} as const;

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
};

/** Draws a beveled sci-fi HUD panel with glowing corner brackets. */
export function drawSciFiPanel(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: number = UITheme.borderCyan,
  alpha = 0.92,
  fill: number = UITheme.bgPanel,
): void {
  g.clear();
  // Drop shadow
  g.fillStyle(0x020308, 0.65);
  g.fillRoundedRect(x + 4, y + 6, w, h, 8);

  // Main body
  g.fillStyle(fill, alpha);
  g.fillRoundedRect(x, y, w, h, 8);

  // Subtle scanline top highlight
  g.fillStyle(accent, 0.08);
  g.fillRoundedRect(x + 2, y + 2, w - 4, Math.min(28, h * 0.25), 6);

  // Outer border
  g.lineStyle(1.5, UITheme.borderSubtle, 0.9);
  g.strokeRoundedRect(x, y, w, h, 8);

  // Glowing tactical corner brackets
  const len = Math.min(16, w * 0.15, h * 0.3);
  g.lineStyle(2, accent, 0.95);
  // Top-left
  g.beginPath();
  g.moveTo(x, y + len);
  g.lineTo(x, y + 4);
  g.lineTo(x + 4, y);
  g.lineTo(x + len, y);
  g.strokePath();
  // Top-right
  g.beginPath();
  g.moveTo(x + w - len, y);
  g.lineTo(x + w - 4, y);
  g.lineTo(x + w, y + 4);
  g.lineTo(x + w, y + len);
  g.strokePath();
  // Bottom-left
  g.beginPath();
  g.moveTo(x, y + h - len);
  g.lineTo(x, y + h - 4);
  g.lineTo(x + 4, y + h);
  g.lineTo(x + len, y + h);
  g.strokePath();
  // Bottom-right
  g.beginPath();
  g.moveTo(x + w - len, y + h);
  g.lineTo(x + w - 4, y + h);
  g.lineTo(x + w, y + h - 4);
  g.lineTo(x + w, y + h - len);
  g.strokePath();
}

export function createSciFiButton(scene: Phaser.Scene, opts: SciFiButtonOptions): Phaser.GameObjects.Container {
  const accent = opts.accent ?? UITheme.borderCyan;
  const baseFill = opts.fill ?? UITheme.bgCard;
  const bg = scene.add.graphics();

  const renderState = (hovered: boolean, pressed: boolean): void => {
    bg.clear();
    const fill = hovered ? UITheme.bgCardHover : baseFill;
    const yOff = pressed ? 2 : 0;
    bg.fillStyle(0x020308, 0.65);
    bg.fillRoundedRect(-opts.w / 2 + 2, -opts.h / 2 + 4, opts.w, opts.h, 6);
    bg.fillStyle(fill, 0.96);
    bg.fillRoundedRect(-opts.w / 2, -opts.h / 2 + yOff, opts.w, opts.h, 6);
    if (hovered) {
      bg.fillStyle(accent, 0.14);
      bg.fillRoundedRect(-opts.w / 2 + 2, -opts.h / 2 + 2 + yOff, opts.w - 4, opts.h - 4, 5);
    }
    bg.lineStyle(hovered ? 2 : 1.5, hovered ? accent : UITheme.borderSubtle, hovered ? 1 : 0.85);
    bg.strokeRoundedRect(-opts.w / 2, -opts.h / 2 + yOff, opts.w, opts.h, 6);

    // Left accent bar
    bg.fillStyle(accent, hovered ? 1 : 0.75);
    bg.fillRoundedRect(-opts.w / 2 + 4, -opts.h / 2 + 6 + yOff, 4, opts.h - 12, 2);
  };

  renderState(false, false);

  const children: Phaser.GameObjects.GameObject[] = [bg];

  const mainText = scene.add
    .text(4, opts.sublabel ? -7 : 0, opts.label, {
      fontFamily: UITheme.fontDisplay,
      fontSize: `${opts.fontSize ?? 15}px`,
      fontStyle: '700',
      color: UITheme.textPrimary,
    })
    .setOrigin(0.5, 0.5);
  children.push(mainText);

  if (opts.sublabel) {
    const sub = scene.add
      .text(4, 11, opts.sublabel, {
        fontFamily: UITheme.fontBody,
        fontSize: '12px',
        fontStyle: '600',
        color: UITheme.textMuted,
      })
      .setOrigin(0.5, 0.5);
    children.push(sub);
  }

  const hit = scene.add
    .rectangle(0, 0, opts.w, opts.h, 0xffffff, 0)
    .setInteractive({ useHandCursor: true });
  children.push(hit);

  hit.on('pointerover', () => {
    renderState(true, false);
    opts.onHover?.();
  });
  hit.on('pointerout', () => renderState(false, false));
  hit.on('pointerdown', () => renderState(true, true));
  hit.on('pointerup', () => {
    renderState(true, false);
    opts.onClick();
  });

  return scene.add.container(opts.x, opts.y, children);
}
