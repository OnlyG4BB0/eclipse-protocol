import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import {
  EMERGENCY_RANGE,
  INTERACT_RANGE,
  KILL_RANGE,
  loadPrefs,
  REPORT_RANGE,
  VENT_RANGE,
} from '../../config';
import { MAPS } from '../../content/maps';
import { abilityShortLabel, isEclipseTeam, ROLES } from '../../content/roles';
import { TASK_TEMPLATES } from '../../content/tasks';
import { getRoomAtWorld, tileCenter } from '../../game/collision';
import { getMapNav } from '../../game/simulation';
import type { PublicSnapshot } from '../../game/state';
import { GameSession } from '../../net/session';
import { ProximityVoice } from '../../net/voice';
import type { EmoteId, MapId, RoleId } from '../../types';
import { CutsceneOverlay } from '../pixel/CutsceneOverlay';
import { EMPTY_STATS, EndMatchOverlay, type MatchStats } from '../ui/EndMatchOverlay';
import { addIcon, setIcon, type IconName } from '../ui/Icons';
import {
  ensureMapThumbnail,
  tileToThumb,
  worldToThumb,
  type MapThumbInfo,
} from '../ui/MapThumbnail';
import { MeetingOverlay } from '../ui/MeetingOverlay';
import { computeRadialSlots, RadialActionButton } from '../ui/RadialActions';
import { SABOTAGE_NAMES, SabotageModal } from '../ui/SabotageModal';
import { SurveillanceModal } from '../ui/SurveillanceModal';
import { TaskModal } from '../ui/TaskModal';
import {
  addScrim,
  Colors,
  createIconButton,
  createSciFiButton,
  Css,
  drawCard,
  drawSciFiPanel,
  hexToNum,
  popIn,
  Space,
  uiText,
} from '../ui/Theme';
import { TouchControls } from '../ui/TouchControls';
import { compactTouchMul, controlHint, focusedOverlayInput, isCompactScreen, isTouchUi, onInputModeChange } from '../viewport';

type TaskRow = { ic: Phaser.GameObjects.Image; txt: Phaser.GameObjects.Text; icon: IconName };
type RowSpec = { icon: IconName; tint: number; text: string; color: string };

const OBJ_X = 24;
const OBJ_Y = 24;
const OBJ_W = 440;
const OBJ_ROW_H = 32;
const OBJ_ROWS_TOP = 112;
const BAR_W = 400;
const FULLMAP_W = 1360;
/** Smallest scale applied to a tactical-map room name squeezed into a small room. */
const MIN_ROOM_LABEL_SCALE = 0.6;
const FULLMAP_H = 900;

/** Short Italian labels for the radial ABILITÀ button (<= 10 chars, legible at radial size). */
export { ABILITY_SHORT_LABELS } from '../../content/roles';

const ABILITY_ICONS: Partial<Record<RoleId, IconName>> = {
  wraith: 'eye',
  mimic: 'users',
  slaughter: 'kill',
  tracker: 'scan',
  guardian: 'shield',
};

export class MatchHUDScene extends Phaser.Scene {
  private taskModal!: TaskModal;
  private sabotageModal!: SabotageModal;
  private surveillanceModal!: SurveillanceModal;
  private meetingOverlay!: MeetingOverlay;
  private endOverlay!: EndMatchOverlay;
  private cutscenes!: CutsceneOverlay;
  private touch!: TouchControls;

  // Objectives panel
  private objPanel!: Phaser.GameObjects.Graphics;
  private objChevron!: Phaser.GameObjects.Image;
  private taskBarFill!: Phaser.GameObjects.Rectangle;
  private taskPctTxt!: Phaser.GameObjects.Text;
  private taskRows: TaskRow[] = [];
  private tasksCollapsed = false;
  private visibleRowCount = 0;

  // Status pill + sabotage banner
  private statusPill!: Phaser.GameObjects.Graphics;
  private roleDot!: Phaser.GameObjects.Arc;
  private roleChipTxt!: Phaser.GameObjects.Text;
  private roomChipTxt!: Phaser.GameObjects.Text;
  private sabotageBanner!: Phaser.GameObjects.Container;
  private sabotageBannerBg!: Phaser.GameObjects.Graphics;
  private sabotageAlertTxt!: Phaser.GameObjects.Text;
  private sabotagePulse: Phaser.Tweens.Tween | null = null;
  private fpsTxt!: Phaser.GameObjects.Text;

  // Minimap + full map
  private minimapImage: Phaser.GameObjects.Image | null = null;
  private minimapInfo: MapThumbInfo | null = null;
  private minimapOrigin = { x: 0, y: 0, w: 0, h: 0 };
  private minimapDotsGfx!: Phaser.GameObjects.Graphics;
  private bakedMinimapId: MapId | null = null;
  private lastDotsKey = '';
  private fullMapOverlay: Phaser.GameObjects.Container | null = null;
  private fullMapGfx: Phaser.GameObjects.Graphics | null = null;
  private fullMapInfo: MapThumbInfo | null = null;
  private fullMapOrigin = { x: 0, y: 0 };
  private pauseOverlay: Phaser.GameObjects.Container | null = null;
  private micBtn: Phaser.GameObjects.Container | null = null;
  private micBtnPos = { x: 0, y: 0 };
  private utilSize = 60;

  // Radial action deck
  private btnUse!: RadialActionButton;
  private btnReport!: RadialActionButton;
  private btnKill!: RadialActionButton;
  private btnVent!: RadialActionButton;
  private btnVentCycle!: RadialActionButton;
  private btnAbility!: RadialActionButton;
  private btnSabotage!: RadialActionButton;
  private radialSlots: { x: number; y: number }[] = [];
  private lastRadialSig = '';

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
  private lastSabotageText = '';
  /** Size the HUD was laid out for: Phaser emits RESIZE on every refresh, even when nothing changed. */
  private builtSize = { w: 0, h: 0 };
  private pendingRebuild = false;
  private builtTouchUi = false;
  private unsubInputMode: (() => void) | null = null;
  private worldHiddenForMeeting = false;
  private chatHidden = false;
  /** Match statistics for the end screen (kept across HUD restarts; reset on a new match). */
  private stats: MatchStats = EMPTY_STATS();
  private countedMeetingKey = '';

  constructor() {
    super('MatchHUDScene');
  }

