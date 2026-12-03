import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { loadPrefs, savePrefs } from '../../config';
import {
  BACKS,
  COLLAB_PRESETS,
  HANDS,
  HELMETS,
  NECKS,
  PATTERNS,
  randomLook,
  SUIT_COLORS,
  VISOR_COLORS,
} from '../../content/cosmetics';
import { GameSession } from '../../net/session';
import type { SuitLook } from '../../types';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
import { createSciFiButton, drawSciFiPanel, UITheme } from '../ui/Theme';
import { positionOverlayInput } from '../viewport';

type ArmoryTab = 'suit' | 'pattern' | 'visor' | 'helmet' | 'neck' | 'hand' | 'back' | 'collab';

export class ArmoryScene extends Phaser.Scene {
  private returnTo = 'MenuScene';
  private draftLook: SuitLook = loadPrefs().look;
  private activeTab: ArmoryTab = 'suit';
  private previewMode: 'idle' | 'walk' | 'scan' | 'wave' | 'dance' | 'parasite' = 'idle';
  private previewSprite: Phaser.GameObjects.Sprite | null = null;
  private tabContent: Phaser.GameObjects.Container | null = null;
  private descTxt: Phaser.GameObjects.Text | null = null;
  private nameInput: HTMLInputElement | null = null;
  private panelRect = { x: 0, y: 0, w: 0, h: 0 };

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

  private refreshPreview(desc?: string): void {
    if (!this.previewSprite) return;
    const key = ensureOperativeTextures(this, this.draftLook);
    this.previewSprite.play(`${key}_${this.previewMode}`, true);
    if (desc !== undefined) this.descTxt?.setText(desc);
  }

