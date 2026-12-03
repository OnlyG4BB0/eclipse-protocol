import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import {
  EMERGENCY_RANGE,
  INTERACT_RANGE,
  KILL_RANGE,
  REPORT_RANGE,
  TILE_SIZE,
  VENT_RANGE,
} from '../../config';
import { MAPS } from '../../content/maps';
import { isEclipseTeam, ROLES } from '../../content/roles';
import { TASK_TEMPLATES } from '../../content/tasks';
import { buildNavGrid, getRoomAtWorld, tileCenter } from '../../game/collision';
import type { PublicSnapshot } from '../../game/state';
import { GameSession } from '../../net/session';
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
  bg: Phaser.GameObjects.Graphics;
  labelTxt: Phaser.GameObjects.Text;
  keyTxt: Phaser.GameObjects.Text;
  cdTxt: Phaser.GameObjects.Text;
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
  private minimapGfx!: Phaser.GameObjects.Graphics;
  private fullMapOverlay: Phaser.GameObjects.Container | null = null;
  private fullMapGfx: Phaser.GameObjects.Graphics | null = null;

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

  constructor() {
    super('MatchHUDScene');
  }

  create(): void {
    this.revealedAtStart = false;
    this.lastSeenEventId = 0;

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
    this.scene.restart();
  }

  private makeActionBtn(
    x: number,
    y: number,
    label: string,
    hotkey: string,
    onClick: () => void,
  ): ActionButtonWidget {
    const w = 98;
    const h = 64;
    const bg = this.add.graphics();
    const labelTxt = this.add
      .text(0, -6, label, {
        fontFamily: UITheme.fontDisplay,
        fontSize: '12px',
        fontStyle: '800',
        color: '#ffffff',
      })
      .setOrigin(0.5);
    const keyTxt = this.add
      .text(0, 16, `[${hotkey}]`, {
        fontFamily: UITheme.fontMono,
        fontSize: '11px',
        color: UITheme.textMuted,
      })
      .setOrigin(0.5);
    const cdTxt = this.add
      .text(0, -6, '', {
        fontFamily: UITheme.fontDisplay,
        fontSize: '18px',
        fontStyle: '900',
        color: '#ffffff',
      })
      .setOrigin(0.5)
      .setVisible(false);

    const hit = this.add.rectangle(0, 0, w, h, 0xffffff, 0).setInteractive({ useHandCursor: true });
    hit.on('pointerdown', () => onClick());

    const root = this.add.container(x, y, [bg, labelTxt, keyTxt, cdTxt, hit]).setDepth(1800);

    const setState = (enabled: boolean, cooldown: number, accent: number, labelOverride?: string): void => {
      bg.clear();
      bg.fillStyle(enabled ? 0x101c36 : 0x090e1c, enabled ? 0.92 : 0.65);
      bg.fillRoundedRect(-w / 2, -h / 2, w, h, 8);
      bg.lineStyle(enabled ? 2.2 : 1.2, enabled ? accent : 0x24324d, enabled ? 1 : 0.6);
      bg.strokeRoundedRect(-w / 2, -h / 2, w, h, 8);
      if (labelOverride) labelTxt.setText(labelOverride);

      if (cooldown > 0.1) {
        cdTxt.setText(`${Math.ceil(cooldown)}s`).setVisible(true);
        labelTxt.setAlpha(0.18);
      } else {
        cdTxt.setVisible(false);
        labelTxt.setAlpha(enabled ? 1 : 0.42);
      }
    };

    setState(false, 0, UITheme.borderCyan);
    return { root, bg, labelTxt, keyTxt, cdTxt, setState };
  }

  private buildHudWidgets(): void {
    const { width: w, height: h } = this.scale;

    // 1. Top-Left Task Progress Bar + Task Checklist Panel
    const topPanel = this.add.graphics().setDepth(1700);
    drawSciFiPanel(topPanel, 14, 14, 290, 175, UITheme.borderCyan, 0.84);

    this.add
      .text(26, 22, 'INTEGRITÀ PROTOCOLLI ASTRA', {
        fontFamily: UITheme.fontMono,
        fontSize: '11px',
        fontStyle: '700',
        color: UITheme.cyan,
      })
      .setDepth(1701);

    this.add.rectangle(26, 42, 264, 12, 0x070d1a, 1).setOrigin(0, 0).setStrokeStyle(1, 0x263b5e).setDepth(1701);
    this.taskBarFill = this.add.rectangle(28, 44, 0, 8, 0x38ef7d, 1).setOrigin(0, 0).setDepth(1702);

    this.taskListTxt = this.add
      .text(26, 62, '', {
        fontFamily: UITheme.fontBody,
        fontSize: '13.5px',
        fontStyle: '600',
        color: '#e2e8f0',
        lineSpacing: 3,
      })
      .setDepth(1701);

    this.sabotageAlertTxt = this.add
      .text(w / 2, 26, '', {
        fontFamily: UITheme.fontDisplay,
        fontSize: '16px',
        fontStyle: '800',
        color: '#ff2a6d',
        backgroundColor: 'rgba(12, 4, 16, 0.9)',
        padding: { x: 16, y: 8 },
      })
      .setOrigin(0.5, 0)
      .setDepth(1750)
      .setVisible(false);

    // 2. Top-Right Role Chip, Room Indicator, Minimap & Exit Button
    const mapBoxX = w - 186;
    const mapBoxY = 14;
    const mapPanel = this.add.graphics().setDepth(1700);
    drawSciFiPanel(mapPanel, mapBoxX, mapBoxY, 172, 152, UITheme.borderCyan, 0.86);

    this.roleChipTxt = this.add
      .text(mapBoxX + 10, mapBoxY + 8, '', {
        fontFamily: UITheme.fontDisplay,
        fontSize: '11px',
        fontStyle: '800',
        color: UITheme.cyan,
      })
      .setDepth(1702);

    this.roomChipTxt = this.add
      .text(mapBoxX + 10, mapBoxY + 24, '', {
        fontFamily: UITheme.fontMono,
        fontSize: '10px',
        color: UITheme.textMuted,
      })
      .setDepth(1702);

    this.minimapGfx = this.add.graphics().setDepth(1702);
    const mapHit = this.add
      .rectangle(mapBoxX + 86, mapBoxY + 95, 160, 105, 0xffffff, 0)
      .setInteractive({ useHandCursor: true })
      .setDepth(1703);
    mapHit.on('pointerdown', () => this.toggleFullMap());

    createSciFiButton(this, {
      x: mapBoxX - 58,
      y: 34,
      w: 96,
      h: 34,
      label: 'MENU',
      accent: UITheme.borderCrimson,
      fontSize: 11,
      onClick: () => {
        GameSession.disconnect();
        this.scene.stop('MatchScene');
        this.scene.start('MenuScene');
      },
    }).setDepth(1705);

    // 3. Bottom-Right Action Deck
    const baseRight = w - 64;
    const row1Y = h - 118;
    const row2Y = h - 44;
    const stepX = 108;

    this.btnUse = this.makeActionBtn(baseRight, row2Y, 'USA', 'E', () => this.triggerUse());
    this.btnReport = this.makeActionBtn(baseRight - stepX, row2Y, 'SEGNALA', 'R', () => this.triggerReport());
    this.btnKill = this.makeActionBtn(baseRight, row1Y, 'ASSIMILA', 'Q', () => this.triggerKill());
    this.btnVent = this.makeActionBtn(baseRight - stepX, row1Y, 'CONDOTTO', 'F', () => this.triggerVent(false));
    this.btnAbility = this.makeActionBtn(baseRight - stepX * 2, row2Y, 'ABILITÀ', 'X', () => this.triggerAbility());
    this.btnSabotage = this.makeActionBtn(baseRight - stepX * 2, row1Y, 'SABOTA', 'V', () => this.triggerSabotageMenu());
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
    kb.on('keydown-ESC', () => {
      this.taskModal.close();
      this.sabotageModal.close();
      this.surveillanceModal.close();
      if (this.fullMapOverlay) this.toggleFullMap();
    });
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
    const mw = Math.min(760, w - 48);
    const mh = Math.min(510, h - 48);
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const root = this.add.container(0, 0).setDepth(2100);
    const bg = this.add.rectangle(w / 2, h / 2, w, h, 0x03050c, 0.78).setInteractive();
    bg.on('pointerdown', () => this.toggleFullMap());

    const panel = this.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCyan, 0.97);
    const title = this.add.text(mx + 22, my + 16, `MAPPA TATTICA // ${map.name}`, {
      fontFamily: UITheme.fontDisplay,
      fontSize: '18px',
      fontStyle: '800',
      color: UITheme.cyan,
    });

    this.fullMapGfx = this.add.graphics();
    root.add([bg, panel, title, this.fullMapGfx]);

    const sx = (mw - 48) / (map.cols * TILE_SIZE);
    const sy = (mh - 84) / (map.rows * TILE_SIZE);
    const ox = mx + 24;
    const oy = my + 58;

    for (const rm of map.rooms) {
      const rx = ox + (rm.col + rm.w * 0.5) * TILE_SIZE * sx;
      const ry = oy + (rm.row + rm.h * 0.5) * TILE_SIZE * sy;
      const lbl = this.add
        .text(rx, ry, rm.name, {
          fontFamily: UITheme.fontMono,
          fontSize: '10px',
          fontStyle: '700',
          color: '#cbd5e1',
          stroke: '#05070f',
          strokeThickness: 3,
        })
        .setOrigin(0.5);
      root.add(lbl);
    }

    this.fullMapOverlay = root;
  }

  private triggerUse(): void {
    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing') return;
    if (this.taskModal.isOpen() || this.sabotageModal.isOpen() || this.surveillanceModal.isOpen()) return;

    const me = snap.actors.find((a) => a.id === snap.meId);
    if (!me) return;
    const map = MAPS[snap.mapId];

    // 1. Repair active sabotage if standing near its station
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

    // 2. Open Surveillance terminal if standing near it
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

    // 3. Open Assigned Task Minigame!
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
    if (!snap || snap.phase !== 'playing') return;
    GameSession.performAction('report');
  }

  private triggerKill(): void {
    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing' || !isEclipseTeam(snap.myRole)) return;
    GameSession.performAction('kill');
  }

  private triggerVent(cycle: boolean): void {
    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing') return;
    if (snap.myInVentId && !cycle) {
      SoundEngine.playSfx('vent');
      GameSession.performAction('vent');
    } else if (snap.myInVentId && cycle) {
      SoundEngine.playSfx('vent');
      GameSession.performAction('vent_cycle');
    } else {
      SoundEngine.playSfx('vent');
      GameSession.performAction('vent');
    }
  }

  private triggerAbility(): void {
    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing') return;
    SoundEngine.playSfx('ability');
    GameSession.performAction('ability');
  }

  private triggerSabotageMenu(): void {
    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing' || !isEclipseTeam(snap.myRole)) return;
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

    this.processEvents(snap);

    // Sync Meeting & End overlays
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

    // Gather movement input (disabled if modal open or in meeting)
    let dx = 0;
    let dy = 0;
    const modalBlocking =
      snap.phase !== 'playing' ||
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
    this.roleChipTxt.setText(roleDef.name.toUpperCase()).setColor(roleDef.color);

    const nav = buildNavGrid(map);
    const curRoom = getRoomAtWorld(nav, map, me.x, me.y);
    this.roomChipTxt.setText(curRoom ? curRoom.name.toUpperCase() : 'CORRIDOIO');

    // Task Bar & Checklist
    if (snap.taskProgress < 0) {
      this.taskBarFill.width = 0;
      this.taskListTxt.setText('⚠ COMMS JAMMING ATTIVO\nRipara le Comunicazioni per\nripristinare la telemetria!');
    } else {
      this.taskBarFill.width = Math.round(264 * snap.taskProgress);
      if (isEclipseTeam(snap.myRole)) {
        this.taskListTxt.setText(
          `OBIETTIVO ECLISSI:\n• Sabota i sistemi [V]\n• Usa i condotti [F]\n• Assimila l’equipaggio [Q]`,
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

    // Sabotage Center Banner
    if (snap.activeSabotage) {
      const sStation = map.sabotages.find((s) => s.kind === snap.activeSabotage!.kind);
      const timerPart =
        snap.activeSabotage.kind === 'meltdown' ? ` — ${Math.ceil(snap.activeSabotage.timerSec)}s!` : '';
      this.sabotageAlertTxt
        .setText(`⚠ ALLERTA: ${sStation?.label.toUpperCase() ?? snap.activeSabotage.kind.toUpperCase()} (${sStation?.roomName})${timerPart}`)
        .setVisible(true);
    } else {
      this.sabotageAlertTxt.setVisible(false);
    }

    // Action Button States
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

    // Report / Emergency availability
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

    // Eclipse-only & Role-specific buttons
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
      this.btnSabotage.setState(snap.activeSabotage === null && snap.sabotageCooldown <= 0, snap.sabotageCooldown, UITheme.borderCrimson);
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

    const hasActiveAbility = ['wraith', 'mimic', 'tracker', 'guardian'].includes(snap.myRole);
    this.btnAbility.root.setVisible(hasActiveAbility);
    if (hasActiveAbility) {
      this.btnAbility.setState(
        me.alive && snap.myAbilityCooldown <= 0,
        snap.myAbilityCooldown,
        UITheme.borderAmber,
        roleDef.abilityLabel ?? 'ABILITÀ',
      );
    }

    // Draw Minimap (and Full Map if open)
    this.drawMinimap(snap);
  }

  private drawMinimap(snap: PublicSnapshot): void {
    const { width: w, height: h } = this.scale;
    const map = MAPS[snap.mapId];
    const me = snap.actors.find((a) => a.id === snap.meId);
    if (!me) return;

    const mx = w - 178;
    const my = 56;
    const mw = 156;
    const mh = 102;
    const sx = mw / (map.cols * TILE_SIZE);
    const sy = mh / (map.rows * TILE_SIZE);

    this.minimapGfx.clear();
    for (const rm of map.rooms) {
      this.minimapGfx.fillStyle(0x1e3a5f, 0.72);
      this.minimapGfx.fillRect(mx + rm.col * TILE_SIZE * sx, my + rm.row * TILE_SIZE * sy, rm.w * TILE_SIZE * sx, rm.h * TILE_SIZE * sy);
    }
    for (const cor of map.corridors) {
      this.minimapGfx.fillStyle(0x172554, 0.65);
      this.minimapGfx.fillRect(mx + cor.col * TILE_SIZE * sx, my + cor.row * TILE_SIZE * sy, cor.w * TILE_SIZE * sx, cor.h * TILE_SIZE * sy);
    }

    // Task dots
    for (const tid of snap.myAssignedTasks) {
      if (snap.myCompletedTasks.includes(tid)) continue;
      const st = map.tasks.find((t) => t.id === tid);
      if (st) {
        this.minimapGfx.fillStyle(0xffb703, 1);
        this.minimapGfx.fillCircle(mx + st.col * TILE_SIZE * sx, my + st.row * TILE_SIZE * sy, 2.5);
      }
    }

    // Player dot
    this.minimapGfx.fillStyle(0x00f5d4, 1);
    this.minimapGfx.fillCircle(mx + me.x * sx, my + me.y * sy, 3.5);

    // Full Tactical Map Overlay refresh
    if (this.fullMapOverlay && this.fullMapGfx) {
      const fmw = Math.min(760, w - 48);
      const fmh = Math.min(510, h - 48);
      const fox = w / 2 - fmw / 2 + 24;
      const foy = h / 2 - fmh / 2 + 58;
      const fsx = (fmw - 48) / (map.cols * TILE_SIZE);
      const fsy = (fmh - 84) / (map.rows * TILE_SIZE);

      this.fullMapGfx.clear();
      for (const cor of map.corridors) {
        this.fullMapGfx.fillStyle(0x162447, 0.85);
        this.fullMapGfx.fillRect(fox + cor.col * TILE_SIZE * fsx, foy + cor.row * TILE_SIZE * fsy, cor.w * TILE_SIZE * fsx, cor.h * TILE_SIZE * fsy);
      }
      for (const rm of map.rooms) {
        this.fullMapGfx.fillStyle(0x1e3a5f, 0.9);
        this.fullMapGfx.fillRoundedRect(
          fox + rm.col * TILE_SIZE * fsx,
          foy + rm.row * TILE_SIZE * fsy,
          rm.w * TILE_SIZE * fsx,
          rm.h * TILE_SIZE * fsy,
          4,
        );
      }
      for (const tid of snap.myAssignedTasks) {
        if (snap.myCompletedTasks.includes(tid)) continue;
        const st = map.tasks.find((t) => t.id === tid);
        if (st) {
          this.fullMapGfx.fillStyle(0xffb703, 1);
          this.fullMapGfx.fillCircle(fox + st.col * TILE_SIZE * fsx, foy + st.row * TILE_SIZE * fsy, 5);
        }
      }
      if (snap.activeSabotage) {
        const sab = map.sabotages.find((s) => s.kind === snap.activeSabotage!.kind);
        if (sab) {
          this.fullMapGfx.fillStyle(0xff2a6d, 1);
          this.fullMapGfx.fillCircle(fox + sab.col * TILE_SIZE * fsx, foy + sab.row * TILE_SIZE * fsy, 7);
        }
      }
      this.fullMapGfx.fillStyle(0x00f5d4, 1);
      this.fullMapGfx.fillCircle(fox + me.x * fsx, foy + me.y * fsy, 6);
    }
  }
}
