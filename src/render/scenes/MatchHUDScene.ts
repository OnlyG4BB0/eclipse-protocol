import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import {
  EMERGENCY_RANGE,
  INTERACT_RANGE,
  KILL_RANGE,
  loadPrefs,
  REPORT_RANGE,
  TILE_SIZE,
  VENT_RANGE,
} from '../../config';
import { MAPS } from '../../content/maps';
import { isEclipseTeam, ROLES } from '../../content/roles';
import { TASK_TEMPLATES } from '../../content/tasks';
import { getRoomAtWorld, tileCenter } from '../../game/collision';
import { getMapNav } from '../../game/simulation';
import type { PublicSnapshot } from '../../game/state';
import { GameSession } from '../../net/session';
import { ProximityVoice } from '../../net/voice';
import type { EmoteId, MapId } from '../../types';
import { CutsceneOverlay } from '../pixel/CutsceneOverlay';
import { EndMatchOverlay } from '../ui/EndMatchOverlay';
import { MeetingOverlay } from '../ui/MeetingOverlay';
import { SabotageModal } from '../ui/SabotageModal';
import { SurveillanceModal } from '../ui/SurveillanceModal';
import { TaskModal } from '../ui/TaskModal';
import { createSciFiButton, drawSciFiPanel, UITheme } from '../ui/Theme';
import { TouchControls } from '../ui/TouchControls';

type ActionButtonWidget = {
  root: Phaser.GameObjects.Container;
  setState: (enabled: boolean, cooldown: number, accent: number, labelOverride?: string) => void;
};

export class MatchHUDScene extends Phaser.Scene {
  private taskModal!: TaskModal;
  private sabotageModal!: SabotageModal;
  private surveillanceModal!: SurveillanceModal;
  private meetingOverlay!: MeetingOverlay;
  private endOverlay!: EndMatchOverlay;
  private cutscenes!: CutsceneOverlay;
  private touch!: TouchControls;

  private taskBarFill!: Phaser.GameObjects.Rectangle;
  private taskListTxt!: Phaser.GameObjects.Text;
  private sabotageAlertTxt!: Phaser.GameObjects.Text;
  private roleChipTxt!: Phaser.GameObjects.Text;
  private roomChipTxt!: Phaser.GameObjects.Text;
  private fpsTxt!: Phaser.GameObjects.Text;
  private minimapStaticGfx!: Phaser.GameObjects.Graphics;
  private minimapDotsGfx!: Phaser.GameObjects.Graphics;
  private bakedMinimapId: MapId | null = null;
  private fullMapOverlay: Phaser.GameObjects.Container | null = null;
  private fullMapGfx: Phaser.GameObjects.Graphics | null = null;
  private pauseOverlay: Phaser.GameObjects.Container | null = null;

  private btnUse!: ActionButtonWidget;
  private btnReport!: ActionButtonWidget;
  private btnKill!: ActionButtonWidget;
  private btnVent!: ActionButtonWidget;
  private btnAbility!: ActionButtonWidget;
  private btnSabotage!: ActionButtonWidget;

  private keys!: {
    W: Phaser.Input.Keyboard.Key;
    A: Phaser.Input.Keyboard.Key;
    S: Phaser.Input.Keyboard.Key;
    D: Phaser.Input.Keyboard.Key;
    UP: Phaser.Input.Keyboard.Key;
    LEFT: Phaser.Input.Keyboard.Key;
    DOWN: Phaser.Input.Keyboard.Key;
    RIGHT: Phaser.Input.Keyboard.Key;
  };

  private revealedAtStart = false;
  private lastSeenEventId = 0;
  private lastTaskSignature = '';
  private lastRoomName = '';
  private lastRoleId = '';

  constructor() {
    super('MatchHUDScene');
  }