  create(data?: { restarted?: boolean }): void {
    // A fresh launch (MatchScene.create, i.e. a new match) always reveals the role; a restart after a
    // resize / rotation never replays it. Match time is NOT used: a slow client can receive its first
    // snapshot several seconds into the match and must still see its role.
    const restarted = data?.restarted === true;
    this.revealedAtStart = restarted;
    // A restart (resize / control-scheme switch) must not replay the kill / meeting / ejection cutscenes
    // still listed in recentEvents, nor recount the match stats.
    if (!restarted) {
      this.lastSeenEventId = 0;
      this.stats = EMPTY_STATS();
      this.countedMeetingKey = '';
    }
    this.pendingRebuild = false;
    this.worldHiddenForMeeting = false;
    this.chatHidden = false;
    this.builtSize = { w: this.scale.width, h: this.scale.height };
    this.builtTouchUi = isTouchUi();
    this.bakedMinimapId = null;
    this.lastTaskSignature = '';
    this.lastRoomName = '';
    this.lastRoleId = '';
    this.lastSabotageText = '';
    this.lastDotsKey = '';
    this.lastRadialSig = '';
    this.pauseOverlay = null;
    this.fullMapOverlay = null;
    this.fullMapGfx = null;
    this.minimapImage = null;
    this.taskRows = [];
    this.visibleRowCount = 0;
    this.sabotagePulse = null;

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
    if (snap && !this.revealedAtStart && snap.phase === 'playing') {
      this.revealedAtStart = true;
      this.cutscenes.showRoleReveal(snap.myRole, snap.actors, snap.meId);
    }

    this.scale.on('resize', this.onResize, this);
    this.unsubInputMode?.();
    this.unsubInputMode = onInputModeChange(() => {
      this.pendingRebuild = true;
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', this.onResize, this);
      this.unsubInputMode?.();
      this.unsubInputMode = null;
      this.setWorldHidden(false);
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
    if (!this.scene.isActive('MatchHUDScene')) return;
    const { width, height } = this.scale;
    if (width === this.builtSize.w && height === this.builtSize.h) return;
    this.pendingRebuild = true;
  }

  /** Any panel whose state would be lost by rebuilding the HUD. */
  private hasOpenPanel(): boolean {
    return (
      this.taskModal.isOpen() ||
      this.sabotageModal.isOpen() ||
      this.surveillanceModal.isOpen() ||
      this.pauseOverlay !== null ||
      this.fullMapOverlay !== null ||
      this.endOverlay.isOpen() ||
      focusedOverlayInput() !== null
    );
  }

  /** Rebuilds the HUD for a new size / control scheme once nothing the player is using would be lost. */
  private maybeRebuild(): boolean {
    if (!this.pendingRebuild) return false;
    const sizeChanged = this.scale.width !== this.builtSize.w || this.scale.height !== this.builtSize.h;
    const modeChanged = isTouchUi() !== this.builtTouchUi;
    if (!sizeChanged && !modeChanged) {
      this.pendingRebuild = false;
      return false;
    }
    // A size change must apply even mid-modal (the layout would be off-screen); a control-scheme
    // switch waits for the player to close what they are using.
    if (!sizeChanged && (this.hasOpenPanel() || this.meetingOverlay.isOpen())) return false;
    if (sizeChanged && focusedOverlayInput()) return false;
    this.pendingRebuild = false;
    this.scene.restart({ restarted: true });
    return true;
  }

  /** The opaque meeting panel covers the world: stop rendering the world, lighting and particles. */
  private setWorldHidden(hidden: boolean): void {
    if (hidden === this.worldHiddenForMeeting) return;
    this.worldHiddenForMeeting = hidden;
    const match = this.scene.get('MatchScene');
    if (match?.cameras?.main) match.cameras.main.setVisible(!hidden);
  }

  private movementKeyDown(): boolean {
    const k = this.keys;
    return (
      k.W.isDown || k.A.isDown || k.S.isDown || k.D.isDown || k.UP.isDown || k.LEFT.isDown || k.DOWN.isDown || k.RIGHT.isDown
    );
  }

  /** Counts, once per meeting, who voted out a member of the Eclissi (MVP of the crew). */
  private trackMeetingStats(snap: PublicSnapshot): void {
    const m = snap.meeting;
    if (snap.phase !== 'meeting' || !m) {
      this.countedMeetingKey = '';
      return;
    }
    if (m.phase !== 'result' || this.countedMeetingKey === 'counted') return;
    this.countedMeetingKey = 'counted';
    if (!m.voteMap || !m.ejectedId || !m.ejectedRole || !isEclipseTeam(m.ejectedRole)) return;
    for (const [voterId, target] of Object.entries(m.voteMap)) {
      if (target === m.ejectedId) this.stats.correctVotesBy[voterId] = (this.stats.correctVotesBy[voterId] ?? 0) + 1;
    }
  }

  /** True while a full-screen cutscene (role reveal, kill, meeting banner, ejection) is on screen. */
  private cutsceneActive(): boolean {
    return this.children.list.some(
      (o) => o instanceof Phaser.GameObjects.Container && o.active && o.depth >= 3000 && o.depth < 3200,
    );
  }

  private buildHudWidgets(): void {
    const { width: w, height: h } = this.scale;
    const prefs = loadPrefs();
    const isTouch = isTouchUi();
    // Phones: bigger HUD targets (the 1080p HUD is shown at ~36% there).
    const tm = isTouch ? compactTouchMul() : 1;

    // —— Top-left: objectives ——
    this.objPanel = this.add.graphics().setDepth(1700);
    addIcon(this, OBJ_X + 34, OBJ_Y + 32, 'task', 22, Colors.primary).setDepth(1701);
    uiText(this, OBJ_X + 56, OBJ_Y + 32, 'Obiettivi', 'label', { color: Css.primary })
      .setOrigin(0, 0.5)
      .setDepth(1701);
    this.objChevron = addIcon(this, OBJ_X + OBJ_W - 30, OBJ_Y + 32, 'chevronRight', 20, Colors.textMuted)
      .setAngle(90)
      .setDepth(1701);
    const objHit = this.add
      .rectangle(OBJ_X + OBJ_W / 2, OBJ_Y + 32 + (tm > 1 ? 12 : 0), OBJ_W, Math.round(56 * tm * (tm > 1 ? 1.25 : 1)), 0xffffff, 0)
      .setInteractive({ useHandCursor: true })
      .setDepth(1703);
    objHit.on('pointerdown', () => {
      this.tasksCollapsed = !this.tasksCollapsed;
      SoundEngine.playSfx('ui_hover');
      this.objChevron.setAngle(this.tasksCollapsed ? 0 : 90);
      this.applyObjectiveLayout();
    });

    // bottom-anchored above the bar, so the (phone-enlarged) caption never runs into it
    uiText(this, OBJ_X + 20, OBJ_Y + 82, 'Integrità protocolli', 'caption', { size: 12 }).setOrigin(0, 1).setDepth(1701);
    this.taskPctTxt = uiText(this, OBJ_X + OBJ_W - 20, OBJ_Y + 82, '', 'caption', { size: 13, color: Css.success, fontStyle: '700' })
      .setOrigin(1, 1)
      .setDepth(1701);
    const barTrack = this.add.graphics().setDepth(1701);
    barTrack.fillStyle(0x050913, 1);
    barTrack.fillRoundedRect(OBJ_X + 20, OBJ_Y + 86, BAR_W, 12, 6);
    barTrack.lineStyle(1, Colors.lineStrong, 1);
    barTrack.strokeRoundedRect(OBJ_X + 20, OBJ_Y + 86, BAR_W, 12, 6);
    this.taskBarFill = this.add
      .rectangle(OBJ_X + 22, OBJ_Y + 88, 0, 8, Colors.success, 1)
      .setOrigin(0, 0)
      .setDepth(1702);
    this.applyObjectiveLayout();

    // —— Top-centre: role / room pill + sabotage banner ——
    this.statusPill = this.add.graphics().setDepth(1700);
    this.roleDot = this.add.circle(0, 50, 7, Colors.primary).setDepth(1701);
    this.roleChipTxt = uiText(this, 0, 50, '', 'h3', { size: 17 }).setOrigin(0, 0.5).setDepth(1701);
    this.roomChipTxt = uiText(this, 0, 50, '', 'label', { size: 14, color: Css.textMuted }).setOrigin(0, 0.5).setDepth(1701);

    this.sabotageBannerBg = this.add.graphics();
    const sabIc = addIcon(this, 0, 0, 'alert', 26, Colors.danger);
    this.sabotageAlertTxt = uiText(this, 0, 0, '', 'h3', { size: 20, color: Css.danger }).setOrigin(0, 0.5);
    this.sabotageBanner = this.add
      .container(w / 2, 112, [this.sabotageBannerBg, sabIc, this.sabotageAlertTxt])
      .setDepth(1750)
      .setVisible(false);
    sabIc.setName('sabIcon');

    this.fpsTxt = uiText(this, w / 2, 150, '', 'caption', { size: 14, color: Css.success, fontStyle: '700' })
      .setOrigin(0.5, 0)
      .setDepth(1705)
      .setVisible(prefs.showFps);

    // —— Top-right: minimap card + utilities ——
    const mmW = 320;
    const mmH = 232;
    const mmX = w - mmW - 24;
    const mmY = 24;
    const mapPanel = this.add.graphics().setDepth(1700);
    drawSciFiPanel(mapPanel, mmX, mmY, mmW, mmH, Colors.primary, 0.88);
    addIcon(this, mmX + 30, mmY + 26, 'map', 20, Colors.primary).setDepth(1701);
    uiText(this, mmX + 50, mmY + 26, 'Mappa', 'label', { color: Css.primary, size: 13 }).setOrigin(0, 0.5).setDepth(1701);
    if (!isTouch) {
      uiText(this, mmX + mmW - 18, mmY + 26, '[M] ESPANDI', 'caption', { size: 12 }).setOrigin(1, 0.5).setDepth(1701);
    } else {
      addIcon(this, mmX + mmW - 30, mmY + 26, 'fullscreen', 18, Colors.textMuted).setDepth(1701);
    }
    this.minimapOrigin = { x: mmX + 12, y: mmY + 48, w: mmW - 24, h: mmH - 60 };
    const mmBg = this.add.graphics().setDepth(1700);
    mmBg.fillStyle(0x03060d, 0.9);
    mmBg.fillRoundedRect(this.minimapOrigin.x, this.minimapOrigin.y, this.minimapOrigin.w, this.minimapOrigin.h, 10);
    this.minimapDotsGfx = this.add.graphics().setDepth(1702);

    const mapHit = this.add
      .rectangle(mmX + mmW / 2, mmY + mmH / 2, mmW, mmH, 0xffffff, 0)
      .setInteractive({ useHandCursor: true })
      .setDepth(1703);
    mapHit.on('pointerdown', () => this.toggleFullMap());

    const utilSize = Math.round(60 * tm);
    // keep clear of the minimap card's hit area (a near-miss used to open the full map)
    const utilX = mmX - 20 - utilSize / 2 - (tm > 1 ? 24 : 0);
    createIconButton(this, {
      x: utilX,
      y: mmY + utilSize / 2,
      size: utilSize,
      icon: 'pause',
      accent: Colors.primary,
      onClick: () => this.togglePause(),
    }).setDepth(1705);

    this.micBtnPos = { x: utilX, y: mmY + utilSize * 1.5 + 18 };
    this.utilSize = utilSize;
    this.buildMicButton();

    // —— Bottom-centre: emote dock ——
    const emotes: { id: EmoteId; icon: IconName; key: string; accent: number }[] = [
      { id: 'wave', icon: 'wave', key: '1', accent: Colors.primary },
      { id: 'alert', icon: 'alert', key: '2', accent: Colors.warning },
      { id: 'dance', icon: 'dance', key: '3', accent: Colors.special },
      { id: 'scan', icon: 'scan', key: '4', accent: Colors.success },
    ];
    if (isTouch) {
      // Touch: emote dock (keyboard players use keys 1–4, so the dock stays out of the way there).
      const emSize = Math.round(58 * tm);
      const emGap = Math.round(16 * tm);
      const dockW = emotes.length * emSize + (emotes.length - 1) * emGap + 36;
      const dockH = emSize + 26;
      const dockY = h - dockH / 2 - 16;
      const dock = this.add.graphics().setDepth(1795);
      drawCard(dock, w / 2 - dockW / 2, dockY - dockH / 2, dockW, dockH, {
        fill: Colors.surface0,
        fillAlpha: 0.72,
        stroke: Colors.line,
        radius: dockH / 2,
      });
      emotes.forEach((em, idx) => {
        createIconButton(this, {
          x: w / 2 - dockW / 2 + 18 + emSize / 2 + idx * (emSize + emGap),
          y: dockY,
          size: emSize,
          icon: em.icon,
          accent: em.accent,
          onClick: () => this.triggerEmote(em.id),
        }).setDepth(1800);
      });
    } else {
      uiText(
        this,
        24,
        h - 22,
        'WASD muovi · E usa · R segnala · M mappa · 1–4 emote · ESC pausa',
        'caption',
        { size: 15, color: Css.textMuted },
      )
        .setOrigin(0, 1)
        .setDepth(1700);
    }

    // —— Bottom-right: radial action deck (touch: Touch Scale preference; keyboard: compact, with key caps) ——
    const sc = isTouch ? prefs.touchScale * tm : 0.9;
    const pR = Math.round(84 * sc);
    const sR = Math.round(50 * sc);
    const cx = w - Math.round(40 * sc) - pR;
    const cy = h - Math.round(36 * sc) - pR;
    this.radialSlots = computeRadialSlots(cx, cy, pR, sR, Math.round(16 * sc));
    const showKeys = !isTouch;

    this.btnUse = new RadialActionButton(this, cx, cy, {
      radius: pR,
      icon: 'use',
      label: 'USA',
      hotkey: 'E',
      showHotkey: showKeys,
      accent: Colors.primary,
      primary: true,
      onPress: () => this.triggerUse(),
    });
    const mk = (icon: IconName, label: string, hotkey: string, accent: number, onPress: () => void): RadialActionButton =>
      new RadialActionButton(this, cx, cy, { radius: sR, icon, label, hotkey, showHotkey: showKeys, accent, onPress });
    this.btnKill = mk('kill', 'ASSIMILA', 'Q', Colors.danger, () => this.triggerKill());
    this.btnReport = mk('report', 'SEGNALA', 'R', Colors.warning, () => this.triggerReport());
    this.btnVent = mk('vent', 'CONDOTTO', 'F', Colors.special, () => this.triggerVent(false));
    this.btnVentCycle = mk('chevronRight', 'CAMBIA', 'C', Colors.special, () => this.triggerVent(true));
    this.btnAbility = mk('ability', 'ABILITÀ', 'X', Colors.warning, () => this.triggerAbility());
    this.btnSabotage = mk('sabotage', 'SABOTA', 'V', Colors.danger, () => this.triggerSabotageMenu());

    for (const b of [this.btnUse, this.btnKill, this.btnReport, this.btnVent, this.btnVentCycle, this.btnAbility, this.btnSabotage]) {
      b.setState(false, 0, Colors.primary);
    }
    this.layoutRadial([]);
  }

  /** Mic toggle is rebuilt in place (no scene restart, so the role reveal never replays). */
  private buildMicButton(): void {
    this.micBtn?.destroy(true);
    this.micBtn = null;
    if (!ProximityVoice.isEnabled()) return;
    const muted = ProximityVoice.isMicMuted();
    this.micBtn = createIconButton(this, {
      x: this.micBtnPos.x,
      y: this.micBtnPos.y,
      size: this.utilSize,
      icon: muted ? 'micOff' : 'mic',
      accent: muted ? Colors.danger : Colors.success,
      active: true,
      onClick: () => {
        ProximityVoice.toggleMicMute();
        SoundEngine.playSfx('ui_click');
        this.buildMicButton();
      },
    }).setDepth(1705);
  }

  private applyObjectiveLayout(): void {
    const rows = this.tasksCollapsed ? 0 : this.visibleRowCount;
    const panelH = this.tasksCollapsed ? 112 : OBJ_ROWS_TOP + rows * OBJ_ROW_H + 14;
    drawSciFiPanel(this.objPanel, OBJ_X, OBJ_Y, OBJ_W, panelH, Colors.primary, 0.86);
    this.taskRows.forEach((r, i) => {
      const vis = !this.tasksCollapsed && i < this.visibleRowCount;
      r.ic.setVisible(vis);
      r.txt.setVisible(vis);
    });
  }

  private setObjectiveRows(specs: RowSpec[]): void {
    while (this.taskRows.length < specs.length) {
      const i = this.taskRows.length;
      const y = OBJ_Y + OBJ_ROWS_TOP + i * OBJ_ROW_H + OBJ_ROW_H / 2;
      const ic = addIcon(this, OBJ_X + 32, y, 'ring', 18, Colors.textMuted).setDepth(1701);
      const txt = uiText(this, OBJ_X + 52, y, '', 'bodySm', { size: 20 }).setOrigin(0, 0.5).setDepth(1701);
      this.taskRows.push({ ic, txt, icon: 'ring' });
    }
    specs.forEach((sp, i) => {
      const row = this.taskRows[i]!;
      if (row.icon !== sp.icon) {
        row.icon = sp.icon;
        setIcon(row.ic, sp.icon, 18);
      }
      row.ic.setTint(sp.tint);
      row.txt.setText(sp.text).setColor(sp.color);
      const maxW = OBJ_W - 72;
      row.txt.setScale(row.txt.width > maxW ? maxW / row.txt.width : 1);
    });
    this.visibleRowCount = specs.length;
    this.applyObjectiveLayout();
  }

  /** Places the visible secondary buttons on the arc slots in priority order. */
  private layoutRadial(visible: RadialActionButton[]): void {
    const all = [this.btnKill, this.btnReport, this.btnVent, this.btnVentCycle, this.btnAbility, this.btnSabotage];
    for (const b of all) b.setVisible(false);
    visible.slice(0, this.radialSlots.length).forEach((b, i) => {
      const slot = this.radialSlots[i]!;
      b.setPosition(slot.x, slot.y);
      b.setVisible(true);
    });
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

    const bg = addScrim(this, 0.82);
    const mw = 660;
    const mh = 600;
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;
    const panel = this.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, Colors.primary, 0.98);
    const block = this.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const ic = addIcon(this, mx + 64, my + 64, 'pause', 34, Colors.primary);
    const title = uiText(this, mx + 98, my + 64, 'PROTOCOLLO IN PAUSA', 'h1', { size: 28 }).setOrigin(0, 0.5);

    const kids: Phaser.GameObjects.GameObject[] = [bg, block, panel, ic, title];
    const snap = GameSession.latestSnapshot;
    if (snap) {
      const rd = ROLES[snap.myRole];
      const rc = hexToNum(rd.color);
      const rg = this.add.graphics();
      drawCard(rg, mx + 40, my + 112, mw - 80, 132, { fill: Colors.surface1, stroke: Colors.line, radius: 12, accentBar: rc });
      kids.push(rg);
      kids.push(uiText(this, mx + 64, my + 128, 'Il tuo ruolo', 'caption', { size: 12 }));
      kids.push(uiText(this, mx + 64, my + 148, rd.name.toUpperCase(), 'h2', { size: 20, color: rd.color }));
      kids.push(
        uiText(this, mx + 64, my + 180, controlHint(rd.description), 'bodySm', {
          size: 17,
          color: Css.textMuted,
          wordWrap: { width: mw - 130 },
          maxLines: 3,
        }),
      );
    }

    const resumeBtn = createSciFiButton(this, {
      x: w / 2,
      y: my + 310,
      w: mw - 80,
      h: 72,
      label: 'RIPRENDI MISSIONE',
      icon: 'play',
      variant: 'primary',
      accent: Colors.success,
      fontSize: 21,
      onClick: () => this.togglePause(),
    });

    const audioBtn = createSciFiButton(this, {
      x: w / 2,
      y: my + 400,
      w: mw - 80,
      h: 68,
      label: SoundEngine.isMuted() ? 'AUDIO: DISATTIVO' : 'AUDIO: ATTIVO',
      icon: SoundEngine.isMuted() ? 'soundOff' : 'sound',
      accent: Colors.warning,
      fontSize: 19,
      onClick: () => {
        SoundEngine.toggleMute();
        this.togglePause();
        this.togglePause();
      },
    });

    const exitBtn = createSciFiButton(this, {
      x: w / 2,
      y: my + 500,
      w: mw - 80,
      h: 68,
      label: 'ABBANDONA PARTITA',
      icon: 'exit',
      variant: 'ghost',
      accent: Colors.danger,
      fontSize: 19,
      onClick: () => {
        SoundEngine.playSfx('ui_back');
        GameSession.disconnect();
        this.scene.stop('MatchScene');
        this.scene.start('MenuScene');
      },
    });

    bg.on('pointerdown', () => this.togglePause());
    kids.push(resumeBtn, audioBtn, exitBtn);
    root.add(kids);
    popIn(this, root, 150);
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
      this.fullMapInfo = null;
      SoundEngine.playSfx('ui_back');
      return;
    }

    const snap = GameSession.latestSnapshot;
    if (!snap || snap.phase !== 'playing') return;
    SoundEngine.playSfx('ui_click');

    const { width: w, height: h } = this.scale;
    const map = MAPS[snap.mapId];
    const mw = Math.min(FULLMAP_W, w - 80);
    const mh = Math.min(FULLMAP_H, h - 80);
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const root = this.add.container(0, 0).setDepth(2100);
    const bg = addScrim(this, 0.8, () => this.toggleFullMap());

    const panel = this.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, Colors.primary, 0.98);
    const block = this.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();
    const ic = addIcon(this, mx + 56, my + 52, 'map', 30, Colors.primary);
    const title = uiText(this, mx + 86, my + 52, `MAPPA TATTICA // ${map.name}`, 'h1', { size: 26 }).setOrigin(0, 0.5);
    const closeBtn = createIconButton(this, {
      x: mx + mw - 52,
      y: my + 52,
      size: 54,
      icon: 'close',
      accent: Colors.danger,
      onClick: () => this.toggleFullMap(),
    });

