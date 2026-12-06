import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { MAP_LIST, MAPS } from '../../content/maps';
import type { MapDef } from '../../content/maps/types';
import { ROLES, TOGGLEABLE_ROLES } from '../../content/roles';
import { tasksPerPlayerFor } from '../../game/setup';
import { GameSession } from '../../net/session';
import type { MapId, MatchSettings } from '../../types';
import { addIcon, type IconName } from '../ui/Icons';
import { addMapThumbnail } from '../ui/MapThumbnail';
import { addOperativeSprite } from '../ui/OperativePreview';
import {
  Colors,
  createChip,
  createIconButton,
  createSciFiButton,
  Css,
  drawCard,
  drawSciFiPanel,
  fadeInScene,
  goToScene,
  hexToNum,
  mixColor,
  Space,
  uiText,
  UITheme,
} from '../ui/Theme';
import { bindSceneRelayout, isCompactScreen } from '../viewport';

type RightTab = 'map' | 'rules' | 'roles';

type RuleRow = {
  label: string;
  hint: string;
  value: string;
  icon: IconName;
  onNext: () => void;
  onPrev: () => void;
};

function cycle<T>(seq: readonly T[], cur: T, dir: 1 | -1, fallback: T): T {
  const idx = seq.indexOf(cur);
  if (idx < 0) return fallback;
  return seq[(idx + dir + seq.length) % seq.length] ?? fallback;
}

/**
 * Tasks each operative really gets: the lobby value scaled by map size (tasksPerPlayerFor), shown as
 * a range for the random map when the maps disagree.
 */
function effectiveTaskLabel(s: MatchSettings): string {
  const maps = s.mapId === 'random' ? MAP_LIST : [MAPS[s.mapId]];
  const counts = maps.map((m) => tasksPerPlayerFor(s, m));
  const lo = Math.min(...counts);
  const hi = Math.max(...counts);
  return lo === hi ? `${lo}` : `${lo}-${hi}`;
}

/**
 * Phaser's maxLines silently drops the extra lines: when the wrapped text was cut, trim the last
 * visible line word by word until it fits with a trailing '…'.
 */
function ellipsizeWrapped(txt: Phaser.GameObjects.Text, full: string): void {
  const maxLines = txt.style.maxLines;
  if (!maxLines || maxLines <= 0) return;
  const lines = txt.getWrappedText(full);
  if (lines.length <= maxLines) return;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1]!.trimEnd();
  for (;;) {
    const candidate = [...kept.slice(0, -1), `${last.replace(/[\s,.;:(—-]+$/u, '')}…`].join(' ');
    if (txt.getWrappedText(candidate).length <= maxLines || !last.includes(' ')) {
      txt.setText(candidate);
      return;
    }
    last = last.slice(0, last.lastIndexOf(' '));
  }
}

export class LobbyScene extends Phaser.Scene {
  private unsubSession: (() => void) | null = null;
  private unsubStart: (() => void) | null = null;
  private dynamicContainer: Phaser.GameObjects.Container | null = null;
  private toastText: Phaser.GameObjects.Text | null = null;
  private toastBg: Phaser.GameObjects.Graphics | null = null;
  private rightTab: RightTab = 'map';
  private panel = { x: 0, y: 0, w: 0, h: 0 };
  private waitTimer: Phaser.Time.TimerEvent | null = null;
  private waitTween: Phaser.Tweens.Tween | null = null;

  constructor() {
    super('LobbyScene');
  }

