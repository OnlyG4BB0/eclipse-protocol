import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { loadPrefs, savePrefs } from '../../config';
import { getHelmet, HELMETS, randomLook, SUIT_COLORS, VISOR_COLORS } from '../../content/cosmetics';
import { GameSession } from '../../net/session';
import type { SuitLook } from '../../types';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
import { createSciFiButton, drawSciFiPanel, UITheme } from '../ui/Theme';
import { positionOverlayInput } from '../viewport';

export class ArmoryScene extends Phaser.Scene {
  private returnTo = 'MenuScene';
  private draftLook: SuitLook = loadPrefs().look;
  private previewMode: 'idle' | 'walk' | 'scan' | 'wave' | 'dance' | 'parasite' = 'idle';
  private previewSprite: Phaser.GameObjects.Sprite | null = null;
  private helmetDescTxt: Phaser.GameObjects.Text | null = null;
  private nameInput: HTMLInputElement | null = null;

  constructor() {
    super('ArmoryScene');
  }

  create(data?: { returnTo?: string }): void {
    this.returnTo = data?.returnTo ?? 'MenuScene';
    const prefs = loadPrefs();
    this.draftLook = { ...prefs.look };
    this.removeInput();
    this.buildUI(prefs.name);

    this.scale.on('resize', this.onResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', this.onResize, this);
      this.removeInput();
    });
  }

  private onResize(): void {
    if (this.scene.isActive('ArmoryScene')) this.scene.restart({ returnTo: this.returnTo });
  }

  private removeInput(): void {
    if (this.nameInput) {
      this.nameInput.remove();
      this.nameInput = null;
    }
  }

  private refreshPreview(): void {
    if (!this.previewSprite) return;
    const key = ensureOperativeTextures(this, this.draftLook);
    this.previewSprite.play(`${key}_${this.previewMode}`, true);
    const hDef = getHelmet(this.draftLook.helmet);
    this.helmetDescTxt?.setText(`${hDef.name.toUpperCase()} — ${hDef.desc}`);
  }

  private buildUI(initialName: string): void {
    const { width: w, height: h } = this.scale;

    const panelW = Math.min(1620, w - 56);
    const panelH = Math.min(960, h - 56);
    const px = w / 2 - panelW / 2;
    const py = h / 2 - panelH / 2;

    const frame = this.add.graphics();
    drawSciFiPanel(frame, px, py, panelW, panelH, UITheme.borderCyan, 0.96);

    this.add.text(px + 42, py + 32, 'ARMERIA ASTRA // PERSONALIZZAZIONE TUTA EVA', {
      fontFamily: UITheme.fontDisplay,
      fontSize: '32px',
      fontStyle: '900',
      color: '#ffffff',
      resolution: 2,
    });

    // Left Stage: Giant 5.0x HD Pixel Art Preview with glowing floor pad
    const stageX = px + 265;
    const stageY = py + 370;
    const stageGfx = this.add.graphics();
    stageGfx.fillStyle(0x060b17, 0.96);
    stageGfx.fillRoundedRect(stageX - 210, stageY - 240, 420, 435, 14);
    stageGfx.lineStyle(3, 0x1e3a5f, 1);
    stageGfx.strokeRoundedRect(stageX - 210, stageY - 240, 420, 435, 14);
    stageGfx.fillStyle(0x00f5d4, 0.16);
    stageGfx.fillEllipse(stageX, stageY + 115, 220, 50);

    const baseKey = ensureOperativeTextures(this, this.draftLook);
    this.previewSprite = this.add
      .sprite(stageX, stageY + 115, `${baseKey}_idle_0`)
      .setOrigin(0.5, 0.88)
      .setScale(5.0);

    // 6 Animation Preview Tabs (2 rows x 3 cols)
    const modes: { id: 'idle' | 'walk' | 'scan' | 'wave' | 'dance' | 'parasite'; label: string }[] = [
      { id: 'idle', label: 'IDLE' },
      { id: 'walk', label: 'CORSA' },
      { id: 'scan', label: 'SCAN' },
      { id: 'wave', label: 'SALUTO' },
      { id: 'dance', label: 'DANZA' },
      { id: 'parasite', label: 'ECLISSI' },
    ];
    modes.forEach((m, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      createSciFiButton(this, {
        x: stageX - 140 + col * 140,
        y: stageY + 235 + row * 64,
        w: 130,
        h: 52,
        label: m.label,
        accent: m.id === 'parasite' ? UITheme.borderCrimson : UITheme.borderCyan,
        fontSize: 16,
        onClick: () => {
          SoundEngine.playSfx('ui_hover');
          this.previewMode = m.id;
          this.refreshPreview();
        },
      });
    });

    // Name HTML Input cleanly mapped via viewport percentages!
    this.add.text(stageX - 210, stageY + 350, 'CALLSIGN OPERATIVO:', {
      fontFamily: UITheme.fontMono,
      fontSize: '18px',
      fontStyle: '700',
      color: UITheme.textMuted,
      resolution: 2,
    });

    const overlay = document.getElementById('ui-overlay');
    if (overlay) {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.maxLength = 14;
      inp.value = initialName;
      inp.className = 'eclipse-input interactive';
      inp.style.fontSize = 'clamp(14px, 2.5vmin, 24px)';
      overlay.appendChild(inp);
      positionOverlayInput(inp, stageX - 210, stageY + 382, 420, 66, this);
      this.nameInput = inp;
    }

    // Right Column: Huge Easy-to-Tap Suit Swatches, Visor Chips & Helmets
    const rightX = px + 530;
    const rightW = panelW - 570;

    this.add.text(rightX, py + 108, 'COLORE CORAZZA EVA:', {
      fontFamily: UITheme.fontMono,
      fontSize: '20px',
      fontStyle: '700',
      color: UITheme.cyan,
      resolution: 2,
    });

    SUIT_COLORS.forEach((sc, idx) => {
      const col = idx % 7;
      const row = Math.floor(idx / 7);
      const sx = rightX + 46 + col * 102;
      const sy = py + 178 + row * 84;
      const hex = Phaser.Display.Color.HexStringToColor(sc.primary).color;

      const swatch = this.add
        .circle(sx, sy, 31, hex, 1)
        .setStrokeStyle(4, 0xffffff, this.draftLook.suit === sc.id ? 1 : 0.3)
        .setInteractive({ useHandCursor: true });

      swatch.on('pointerdown', () => {
        SoundEngine.playSfx('ui_click');
        this.draftLook.suit = sc.id;
        this.refreshPreview();
      });
    });

    this.add.text(rightX, py + 336, 'TINTA VISORE OTTICO:', {
      fontFamily: UITheme.fontMono,
      fontSize: '20px',
      fontStyle: '700',
      color: UITheme.cyan,
      resolution: 2,
    });

    const vBtnW = Math.floor((rightW - 50) / 6);
    VISOR_COLORS.forEach((vc, idx) => {
      const vx = rightX + idx * (vBtnW + 10) + vBtnW / 2;
      const vy = py + 404;
      const hex = Phaser.Display.Color.HexStringToColor(vc.glow).color;

      createSciFiButton(this, {
        x: vx,
        y: vy,
        w: vBtnW,
        h: 62,
        label: vc.name.split(' ')[0]!.toUpperCase(),
        accent: hex,
        fontSize: 16,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          this.draftLook.visor = vc.id;
          this.refreshPreview();
        },
      });
    });

    this.add.text(rightX, py + 474, 'MODULO CASCO & ACCESSORI:', {
      fontFamily: UITheme.fontMono,
      fontSize: '20px',
      fontStyle: '700',
      color: UITheme.cyan,
      resolution: 2,
    });

    const hBtnW = Math.floor((rightW - 40) / 5);
    HELMETS.forEach((hm, idx) => {
      const col = idx % 5;
      const row = Math.floor(idx / 5);
      const hx = rightX + col * (hBtnW + 10) + hBtnW / 2;
      const hy = py + 548 + row * 78;

      createSciFiButton(this, {
        x: hx,
        y: hy,
        w: hBtnW,
        h: 64,
        label: hm.name.split(' ')[0]!.toUpperCase(),
        accent: UITheme.borderViolet,
        fontSize: 16,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          this.draftLook.helmet = hm.id;
          this.refreshPreview();
        },
      });
    });

    this.helmetDescTxt = this.add.text(rightX, py + 694, '', {
      fontFamily: UITheme.fontBody,
      fontSize: '24px',
      fontStyle: '600',
      color: UITheme.textMuted,
      resolution: 2,
    });

    // Bottom Actions
    createSciFiButton(this, {
      x: px + panelW - 495,
      y: py + panelH - 68,
      w: 250,
      h: 72,
      label: 'CASUALE',
      accent: UITheme.borderAmber,
      fontSize: 21,
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        this.draftLook = randomLook();
        this.refreshPreview();
      },
    });

    createSciFiButton(this, {
      x: px + panelW - 195,
      y: py + panelH - 68,
      w: 310,
      h: 72,
      label: 'SALVA E TORNA',
      accent: UITheme.borderCyan,
      fontSize: 22,
      onClick: () => {
        SoundEngine.playSfx('task_done');
        const p = loadPrefs();
        const newName = (this.nameInput?.value ?? p.name).trim().slice(0, 14) || 'Operativo';
        p.name = newName;
        p.look = { ...this.draftLook };
        savePrefs(p);
        GameSession.updateLocalProfile(p.name, p.look);
        this.removeInput();
        this.scene.start(this.returnTo);
      },
    });

    this.refreshPreview();
  }
}