    const areaX = mx + 40;
    const areaY = my + 96;
    const areaW = mw - 80;
    const areaH = mh - 96 - 74;
    const frame = this.add.graphics();
    frame.fillStyle(map.wallPalette.voidBg, 1);
    frame.fillRoundedRect(areaX, areaY, areaW, areaH, 12);
    frame.lineStyle(1.5, Colors.line, 1);
    frame.strokeRoundedRect(areaX, areaY, areaW, areaH, 12);
    const info = ensureMapThumbnail(this, map, areaW, areaH, 'full');
    const img = this.add.image(areaX, areaY, info.key).setOrigin(0, 0).setDisplaySize(areaW, areaH);
    this.fullMapInfo = info;
    this.fullMapOrigin = { x: areaX, y: areaY };

    this.fullMapGfx = this.add.graphics();
    const kids: Phaser.GameObjects.GameObject[] = [bg, block, panel, ic, title, closeBtn, frame, img, this.fullMapGfx];

    // Room names fit inside their room: wrapped to its width (max 2 lines), then scaled down if
    // still too big, in the upper part of the room so task / emergency dots below stay visible.
    // Not boosted by uiFontSize (rooms do not grow on phones, so bigger text only collides).
    const labelFont = isCompactScreen() ? 21 : 16;
    const s = info.tileScale;
    for (const rm of map.rooms) {
      const roomW = rm.w * s;
      const roomH = rm.h * s;
      const maxW = Math.max(28, roomW - 10);
      const cx = areaX + info.offX + (rm.col + rm.w * 0.5) * s;
      const top = areaY + info.offY + rm.row * s + Math.max(4, Math.min(12, roomH * 0.08));
      const lbl = uiText(this, cx, top, rm.name, 'caption', {
        fontStyle: '700',
        color: '#e2e8f0',
        stroke: '#05070f',
        strokeThickness: 4,
        align: 'center',
      }).setOrigin(0.5, 0);
      lbl.setFontSize(labelFont);
      for (const wrapW of [maxW, maxW / 0.8, maxW / MIN_ROOM_LABEL_SCALE]) {
        lbl.setWordWrapWidth(wrapW, true);
        if (lbl.getWrappedText(rm.name).length <= 2) break;
      }
      const fit = Math.min(1, maxW / Math.max(1, lbl.width), (roomH * 0.55) / Math.max(1, lbl.height));
      lbl.setScale(Math.max(MIN_ROOM_LABEL_SCALE, fit));
      kids.push(lbl);
    }