  create(): void {
    this.waitTimer = null;
    this.waitTween = null;
    if (GameSession.mode === 'idle') {
      GameSession.startSoloLobby();
    }

    fadeInScene(this);
    SoundEngine.playMusic('menu');
    this.buildStaticShell();
    this.renderLobbyState();

    this.unsubSession = GameSession.subscribe(() => {
      if (GameSession.mode === 'idle') {
        this.scene.start('MenuScene', { joinError: GameSession.statusError ?? undefined });
        return;
      }
      this.renderLobbyState();
    });

    this.unsubStart = GameSession.onMatchStart(() => {
      this.scene.start('MatchScene');
    });

    bindSceneRelayout(this, () => this.onResize());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.unsubSession?.();
      this.unsubStart?.();
    });
  }

  private onResize(): void {
    if (this.scene.isActive('LobbyScene')) this.scene.restart();
  }

  private showToast(msg: string, color: string = Css.success): void {
    if (!this.toastText || !this.toastBg) return;
    this.toastText.setText(msg).setColor(color);
    const tw = this.toastText.width + 56;
    const th = 50;
    const tx = this.toastText.x;
    const ty = this.toastText.y;
    this.toastBg.clear();
    this.toastBg.fillStyle(Colors.surface0, 0.97);
    this.toastBg.fillRoundedRect(tx - tw / 2, ty - th / 2, tw, th, th / 2);
    this.toastBg.lineStyle(1.5, hexToNum(color), 0.9);
    this.toastBg.strokeRoundedRect(tx - tw / 2, ty - th / 2, tw, th, th / 2);
    this.tweens.killTweensOf([this.toastText, this.toastBg]);
    this.toastText.setAlpha(1);
    this.toastBg.setAlpha(1);
    this.tweens.add({ targets: [this.toastText, this.toastBg], alpha: 0, delay: 2100, duration: 420 });
  }

  private buildStaticShell(): void {
    const { width: w, height: h } = this.scale;
    const pw = Math.min(1680, w - 48);
    const ph = Math.min(1000, h - 48);
    const px = w / 2 - pw / 2;
    const py = h / 2 - ph / 2;
    this.panel = { x: px, y: py, w: pw, h: ph };

    const solo = GameSession.mode === 'solo';
    const panel = this.add.graphics();
    drawSciFiPanel(panel, px, py, pw, ph, solo ? Colors.primary : Colors.special, 0.96);

    addIcon(this, px + 64, py + 62, solo ? 'bot' : 'wifi', 40, solo ? Colors.primary : Colors.special);
    uiText(this, px + 100, py + 34, solo ? 'BRIEFING DI MISSIONE' : 'LOBBY MULTIPLAYER P2P', 'h1');
    uiText(
      this,
      px + 102,
      py + 74,
      solo ? 'Partita offline con operativi IA tattici' : 'Condividi il codice: cross-play Web + App Android',
      'label',
      { size: 14 },
    );

    let rightEdge = px + pw - 40;
    createSciFiButton(this, {
      x: rightEdge - 110,
      y: py + 62,
      w: 220,
      h: 60,
      label: 'ABBANDONA',
      icon: 'exit',
      variant: 'ghost',
      accent: Colors.danger,
      fontSize: 17,
      onClick: () => {
        SoundEngine.playSfx('ui_back');
        GameSession.disconnect();
        this.scene.start('MenuScene');
      },
    });
    rightEdge -= 220 + Space.lg;

    if (!solo) {
      // Room code capsule with copy actions
      const capW = 400;
      const capX = rightEdge - capW;
      const capY = py + 30;
      const g = this.add.graphics();
      drawCard(g, capX, capY, capW, 64, { fill: Colors.surface0, stroke: Colors.warning, strokeAlpha: 0.55, radius: 32 });
      uiText(this, capX + 30, capY + 32, 'CODICE', 'label', { size: 12, color: Css.warning }).setOrigin(0, 0.5);
      uiText(this, capX + 104, capY + 32, GameSession.roomCode, 'h1', { size: 32, color: Css.textPrimary })
        .setOrigin(0, 0.5)
        .setLetterSpacing(8);
      createIconButton(this, {
        x: capX + capW - 92,
        y: capY + 32,
        size: 48,
        icon: 'copy',
        accent: Colors.warning,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          const code = GameSession.roomCode;
          void GameSession.copyText(code).then((ok) => {
            if (!this.sys.isActive()) return;
            this.showToast(ok ? `Codice ${code} copiato!` : `Copia non riuscita: annota il codice ${code}`);
          });
        },
      });
      createIconButton(this, {
        x: capX + capW - 36,
        y: capY + 32,
        size: 48,
        icon: 'link',
        accent: Colors.special,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          void GameSession.copyText(GameSession.getShareableUrl()).then((ok) => {
            if (!this.sys.isActive()) return;
            this.showToast(
              ok ? 'Link diretto copiato negli appunti!' : `Copia non riuscita: annota il codice ${GameSession.roomCode}`,
            );
          });
        },
      });
      uiText(this, capX + capW / 2, capY + 78, 'Copia codice · Copia link invito', 'caption', { size: 12 }).setOrigin(0.5, 0);
    }

    this.dynamicContainer = this.add.container(px, py);
    this.toastBg = this.add.graphics().setDepth(50).setAlpha(0);
    // toast sits above the start button, centred on the right column
    this.toastText = uiText(this, px + 780 + (pw - 820) / 2, py + ph - 176, '', 'bodySm', {
      fontFamily: UITheme.fontMono,
      size: 18,
      fontStyle: '700',
      color: Css.success,
    })
      .setOrigin(0.5)
      .setDepth(51)
      .setAlpha(0);
  }

  private renderLobbyState(): void {
    if (!this.dynamicContainer) return;
    this.waitTimer?.remove(false);
    this.waitTimer = null;
    this.waitTween?.stop();
    this.waitTween = null;
    this.dynamicContainer.removeAll(true);
    const dc = this.dynamicContainer;
    const { w: pw, h: ph } = this.panel;

    const leftX = 40;
    const leftW = 700;
    const rightX = leftX + leftW + 40;
    const rightW = pw - rightX - 40;
    const isAuth = GameSession.isAuthority();
    const s = GameSession.settings;

    // —— Roster ——
    const rosterLbl = uiText(this, leftX, 132, 'Squadra operativa', 'label', { color: Css.primary });
    dc.add(rosterLbl);
    dc.add(
      createChip(this, Math.max(leftX + 280, leftX + rosterLbl.width + 16), 141, `${GameSession.slots.length} / ${s.maxPlayers}`, {
        accent: Colors.primary,
        icon: 'users',
        size: 13,
      }),
    );

    const cols = 2;
    const gap = Space.sm;
    const cardW = (leftW - gap) / cols;
    const cardH = 100;
    const rosterY = 170;
    const total = Math.max(GameSession.slots.length, s.maxPlayers);
    for (let idx = 0; idx < total; idx++) {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const cx = leftX + c * (cardW + gap);
      const cy = rosterY + r * (cardH + gap);
      const slot = GameSession.slots[idx];
      const g = this.add.graphics();
      if (!slot) {
        g.lineStyle(1.5, Colors.line, 0.9);
        for (let dx = 0; dx < cardW; dx += 18) g.lineBetween(cx + dx, cy, cx + Math.min(dx + 9, cardW), cy);
        for (let dx = 0; dx < cardW; dx += 18) g.lineBetween(cx + dx, cy + cardH, cx + Math.min(dx + 9, cardW), cy + cardH);
        g.lineBetween(cx, cy, cx, cy + cardH);
        g.lineBetween(cx + cardW, cy, cx + cardW, cy + cardH);
        const lbl = uiText(this, cx + cardW / 2, cy + cardH / 2, 'Slot libero', 'caption', { color: Css.textDim }).setOrigin(0.5);
        dc.add([g, lbl]);
        continue;
      }
      const isMe = slot.id === GameSession.myId;
      drawCard(g, cx, cy, cardW, cardH, {
        fill: isMe ? mixColor(Colors.surface1, Colors.primary, 0.1) : Colors.surface1,
        stroke: isMe ? Colors.primary : Colors.line,
        strokeWidth: isMe ? 2 : 1.5,
        radius: 12,
      });
      g.fillStyle(0x000000, 0.25);
      g.fillCircle(cx + 50, cy + cardH / 2, 38);
      const { sprite } = addOperativeSprite(this, cx + 50, cy + 88, slot.look, isMe ? 'wave' : 'idle', 1.55);
      const name = uiText(this, cx + 102, cy + 22, slot.name, 'body', {
        size: 25,
        fontStyle: '700',
        color: isMe ? Css.primary : Css.textPrimary,
      });
      const tag = createChip(
        this,
        cx + 102,
        cy + 72,
        slot.isHost ? 'Comandante' : slot.isBot ? 'IA tattica' : 'Online P2P',
        {
          accent: slot.isHost ? Colors.warning : slot.isBot ? Colors.textMuted : Colors.special,
          icon: slot.isHost ? 'crown' : slot.isBot ? 'bot' : 'wifi',
          size: 12,
        },
      );
      dc.add([g, sprite, name, tag]);
      if (isMe) dc.add(uiText(this, cx + cardW - 16, cy + 16, 'TU', 'caption', { color: Css.primary, size: 12 }).setOrigin(1, 0));
    }

    dc.add(
      createSciFiButton(this, {
        x: leftX + leftW / 2,
        y: ph - 66,
        w: leftW,
        h: 76,
        label: 'PERSONALIZZA TUTA EVA',
        icon: 'armory',
        accent: Colors.special,
        fontSize: 20,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          goToScene(this, 'ArmoryScene', { returnTo: 'LobbyScene' });
        },
      }),
    );

    // —— Right column: segmented tabs ——
    const tabs: { id: RightTab; label: string; icon: IconName; accent: number }[] = [
      { id: 'map', label: 'MAPPA', icon: 'map', accent: Colors.primary },
      { id: 'rules', label: 'REGOLE', icon: 'settings', accent: Colors.warning },
      { id: 'roles', label: 'RUOLI SPECIALI', icon: 'ability', accent: Colors.danger },
    ];
    const tabGap = Space.xs;
    const tabW = (rightW - tabGap * (tabs.length - 1)) / tabs.length;
    tabs.forEach((tb, i) => {
      dc.add(
        createSciFiButton(this, {
          x: rightX + i * (tabW + tabGap) + tabW / 2,
          y: 156,
          w: tabW,
          h: 60,
          label: tb.label,
          icon: tb.icon,
          accent: tb.accent,
          selected: this.rightTab === tb.id,
          fontSize: 16,
          onClick: () => {
            if (this.rightTab === tb.id) return;
            SoundEngine.playSfx('ui_click');
            this.rightTab = tb.id;
            this.renderLobbyState();
          },
        }),
      );
    });

    const contentY = 206;
    if (this.rightTab === 'map') this.renderMapTab(dc, rightX, contentY, rightW, isAuth, s);
    else if (this.rightTab === 'rules') this.renderRulesTab(dc, rightX, contentY, rightW, isAuth, s);
    else this.renderRolesTab(dc, rightX, contentY, rightW, isAuth, s);

    // —— Settings summary + start ——
    const summaryY = ph - 134;
    const summary: { label: string; icon: IconName; accent: number }[] = [
      { label: `${s.eclipseCount} Eclissi`, icon: 'kill', accent: Colors.danger },
      { label: `${s.botCount} Bot`, icon: 'bot', accent: Colors.textMuted },
      { label: `Ricarica ${s.killCooldownSec}s`, icon: 'clock', accent: Colors.warning },
      { label: `${effectiveTaskLabel(s)} Task`, icon: 'task', accent: Colors.success },
      { label: s.specialRoles ? 'Ruoli attivi' : 'Classico', icon: 'ability', accent: Colors.special },
    ];
    const chips = summary.map((it) => createChip(this, 0, summaryY, it.label, { accent: it.accent, icon: it.icon, size: 13 }));
    const chipsW = chips.reduce((sum, c) => sum + c.width, 0) + Space.xs * (chips.length - 1);
    const chipK = Math.min(1, rightW / chipsW); // the enlarged phone font must not run past the panel
    let chipX = rightX;
    for (const chip of chips) {
      chip.setScale(chipK).setX(chipX);
      dc.add(chip);
      chipX += (chip.width + Space.xs) * chipK;
    }

    if (isAuth) {
      dc.add(
        createSciFiButton(this, {
          x: rightX + rightW / 2,
          y: ph - 66,
          w: rightW,
          h: 86,
          label: 'AVVIA PROTOCOLLO ECLIPSE',
          icon: 'play',
          variant: 'primary',
          accent: Colors.success,
          fontSize: 26,
          onClick: () => {
            SoundEngine.playSfx('ui_click');
            const ok = GameSession.startMatch();
            if (!ok && GameSession.statusError) this.showToast(GameSession.statusError, Css.danger);
          },
        }),
      );
    } else {
      const g = this.add.graphics();
      drawCard(g, rightX, ph - 109, rightW, 86, { fill: Colors.surface0, stroke: Colors.warning, strokeAlpha: 0.45, radius: 12 });
      const ic = addIcon(this, rightX + 44, ph - 66, 'clock', 30, Colors.warning);
      const t = uiText(this, rightX + 78, ph - 66, 'In attesa che il Comandante avvii la missione', 'bodySm', {
        color: Css.warning,
        size: 22,
      }).setOrigin(0, 0.5);
      const dots = uiText(this, t.x + t.width + 4, ph - 66, '', 'bodySm', { color: Css.warning, size: 22 }).setOrigin(0, 0.5);
      let n = 0;
      this.waitTimer = this.time.addEvent({
        delay: 420,
        loop: true,
        callback: () => {
          if (!dots.active) return;
          n = (n + 1) % 4;
          dots.setText('.'.repeat(n));
        },
      });
      this.waitTween = this.tweens.add({
        targets: ic,
        alpha: 0.35,
        duration: 900,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
      dc.add([g, ic, t, dots]);
    }
  }

  private renderMapTab(
    dc: Phaser.GameObjects.Container,
    x: number,
    y: number,
    w: number,
    isAuth: boolean,
    s: MatchSettings,
  ): void {
    const choices: ({ id: MapId; map: MapDef } | { id: 'random'; map: null })[] = [
      ...MAP_LIST.map((m) => ({ id: m.id, map: m })),
      { id: 'random' as const, map: null },
    ];
    const gap = Space.sm;
    const cardW = (w - gap * (choices.length - 1)) / choices.length;
    const thumbH = Math.round(cardW * 0.68);
    const cardH = thumbH + 44;
    // All tile names share one scale (the longest name decides), so they never mix sizes.
    const tileLabels: Phaser.GameObjects.Text[] = [];

    choices.forEach((ch, i) => {
      const cx = x + i * (cardW + gap);
      const cy = y + 30;
      const selected = s.mapId === ch.id;
      const accent = ch.map ? ch.map.wallPalette.baseboard : Colors.warning;
      const g = this.add.graphics();
      const draw = (hover: boolean): void => {
        g.clear();
        drawCard(g, cx, cy, cardW, cardH, {
          fill: selected ? mixColor(Colors.surface1, accent, 0.12) : hover ? Colors.surface2 : Colors.surface1,
          stroke: selected ? accent : hover ? Colors.lineStrong : Colors.line,
          strokeWidth: selected ? 2.5 : 1.5,
          radius: 12,
        });
        g.fillStyle(ch.map ? ch.map.wallPalette.voidBg : Colors.void, 1);
        g.fillRoundedRect(cx + 6, cy + 6, cardW - 12, thumbH - 6, 8);
      };
      draw(false);
      dc.add(g);

      if (ch.map) {
        const { image } = addMapThumbnail(this, ch.map, cx + 6, cy + 6, cardW - 12, thumbH - 6, 'card');
        dc.add(image);
      } else {
        const q = addIcon(this, cx + cardW / 2, cy + thumbH / 2, 'shuffle', 46, Colors.warning);
        dc.add(q);
      }
      const title = ch.map ? ch.map.name.replace('STAZIONE ', '').replace('COMPLESSO ', '') : 'CASUALE';
      const lbl = uiText(this, cx + cardW / 2, cy + thumbH + 20, title, 'h3', {
        size: 14,
        color: selected ? Css.textPrimary : Css.textMuted,
      }).setOrigin(0.5);
      tileLabels.push(lbl);
      dc.add(lbl);
      if (selected) {
        dc.add(this.add.circle(cx + cardW - 16, cy + 16, 11, accent, 1));
        dc.add(addIcon(this, cx + cardW - 16, cy + 16, 'check', 14, Colors.void));
      }
      if (isAuth) {
        const hit = this.add
          .rectangle(cx + cardW / 2, cy + cardH / 2, cardW, cardH, 0xffffff, 0)
          .setInteractive({ useHandCursor: true });
        hit.on('pointerover', () => draw(true));
        hit.on('pointerout', () => draw(false));
        hit.on('pointerup', () => {
          if (selected) return;
          SoundEngine.playSfx('ui_click');
          GameSession.updateSettings({ mapId: ch.id });
        });
        dc.add(hit);
      }
    });

    const tileK = Math.min(1, ...tileLabels.map((l) => (cardW - 12) / Math.max(1, l.width)));
    for (const l of tileLabels) l.setScale(tileK);

    // —— Selected map detail ——
    const dy = y + 30 + cardH + Space.lg;
    const dh = this.panel.h - 176 - dy;
    const g = this.add.graphics();
    drawCard(g, x, dy, w, dh, { fill: Colors.surface0, stroke: Colors.line, radius: 14 });
    dc.add(g);

    const map = s.mapId === 'random' ? null : MAPS[s.mapId];
    const previewW = Math.round(w * 0.56);
    const previewH = dh - 32;
    if (map) {
      g.fillStyle(map.wallPalette.voidBg, 1);
      g.fillRoundedRect(x + 16, dy + 16, previewW, previewH, 10);
      const { image } = addMapThumbnail(this, map, x + 16, dy + 16, previewW, previewH, 'full');
      dc.add(image);
      const ix = x + previewW + 40;
      const iw = w - previewW - 56;
      // Flow layout: the phone font makes the title / subtitle wrap, so each block starts below the last.
      const compact = isCompactScreen();
      let fy = dy + 22;
      const titleTxt = uiText(this, ix, fy, map.name, 'h2', { size: 21, wordWrap: { width: iw } });
      fy += titleTxt.height + 4;
      const subTxt = uiText(this, ix, fy, map.subtitle, 'bodySm', {
        color: Css.textMuted,
        size: 18,
        wordWrap: { width: iw },
        maxLines: compact ? 2 : 3,
      });
      fy += subTxt.height + 12;
      dc.add([titleTxt, subTxt]);
      const stats: { icon: IconName; label: string; value: string; accent: number }[] = [
        { icon: 'door', label: 'Stanze', value: `${map.rooms.length}`, accent: Colors.primary },
        { icon: 'task', label: 'Task', value: `${map.tasks.length}`, accent: Colors.success },
        { icon: 'vent', label: 'Condotti', value: `${map.vents.length}`, accent: Colors.special },
        { icon: 'camera', label: 'Telecamere', value: `${map.cameras.length}`, accent: Colors.warning },
      ];
      const statW = (iw - Space.xs) / 2;
      const tileH = compact ? 80 : 56;
      // Stat labels share one scale, so 'Telecamere' is never smaller than 'Stanze'.
      const statLabels: { lbl: Phaser.GameObjects.Text; maxW: number }[] = [];
      stats.forEach((st, i) => {
        const sx = ix + (i % 2) * (statW + Space.xs);
        const sy = fy + Math.floor(i / 2) * (tileH + 8);
        const sg = this.add.graphics();
        drawCard(sg, sx, sy, statW, tileH, { fill: Colors.surface1, stroke: Colors.line, radius: 10 });
        dc.add(sg);
        dc.add(addIcon(this, sx + 26, sy + tileH / 2, st.icon, 22, st.accent));
        if (compact) {
          // value above the label (side by side they overlapped at phone font sizes)
          dc.add(uiText(this, sx + 48, sy + 24, st.value, 'number', { size: 22 }).setOrigin(0, 0.5));
          const lbl = uiText(this, sx + 48, sy + 56, st.label, 'caption', { size: 12 }).setOrigin(0, 0.5);
          statLabels.push({ lbl, maxW: statW - 56 });
          dc.add(lbl);
        } else {
          const val = uiText(this, sx + 48, sy + 28, st.value, 'number', { size: 22 }).setOrigin(0, 0.5);
          const lbl = uiText(this, sx + statW - 12, sy + 28, st.label, 'caption', { size: 12 }).setOrigin(1, 0.5);
          statLabels.push({ lbl, maxW: statW - 12 - (48 + val.width + 10) });
          dc.add([val, lbl]);
        }
      });
      const statK = Math.max(0.6, Math.min(1, ...statLabels.map((l) => l.maxW / Math.max(1, l.lbl.width))));
      for (const l of statLabels) l.lbl.setScale(statK);
      fy += 2 * (tileH + 8) + 8;
      const summaryTxt = uiText(this, ix + 32, fy, map.mechanicSummary, 'bodySm', {
        size: 18,
        color: Css.textPrimary,
        wordWrap: { width: iw - 34 },
        maxLines: 5,
      });
      for (let lines = 4; lines >= 1 && fy + summaryTxt.height > dy + dh - 12; lines--) summaryTxt.setMaxLines(lines);
      ellipsizeWrapped(summaryTxt, map.mechanicSummary);
      dc.add(addIcon(this, ix + 12, fy + 12, 'star', 20, Colors.warning));
      dc.add(summaryTxt);
    } else {
      dc.add(addIcon(this, x + w / 2, dy + dh / 2 - 50, 'shuffle', 64, Colors.warning));
      dc.add(uiText(this, x + w / 2, dy + dh / 2 + 16, 'MAPPA CASUALE', 'h2').setOrigin(0.5));
      dc.add(
        uiText(
          this,
          x + w / 2,
          dy + dh / 2 + 56,
          `Selezione casuale tra ${MAP_LIST.map((m) => m.name.replace('STAZIONE ', '').replace('COMPLESSO ', '')).join(', ')}.`,
          'bodySm',
          { color: Css.textMuted, align: 'center', wordWrap: { width: w - 80 } },
        ).setOrigin(0.5, 0),
      );
    }

    if (!isAuth) {
      dc.add(
        uiText(this, x, y, 'Solo il Comandante può cambiare la mappa', 'caption', { color: Css.textDim }),
      );
    } else {
      dc.add(uiText(this, x, y, 'Seleziona il settore operativo', 'caption'));
    }
  }

  private renderRulesTab(
    dc: Phaser.GameObjects.Container,
    x: number,
    y: number,
    w: number,
    isAuth: boolean,
    s: MatchSettings,
  ): void {
    const rows: RuleRow[] = [
      {
        label: 'Ospiti dell’Eclissi (Impostori)',
        hint: 'Numero di Ospiti nascosti nell’equipaggio',
        icon: 'kill',
        value: `${s.eclipseCount}`,
        onNext: () => GameSession.updateSettings({ eclipseCount: (s.eclipseCount % 3) + 1 }),
        onPrev: () => GameSession.updateSettings({ eclipseCount: ((s.eclipseCount + 1) % 3) + 1 }),
      },
      {
        label: 'Operativi IA (Bot)',
        hint: 'Riempiono i posti liberi della squadra',
        icon: 'bot',
        value: `${s.botCount}`,
        onNext: () => GameSession.updateSettings({ botCount: (s.botCount + 1) % 10 }),
        onPrev: () => GameSession.updateSettings({ botCount: (s.botCount + 9) % 10 }),
      },
      {
        label: 'Ricarica Assimilazione',
        hint: 'Secondi tra un’assimilazione e la successiva',
        icon: 'clock',
        value: `${s.killCooldownSec}s`,
        onNext: () => GameSession.updateSettings({ killCooldownSec: cycle([15, 22, 28, 35], s.killCooldownSec, 1, 22) }),
        onPrev: () => GameSession.updateSettings({ killCooldownSec: cycle([15, 22, 28, 35], s.killCooldownSec, -1, 22) }),
      },
      {
        label: 'Ruoli Speciali & Abilità',
        hint: 'Medico, Ingegnere, Spettro, Mimico e altri',
        icon: 'ability',
        value: s.specialRoles ? 'ATTIVI' : 'CLASSICO',
        onNext: () => GameSession.updateSettings({ specialRoles: !s.specialRoles }),
        onPrev: () => GameSession.updateSettings({ specialRoles: !s.specialRoles }),
      },
      {
        label: 'Task per Operativo',
        hint: 'Protocolli assegnati a ogni membro (scalati sulla mappa)',
        icon: 'task',
        value: effectiveTaskLabel(s),
        onNext: () => GameSession.updateSettings({ tasksPerPlayer: cycle([4, 5, 7], s.tasksPerPlayer, 1, 5) }),
        onPrev: () => GameSession.updateSettings({ tasksPerPlayer: cycle([4, 5, 7], s.tasksPerPlayer, -1, 5) }),
      },
    ];

    dc.add(
      uiText(this, x, y, isAuth ? 'Parametri della missione' : 'Solo il Comandante può modificare le regole', 'caption', {
        color: isAuth ? Css.textMuted : Css.textDim,
      }),
    );

    const rowH = 88;
    rows.forEach((row, idx) => {
      const ry = y + 30 + idx * (rowH + Space.sm);
      const g = this.add.graphics();
      drawCard(g, x, ry, w, rowH, { fill: Colors.surface1, stroke: Colors.line, radius: 12 });
      g.fillStyle(Colors.warning, 0.1);
      g.fillCircle(x + 44, ry + rowH / 2, 24);
      dc.add(g);
      dc.add(addIcon(this, x + 44, ry + rowH / 2, row.icon, 24, Colors.warning));
      dc.add(uiText(this, x + 84, ry + 18, row.label, 'body', { size: 23 }));
      dc.add(uiText(this, x + 84, ry + 52, row.hint, 'caption', { size: 13 }));

      // stepper ‹ value ›
      const stepW = 260;
      const sx = x + w - stepW - 16;
      const sy = ry + (rowH - 56) / 2;
      const sg = this.add.graphics();
      drawCard(sg, sx, sy, stepW, 56, { fill: Colors.surface0, stroke: isAuth ? Colors.lineStrong : Colors.line, radius: 28 });
      dc.add(sg);
      dc.add(
        uiText(this, sx + stepW / 2, sy + 28, row.value, 'h2', {
          size: 21,
          color: isAuth ? Css.textPrimary : Css.textMuted,
        }).setOrigin(0.5),
      );
      if (isAuth) {
        const mk = (bx: number, icon: IconName, fn: () => void): void => {
          dc.add(
            createIconButton(this, {
              x: bx,
              y: sy + 28,
              size: 46,
              icon,
              accent: Colors.warning,
              onClick: () => {
                SoundEngine.playSfx('ui_click');
                fn();
              },
            }),
          );
        };
        mk(sx + 28, 'chevronLeft', row.onPrev);
        mk(sx + stepW - 28, 'chevronRight', row.onNext);
      }
    });
  }

  private renderRolesTab(
    dc: Phaser.GameObjects.Container,
    x: number,
    y: number,
    w: number,
    isAuth: boolean,
    s: MatchSettings,
  ): void {
    dc.add(
      uiText(
        this,
        x,
        y,
        !s.specialRoles
          ? 'Ruoli speciali disattivati (modalità Classico) — attivali nelle Regole'
          : isAuth
            ? 'Tocca un ruolo per includerlo o escluderlo'
            : 'Solo il Comandante può modificare i ruoli',
        'caption',
        { color: s.specialRoles ? Css.textMuted : Css.warning },
      ),
    );
    const cols = 2;
    const gap = Space.sm;
    const cardW = (w - gap) / cols;
    const cardH = 118;
    TOGGLEABLE_ROLES.forEach((rid, idx) => {
      const rd = ROLES[rid];
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const cx = x + c * (cardW + gap);
      const cy = y + 30 + r * (cardH + gap);
      const on = s.enabledRoles?.[rid] !== false;
      const accent = hexToNum(rd.color);
      const g = this.add.graphics();
      drawCard(g, cx, cy, cardW, cardH, {
        fill: on ? mixColor(Colors.surface1, accent, 0.08) : Colors.surface0,
        stroke: on ? mixColor(Colors.line, accent, 0.6) : Colors.line,
        radius: 12,
        accentBar: on ? accent : Colors.disabled,
      });
      dc.add(g);
      const teamLbl = rd.team === 'eclipse' ? 'ECLISSI' : rd.team === 'crew' ? 'EQUIPAGGIO' : 'NEUTRALE';
      const teamCol = rd.team === 'eclipse' ? Colors.danger : rd.team === 'crew' ? Colors.primary : Colors.warning;
      dc.add(
        uiText(this, cx + 26, cy + 16, rd.name.toUpperCase(), 'h3', {
          size: 15,
          color: on ? Css.textPrimary : Css.textDim,
          wordWrap: { width: cardW - 130 },
        }),
      );
      dc.add(
        uiText(this, cx + 26, cy + 48, rd.tagline, 'bodySm', {
          size: 16,
          color: on ? Css.textMuted : Css.textDim,
          wordWrap: { width: cardW - 120 },
          maxLines: 3,
        }),
      );
      dc.add(createChip(this, cx + cardW - 100, cy + 24, teamLbl, { accent: on ? teamCol : Colors.disabled, size: 10 }));

      // switch
      const swX = cx + cardW - 82;
      const swY = cy + cardH - 40;
      const sw = this.add.graphics();
      sw.fillStyle(on ? accent : Colors.surface3, on ? 0.9 : 1);
      sw.fillRoundedRect(swX, swY, 62, 28, 14);
      sw.fillStyle(on ? Colors.void : Colors.textDim, 1);
      sw.fillCircle(on ? swX + 48 : swX + 14, swY + 14, 10);
      dc.add(sw);

      if (isAuth) {
        const hit = this.add
          .rectangle(cx + cardW / 2, cy + cardH / 2, cardW, cardH, 0xffffff, 0)
          .setInteractive({ useHandCursor: true });
        hit.on('pointerup', () => {
          SoundEngine.playSfx('ui_click');
          GameSession.updateSettings({
            enabledRoles: { ...s.enabledRoles, [rid]: !on },
          });
        });
        dc.add(hit);
      }
    });
  }
}
