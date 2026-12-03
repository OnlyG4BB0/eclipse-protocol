import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { loadPrefs, savePrefs } from '../../config';
import { getHelmet, HELMETS, randomLook, SUIT_COLORS, VISOR_COLORS } from '../../content/cosmetics';
import { GameSession } from '../../net/session';
import type { SuitLook } from '../../types';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
import { createSciFiButton, drawSciFiPanel, UITheme } from '../ui/Theme';

export class ArmoryScene extends Phaser.Scene {
  private returnTo = 'MenuScene';
  private draftLook: SuitLook = loadPrefs().look;
  private previewMode: 'idle' | 'walk' | 'scan' | 'parasite' = 'idle';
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

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.removeInput();
    });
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

    const panelW = Math.min(980, w - 32);
    const panelH = Math.min(600, h - 32);
    const px = w / 2 - panelW / 2;
    const py = h / 2 - panelH / 2;

    const frame = this.add.graphics();
    drawSciFiPanel(frame, px, py, panelW, panelH, UITheme.borderCyan, 0.96);

    this.add.text(px + 26, py + 20, 'ARMERIA ASTRA // PERSONALIZZAZIONE TUTA EVA', {
      fontFamily: UITheme.fontDisplay,
      fontSize: '20px',
      fontStyle: '900',
      color: '#ffffff',
    });

    // Left Stage: Live 3.2x HD Pixel Art Preview
    const stageX = px + 165;
    const stageY = py + 235;
    const stageGfx = this.add.graphics();
    stageGfx.fillStyle(0x060b17, 0.95);
    stageGfx.fillRoundedRect(stageX - 125, stageY - 140, 250, 270, 10);
    stageGfx.lineStyle(2, 0x1e3a5f, 1);
    stageGfx.strokeRoundedRect(stageX - 125, stageY - 140, 250, 270, 10);
    stageGfx.fillStyle(0x00f5d4, 0.14);
    stageGfx.fillEllipse(stageX, stageY + 72, 130, 32);

    const baseKey = ensureOperativeTextures(this, this.draftLook);
    this.previewSprite = this.add
      .sprite(stageX, stageY + 72, `${baseKey}_idle_0`)
      .setOrigin(0.5, 0.88)
      .setScale(3.2);

    // Animation mode pills under stage
    const modes: { id: 'idle' | 'walk' | 'scan' | 'parasite'; label: string }[] = [
      { id: 'idle', label: 'IDLE' },
      { id: 'walk', label: 'CORSA' },
      { id: 'scan', label: 'SCAN' },
      { id: 'parasite', label: 'ECLISSI' },
    ];
    modes.forEach((m, idx) => {
      createSciFiButton(this, {
        x: stageX - 93 + idx * 62,
        y: stageY + 158,
        w: 58,
        h: 32,
        label: m.label,
        accent: m.id === 'parasite' ? UITheme.borderCrimson : UITheme.borderCyan,
        fontSize: 10,
        onClick: () => {
          SoundEngine.playSfx('ui_hover');
          this.previewMode = m.id;
          this.refreshPreview();
        },
      });
    });

    // Name HTML Input below preview
    this.add.text(stageX - 125, stageY + 190, 'CALLSIGN OPERATIVO:', {
      fontFamily: UITheme.fontMono,
      fontSize: '11px',
      color: UITheme.textMuted,
    });

    const overlay = document.getElementById('ui-overlay');
    if (overlay) {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.maxLength = 14;
      inp.value = initialName;
      inp.className = 'eclipse-input interactive';
      inp.style.position = 'fixed';
      inp.style.left = `${stageX - 125}px`;
      inp.style.top = `${stageY + 210}px`;
      inp.style.width = '250px';
      inp.style.fontSize = '15px';
      overlay.appendChild(inp);
      this.nameInput = inp;
    }

    // Right Column: Suit Colors, Visors, and Helmets
    const rightX = px + 330;
    const rightW = panelW - 356;

    this.add.text(rightX, py + 68, 'COLORE CORAZZA EVA:', {
      fontFamily: UITheme.fontMono,
      fontSize: '12px',
      fontStyle: '700',
      color: UITheme.cyan,
    });

    SUIT_COLORS.forEach((sc, idx) => {
      const col = idx % 7;
      const row = Math.floor(idx / 7);
      const sx = rightX + 26 + col * 56;
      const sy = py + 112 + row * 48;
      const hex = Phaser.Display.Color.HexStringToColor(sc.primary).color;

      const swatch = this.add
        .circle(sx, sy, 18, hex, 1)
        .setStrokeStyle(2.5, 0xffffff, this.draftLook.suit === sc.id ? 1 : 0.25)
        .setInteractive({ useHandCursor: true });

      swatch.on('pointerdown', () => {
        SoundEngine.playSfx('ui_click');
        this.draftLook.suit = sc.id;
        this.refreshPreview();
      });
    });

    this.add.text(rightX, py + 206, ' TINTA VISORE OTTICO:', {
      fontFamily: UITheme.fontMono,
      fontSize: '12px',
      fontStyle: '700',
      color: UITheme.cyan,
    });

    VISOR_COLORS.forEach((vc, idx) => {
      const vx = rightX + 46 + idx * 96;
      const vy = py + 248;
      const hex = Phaser.Display.Color.HexStringToColor(vc.glow).color;

      createSciFiButton(this, {
        x: vx,
        y: vy,
        w: 88,
        h: 36,
        label: vc.name.split(' ')[0]!.toUpperCase(),
        accent: hex,
        fontSize: 11,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          this.draftLook.visor = vc.id;
          this.refreshPreview();
        },
      });
    });

    this.add.text(rightX, py + 292, 'MODULO CASCO & ACCESSORI:', {
      fontFamily: UITheme.fontMono,
      fontSize: '12px',
      fontStyle: '700',
      color: UITheme.cyan,
    });

    HELMETS.forEach((hm, idx) => {
      const col = idx % 5;
      const row = Math.floor(idx / 5);
      const cellW = Math.floor((rightW - 20) / 5);
      const hx = rightX + col * (cellW + 5) + cellW / 2;
      const hy = py + 340 + row * 48;

      createSciFiButton(this, {
        x: hx,
        y: hy,
        w: cellW,
        h: 40,
        label: hm.name.split(' ')[0]!.toUpperCase(),
        accent: UITheme.borderViolet,
        fontSize: 11,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          this.draftLook.helmet = hm.id;
          this.refreshPreview();
        },
      });
    });

    this.helmetDescTxt = this.add.text(rightX, py + 432, '', {
      fontFamily: UITheme.fontBody,
      fontSize: '15px',
      color: UITheme.textMuted,
    });

    // Bottom Actions: Randomize + Save & Return
    createSciFiButton(this, {
      x: px + panelW - 310,
      y: py + panelH - 42,
      w: 150,
      h: 44,
      label: 'CASUALE',
      accent: UITheme.borderAmber,
      fontSize: 13,
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        this.draftLook = randomLook();
        this.refreshPreview();
      },
    });

    createSciFiButton(this, {
      x: px + panelW - 125,
      y: py + panelH - 42,
      w: 195,
      h: 44,
      label: 'SALVA E TORNA',
      accent: UITheme.borderCyan,
      fontSize: 14,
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