    // Legend
    const legend: { label: string; color: number; icon?: IconName }[] = [
      { label: 'Tu', color: Colors.primary },
      { label: 'Task da completare', color: Colors.warning },
      { label: 'Sabotaggio attivo', color: Colors.danger, icon: 'alert' },
      { label: 'Pulsante emergenza', color: 0xff2a6d },
      { label: 'Condotti', color: Colors.special },
    ];
    let lx = areaX + 6;
    const ly = my + mh - 40;
    for (const it of legend) {
      if (it.icon) {
        kids.push(addIcon(this, lx + 9, ly, it.icon, 18, it.color));
      } else {
        kids.push(this.add.circle(lx + 9, ly, 7, it.color));
      }
      const t = uiText(this, lx + 26, ly, it.label, 'caption', { size: 14, color: Css.textMuted }).setOrigin(0, 0.5);
      kids.push(t);
      lx += 26 + t.width + Space.xl;
    }

    root.add(kids);
    popIn(this, root, 150);
    this.fullMapOverlay = root;
    this.lastDotsKey = '';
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
      snap,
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
          this.stats.killsBy[ev.killerId] = (this.stats.killsBy[ev.killerId] ?? 0) + 1;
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
          if (ev.ejectedName && !ev.tie) this.stats.ejections++;
          this.cutscenes.showEjection(ev.ejectedName, ev.ejectedLook, ev.ejectedRole, ev.tie, ev.confirmEjects);
          break;
      }
    }
  }

  override update(): void {
    if (this.maybeRebuild()) return;
    const snap = GameSession.latestSnapshot;
    if (!snap) return;

    if (this.fpsTxt.visible) {
      this.fpsTxt.setText(`FPS ${Math.round(this.game.loop.actualFps)}`);
    }

    GameSession.updateVoiceSpatial();
    this.processEvents(snap);

    this.meetingOverlay.sync(
      snap,
      (target) => GameSession.submitVote(target),
      (text) => GameSession.sendChat(text),
    );
    this.trackMeetingStats(snap);
    this.setWorldHidden(this.meetingOverlay.isOpen());
    // The DOM chat field would draw over the ejection / result cutscene and every overlay.
    const hideChat = snap.meeting?.phase === 'result' || this.cutsceneActive();
    if (hideChat !== this.chatHidden) {
      this.chatHidden = hideChat;
      this.meetingOverlay.setChatInputHidden(hideChat);
    }

    if (snap.phase === 'ended' && snap.win) {
      this.setWorldHidden(false);
      this.endOverlay.show(
        snap,
        this.stats,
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
    if (this.sabotageModal.isTriggerMenuOpen()) {
      this.sabotageModal.refresh(snap);
    }

    let dx = 0;
    let dy = 0;
    // The sabotage picker no longer freezes the Eclissi: moving closes it.
    if (this.sabotageModal.isTriggerMenuOpen() && this.keys && this.movementKeyDown()) {
      this.sabotageModal.close();
    }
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

  private updateStatusPill(roleName: string, roleColor: string, room: string): void {
    const w = this.scale.width;
    this.roleChipTxt.setText(roleName).setColor(roleColor);
    this.roomChipTxt.setText(room);
    const sepW = 28;
    const innerW = 18 + this.roleChipTxt.width + sepW + this.roomChipTxt.width;
    const pillW = innerW + 56;
    const x0 = w / 2 - pillW / 2;
    this.statusPill.clear();
    drawCard(this.statusPill, x0, 26, pillW, 48, { fill: Colors.surface0, fillAlpha: 0.88, stroke: Colors.lineStrong, radius: 24 });
    this.statusPill.fillStyle(Colors.lineStrong, 1);
    const sepX = x0 + 28 + 18 + this.roleChipTxt.width + sepW / 2;
    this.statusPill.fillCircle(sepX, 50, 2.5);
    this.roleDot.setPosition(x0 + 34, 50).setFillStyle(hexToNum(roleColor));
    this.roleChipTxt.setX(x0 + 28 + 18);
    this.roomChipTxt.setX(sepX + sepW / 2);
  }

  private updateSabotageBanner(text: string): void {
    if (text === this.lastSabotageText) return;
    this.lastSabotageText = text;
    if (!text) {
      this.sabotageBanner.setVisible(false);
      this.sabotagePulse?.pause();
      return;
    }
    this.sabotageAlertTxt.setText(text);
    const bw = this.sabotageAlertTxt.width + 96;
    const bh = 54;
    this.sabotageBannerBg.clear();
    this.sabotageBannerBg.fillStyle(0x16040c, 0.95);
    this.sabotageBannerBg.fillRoundedRect(-bw / 2, -bh / 2, bw, bh, bh / 2);
    this.sabotageBannerBg.lineStyle(2, Colors.danger, 1);
    this.sabotageBannerBg.strokeRoundedRect(-bw / 2, -bh / 2, bw, bh, bh / 2);
    const ic = this.sabotageBanner.getByName('sabIcon') as Phaser.GameObjects.Image | null;
    ic?.setPosition(-bw / 2 + 36, 0);
    this.sabotageAlertTxt.setPosition(-bw / 2 + 62, 0);
    if (!this.sabotageBanner.visible) {
      this.sabotageBanner.setVisible(true);
      if (!this.sabotagePulse) {
        this.sabotagePulse = this.tweens.add({
          targets: this.sabotageBanner,
          alpha: { from: 1, to: 0.62 },
          duration: 620,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
      } else {
        this.sabotagePulse.resume();
      }
    }
  }

  private refreshHudStatus(snap: PublicSnapshot): void {
    const map = MAPS[snap.mapId];
    const me = snap.actors.find((a) => a.id === snap.meId);
    if (!me) return;

    const roleDef = ROLES[snap.myRole];

    // Optimization: uses cached getMapNav instead of rebuilding grid 60x/sec!
    const nav = getMapNav(snap.mapId);
    const curRoom = getRoomAtWorld(nav, map, me.x, me.y);
    const roomStr = curRoom ? curRoom.name.toUpperCase() : 'CORRIDOIO';
    if (roomStr !== this.lastRoomName || this.lastRoleId !== snap.myRole) {
      this.lastRoomName = roomStr;
      this.lastRoleId = snap.myRole;
      this.updateStatusPill(roleDef.name.toUpperCase(), roleDef.color, roomStr);
    }

    // Dirty-check task checklist so text never re-rasterizes every frame
    const taskSig = `${snap.taskProgress.toFixed(2)}|${snap.myRole}|${snap.myCompletedTasks.join(',')}|${snap.myAssignedTasks.length}`;
    if (taskSig !== this.lastTaskSignature) {
      this.lastTaskSignature = taskSig;
      if (snap.taskProgress < 0) {
        this.taskBarFill.width = 0;
        this.taskPctTxt.setText('OFFLINE').setColor(Css.danger);
        // Two complete instructions (one per row): where to go, then what it restores.
        const commsRoom = map.sabotages.find((s) => s.kind === 'comms')?.roomName ?? 'Comunicazioni';
        this.setObjectiveRows([
          { icon: 'alert', tint: Colors.danger, text: 'COMMS JAMMING ATTIVO', color: Css.danger },
          { icon: 'sabotage', tint: Colors.warning, text: `Ripara le comunicazioni: ${commsRoom}`, color: Css.textPrimary },
          { icon: 'scan', tint: Colors.warning, text: 'Ripristina la telemetria dei task', color: Css.textMuted },
        ]);
      } else {
        const pct = Phaser.Math.Clamp(snap.taskProgress, 0, 1);
        this.taskBarFill.width = Math.round((BAR_W - 4) * pct);
        this.taskPctTxt.setText(`${Math.round(pct * 100)}%`).setColor(Css.success);
        if (isEclipseTeam(snap.myRole)) {
          const touch = this.builtTouchUi;
          this.setObjectiveRows([
            { icon: 'kill', tint: Colors.danger, text: 'OBIETTIVO ECLISSI', color: Css.danger },
            { icon: 'sabotage', tint: Colors.danger, text: `Sabota i sistemi ${touch ? '· SABOTA' : '[V]'}`, color: Css.textPrimary },
            { icon: 'vent', tint: Colors.special, text: `Usa i condotti ${touch ? '· CONDOTTO' : '[F/C]'}`, color: Css.textPrimary },
            { icon: 'kill', tint: Colors.danger, text: `Assimila l’equipaggio ${touch ? '· ASSIMILA' : '[Q]'}`, color: Css.textPrimary },
          ]);
        } else if (snap.myRole === 'anomaly') {
          this.setObjectiveRows([
            { icon: 'alert', tint: Colors.warning, text: 'OBIETTIVO PARADOSSO', color: Css.warning },
            { icon: 'eye', tint: Colors.warning, text: 'Comportati in modo sospetto', color: Css.textPrimary },
            { icon: 'vote', tint: Colors.warning, text: 'Fatti espellere ai voti!', color: Css.textPrimary },
          ]);
        } else {
          this.setObjectiveRows(
            snap.myAssignedTasks.slice(0, 8).map((tid) => {
              const st = map.tasks.find((t) => t.id === tid);
              const done = snap.myCompletedTasks.includes(tid);
              const title = st ? `${st.roomName}: ${TASK_TEMPLATES[st.kind].title.split(' ')[0]}` : tid;
              return {
                icon: done ? 'check' : 'ring',
                tint: done ? Colors.success : Colors.warning,
                text: title,
                color: done ? Css.textDim : Css.textPrimary,
              } satisfies RowSpec;
            }),
          );
        }
      }
    }

    if (snap.activeSabotage) {
      const sStation = map.sabotages.find((s) => s.kind === snap.activeSabotage!.kind);
      const timerPart =
        snap.activeSabotage.kind === 'meltdown' ? ` — ${Math.ceil(snap.activeSabotage.timerSec)}s!` : '';
      this.updateSabotageBanner(
        sStation
          ? `ALLERTA: ${sStation.label.toUpperCase()} (${sStation.roomName})${timerPart}`
          : `ALLERTA: ${SABOTAGE_NAMES[snap.activeSabotage.kind]}${timerPart}`,
      );
    } else {
      this.updateSabotageBanner('');
    }

    // —— USE (contextual label + icon) ——
    let useCtx: { label: string; icon: IconName } | null = null;
    if (snap.activeSabotage && me.alive) {
      const sabSt = map.sabotages.find((s) => s.kind === snap.activeSabotage!.kind);
      if (sabSt) {
        const pos = tileCenter(sabSt.col, sabSt.row);
        if (Math.hypot(pos.x - me.x, pos.y - me.y) <= INTERACT_RANGE + 18) useCtx = { label: 'RIPARA', icon: 'sabotage' };
      }
    }
    if (!useCtx && me.alive) {
      const sPos = tileCenter(map.surveillance.col, map.surveillance.row);
      if (Math.hypot(sPos.x - me.x, sPos.y - me.y) <= INTERACT_RANGE + 14) useCtx = { label: 'MONITOR', icon: 'camera' };
    }
    if (!useCtx) {
      for (const tid of snap.myAssignedTasks) {
        if (snap.myCompletedTasks.includes(tid)) continue;
        const st = map.tasks.find((t) => t.id === tid);
        if (st) {
          const pos = tileCenter(st.col, st.row);
          if (Math.hypot(pos.x - me.x, pos.y - me.y) <= INTERACT_RANGE + 16) {
            useCtx = { label: 'TASK', icon: 'task' };
            break;
          }
        }
      }
    }
    this.btnUse.setState(useCtx !== null, 0, Colors.primary, useCtx?.label ?? 'USA', useCtx?.icon ?? 'use');

    // —— REPORT / EMERGENCY ——
    let reportCtx: 'body' | 'emergency' | null = null;
    if (me.alive && !snap.myInVentId) {
      for (const b of snap.bodies) {
        if (Math.hypot(b.x - me.x, b.y - me.y) <= REPORT_RANGE) {
          reportCtx = 'body';
          break;
        }
      }
      if (!reportCtx && snap.myEmergenciesLeft > 0 && !snap.activeSabotage) {
        const emPos = tileCenter(map.emergencyPos[0], map.emergencyPos[1]);
        if (Math.hypot(emPos.x - me.x, emPos.y - me.y) <= EMERGENCY_RANGE) reportCtx = 'emergency';
      }
    }
    this.btnReport.setState(
      reportCtx !== null,
      0,
      Colors.warning,
      reportCtx === 'emergency' ? 'EMERGENZA' : 'SEGNALA',
      reportCtx === 'emergency' ? 'emergency' : 'report',
    );

    const eclipse = isEclipseTeam(snap.myRole);
    const inVent = snap.myInVentId !== null;
    if (eclipse) {
      const hasPrey =
        me.alive &&
        !snap.myInVentId &&
        snap.actors.some(
          (a) => a.alive && a.id !== me.id && !a.knownEclipseAlly && Math.hypot(a.x - me.x, a.y - me.y) <= KILL_RANGE,
        );
      this.btnKill.setState(hasPrey && snap.myKillCooldown <= 0, snap.myKillCooldown, Colors.danger);
      this.btnSabotage.setState(
        snap.activeSabotage === null && snap.sabotageCooldown <= 0,
        snap.sabotageCooldown,
        Colors.danger,
      );
    }

    const canVentRole = eclipse || snap.myRole === 'engineer';
    if (canVentRole) {
      const nearVent =
        inVent ||
        map.vents.some((v) => {
          const p = tileCenter(v.col, v.row);
          return Math.hypot(p.x - me.x, p.y - me.y) <= VENT_RANGE;
        });
      this.btnVent.setState(
        me.alive && nearVent,
        snap.myRole === 'engineer' && !snap.myInVentId ? snap.myAbilityCooldown : 0,
        Colors.special,
        inVent ? 'ESCI' : 'CONDOTTO',
        inVent ? 'exit' : 'vent',
      );
      if (inVent) this.btnVentCycle.setState(me.alive, 0, Colors.special);
    }

    const hasActiveAbility = ['wraith', 'mimic', 'slaughter', 'tracker', 'guardian'].includes(snap.myRole);
    if (hasActiveAbility) {
      this.btnAbility.setState(
        me.alive && snap.myAbilityCooldown <= 0,
        snap.myAbilityCooldown,
        snap.myRole === 'slaughter' ? Colors.special : Colors.warning,
        // Mutaforma: first [X] copies a genome (silently), the next one transforms.
        snap.myRole === 'mimic' && !snap.myMimicReadyName
          ? 'COPIA'
          : abilityShortLabel(snap.myRole),
        ABILITY_ICONS[snap.myRole] ?? 'ability',
      );
    }

    // Radial layout: priority order, re-laid out only when the visible set changes.
    // Ghosts keep only USA (tasks) and, for the Eclipse team, SABOTA: kill / report / vent / ability
    // can never fire for them, so they are hidden instead of sitting there greyed out.
    const living = me.alive;
    const visible: RadialActionButton[] = [];
    if (living && eclipse && !inVent) visible.push(this.btnKill);
    if (living && !inVent) visible.push(this.btnReport);
    if (living && canVentRole) visible.push(this.btnVent);
    if (living && canVentRole && inVent) visible.push(this.btnVentCycle);
    if (living && hasActiveAbility) visible.push(this.btnAbility);
    if (eclipse) visible.push(this.btnSabotage);
    const radialSig = `${living ? 1 : 0}${eclipse ? 1 : 0}${inVent ? 1 : 0}${canVentRole ? 1 : 0}${hasActiveAbility ? 1 : 0}`;
    if (radialSig !== this.lastRadialSig) {
      this.lastRadialSig = radialSig;
      this.layoutRadial(visible);
    }

    this.drawMinimap(snap);
  }

  private drawMinimap(snap: PublicSnapshot): void {
    const map = MAPS[snap.mapId];
    const me = snap.actors.find((a) => a.id === snap.meId);
    if (!me) return;

    // Static layout baked ONCE per map into a cached thumbnail texture
    if (this.bakedMinimapId !== snap.mapId || !this.minimapImage) {
      this.bakedMinimapId = snap.mapId;
      const o = this.minimapOrigin;
      this.minimapInfo = ensureMapThumbnail(this, map, o.w, o.h, 'minimap');
      this.minimapImage?.destroy();
      this.minimapImage = this.add
        .image(o.x, o.y, this.minimapInfo.key)
        .setOrigin(0, 0)
        .setDisplaySize(o.w, o.h)
        .setDepth(1701);
      this.lastDotsKey = '';
    }
    const info = this.minimapInfo;
    if (!info) return;

    // Only redraw the tiny dynamic markers when something visible moved
    const pending = snap.myAssignedTasks.filter((tid) => !snap.myCompletedTasks.includes(tid));
    const dotsKey = `${Math.round(me.x / 6)}:${Math.round(me.y / 6)}|${pending.join(',')}|${snap.activeSabotage?.kind ?? ''}|${this.fullMapOverlay ? 1 : 0}`;
    if (dotsKey === this.lastDotsKey) return;
    this.lastDotsKey = dotsKey;

    const o = this.minimapOrigin;
    const g = this.minimapDotsGfx;
    g.clear();
    for (const tid of pending) {
      const st = map.tasks.find((t) => t.id === tid);
      if (st) {
        const p = tileToThumb(info, st.col, st.row);
        g.fillStyle(Colors.warning, 1);
        g.fillCircle(o.x + p.x, o.y + p.y, 3.5);
      }
    }
    if (snap.activeSabotage) {
      const sab = map.sabotages.find((s) => s.kind === snap.activeSabotage!.kind);
      if (sab) {
        const p = tileToThumb(info, sab.col, sab.row);
        g.lineStyle(2, Colors.danger, 1);
        g.strokeCircle(o.x + p.x, o.y + p.y, 6);
        g.fillStyle(Colors.danger, 1);
        g.fillCircle(o.x + p.x, o.y + p.y, 3);
      }
    }
    const mp = worldToThumb(info, me.x, me.y);
    g.fillStyle(Colors.primary, 0.25);
    g.fillCircle(o.x + mp.x, o.y + mp.y, 9);
    g.fillStyle(Colors.primary, 1);
    g.fillCircle(o.x + mp.x, o.y + mp.y, 4.5);
    g.lineStyle(1.5, 0xffffff, 0.9);
    g.strokeCircle(o.x + mp.x, o.y + mp.y, 4.5);

    if (this.fullMapOverlay && this.fullMapGfx && this.fullMapInfo) {
      const fi = this.fullMapInfo;
      const fo = this.fullMapOrigin;
      const fg = this.fullMapGfx;
      fg.clear();
      for (const tid of pending) {
        const st = map.tasks.find((t) => t.id === tid);
        if (st) {
          const p = tileToThumb(fi, st.col, st.row);
          fg.fillStyle(Colors.warning, 0.25);
          fg.fillCircle(fo.x + p.x, fo.y + p.y, 14);
          fg.fillStyle(Colors.warning, 1);
          fg.fillCircle(fo.x + p.x, fo.y + p.y, 7);
        }
      }
      if (snap.activeSabotage) {
        const sab = map.sabotages.find((s) => s.kind === snap.activeSabotage!.kind);
        if (sab) {
          const p = tileToThumb(fi, sab.col, sab.row);
          fg.lineStyle(3, Colors.danger, 1);
          fg.strokeCircle(fo.x + p.x, fo.y + p.y, 18);
          fg.fillStyle(Colors.danger, 1);
          fg.fillCircle(fo.x + p.x, fo.y + p.y, 10);
        }
      }
      const fp = worldToThumb(fi, me.x, me.y);
      fg.fillStyle(Colors.primary, 0.25);
      fg.fillCircle(fo.x + fp.x, fo.y + fp.y, 20);
      fg.fillStyle(Colors.primary, 1);
      fg.fillCircle(fo.x + fp.x, fo.y + fp.y, 10);
      fg.lineStyle(2.5, 0xffffff, 0.95);
      fg.strokeCircle(fo.x + fp.x, fo.y + fp.y, 10);
    }
  }
}