  create(): void {
    this.revealedAtStart = false;
    this.lastSeenEventId = 0;
    this.bakedMinimapId = null;
    this.lastTaskSignature = '';
    this.lastRoomName = '';
    this.lastRoleId = '';
    this.pauseOverlay = null;

    this.taskModal = new TaskModal(this);
    this.sabotageModal = new SabotageModal(this);
    this.surveillanceModal = new SurveillanceModal(this);
    this.meetingOverlay = new MeetingOverlay(this);
    this.endOverlay = new EndMatchOverlay(this);
    this.cutscenes = new CutsceneOverlay(this);
    this.touch = new TouchControls(this);

    this.buildHudWidgets();
    this.bindHotkeys();

    const snap = GameSession.latestSnapshot;
    if (snap && !this.revealedAtStart) {
      this.revealedAtStart = true;
      this.cutscenes.showRoleReveal(snap.myRole, snap.actors, snap.meId);
    }

    this.scale.on('resize', this.onResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', this.onResize, this);
      this.taskModal.close();
      this.sabotageModal.close();
      this.surveillanceModal.close();
      this.meetingOverlay.close();
      this.endOverlay.close();
      this.cutscenes.clear();
      this.touch.destroy();
    });
  }

  private onResize(): void {
    if (this.scene.isActive('MatchHUDScene')) this.scene.restart();
  }

  private makeActionBtn(
    x: number,
    y: number,
    label: string,
    hotkey: string,
    onClick: () => void,
  ): ActionButtonWidget {
    const scale = loadPrefs().touchScale;
    const w = Math.round(158 * scale);
    const h = Math.round(102 * scale);
    const bg = this.add.graphics();
    const labelTxt = this.add
      .text(0, -10, label, {
        fontFamily: UITheme.fontDisplay,
        fontSize: `${Math.round(17 * scale)}px`,
        fontStyle: '900',
        color: '#ffffff',
        resolution: 2,
      })
      .setOrigin(0.5);
    const keyTxt = this.add
      .text(0, Math.round(25 * scale), `[${hotkey}]`, {
        fontFamily: UITheme.fontMono,
        fontSize: `${Math.round(15 * scale)}px`,
        color: UITheme.textMuted,
        resolution: 2,
      })
      .setOrigin(0.5);
    const cdTxt = this.add
      .text(0, -10, '', {
        fontFamily: UITheme.fontDisplay,
        fontSize: `${Math.round(28 * scale)}px`,
        fontStyle: '900',
        color: '#ffffff',
        resolution: 2,
      })
      .setOrigin(0.5)
      .setVisible(false);

    const hit = this.add.rectangle(0, 0, w, h, 0xffffff, 0).setInteractive({ useHandCursor: true });
    const root = this.add.container(x, y, [bg, labelTxt, keyTxt, cdTxt, hit]).setDepth(1800);

    hit.on('pointerdown', () => {
      this.tweens.add({ targets: root, scale: 0.92, duration: 70, yoyo: true });
      onClick();
    });

    // Optimization: dirty-check state so Graphics only redraws when visual state actually changes!
    let prevKey = '';
    const setState = (enabled: boolean, cooldown: number, accent: number, labelOverride?: string): void => {
      const cdInt = cooldown > 0.1 ? Math.ceil(cooldown) : 0;
      const stateKey = `${enabled ? 1 : 0}|${cdInt}|${accent}|${labelOverride ?? ''}`;
      if (stateKey === prevKey) return;
      prevKey = stateKey;

      bg.clear();
      bg.fillStyle(enabled ? 0x101e3b : 0x090e1c, enabled ? 0.94 : 0.68);
      bg.fillRoundedRect(-w / 2, -h / 2, w, h, 12);
      bg.lineStyle(enabled ? 3.5 : 2, enabled ? accent : 0x24324d, enabled ? 1 : 0.62);
      bg.strokeRoundedRect(-w / 2, -h / 2, w, h, 12);
      if (labelOverride) labelTxt.setText(labelOverride);

      if (cdInt > 0) {
        cdTxt.setText(`${cdInt}s`).setVisible(true);
        labelTxt.setAlpha(0.18);
      } else {
        cdTxt.setVisible(false);
        labelTxt.setAlpha(enabled ? 1 : 0.42);
      }
    };

    setState(false, 0, UITheme.borderCyan);
    return { root, setState };
  }

  private buildHudWidgets(): void {
    const { width: w, height: h } = this.scale;
    const prefs = loadPrefs();

    const topPanel = this.add.graphics().setDepth(1700);
    drawSciFiPanel(topPanel, 24, 24, 460, 272, UITheme.borderCyan, 0.86);

    this.add
      .text(44, 38, 'INTEGRITÀ PROTOCOLLI ASTRA', {
        fontFamily: UITheme.fontMono,
        fontSize: '17px',
        fontStyle: '700',
        color: UITheme.cyan,
        resolution: 2,
      })
      .setDepth(1701);

    this.add.rectangle(44, 70, 420, 20, 0x070d1a, 1).setOrigin(0, 0).setStrokeStyle(2, 0x263b5e).setDepth(1701);
    this.taskBarFill = this.add.rectangle(47, 73, 0, 14, 0x38ef7d, 1).setOrigin(0, 0).setDepth(1702);

    this.taskListTxt = this.add
      .text(44, 102, '', {
        fontFamily: UITheme.fontBody,
        fontSize: '21px',
        fontStyle: '600',
        color: '#e8f1ff',
        lineSpacing: 6,
        resolution: 2,
      })
      .setDepth(1701);

    this.fpsTxt = this.add
      .text(28, 306, '', {
        fontFamily: UITheme.fontMono,
        fontSize: '16px',
        fontStyle: '700',
        color: '#38ef7d',
        resolution: 2,
      })
      .setDepth(1705)
      .setVisible(prefs.showFps);

    this.sabotageAlertTxt = this.add
      .text(w / 2, 34, '', {
        fontFamily: UITheme.fontDisplay,
        fontSize: '26px',
        fontStyle: '900',
        color: '#ff2a6d',
        backgroundColor: 'rgba(12, 4, 16, 0.94)',
        padding: { x: 26, y: 12 },
        resolution: 2,
      })
      .setOrigin(0.5, 0)
      .setDepth(1750)
      .setVisible(false);

    // Top-Right Minimap + Pause & Mic Chips
    const mapBoxW = 290;
    const mapBoxH = 248;
    const mapBoxX = w - mapBoxW - 24;
    const mapBoxY = 24;
    const mapPanel = this.add.graphics().setDepth(1700);
    drawSciFiPanel(mapPanel, mapBoxX, mapBoxY, mapBoxW, mapBoxH, UITheme.borderCyan, 0.88);

    this.roleChipTxt = this.add
      .text(mapBoxX + 18, mapBoxY + 14, '', {
        fontFamily: UITheme.fontDisplay,
        fontSize: '18px',
        fontStyle: '900',
        color: UITheme.cyan,
        resolution: 2,
      })
      .setDepth(1702);

    this.roomChipTxt = this.add
      .text(mapBoxX + 18, mapBoxY + 40, '', {
        fontFamily: UITheme.fontMono,
        fontSize: '15px',
        color: UITheme.textMuted,
        resolution: 2,
      })
      .setDepth(1702);

    this.minimapStaticGfx = this.add.graphics().setDepth(1701);
    this.minimapDotsGfx = this.add.graphics().setDepth(1702);

    const mapHit = this.add
      .rectangle(mapBoxX + mapBoxW / 2, mapBoxY + 152, mapBoxW - 16, 170, 0xffffff, 0)
      .setInteractive({ useHandCursor: true })
      .setDepth(1703);
    mapHit.on('pointerdown', () => this.toggleFullMap());

    createSciFiButton(this, {
      x: mapBoxX - 94,
      y: 56,
      w: 152,
      h: 56,
      label: 'PAUSA',
      accent: UITheme.borderCyan,
      fontSize: 18,
      onClick: () => this.togglePause(),
    }).setDepth(1705);

    if (ProximityVoice.isEnabled()) {
      createSciFiButton(this, {
        x: mapBoxX - 94,
        y: 124,
        w: 152,
        h: 52,
        label: ProximityVoice.isMicMuted() ? 'MIC: OFF' : 'MIC: ON',
        accent: ProximityVoice.isMicMuted() ? UITheme.borderCrimson : 0x38ef7d,
        fontSize: 16,
        onClick: () => {
          ProximityVoice.toggleMicMute();
          SoundEngine.playSfx('ui_click');
          this.scene.restart();
        },
      }).setDepth(1705);
    }

    // Bottom-Center Emote Bar
    const emotes: { id: EmoteId; label: string; key: string; accent: number }[] = [
      { id: 'wave', label: 'SALUTO', key: '1', accent: UITheme.borderCyan },
      { id: 'alert', label: 'SOSPETTO', key: '2', accent: UITheme.borderAmber },
      { id: 'dance', label: 'DANZA', key: '3', accent: UITheme.borderViolet },
      { id: 'scan', label: 'SCAN', key: '4', accent: 0x38ef7d },
    ];
    const emStartX = w / 2 - 225;
    emotes.forEach((em, idx) => {
      createSciFiButton(this, {
        x: emStartX + idx * 150,
        y: h - 48,
        w: 138,
        h: 52,
        label: `${em.key} ${em.label}`,
        accent: em.accent,
        fontSize: 14,
        onClick: () => this.triggerEmote(em.id),
      }).setDepth(1800);
    });

    // Bottom-Right Ergonomic Action Deck (scales with user's Touch Scale preference!)
    const sc = prefs.touchScale;
    const baseRight = w - Math.round(102 * sc);
    const stepX = Math.round(176 * sc);
    const row2Y = h - Math.round(74 * sc);
    const row1Y = row2Y - Math.round(120 * sc);

    this.btnUse = this.makeActionBtn(baseRight, row2Y, 'USA', 'E', () => this.triggerUse());
    this.btnReport = this.makeActionBtn(baseRight - stepX, row2Y, 'SEGNALA', 'R', () => this.triggerReport());
    this.btnKill = this.makeActionBtn(baseRight, row1Y, 'ASSIMILA', 'Q', () => this.triggerKill());
    this.btnVent = this.makeActionBtn(baseRight - stepX, row1Y, 'CONDOTTO', 'F', () => this.triggerVent(false));
    this.btnAbility = this.makeActionBtn(baseRight - stepX * 2, row2Y, 'ABILITÀ', 'X', () => this.triggerAbility());
    this.btnSabotage = this.makeActionBtn(baseRight - stepX * 2, row1Y, 'SABOTA', 'V', () => this.triggerSabotageMenu());
  }

  private togglePause(): void {
    if (this.pauseOverlay) {
      this.pauseOverlay.destroy(true);
      this.pauseOverlay = null;
      SoundEngine.playSfx('ui_back');
      return;
    }

    SoundEngine.playSfx('ui_click');
    const { width: w, height: h } = this.scale;
    const root = this.add.container(0, 0).setDepth(2600);
    this.pauseOverlay = root;

    const bg = this.add.rectangle(w / 2, h / 2, w, h, 0x02040a, 0.82).setInteractive();
    const mw = 620;
    const mh = 490;
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;
    const panel = this.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCyan, 0.98);
    const block = this.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const title = this.add
      .text(w / 2, my + 52, 'PROTOCOLLO IN PAUSA', {
        fontFamily: UITheme.fontDisplay,
        fontSize: '30px',
        fontStyle: '900',
        color: UITheme.cyan,
        resolution: 2,
      })
      .setOrigin(0.5);

    const resumeBtn = createSciFiButton(this, {
      x: w / 2,
      y: my + 148,
      w: 440,
      h: 70,
      label: 'RIPRENDI MISSIONE',
      accent: 0x38ef7d,
      fontSize: 21,
      onClick: () => this.togglePause(),
    });

    const audioBtn = createSciFiButton(this, {
      x: w / 2,
      y: my + 240,
      w: 440,
      h: 68,
      label: SoundEngine.isMuted() ? 'AUDIO: DISATTIVO' : 'AUDIO: ATTIVO',
      accent: UITheme.borderAmber,
      fontSize: 20,
      onClick: () => {
        SoundEngine.toggleMute();
        this.togglePause();
        this.togglePause();
      },
    });

    const exitBtn = createSciFiButton(this, {
      x: w / 2,
      y: my + 340,
      w: 440,
      h: 70,
      label: 'ABBANDONA PARTITA',
      accent: UITheme.borderCrimson,
      fontSize: 20,
      onClick: () => {
        SoundEngine.playSfx('ui_back');
        GameSession.disconnect();
        this.scene.stop('MatchScene');
        this.scene.start('MenuScene');
      },
    });

    bg.on('pointerdown', () => this.togglePause());
    root.add([bg, block, panel, title, resumeBtn, audioBtn, exitBtn]);
  }

  private bindHotkeys(): void {
    const kb = this.input.keyboard;
    if (!kb) return;

    this.keys = {
      W: kb.addKey(Phaser.Input.Keyboard.KeyCodes.W, false),
      A: kb.addKey(Phaser.Input.Keyboard.KeyCodes.A, false),
      S: kb.addKey(Phaser.Input.Keyboard.KeyCodes.S, false),
      D: kb.addKey(Phaser.Input.Keyboard.KeyCodes.D, false),
      UP: kb.addKey(Phaser.Input.Keyboard.KeyCodes.UP, false),
      LEFT: kb.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT, false),
      DOWN: kb.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN, false),
      RIGHT: kb.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT, false),
    };

    kb.on('keydown-E', () => {
      if (!this.meetingOverlay.hasFocusedChat()) this.triggerUse();
    });
    kb.on('keydown-SPACE', () => {
      if (!this.meetingOverlay.hasFocusedChat()) this.triggerUse();
    });
    kb.on('keydown-R', () => {
      if (!this.meetingOverlay.hasFocusedChat()) this.triggerReport();
    });
    kb.on('keydown-Q', () => {
      if (!this.meetingOverlay.hasFocusedChat()) this.triggerKill();
    });
    kb.on('keydown-F', () => {
      if (!this.meetingOverlay.hasFocusedChat()) this.triggerVent(false);
    });
    kb.on('keydown-C', () => {
      if (!this.meetingOverlay.hasFocusedChat()) this.triggerVent(true);
    });
    kb.on('keydown-X', () => {
      if (!this.meetingOverlay.hasFocusedChat()) this.triggerAbility();
    });
    kb.on('keydown-V', () => {
      if (!this.meetingOverlay.hasFocusedChat()) this.triggerSabotageMenu();
    });
    kb.on('keydown-M', () => {
      if (!this.meetingOverlay.hasFocusedChat()) this.toggleFullMap();
    });
    kb.on('keydown-ONE', () => {
      if (!this.meetingOverlay.hasFocusedChat()) this.triggerEmote('wave');
    });
    kb.on('keydown-TWO', () => {
      if (!this.meetingOverlay.hasFocusedChat()) this.triggerEmote('alert');
    });
    kb.on('keydown-THREE', () => {
      if (!this.meetingOverlay.hasFocusedChat()) this.triggerEmote('dance');
    });
    kb.on('keydown-FOUR', () => {
      if (!this.meetingOverlay.hasFocusedChat()) this.triggerEmote('scan');
    });
    kb.on('keydown-ESC', () => {
      if (this.taskModal.isOpen() || this.sabotageModal.isOpen() || this.surveillanceModal.isOpen() || this.fullMapOverlay) {
        this.taskModal.close();
        this.sabotageModal.close();
        this.surveillanceModal.close();
        if (this.fullMapOverlay) this.toggleFullMap();
      } else if (!this.meetingOverlay.isOpen()) {
        this.togglePause();
      }
    });
  }

  private triggerEmote(emote: EmoteId): void {
    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing') return;
    SoundEngine.playSfx('ui_hover');
    GameSession.sendEmote(emote);
  }

  private toggleFullMap(): void {
    if (this.fullMapOverlay) {
      this.fullMapOverlay.destroy(true);
      this.fullMapOverlay = null;
      this.fullMapGfx = null;
      SoundEngine.playSfx('ui_back');
      return;
    }

    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing') return;
    SoundEngine.playSfx('ui_click');

    const { width: w, height: h } = this.scale;
    const map = MAPS[snap.mapId];
    const mw = 1280;
    const mh = 860;
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const root = this.add.container(0, 0).setDepth(2100);
    const bg = this.add.rectangle(w / 2, h / 2, w, h, 0x03050c, 0.8).setInteractive();
    bg.on('pointerdown', () => this.toggleFullMap());

    const panel = this.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCyan, 0.98);
    const title = this.add.text(mx + 38, my + 28, `MAPPA TATTICA // ${map.name}`, {
      fontFamily: UITheme.fontDisplay,
      fontSize: '28px',
      fontStyle: '900',
      color: UITheme.cyan,
      resolution: 2,
    });

    this.fullMapGfx = this.add.graphics();
    root.add([bg, panel, title, this.fullMapGfx]);

    const sx = (mw - 84) / (map.cols * TILE_SIZE);
    const sy = (mh - 140) / (map.rows * TILE_SIZE);
    const ox = mx + 42;
    const oy = my + 98;

    for (const rm of map.rooms) {
      const rx = ox + (rm.col + rm.w * 0.5) * TILE_SIZE * sx;
      const ry = oy + (rm.row + rm.h * 0.5) * TILE_SIZE * sy;
      const lbl = this.add
        .text(rx, ry, rm.name, {
          fontFamily: UITheme.fontMono,
          fontSize: '16px',
          fontStyle: '700',
          color: '#e2e8f0',
          stroke: '#05070f',
          strokeThickness: 4,
          resolution: 2,
        })
        .setOrigin(0.5);
      root.add(lbl);
    }

    this.fullMapOverlay = root;
  }

  private triggerUse(): void {
    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing' || this.pauseOverlay) return;
    if (this.taskModal.isOpen() || this.sabotageModal.isOpen() || this.surveillanceModal.isOpen()) return;

    const me = snap.actors.find((a) => a.id === snap.meId);
    if (!me) return;
    const map = MAPS[snap.mapId];

    if (snap.activeSabotage && me.alive) {
      const sabSt = map.sabotages.find((s) => s.kind === snap.activeSabotage!.kind);
      if (sabSt) {
        const pos = tileCenter(sabSt.col, sabSt.row);
        if (Math.hypot(pos.x - me.x, pos.y - me.y) <= INTERACT_RANGE + 18) {
          SoundEngine.playSfx('ui_click');
          this.sabotageModal.openRepairConsole(snap.activeSabotage.kind, () => {
            GameSession.performAction('fix_sabotage');
          });
          return;
        }
      }
    }

    if (me.alive) {
      const sPos = tileCenter(map.surveillance.col, map.surveillance.row);
      if (Math.hypot(sPos.x - me.x, sPos.y - me.y) <= INTERACT_RANGE + 14) {
        SoundEngine.playSfx('ui_click');
        this.surveillanceModal.open(snap, () => {
          // closed
        });
        return;
      }
    }

    for (const tid of snap.myAssignedTasks) {
      if (snap.myCompletedTasks.includes(tid)) continue;
      const st = map.tasks.find((t) => t.id === tid);
      if (!st) continue;
      const pos = tileCenter(st.col, st.row);
      if (Math.hypot(pos.x - me.x, pos.y - me.y) <= INTERACT_RANGE + 16) {
        SoundEngine.playSfx('ui_click');
        this.taskModal.open(
          st.id,
          st.kind,
          (doneId) => GameSession.finishTask(doneId),
          () => {
            // cancelled
          },
        );
        return;
      }
    }
  }

  private triggerReport(): void {
    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing' || this.pauseOverlay) return;
    GameSession.performAction('report');
  }

  private triggerKill(): void {
    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing' || this.pauseOverlay || !isEclipseTeam(snap.myRole)) return;
    GameSession.performAction('kill');
  }

  private triggerVent(cycle: boolean): void {
    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing' || this.pauseOverlay) return;
    SoundEngine.playSfx('vent');
    GameSession.performAction(snap.myInVentId && cycle ? 'vent_cycle' : 'vent');
  }

  private triggerAbility(): void {
    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing' || this.pauseOverlay) return;
    SoundEngine.playSfx('ability');
    GameSession.performAction('ability');
  }

  private triggerSabotageMenu(): void {
    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing' || this.pauseOverlay || !isEclipseTeam(snap.myRole)) return;
    if (this.sabotageModal.isOpen()) {
      this.sabotageModal.close();
      return;
    }
    SoundEngine.playSfx('ui_click');
    this.sabotageModal.openTriggerMenu(
      snap.mapId,
      snap.sabotageCooldown,
      snap.activeSabotage?.kind ?? null,
      (kind) => GameSession.triggerSabotage(kind),
      (roomId) => GameSession.closeDoors(roomId),
    );
  }

  private processEvents(snap: PublicSnapshot): void {
    for (const ev of snap.recentEvents) {
      if (ev.id <= this.lastSeenEventId) continue;
      this.lastSeenEventId = ev.id;

      switch (ev.kind) {
        case 'kill_cutscene':
          this.cutscenes.showKillCutscene(ev.killerLook, ev.victimLook, ev.victimName, ev.style);
          break;
        case 'shield_broken':
          SoundEngine.playSfx('shield_break');
          break;
        case 'meeting_called':
          this.taskModal.close();
          this.sabotageModal.close();
          this.surveillanceModal.close();
          if (this.pauseOverlay) this.togglePause();
          if (this.fullMapOverlay) this.toggleFullMap();
          this.cutscenes.showMeetingBanner(ev.callerName, ev.reason, ev.victimName);
          break;
        case 'sabotage_started':
          SoundEngine.playSfx('sabotage_start');
          break;
        case 'sabotage_fixed':
          SoundEngine.playSfx('sabotage_fix');
          break;
        case 'ejection':
          this.cutscenes.showEjection(ev.ejectedName, ev.ejectedLook, ev.ejectedRole, ev.tie, ev.confirmEjects);
          break;
      }
    }
  }

  override update(): void {
    const snap = GameSession.latestSnapshot;
    if (!snap) return;

    if (this.fpsTxt.visible) {
      this.fpsTxt.setText(`FPS: ${Math.round(this.game.loop.actualFps)}`);
    }

    GameSession.updateVoiceSpatial();
    this.processEvents(snap);

    this.meetingOverlay.sync(
      snap,
      (target) => GameSession.submitVote(target),
      (text) => GameSession.sendChat(text),
    );

    if (snap.phase === 'ended' && snap.win) {
      this.endOverlay.show(
        snap,
        GameSession.isAuthority(),
        () => GameSession.returnToLobby(),
        () => {
          GameSession.disconnect();
          this.scene.stop('MatchScene');
          this.scene.start('MenuScene');
        },
      );
      return;
    }

    if (this.surveillanceModal.isOpen()) {
      this.surveillanceModal.refresh(snap);
    }

    let dx = 0;
    let dy = 0;
    const modalBlocking =
      snap.phase !== 'playing' ||
      this.pauseOverlay !== null ||
      this.taskModal.isOpen() ||
      this.sabotageModal.isOpen() ||
      this.surveillanceModal.isOpen();

    if (!modalBlocking && this.keys) {
      if (this.keys.A.isDown || this.keys.LEFT.isDown) dx -= 1;
      if (this.keys.D.isDown || this.keys.RIGHT.isDown) dx += 1;
      if (this.keys.W.isDown || this.keys.UP.isDown) dy -= 1;
      if (this.keys.S.isDown || this.keys.DOWN.isDown) dy += 1;
      if (dx === 0 && dy === 0) {
        dx = this.touch.dx;
        dy = this.touch.dy;
      }
    }

    GameSession.sendInput({
      dx,
      dy,
      scanningTask: this.taskModal.isOpen(),
      watchingSurveillance: this.surveillanceModal.isOpen(),
    });

    this.refreshHudStatus(snap);
  }

  private refreshHudStatus(snap: PublicSnapshot): void {
    const map = MAPS[snap.mapId];
    const me = snap.actors.find((a) => a.id === snap.meId);
    if (!me) return;

    const roleDef = ROLES[snap.myRole];
    if (this.lastRoleId !== snap.myRole) {
      this.lastRoleId = snap.myRole;
      this.roleChipTxt.setText(roleDef.name.toUpperCase()).setColor(roleDef.color);
    }

    // Optimization: uses cached getMapNav instead of rebuilding grid 60x/sec!
    const nav = getMapNav(snap.mapId);
    const curRoom = getRoomAtWorld(nav, map, me.x, me.y);
    const roomStr = curRoom ? curRoom.name.toUpperCase() : 'CORRIDOIO';
    if (roomStr !== this.lastRoomName) {
      this.lastRoomName = roomStr;
      this.roomChipTxt.setText(roomStr);
    }

    // Dirty-check task checklist text to avoid Canvas text re-rasterizing every frame!
    const taskSig = `${snap.taskProgress.toFixed(2)}|${snap.myRole}|${snap.myCompletedTasks.join(',')}`;
    if (taskSig !== this.lastTaskSignature) {
      this.lastTaskSignature = taskSig;
      if (snap.taskProgress < 0) {
        this.taskBarFill.width = 0;
        this.taskListTxt.setText('⚠ COMMS JAMMING ATTIVO\nRipara le Comunicazioni per\nripristinare la telemetria!');
      } else {
        this.taskBarFill.width = Math.round(414 * snap.taskProgress);
        if (isEclipseTeam(snap.myRole)) {
          this.taskListTxt.setText(
            `OBIETTIVO ECLISSI:\n• Sabota i sistemi [V]\n• Usa i condotti [F/C]\n• Assimila l’equipaggio [Q]`,
          );
        } else if (snap.myRole === 'anomaly') {
          this.taskListTxt.setText(`OBIETTIVO PARADOSSO:\n• Comportati in modo sospetto\n• Fatti espellere ai voti!`);
        } else {
          const lines = snap.myAssignedTasks.slice(0, 5).map((tid) => {
            const st = map.tasks.find((t) => t.id === tid);
            const done = snap.myCompletedTasks.includes(tid);
            const title = st ? `${st.roomName}: ${TASK_TEMPLATES[st.kind].title.split(' ')[0]}` : tid;
            return `${done ? '✓' : '○'} ${title}`;
          });
          this.taskListTxt.setText(lines.join('\n'));
        }
      }
    }

    if (snap.activeSabotage) {
      const sStation = map.sabotages.find((s) => s.kind === snap.activeSabotage!.kind);
      const timerPart =
        snap.activeSabotage.kind === 'meltdown' ? ` — ${Math.ceil(snap.activeSabotage.timerSec)}s!` : '';
      this.sabotageAlertTxt
        .setText(
          `⚠ ALLERTA: ${sStation?.label.toUpperCase() ?? snap.activeSabotage.kind.toUpperCase()} (${sStation?.roomName})${timerPart}`,
        )
        .setVisible(true);
    } else if (this.sabotageAlertTxt.visible) {
      this.sabotageAlertTxt.setVisible(false);
    }

    let canUse = false;
    if (snap.activeSabotage && me.alive) {
      const sabSt = map.sabotages.find((s) => s.kind === snap.activeSabotage!.kind);
      if (sabSt) {
        const pos = tileCenter(sabSt.col, sabSt.row);
        if (Math.hypot(pos.x - me.x, pos.y - me.y) <= INTERACT_RANGE + 18) canUse = true;
      }
    }
    if (!canUse && me.alive) {
      const sPos = tileCenter(map.surveillance.col, map.surveillance.row);
      if (Math.hypot(sPos.x - me.x, sPos.y - me.y) <= INTERACT_RANGE + 14) canUse = true;
    }
    if (!canUse) {
      for (const tid of snap.myAssignedTasks) {
        if (snap.myCompletedTasks.includes(tid)) continue;
        const st = map.tasks.find((t) => t.id === tid);
        if (st) {
          const pos = tileCenter(st.col, st.row);
          if (Math.hypot(pos.x - me.x, pos.y - me.y) <= INTERACT_RANGE + 16) {
            canUse = true;
            break;
          }
        }
      }
    }
    this.btnUse.setState(canUse, 0, UITheme.borderCyan);

    let canReport = false;
    if (me.alive && !snap.myInVentId) {
      for (const b of snap.bodies) {
        if (Math.hypot(b.x - me.x, b.y - me.y) <= REPORT_RANGE) {
          canReport = true;
          break;
        }
      }
      if (!canReport && snap.myEmergenciesLeft > 0 && !snap.activeSabotage) {
        const emPos = tileCenter(map.emergencyPos[0], map.emergencyPos[1]);
        if (Math.hypot(emPos.x - me.x, emPos.y - me.y) <= EMERGENCY_RANGE) canReport = true;
      }
    }
    this.btnReport.setState(canReport, 0, UITheme.borderAmber);

    const eclipse = isEclipseTeam(snap.myRole);
    this.btnKill.root.setVisible(eclipse);
    this.btnSabotage.root.setVisible(eclipse);

    if (eclipse) {
      const hasPrey =
        me.alive &&
        !snap.myInVentId &&
        snap.actors.some(
          (a) => a.alive && a.id !== me.id && !a.knownEclipseAlly && Math.hypot(a.x - me.x, a.y - me.y) <= KILL_RANGE,
        );
      this.btnKill.setState(hasPrey && snap.myKillCooldown <= 0, snap.myKillCooldown, UITheme.borderCrimson);
      this.btnSabotage.setState(
        snap.activeSabotage === null && snap.sabotageCooldown <= 0,
        snap.sabotageCooldown,
        UITheme.borderCrimson,
      );
    }

    const canVentRole = eclipse || snap.myRole === 'engineer';
    this.btnVent.root.setVisible(canVentRole);
    if (canVentRole) {
      const nearVent =
        snap.myInVentId !== null ||
        map.vents.some((v) => {
          const p = tileCenter(v.col, v.row);
          return Math.hypot(p.x - me.x, p.y - me.y) <= VENT_RANGE;
        });
      this.btnVent.setState(
        me.alive && nearVent,
        snap.myRole === 'engineer' && !snap.myInVentId ? snap.myAbilityCooldown : 0,
        UITheme.borderViolet,
        snap.myInVentId ? 'ESCI [F/C]' : 'CONDOTTO',
      );
    }

    const hasActiveAbility = ['wraith', 'mimic', 'slaughter', 'tracker', 'guardian'].includes(snap.myRole);
    this.btnAbility.root.setVisible(hasActiveAbility);
    if (hasActiveAbility) {
      this.btnAbility.setState(
        me.alive && snap.myAbilityCooldown <= 0,
        snap.myAbilityCooldown,
        snap.myRole === 'slaughter' ? UITheme.borderViolet : UITheme.borderAmber,
        roleDef.abilityLabel ?? 'ABILITÀ',
      );
    }

    this.drawMinimap(snap);
  }

  private drawMinimap(snap: PublicSnapshot): void {
    const { width: w, height: h } = this.scale;
    const map = MAPS[snap.mapId];
    const me = snap.actors.find((a) => a.id === snap.meId);
    if (!me) return;

    const mx = w - 296;
    const my = 92;
    const mw = 256;
    const mh = 166;
    const sx = mw / (map.cols * TILE_SIZE);
    const sy = mh / (map.rows * TILE_SIZE);

    // Optimization: draw static rooms/corridors ONCE per map!
    if (this.bakedMinimapId !== snap.mapId) {
      this.bakedMinimapId = snap.mapId;
      this.minimapStaticGfx.clear();
      for (const rm of map.rooms) {
        this.minimapStaticGfx.fillStyle(0x1e3a5f, 0.78);
        this.minimapStaticGfx.fillRect(
          mx + rm.col * TILE_SIZE * sx,
          my + rm.row * TILE_SIZE * sy,
          rm.w * TILE_SIZE * sx,
          rm.h * TILE_SIZE * sy,
        );
      }
      for (const cor of map.corridors) {
        this.minimapStaticGfx.fillStyle(0x172554, 0.68);
        this.minimapStaticGfx.fillRect(
          mx + cor.col * TILE_SIZE * sx,
          my + cor.row * TILE_SIZE * sy,
          cor.w * TILE_SIZE * sx,
          cor.h * TILE_SIZE * sy,
        );
      }
    }

    // Only redraw tiny dynamic dots!
    this.minimapDotsGfx.clear();
    for (const tid of snap.myAssignedTasks) {
      if (snap.myCompletedTasks.includes(tid)) continue;
      const st = map.tasks.find((t) => t.id === tid);
      if (st) {
        this.minimapDotsGfx.fillStyle(0xffb703, 1);
        this.minimapDotsGfx.fillCircle(mx + st.col * TILE_SIZE * sx, my + st.row * TILE_SIZE * sy, 4);
      }
    }
    this.minimapDotsGfx.fillStyle(0x00f5d4, 1);
    this.minimapDotsGfx.fillCircle(mx + me.x * sx, my + me.y * sy, 5.5);

    if (this.fullMapOverlay && this.fullMapGfx) {
      const fmw = 1280;
      const fmh = 860;
      const fox = w / 2 - fmw / 2 + 42;
      const foy = h / 2 - fmh / 2 + 98;
      const fsx = (fmw - 84) / (map.cols * TILE_SIZE);
      const fsy = (fmh - 140) / (map.rows * TILE_SIZE);

      this.fullMapGfx.clear();
      for (const cor of map.corridors) {
        this.fullMapGfx.fillStyle(0x162447, 0.88);
        this.fullMapGfx.fillRect(
          fox + cor.col * TILE_SIZE * fsx,
          foy + cor.row * TILE_SIZE * fsy,
          cor.w * TILE_SIZE * fsx,
          cor.h * TILE_SIZE * fsy,
        );
      }
      for (const rm of map.rooms) {
        this.fullMapGfx.fillStyle(0x1e3a5f, 0.92);
        this.fullMapGfx.fillRoundedRect(
          fox + rm.col * TILE_SIZE * fsx,
          foy + rm.row * TILE_SIZE * fsy,
          rm.w * TILE_SIZE * fsx,
          rm.h * TILE_SIZE * fsy,
          6,
        );
      }
      for (const tid of snap.myAssignedTasks) {
        if (snap.myCompletedTasks.includes(tid)) continue;
        const st = map.tasks.find((t) => t.id === tid);
        if (st) {
          this.fullMapGfx.fillStyle(0xffb703, 1);
          this.fullMapGfx.fillCircle(fox + st.col * TILE_SIZE * fsx, foy + st.row * TILE_SIZE * fsy, 8);
        }
      }
      if (snap.activeSabotage) {
        const sab = map.sabotages.find((s) => s.kind === snap.activeSabotage!.kind);
        if (sab) {
          this.fullMapGfx.fillStyle(0xff2a6d, 1);
          this.fullMapGfx.fillCircle(fox + sab.col * TILE_SIZE * fsx, foy + sab.row * TILE_SIZE * fsy, 11);
        }
      }
      this.fullMapGfx.fillStyle(0x00f5d4, 1);
      this.fullMapGfx.fillCircle(fox + me.x * fsx, foy + me.y * fsy, 10);
    }
  }
}
