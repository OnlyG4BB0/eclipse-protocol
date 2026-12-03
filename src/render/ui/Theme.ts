import Phaser from 'phaser';

export const UITheme = {
  fontDisplay: "'Orbitron', sans-serif",
  fontPixel: "'Silkscreen', monospace",
  fontBody: "'Rajdhani', sans-serif",
  fontMono: "'JetBrains Mono', monospace",

  bgVoid: 0x05070f,
  bgPanel: 0x0b1020,
  bgCard: 0x111930,
  bgCardHover: 0x1a284b,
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
  textPrimary: '#eef6ff',
  textMuted: '#99aecb',
  textDim: '#5b6f8e',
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
  alpha = 0.93,
  fill: number = UITheme.bgPanel,
): void {
  g.clear();
  g.fillStyle(0x020308, 0.7);
  g.fillRoundedRect(x + 6, y + 8, w, h, 12);

  g.fillStyle(fill, alpha);
  g.fillRoundedRect(x, y, w, h, 12);

  g.fillStyle(accent, 0.09);
  g.fillRoundedRect(x + 3, y + 3, w - 6, Math.min(44, h * 0.25), 9);

  g.lineStyle(2, UITheme.borderSubtle, 0.92);
  g.strokeRoundedRect(x, y, w, h, 12);

  const len = Math.min(26, w * 0.16, h * 0.3);
  g.lineStyle(3, accent, 0.95);
  g.beginPath();
  g.moveTo(x, y + len);
  g.lineTo(x, y + 6);
  g.lineTo(x + 6, y);
  g.lineTo(x + len, y);
  g.strokePath();

  g.beginPath();
  g.moveTo(x + w - len, y);
  g.lineTo(x + w - 6, y);
  g.lineTo(x + w, y + 6);
  g.lineTo(x + w, y + len);
  g.strokePath();

  g.beginPath();
  g.moveTo(x, y + h - len);
  g.lineTo(x, y + h - 6);
  g.lineTo(x + 6, y + h);
  g.lineTo(x + len, y + h);
  g.strokePath();

  g.beginPath();
  g.moveTo(x + w - len, y + h);
  g.lineTo(x + w - 6, y + h);
  g.lineTo(x + w, y + h - 6);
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
    const yOff = pressed ? 3 : 0;
    bg.fillStyle(0x020308, 0.7);
    bg.fillRoundedRect(-opts.w / 2 + 3, -opts.h / 2 + 6, opts.w, opts.h, 10);
    bg.fillStyle(fill, 0.97);
    bg.fillRoundedRect(-opts.w / 2, -opts.h / 2 + yOff, opts.w, opts.h, 10);
    if (hovered) {
      bg.fillStyle(accent, 0.16);
      bg.fillRoundedRect(-opts.w / 2 + 3, -opts.h / 2 + 3 + yOff, opts.w - 6, opts.h - 6, 8);
    }
    bg.lineStyle(hovered ? 3 : 2, hovered ? accent : UITheme.borderSubtle, hovered ? 1 : 0.88);
    bg.strokeRoundedRect(-opts.w / 2, -opts.h / 2 + yOff, opts.w, opts.h, 10);

    bg.fillStyle(accent, hovered ? 1 : 0.82);
    bg.fillRoundedRect(-opts.w / 2 + 6, -opts.h / 2 + 9 + yOff, 6, opts.h - 18, 3);
  };

  renderState(false, false);

  const children: Phaser.GameObjects.GameObject[] = [bg];

  const mainText = scene.add
    .text(6, opts.sublabel ? -11 : 0, opts.label, {
      fontFamily: UITheme.fontDisplay,
      fontSize: `${opts.fontSize ?? 22}px`,
      fontStyle: '800',
      color: UITheme.textPrimary,
      resolution: 2,
    })
    .setOrigin(0.5, 0.5);
  children.push(mainText);

  if (opts.sublabel) {
    const sub = scene.add
      .text(6, 16, opts.sublabel, {
        fontFamily: UITheme.fontBody,
        fontSize: '17px',
        fontStyle: '600',
        color: UITheme.textMuted,
        resolution: 2,
      })
      .setOrigin(0.5, 0.5);
    children.push(sub);
  }

  const hit = scene.add
    .rectangle(0, 0, opts.w, opts.h, 0xffffff, 0)
    .setInteractive({ useHandCursor: true });
  children.push(hit);

  const container = scene.add.container(opts.x, opts.y, children);

  hit.on('pointerover', () => {
    renderState(true, false);
    scene.tweens.add({ targets: container, scale: 1.025, duration: 110, ease: 'Quad.easeOut' });
    opts.onHover?.();
  });
  hit.on('pointerout', () => {
    renderState(false, false);
    scene.tweens.add({ targets: container, scale: 1, duration: 120, ease: 'Quad.easeOut' });
  });
  hit.on('pointerdown', () => {
    renderState(true, true);
    container.setScale(0.975);
  });
  hit.on('pointerup', () => {
    renderState(true, false);
    container.setScale(1.02);
    opts.onClick();
  });

  return container;
}