  private buildUI(initialName: string): void {
    const { width: w, height: h } = this.scale;
    const panelW = Math.min(1660, w - 48);
    const panelH = Math.min(980, h - 48);
    const px = w / 2 - panelW / 2;
    const py = h / 2 - panelH / 2;
    this.panelRect = { x: px, y: py, w: panelW, h: panelH };

    const frame = this.add.graphics();
    drawSciFiPanel(frame, px, py, panelW, panelH, UITheme.borderCyan, 0.97);

    this.add.text(px + 40, py + 28, 'ARMERIA ASTRA // 7 LIVELLI & COSPLAY COLLAB', {
      fontFamily: UITheme.fontDisplay,
      fontSize: '30px',
      fontStyle: '900',
      color: '#ffffff',
      resolution: 2,
    });

    // Left Stage: 5.1x HD Pixel Art Preview
    const stageX = px + 255;
    const stageY = py + 360;
    const stageGfx = this.add.graphics();
    stageGfx.fillStyle(0x060b17, 0.96);
    stageGfx.fillRoundedRect(stageX - 205, stageY - 245, 410, 445, 14);
    stageGfx.lineStyle(3, 0x1e3a5f, 1);
    stageGfx.strokeRoundedRect(stageX - 205, stageY - 245, 410, 445, 14);
    stageGfx.fillStyle(0x00f5d4, 0.16);
    stageGfx.fillEllipse(stageX, stageY + 120, 225, 52);

    const baseKey = ensureOperativeTextures(this, this.draftLook);
    this.previewSprite = this.add
      .sprite(stageX, stageY + 120, `${baseKey}_idle_0`)
      .setOrigin(0.5, 0.88)
      .setScale(5.1);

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
        x: stageX - 136 + col * 136,
        y: stageY + 236 + row * 62,
        w: 128,
        h: 52,
        label: m.label,
        accent: m.id === 'parasite' ? UITheme.borderCrimson : UITheme.borderCyan,
        fontSize: 15,
        onClick: () => {
          SoundEngine.playSfx('ui_hover');
          this.previewMode = m.id;
          this.refreshPreview();
        },
      });
    });

    this.add.text(stageX - 205, stageY + 346, 'CALLSIGN OPERATIVO:', {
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
      positionOverlayInput(inp, stageX - 205, stageY + 378, 410, 64, this);
      this.nameInput = inp;
    }

    // Right Category Tabs
    const rightX = px + 505;
    const rightW = panelW - 545;
    const tabs: { id: ArmoryTab; label: string; accent: number }[] = [
      { id: 'suit', label: 'TUTA', accent: UITheme.borderCyan },
      { id: 'pattern', label: 'PATTERN', accent: UITheme.borderCyan },
      { id: 'visor', label: 'VISORE', accent: UITheme.borderCyan },
      { id: 'helmet', label: 'CASCO', accent: UITheme.borderViolet },
      { id: 'neck', label: 'COLLO', accent: UITheme.borderViolet },
      { id: 'hand', label: 'MANO', accent: UITheme.borderAmber },
      { id: 'back', label: 'ZAINO', accent: UITheme.borderAmber },
      { id: 'collab', label: '★ COLLAB', accent: UITheme.borderCrimson },
    ];

    const tabW = Math.floor((rightW - (tabs.length - 1) * 8) / tabs.length);
    tabs.forEach((tb, idx) => {
      createSciFiButton(this, {
        x: rightX + idx * (tabW + 8) + tabW / 2,
        y: py + 122,
        w: tabW,
        h: 56,
        label: tb.label,
        accent: tb.accent,
        fontSize: 14,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          this.activeTab = tb.id;
          this.renderActiveTab();
        },
      });
    });

    this.tabContent = this.add.container(rightX, py + 178);
    this.descTxt = this.add.text(rightX, py + panelH - 160, '', {
      fontFamily: UITheme.fontBody,
      fontSize: '24px',
      fontStyle: '600',
      color: UITheme.textMuted,
      resolution: 2,
    });

    createSciFiButton(this, {
      x: px + panelW - 495,
      y: py + panelH - 66,
      w: 250,
      h: 72,
      label: 'CASUALE',
      accent: UITheme.borderAmber,
      fontSize: 21,
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        this.draftLook = randomLook();
        this.refreshPreview('Combinazione casuale generata!');
        this.renderActiveTab();
      },
    });

    createSciFiButton(this, {
      x: px + panelW - 195,
      y: py + panelH - 66,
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

    this.renderActiveTab();
    this.refreshPreview('Scegli tra 7 categorie di personalizzazione o equipaggia un set Collab!');
  }

  private renderActiveTab(): void {
    if (!this.tabContent) return;
    this.tabContent.removeAll(true);
    const rightW = this.panelRect.w - 545;

    if (this.activeTab === 'suit') {
      const cols = 6;
      const cellW = Math.floor((rightW - (cols - 1) * 14) / cols);
      SUIT_COLORS.forEach((sc, idx) => {
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        const hex = Phaser.Display.Color.HexStringToColor(sc.primary).color;
        const selected = this.draftLook.suit === sc.id;
        const btn = createSciFiButton(this, {
          x: c * (cellW + 14) + cellW / 2,
          y: r * 102 + 44,
          w: cellW,
          h: 82,
          label: sc.name.split(' ')[0]!.toUpperCase(),
          accent: hex,
          fill: selected ? 0x1b2e52 : UITheme.bgCard,
          fontSize: 16,
          onClick: () => {
            SoundEngine.playSfx('ui_click');
            this.draftLook.suit = sc.id;
            this.refreshPreview(`Colore tuta: ${sc.name}`);
            this.renderActiveTab();
          },
        });
        this.tabContent!.add(btn);
      });
      return;
    }

    if (this.activeTab === 'visor') {
      const cols = 4;
      const cellW = Math.floor((rightW - (cols - 1) * 16) / cols);
      VISOR_COLORS.forEach((vc, idx) => {
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        const hex = Phaser.Display.Color.HexStringToColor(vc.glow).color;
        const selected = this.draftLook.visor === vc.id;
        const btn = createSciFiButton(this, {
          x: c * (cellW + 16) + cellW / 2,
          y: r * 116 + 52,
          w: cellW,
          h: 94,
          label: vc.name.toUpperCase(),
          accent: hex,
          fill: selected ? 0x1b2e52 : UITheme.bgCard,
          fontSize: 17,
          onClick: () => {
            SoundEngine.playSfx('ui_click');
            this.draftLook.visor = vc.id;
            this.refreshPreview(`Visore ottico: ${vc.name}`);
            this.renderActiveTab();
          },
        });
        this.tabContent!.add(btn);
      });
      return;
    }

    if (this.activeTab === 'collab') {
      const cols = 2;
      const cellW = Math.floor((rightW - 22) / cols);
      COLLAB_PRESETS.forEach((pr, idx) => {
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        const btn = createSciFiButton(this, {
          x: c * (cellW + 22) + cellW / 2,
          y: r * 126 + 56,
          w: cellW,
          h: 104,
          label: `★ ${pr.name}`,
          sublabel: 'Equipaggia intero set cosplay Collab con 1 tocco',
          accent: UITheme.borderCrimson,
          fill: 0x1b1230,
          fontSize: 22,
          onClick: () => {
            SoundEngine.playSfx('task_done');
            this.draftLook = { ...pr.look };
            this.refreshPreview(`Set Collab equipaggiato: ${pr.name}!`);
          },
        });
        this.tabContent!.add(btn);
      });
      return;
    }

    const listMap = {
      pattern: { items: PATTERNS, key: 'pattern' as const, accent: UITheme.borderCyan, cols: 3 },
      helmet: { items: HELMETS, key: 'helmet' as const, accent: UITheme.borderViolet, cols: 4 },
      neck: { items: NECKS, key: 'neck' as const, accent: UITheme.borderViolet, cols: 3 },
      hand: { items: HANDS, key: 'hand' as const, accent: UITheme.borderAmber, cols: 3 },
      back: { items: BACKS, key: 'back' as const, accent: UITheme.borderAmber, cols: 3 },
    };
    const cfg = listMap[this.activeTab];
    const cellW = Math.floor((rightW - (cfg.cols - 1) * 14) / cfg.cols);

    cfg.items.forEach((opt, idx) => {
      const c = idx % cfg.cols;
      const r = Math.floor(idx / cfg.cols);
      const selected = this.draftLook[cfg.key] === opt.id;
      const btn = createSciFiButton(this, {
        x: c * (cellW + 14) + cellW / 2,
        y: r * 102 + 44,
        w: cellW,
        h: 82,
        label: opt.name.toUpperCase(),
        accent: selected ? 0x38ef7d : cfg.accent,
        fill: selected ? 0x16344a : UITheme.bgCard,
        fontSize: 16,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          this.draftLook[cfg.key] = opt.id;
          this.refreshPreview(`${opt.name.toUpperCase()} — ${opt.desc}`);
          this.renderActiveTab();
        },
      });
      this.tabContent!.add(btn);
    });
  }
}
