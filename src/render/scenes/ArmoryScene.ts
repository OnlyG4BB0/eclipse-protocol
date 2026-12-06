import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { loadPrefs, savePrefs } from '../../config';
import {
  BACKS,
  COLLAB_PRESETS,
  type CosmeticOption,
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
import { addIcon, type IconName } from '../ui/Icons';
import { addOperativeSprite, setOperativeLook } from '../ui/OperativePreview';
import {
  Colors,
  createSciFiButton,
  Css,
  drawCard,
  drawSciFiPanel,
  fadeInScene,
  goToScene,
  hexToNum,
  mixColor,
  Space,
  staggerIn,
  uiText,
} from '../ui/Theme';
import { bindSceneRelayout, isCompactScreen, positionOverlayInput } from '../viewport';

type ArmoryTab = 'suit' | 'pattern' | 'visor' | 'helmet' | 'neck' | 'hand' | 'back' | 'collab';
type PreviewMode = 'idle' | 'walk' | 'scan' | 'wave' | 'dance' | 'parasite';
type LookKey = 'pattern' | 'helmet' | 'neck' | 'hand' | 'back';

const TABS: { id: ArmoryTab; label: string; accent: number }[] = [
  { id: 'suit', label: 'TUTA', accent: Colors.primary },
  { id: 'pattern', label: 'PATTERN', accent: Colors.primary },
  { id: 'visor', label: 'VISORE', accent: Colors.primary },
  { id: 'helmet', label: 'CASCO', accent: Colors.special },
  { id: 'neck', label: 'COLLO', accent: Colors.special },
  { id: 'hand', label: 'MANO', accent: Colors.warning },
  { id: 'back', label: 'ZAINO', accent: Colors.warning },
  { id: 'collab', label: 'COLLAB', accent: Colors.danger },
];

const MODES: { id: PreviewMode; label: string; icon: IconName }[] = [
  { id: 'idle', label: 'IDLE', icon: 'user' },
  { id: 'walk', label: 'CORSA', icon: 'play' },
  { id: 'scan', label: 'SCAN', icon: 'scan' },
  { id: 'wave', label: 'SALUTO', icon: 'wave' },
  { id: 'dance', label: 'DANZA', icon: 'dance' },
  { id: 'parasite', label: 'ECLISSI', icon: 'kill' },
];

const LIST_MAP: Record<LookKey, { items: readonly CosmeticOption[]; cols: number }> = {
  pattern: { items: PATTERNS, cols: 3 },
  helmet: { items: HELMETS, cols: 4 },
  neck: { items: NECKS, cols: 3 },
  hand: { items: HANDS, cols: 3 },
  back: { items: BACKS, cols: 3 },
};

function sameLook(a: SuitLook, b: SuitLook): boolean {
  return (
    a.suit === b.suit &&
    a.pattern === b.pattern &&
    a.visor === b.visor &&
    a.helmet === b.helmet &&
    a.neck === b.neck &&
    a.hand === b.hand &&
    a.back === b.back
  );
}

export class ArmoryScene extends Phaser.Scene {
  private returnTo = 'MenuScene';
  private draftLook: SuitLook = loadPrefs().look;
  private activeTab: ArmoryTab = 'suit';
  private previewMode: PreviewMode = 'idle';
  private previewSprite: Phaser.GameObjects.Sprite | null = null;
  private tabContent: Phaser.GameObjects.Container | null = null;
  private tabBar: Phaser.GameObjects.Container | null = null;
  private modeBar: Phaser.GameObjects.Container | null = null;
  private descTxt: Phaser.GameObjects.Text | null = null;
  private nameInput: HTMLInputElement | null = null;
  private rightRect = { x: 0, y: 0, w: 0, h: 0 };
  private stageRect = { x: 0, y: 0, w: 0, h: 0 };

  constructor() {
    super('ArmoryScene');
  }

  create(data?: { returnTo?: string }): void {
    this.returnTo = data?.returnTo ?? 'MenuScene';
    const prefs = loadPrefs();
    this.draftLook = { ...prefs.look };
    this.removeInput();
    fadeInScene(this);
    this.buildUI(prefs.name);

    bindSceneRelayout(this, () => this.onResize());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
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
    setOperativeLook(this.previewSprite, this.draftLook, this.previewMode);
    if (desc !== undefined) this.descTxt?.setText(desc);
  }

  private buildUI(initialName: string): void {
    const { width: w, height: h } = this.scale;
    const panelW = Math.min(1680, w - 48);
    const panelH = Math.min(1000, h - 48);
    const px = w / 2 - panelW / 2;
    const py = h / 2 - panelH / 2;

    const frame = this.add.graphics();
    drawSciFiPanel(frame, px, py, panelW, panelH, Colors.special, 0.97);

    // —— Header ——
    const headIc = addIcon(this, px + 64, py + 62, 'armory', 40, Colors.special);
    const title = uiText(this, px + 100, py + 34, 'ARMERIA ASTRA', 'h1');
    const subtitle = uiText(this, px + 102, py + 74, '7 categorie di personalizzazione · Set Cosplay Collab', 'label', {
      size: 14,
    });

    createSciFiButton(this, {
      x: px + panelW - 150,
      y: py + 62,
      w: 220,
      h: 60,
      label: 'CASUALE',
      icon: 'shuffle',
      variant: 'ghost',
      accent: Colors.warning,
      fontSize: 17,
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        this.draftLook = randomLook();
        this.refreshPreview('Combinazione casuale generata!');
        this.renderTabs();
        this.renderActiveTab();
      },
    });

    // —— Left: preview stage ——
    const stageW = 440;
    const stageX = px + 40;
    const stageY = py + 122;
    const stageH = 500;
    this.stageRect = { x: stageX, y: stageY, w: stageW, h: stageH };
    const stage = this.add.graphics();
    drawCard(stage, stageX, stageY, stageW, stageH, { fill: 0x070c19, stroke: Colors.lineStrong, radius: 16 });
    // vertical light gradient + spotlight cone
    for (let i = 0; i < 10; i++) {
      stage.fillStyle(Colors.special, 0.012 * (10 - i));
      stage.fillRect(stageX + 2, stageY + 2 + i * 22, stageW - 4, 22);
    }
    const cx = stageX + stageW / 2;
    const floorY = stageY + stageH - 70;
    stage.fillStyle(Colors.primary, 0.05);
    stage.fillTriangle(cx - 40, stageY + 4, cx + 40, stageY + 4, cx + 170, floorY);
    stage.fillTriangle(cx - 40, stageY + 4, cx - 170, floorY, cx + 170, floorY);
    // perspective floor grid
    stage.lineStyle(1, Colors.primary, 0.12);
    for (let i = -6; i <= 6; i++) stage.lineBetween(cx + i * 26, floorY - 30, cx + i * 70, stageY + stageH - 4);
    for (let j = 0; j < 4; j++) {
      const yy = floorY - 30 + j * j * 10 + j * 8;
      stage.lineBetween(stageX + 8, yy, stageX + stageW - 8, yy);
    }
    // pedestal
    stage.fillStyle(0x000000, 0.45);
    stage.fillEllipse(cx, floorY + 6, 250, 58);
    stage.fillStyle(Colors.surface2, 1);
    stage.fillEllipse(cx, floorY, 240, 52);
    stage.lineStyle(2, Colors.primary, 0.75);
    stage.strokeEllipse(cx, floorY, 240, 52);
    stage.fillStyle(Colors.primary, 0.14);
    stage.fillEllipse(cx, floorY, 180, 34);

    const { sprite } = addOperativeSprite(this, cx, floorY + 6, this.draftLook, this.previewMode, 5.1);
    this.previewSprite = sprite;

    // animation mode segmented control (2 × 3)
    this.modeBar = this.add.container(0, 0);
    this.renderModes();

    // callsign input
    const nameLblY = stageY + stageH + 2 * 58 + Space.xl + 6;
    uiText(this, stageX, nameLblY, 'Callsign operativo', 'label');
    const overlay = document.getElementById('ui-overlay');
    if (overlay) {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.maxLength = 14;
      inp.value = initialName;
      inp.className = 'eclipse-input interactive';
      inp.style.fontSize = 'clamp(14px, 2.5vmin, 24px)';
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === 'Escape') inp.blur();
      });
      overlay.appendChild(inp);
      positionOverlayInput(inp, stageX, nameLblY + 28, stageW, 64, this);
      this.nameInput = inp;
    }

    // —— Right: categories + grid ——
    const rightX = px + 40 + stageW + 40;
    const rightW = px + panelW - 40 - rightX;
    this.rightRect = { x: rightX, y: py + 122, w: rightW, h: panelH - 122 };

    this.tabBar = this.add.container(0, 0);
    this.renderTabs();

    this.tabContent = this.add.container(rightX, py + 236);

    // description bar
    const descY = py + panelH - 182;
    const descG = this.add.graphics();
    drawCard(descG, rightX, descY, rightW, 64, { fill: Colors.surface0, stroke: Colors.line, radius: 12 });
    addIcon(this, rightX + 32, descY + 32, 'info', 24, Colors.primary);
    this.descTxt = uiText(this, rightX + 58, descY + 32, '', 'bodySm', {
      color: Css.textMuted,
      wordWrap: { width: rightW - 80 },
    }).setOrigin(0, 0.5);

    // footer actions
    const cancelBtn = createSciFiButton(this, {
      x: px + panelW - 40 - 340 - Space.md - 110,
      y: py + panelH - 64,
      w: 220,
      h: 72,
      label: 'ANNULLA',
      icon: 'back',
      variant: 'ghost',
      accent: Colors.danger,
      fontSize: 18,
      onClick: () => {
        SoundEngine.playSfx('ui_back');
        this.removeInput();
        goToScene(this, this.returnTo);
      },
    });

    const saveBtn = createSciFiButton(this, {
      x: px + panelW - 40 - 170,
      y: py + panelH - 64,
      w: 340,
      h: 72,
      label: 'SALVA E TORNA',
      icon: 'check',
      variant: 'primary',
      accent: Colors.success,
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
        goToScene(this, this.returnTo);
      },
    });

    staggerIn(this, [headIc, title, subtitle], { dy: 0, dx: -20, step: 50 });
    staggerIn(this, [cancelBtn, saveBtn], { dy: 20, delay: 120, step: 60 });

    this.renderActiveTab();
    this.refreshPreview('Scegli tra 7 categorie di personalizzazione o equipaggia un set Collab!');
  }

  private renderModes(): void {
    if (!this.modeBar) return;
    this.modeBar.removeAll(true);
    const { x, y, w, h } = this.stageRect;
    const cellW = (w - Space.sm * 2) / 3;
    MODES.forEach((m, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const btn = createSciFiButton(this, {
        x: x + col * (cellW + Space.sm) + cellW / 2,
        y: y + h + Space.md + 25 + row * 58,
        w: cellW,
        h: 50,
        label: m.label,
        icon: m.icon,
        accent: m.id === 'parasite' ? Colors.danger : Colors.primary,
        selected: this.previewMode === m.id,
        fontSize: 14,
        onClick: () => {
          SoundEngine.playSfx('ui_hover');
          this.previewMode = m.id;
          this.refreshPreview();
          this.renderModes();
        },
      });
      this.modeBar!.add(btn);
    });
  }

  private currentValueName(tab: ArmoryTab): string {
    const look = this.draftLook;
    switch (tab) {
      case 'suit':
        return SUIT_COLORS.find((s) => s.id === look.suit)?.name.split(' ')[0] ?? '—';
      case 'visor':
        return VISOR_COLORS.find((v) => v.id === look.visor)?.name.split(' ')[0] ?? '—';
      case 'collab':
        return COLLAB_PRESETS.find((p) => sameLook(p.look, look))?.name ?? `${COLLAB_PRESETS.length} set`;
      default: {
        const it = LIST_MAP[tab].items.find((o) => o.id === look[tab]);
        return it?.name ?? '—';
      }
    }
  }

  private renderTabs(): void {
    if (!this.tabBar) return;
    this.tabBar.removeAll(true);
    const { x, y, w } = this.rightRect;
    const gap = Space.xs;
    const tabW = (w - gap * (TABS.length - 1)) / TABS.length;
    const tabH = 80;

    TABS.forEach((tb, idx) => {
      const tx = x + idx * (tabW + gap);
      const sel = this.activeTab === tb.id;
      const g = this.add.graphics();
      const draw = (hover: boolean): void => {
        g.clear();
        g.fillStyle(sel ? mixColor(Colors.surface1, tb.accent, 0.16) : hover ? Colors.surface2 : Colors.surface1, 0.97);
        g.fillRoundedRect(tx, y, tabW, tabH, 12);
        g.lineStyle(sel ? 2 : 1.5, sel || hover ? tb.accent : Colors.line, 1);
        g.strokeRoundedRect(tx, y, tabW, tabH, 12);
        if (sel) {
          g.fillStyle(tb.accent, 1);
          g.fillRoundedRect(tx + 14, y + tabH - 5, tabW - 28, 4, 2);
        }
      };
      draw(false);
      const lbl = uiText(this, tx + tabW / 2, y + 28, tb.label, 'h3', {
        size: 16,
        color: sel ? Css.textPrimary : Css.textMuted,
      }).setOrigin(0.5);
      const kids: Phaser.GameObjects.GameObject[] = [g, lbl];
      const lblMax = tabW - (tb.id === 'collab' ? 40 : 14);
      if (lbl.width > lblMax) lbl.setScale(lblMax / lbl.width);
      if (tb.id === 'collab') {
        lbl.setX(tx + tabW / 2 + 10);
        kids.push(addIcon(this, lbl.x - lbl.displayWidth / 2 - 14, y + 28, 'star', 16, Colors.danger));
      }
      const val = uiText(this, tx + tabW / 2, y + 56, this.currentValueName(tb.id), 'caption', {
        size: 13,
        color: sel ? Css.textPrimary : Css.textDim,
      }).setOrigin(0.5);
      const valFit = val.width > tabW - 14 ? (tabW - 14) / val.width : 1;
      if (isCompactScreen() && valFit < 0.72) {
        // Phones: a value squeezed to ~4 CSS px is unreadable; the tile grid below shows it anyway.
        val.destroy();
        lbl.setY(y + tabH / 2 - 2);
      } else {
        val.setScale(valFit);
        kids.push(val);
      }
      const hit = this.add
        .rectangle(tx + tabW / 2, y + tabH / 2, tabW, tabH, 0xffffff, 0)
        .setInteractive({ useHandCursor: true });
      hit.on('pointerover', () => !sel && draw(true));
      hit.on('pointerout', () => !sel && draw(false));
      hit.on('pointerup', () => {
        if (this.activeTab === tb.id) return;
        SoundEngine.playSfx('ui_click');
        this.activeTab = tb.id;
        this.renderTabs();
        this.renderActiveTab(true);
      });
      kids.push(hit);
      this.tabBar!.add(kids);
    });
  }

  /** Generic selectable tile. `drawInner` adds the tile's own content (positions relative to the tile). */
  private makeTile(
    x: number,
    y: number,
    w: number,
    h: number,
    selected: boolean,
    accent: number,
    onClick: () => void,
    drawInner: (c: Phaser.GameObjects.Container) => void,
  ): Phaser.GameObjects.Container {
    const c = this.add.container(x, y);
    const g = this.add.graphics();
    const draw = (hover: boolean): void => {
      g.clear();
      drawCard(g, 0, 0, w, h, {
        fill: selected ? mixColor(Colors.surface1, accent, 0.14) : hover ? Colors.surface2 : Colors.surface1,
        stroke: selected ? accent : hover ? mixColor(Colors.lineStrong, accent, 0.5) : Colors.line,
        strokeWidth: selected ? 2.5 : 1.5,
        radius: 12,
      });
    };
    draw(false);
    c.add(g);
    drawInner(c);
    if (selected) {
      const badge = this.add.circle(w - 18, 18, 12, accent, 1);
      const chk = addIcon(this, w - 18, 18, 'check', 15, Colors.void);
      c.add([badge, chk]);
    }
    const hit = this.add.rectangle(w / 2, h / 2, w, h, 0xffffff, 0).setInteractive({ useHandCursor: true });
    let pressed = false;
    hit.on('pointerover', () => draw(true));
    hit.on('pointerout', () => {
      pressed = false;
      draw(false);
    });
    hit.on('pointerdown', () => {
      pressed = true;
    });
    hit.on('pointerup', () => {
      if (!pressed) return;
      pressed = false;
      onClick();
    });
    c.add(hit);
    return c;
  }

  private renderActiveTab(animate = false): void {
    if (!this.tabContent) return;
    this.tabContent.removeAll(true);
    const rightW = this.rightRect.w;
    const tiles: Phaser.GameObjects.Container[] = [];
    const tabAccent = TABS.find((t) => t.id === this.activeTab)?.accent ?? Colors.primary;

    if (this.activeTab === 'suit') {
      const cols = 6;
      const gap = Space.sm;
      const cellW = (rightW - (cols - 1) * gap) / cols;
      const cellH = 128;
      SUIT_COLORS.forEach((sc, idx) => {
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        const primary = hexToNum(sc.primary);
        const selected = this.draftLook.suit === sc.id;
        tiles.push(
          this.makeTile(
            c * (cellW + gap),
            r * (cellH + gap),
            cellW,
            cellH,
            selected,
            hexToNum(sc.highlight),
            () => {
              SoundEngine.playSfx('ui_click');
              this.draftLook.suit = sc.id;
              this.refreshPreview(`Colore tuta: ${sc.name}`);
              this.renderTabs();
              this.renderActiveTab();
            },
            (cont) => {
              const sw = this.add.graphics();
              const scx = cellW / 2;
              sw.fillStyle(hexToNum(sc.deep), 1);
              sw.fillCircle(scx, 50, 31);
              sw.fillStyle(primary, 1);
              sw.fillCircle(scx, 48, 27);
              sw.fillStyle(hexToNum(sc.highlight), 1);
              sw.fillCircle(scx - 8, 40, 10);
              sw.fillStyle(hexToNum(sc.shadow), 1);
              sw.slice(scx, 48, 27, Math.PI * 0.1, Math.PI * 0.9, false);
              sw.fillPath();
              sw.lineStyle(2, hexToNum(sc.trim), 0.9);
              sw.strokeCircle(scx, 48, 27);
              const nm = uiText(this, cellW / 2, 100, sc.name, 'bodySm', { size: 17 }).setOrigin(0.5);
              if (nm.width > cellW - 12) nm.setScale((cellW - 12) / nm.width);
              cont.add([sw, nm]);
            },
          ),
        );
      });
    } else if (this.activeTab === 'visor') {
      const cols = 4;
      const gap = Space.md;
      const cellW = (rightW - (cols - 1) * gap) / cols;
      const cellH = 150;
      VISOR_COLORS.forEach((vc, idx) => {
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        const glow = hexToNum(vc.glow);
        const selected = this.draftLook.visor === vc.id;
        tiles.push(
          this.makeTile(c * (cellW + gap), r * (cellH + gap), cellW, cellH, selected, glow, () => {
            SoundEngine.playSfx('ui_click');
            this.draftLook.visor = vc.id;
            this.refreshPreview(`Visore ottico: ${vc.name}`);
            this.renderTabs();
            this.renderActiveTab();
          }, (cont) => {
            const g = this.add.graphics();
            const vx = cellW / 2;
            g.fillStyle(glow, 0.16);
            g.fillRoundedRect(vx - 74, 26, 148, 58, 29);
            g.fillStyle(hexToNum(vc.dark), 1);
            g.fillRoundedRect(vx - 62, 34, 124, 42, 21);
            if (vc.eyeStyle === 'animatronic' || vc.eyeStyle === 'void_eyes') {
              g.fillStyle(glow, 1);
              g.fillCircle(vx - 24, 55, 9);
              g.fillCircle(vx + 24, 55, 9);
              g.fillStyle(hexToNum(vc.core), 1);
              g.fillCircle(vx - 24, 55, 3.5);
              g.fillCircle(vx + 24, 55, 3.5);
            } else {
              g.fillStyle(glow, 1);
              g.fillRoundedRect(vx - 54, 42, 108, 26, 13);
              g.fillStyle(hexToNum(vc.core), 0.9);
              g.fillRoundedRect(vx - 44, 46, 46, 8, 4);
            }
            const nm = uiText(this, vx, 108, vc.name.toUpperCase(), 'h3', { size: 15 }).setOrigin(0.5);
            const tag = uiText(
              this,
              vx,
              132,
              vc.eyeStyle === 'animatronic' ? 'Occhi animatronic' : vc.eyeStyle === 'void_eyes' ? 'Occhi del vuoto' : 'Visore olografico',
              'caption',
            ).setOrigin(0.5);
            cont.add([g, nm, tag]);
          }),
        );
      });
    } else if (this.activeTab === 'collab') {
      const cols = 3;
      const gap = Space.md;
      const cellW = (rightW - (cols - 1) * gap) / cols;
      const cellH = 268;
      COLLAB_PRESETS.forEach((pr, idx) => {
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        const selected = sameLook(pr.look, this.draftLook);
        tiles.push(
          this.makeTile(c * (cellW + gap), r * (cellH + gap), cellW, cellH, selected, Colors.danger, () => {
            SoundEngine.playSfx('task_done');
            this.draftLook = { ...pr.look };
            this.refreshPreview(`Set Collab equipaggiato: ${pr.name}!`);
            this.renderTabs();
            this.renderActiveTab();
          }, (cont) => {
            const g = this.add.graphics();
            g.fillStyle(Colors.danger, 0.06);
            g.fillRoundedRect(10, 10, cellW - 20, 170, 10);
            g.fillStyle(Colors.surface2, 1);
            g.fillEllipse(cellW / 2, 162, 120, 26);
            g.lineStyle(1.5, Colors.danger, 0.6);
            g.strokeEllipse(cellW / 2, 162, 120, 26);
            const { sprite } = addOperativeSprite(this, cellW / 2, 166, pr.look, 'idle', 2.5);
            const star = addIcon(this, 28, 30, 'star', 18, Colors.danger);
            const nm = uiText(this, cellW / 2, 206, pr.name, 'h3', { size: 18 }).setOrigin(0.5);
            const sub = uiText(this, cellW / 2, 236, 'Equipaggia l’intero set con 1 tocco', 'caption').setOrigin(0.5);
            if (sub.width > cellW - 16) sub.setScale((cellW - 16) / sub.width);
            cont.add([g, sprite, star, nm, sub]);
          }),
        );
      });
    } else {
      const key = this.activeTab as LookKey;
      const cfg = LIST_MAP[key];
      const gap = Space.sm;
      const cellW = (rightW - (cfg.cols - 1) * gap) / cfg.cols;
      const rows = Math.ceil(cfg.items.length / cfg.cols);
      const cellH = Math.min(124, Math.floor((560 - (rows - 1) * gap) / rows));
      cfg.items.forEach((opt, idx) => {
        const c = idx % cfg.cols;
        const r = Math.floor(idx / cfg.cols);
        const selected = this.draftLook[key] === opt.id;
        const isCollab = opt.desc.startsWith('Collab:');
        const desc = isCollab ? opt.desc.replace(/^Collab:\s*/, '') : opt.desc;
        tiles.push(
          this.makeTile(c * (cellW + gap), r * (cellH + gap), cellW, cellH, selected, isCollab ? Colors.danger : tabAccent, () => {
            SoundEngine.playSfx('ui_click');
            this.draftLook[key] = opt.id;
            this.refreshPreview(`${opt.name.toUpperCase()} — ${opt.desc}`);
            this.renderTabs();
            this.renderActiveTab();
          }, (cont) => {
            const nm = uiText(this, 20, 16, opt.name.toUpperCase(), 'h3', { size: 16 });
            const kids: Phaser.GameObjects.GameObject[] = [nm];
            if (isCollab) {
              const tagX = 20 + nm.width + 10;
              const tg = this.add.graphics();
              tg.fillStyle(Colors.danger, 0.16);
              tg.fillRoundedRect(tagX, 16, 66, 20, 10);
              const tt = uiText(this, tagX + 33, 26, 'COLLAB', 'caption', { size: 11, color: Css.danger }).setOrigin(0.5);
              kids.push(tg, tt);
            }
            const ds = uiText(this, 20, 46, desc, 'bodySm', {
              size: 17,
              color: Css.textMuted,
              wordWrap: { width: cellW - 40 },
              maxLines: cellH > 100 ? 3 : 2,
            });
            kids.push(ds);
            cont.add(kids);
          }),
        );
      });
    }

    this.tabContent.add(tiles);
    if (animate) staggerIn(this, tiles, { dy: 14, step: 18, duration: 200 });
  }
}
