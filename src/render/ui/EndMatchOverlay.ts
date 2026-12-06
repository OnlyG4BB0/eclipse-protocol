import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { isEclipseTeam, ROLES } from '../../content/roles';
import type { PublicActorView, PublicSnapshot } from '../../game/state';
import type { Team } from '../../types';
import { addIcon, type IconName } from './Icons';
import { addOperativeSprite } from './OperativePreview';
import { Colors, createSciFiButton, Css, cssHex, drawCard, drawSciFiPanel, mixColor, uiText, UITheme } from './Theme';

/** Match statistics gathered by the HUD while the match runs (only what every client can see). */
export type MatchStats = {
  /** Ejections (not ties / skips) seen during the match. */
  ejections: number;
  /** Kills this client witnessed as killer (kill cutscenes are private). */
  killsBy: Record<string, number>;
  /** Votes cast against an ejected member of the Eclissi, by voter id. */
  correctVotesBy: Record<string, number>;
};

export const EMPTY_STATS = (): MatchStats => ({ ejections: 0, killsBy: {}, correctVotesBy: {} });

const TEAM_NAMES: Record<Team, string> = {
  crew: 'OPERATIVI ASTRA',
  eclipse: 'ECLISSI',
  neutral: 'ANOMALIA',
};

function teamOf(act: PublicActorView): Team {
  return ROLES[act.revealedRole ?? 'operative'].team;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export class EndMatchOverlay {
  private readonly scene: Phaser.Scene;
  private root: Phaser.GameObjects.Container | null = null;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  isOpen(): boolean {
    return this.root !== null;
  }

  close(): void {
    if (this.root) {
      this.root.destroy(true);
      this.root = null;
    }
  }

  /** One-line MVP from what this client knows (null when nothing meaningful can be said). */
  private mvpLine(snap: PublicSnapshot, stats: MatchStats): string | null {
    const win = snap.win;
    if (!win) return null;
    const byId = (id: string): PublicActorView | undefined => snap.actors.find((a) => a.id === id);
    if (win.winner === 'neutral') {
      const anomaly = snap.actors.find((a) => a.revealedRole === 'anomaly');
      return anomaly ? `MVP · ${anomaly.name} — si è fatto espellere e ha piegato il paradosso` : null;
    }
    if (win.winner === 'eclipse') {
      const eclipse = snap.actors.filter((a) => isEclipseTeam(a.revealedRole ?? 'operative'));
      if (eclipse.length === 0) return null;
      const best = [...eclipse].sort(
        (a, b) => (stats.killsBy[b.id] ?? 0) - (stats.killsBy[a.id] ?? 0) || Number(b.alive) - Number(a.alive),
      )[0]!;
      const k = stats.killsBy[best.id] ?? 0;
      return k > 0
        ? `MVP · ${best.name} — ${k} ${k === 1 ? 'assimilazione' : 'assimilazioni'}`
        : `MVP · ${best.name} — ha guidato l’Eclissi alla vittoria`;
    }
    const voters = Object.entries(stats.correctVotesBy).sort((a, b) => b[1] - a[1]);
    const top = voters[0];
    const act = top ? byId(top[0]) : undefined;
    if (act && top) {
      return `MVP · ${act.name} — ${top[1]} ${top[1] === 1 ? 'voto decisivo' : 'voti decisivi'} contro l’Eclissi`;
    }
    if (win.reason === 'tasks') return 'MVP · Tutto l’equipaggio — protocolli completati al 100%';
    return null;
  }

  show(
    snap: PublicSnapshot,
    stats: MatchStats,
    isHost: boolean,
    onReturnLobby: () => void,
    onExitMenu: () => void,
  ): void {
    if (this.isOpen() || !snap.win) return;
    const { width: w, height: h } = this.scene.scale;

    const winner = snap.win.winner;
    const myTeam = ROLES[snap.myRole].team;
    const localWon = winner === myTeam;

    SoundEngine.playSfx(localWon ? 'win_crew' : 'win_eclipse');
    SoundEngine.playMusic('menu');

    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(3200);
    this.root = root;

    const bg = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x04060e, 0.96).setInteractive();

    const mw = Math.min(1520, w - 48);
    const mh = Math.min(1000, h - 32);
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const accentNum = winner === 'crew' ? Colors.primary : winner === 'eclipse' ? Colors.danger : Colors.warning;
    const accent =
      winner === 'crew' ? UITheme.borderCyan : winner === 'eclipse' ? UITheme.borderCrimson : UITheme.borderAmber;
    const accentCss = cssHex(accentNum);
    const panel = this.scene.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, accent, 0.98);

    const headlineText =
      winner === 'crew'
        ? 'VITTORIA DEGLI OPERATIVI ASTRA'
        : winner === 'eclipse'
          ? 'TRIONFO DELL’ECLISSI COSMICA'
          : 'COLLASSO PARADOSSALE // VITTORIA DELL’ANOMALIA';

    const reasonMap: Record<NonNullable<PublicSnapshot['win']>['reason'], string> = {
      tasks: 'Tutti i protocolli tecnici della stazione sono stati completati al 100%.',
      ejected_all: 'Tutti gli Ospiti dell’Eclissi sono stati smascherati ed espulsi.',
      parity: 'Gli Ospiti dell’Eclissi hanno raggiunto la superiorità numerica sull’equipaggio.',
      meltdown: 'Il collasso critico del nucleo non è stato fermato in tempo.',
      anomaly_ejected: 'L’Anomalia Paradosso si è fatta espellere durante la votazione!',
    };

    // —— Header ——
    const badge = uiText(
      this.scene,
      w / 2,
      my + 44,
      localWon ? '★  MISSIONE COMPIUTA  ★' : '✕  MISSIONE FALLITA  ✕',
      'label',
      { size: 24, color: localWon ? Css.success : Css.danger },
    ).setOrigin(0.5);
    const title = uiText(this.scene, w / 2, my + 98, headlineText, 'h1', { size: 44, color: '#ffffff' }).setOrigin(0.5);
    if (title.width > mw - 80) title.setScale((mw - 80) / title.width);
    const sub = uiText(this.scene, w / 2, my + 148, reasonMap[snap.win.reason], 'body', {
      size: 24,
      color: Css.textMuted,
    }).setOrigin(0.5);
    if (sub.width > mw - 80) sub.setScale((mw - 80) / sub.width);
    root.add([bg, panel, badge, title, sub]);

    // —— Stats strip ——
    const dead = snap.actors.filter((a) => !a.alive).length;
    const kills = Math.max(0, dead - stats.ejections);
    const statDefs: { icon: IconName; label: string; value: string }[] = [
      { icon: 'clock', label: 'DURATA', value: formatDuration(snap.elapsedSec) },
      { icon: 'kill', label: 'UCCISIONI', value: String(kills) },
      { icon: 'vote', label: 'ESPULSIONI', value: String(stats.ejections) },
      { icon: 'check', label: 'TASK COMPLETATI', value: `${Math.round(snap.taskProgress * 100)}%` },
    ];
    const statsY = my + 192;
    const statH = 76;
    const statGap = 16;
    const stripW = Math.min(mw - 80, 1100);
    const statW = (stripW - statGap * (statDefs.length - 1)) / statDefs.length;
    const sg = this.scene.add.graphics();
    root.add(sg);
    statDefs.forEach((st, i) => {
      const sx = w / 2 - stripW / 2 + i * (statW + statGap);
      drawCard(sg, sx, statsY, statW, statH, { fill: Colors.surface1, stroke: Colors.line, radius: 12 });
      root.add(addIcon(this.scene, sx + 34, statsY + statH / 2, st.icon, 28, accentNum));
      const val = uiText(this.scene, sx + 64, statsY + 26, st.value, 'number', { size: 30 }).setOrigin(0, 0.5);
      const lbl = uiText(this.scene, sx + 64, statsY + 56, st.label, 'caption', { size: 14, color: Css.textMuted }).setOrigin(
        0,
        0.5,
      );
      const maxW = statW - 76;
      if (lbl.width > maxW) lbl.setScale(maxW / lbl.width);
      root.add([val, lbl]);
    });

    let gridTop = statsY + statH + 20;
    const mvp = this.mvpLine(snap, stats);
    if (mvp) {
      const mvpTxt = uiText(this.scene, w / 2, gridTop + 14, mvp, 'bodySm', { size: 22, color: Css.warning }).setOrigin(0.5);
      if (mvpTxt.width > mw - 80) mvpTxt.setScale((mw - 80) / mvpTxt.width);
      root.add(mvpTxt);
      gridTop += 44;
    }

    // —— Players: winners first (winning accent), then the others (dimmed); dead in grey with a skull ——
    const winners = snap.actors.filter((a) => teamOf(a) === winner);
    const losers = snap.actors.filter((a) => teamOf(a) !== winner);
    const groups = [
      { label: `VINCITORI · ${TEAM_NAMES[winner]}`, actors: winners, win: true },
      { label: 'SCONFITTI', actors: losers, win: false },
    ].filter((g) => g.actors.length > 0);

    const perRow = 6;
    const btnTop = my + mh - 112;
    const labelH = 34;
    const rowsTotal = groups.reduce((n, g) => n + Math.ceil(g.actors.length / perRow), 0);
    const avail = btnTop - gridTop - groups.length * labelH - 8;
    const cellH = Math.max(120, Math.min(210, avail / Math.max(1, rowsTotal)));
    const spriteScale = Math.max(1.2, Math.min(2.5, (cellH - 76) / 57)); // 64 px frame, origin 0.88
    const cellW = Math.min(250, (mw - 80) / perRow);

    let y = gridTop;
    for (const grp of groups) {
      const tone = grp.win ? accentCss : Css.textDim;
      const gl = uiText(this.scene, mx + 48, y + labelH / 2, grp.label, 'label', { size: 16, color: tone }).setOrigin(0, 0.5);
      const lg = this.scene.add.graphics();
      lg.lineStyle(1, grp.win ? accentNum : Colors.line, grp.win ? 0.6 : 1);
      lg.lineBetween(mx + 60 + gl.width, y + labelH / 2, mx + mw - 48, y + labelH / 2);
      root.add([lg, gl]);
      y += labelH;

      const rows = Math.ceil(grp.actors.length / perRow);
      for (let r = 0; r < rows; r++) {
        const rowActs = grp.actors.slice(r * perRow, (r + 1) * perRow);
        const startX = w / 2 - ((rowActs.length - 1) * cellW) / 2;
        rowActs.forEach((act, i) => {
          const cx = startX + i * cellW;
          this.addPlayerCell(root, act, cx, y, cellW, cellH, spriteScale, grp.win, accentNum, winner);
        });
        y += cellH;
      }
    }

    // —— Actions ——
    const btnY = my + mh - 62;
    if (isHost) {
      root.add(
        createSciFiButton(this.scene, {
          x: w / 2 - 200,
          y: btnY,
          w: 360,
          h: 76,
          label: 'TORNA IN LOBBY',
          icon: 'play',
          variant: 'primary',
          accent: accentNum,
          fontSize: 22,
          onClick: () => {
            SoundEngine.playSfx('ui_click');
            onReturnLobby();
          },
        }),
      );
    }

    root.add(
      createSciFiButton(this.scene, {
        x: isHost ? w / 2 + 200 : w / 2,
        y: btnY,
        w: 360,
        h: 76,
        label: 'MENU PRINCIPALE',
        accent: UITheme.borderCrimson,
        fontSize: 22,
        onClick: () => {
          SoundEngine.playSfx('ui_back');
          onExitMenu();
        },
      }),
    );
  }

  private addPlayerCell(
    root: Phaser.GameObjects.Container,
    act: PublicActorView,
    cx: number,
    top: number,
    cellW: number,
    cellH: number,
    spriteScale: number,
    won: boolean,
    accent: number,
    winner: Team,
  ): void {
    const roleId = act.revealedRole ?? 'operative';
    const rDef = ROLES[roleId];
    const cardG = this.scene.add.graphics();
    drawCard(cardG, cx - cellW / 2 + 8, top + 4, cellW - 16, cellH - 8, {
      fill: won ? mixColor(Colors.surface1, accent, 0.1) : Colors.surface0,
      fillAlpha: won ? 0.95 : 0.7,
      stroke: won ? mixColor(Colors.line, accent, 0.55) : Colors.line,
      radius: 14,
    });
    root.add(cardG);

    // Name + role are measured first; the feet sit above them, so the labels never cover the legs
    // (and the phone-enlarged font never spills out of the card).
    const nameColor = !act.alive ? Css.textDim : won ? Css.textPrimary : Css.textMuted;
    const nLbl = uiText(this.scene, cx, 0, act.name, 'body', { size: 22, fontStyle: '700', color: nameColor }).setOrigin(0.5, 0);
    if (nLbl.width > cellW - 28) nLbl.setScale((cellW - 28) / nLbl.width);
    const rLbl = uiText(this.scene, cx, 0, rDef.name, 'caption', {
      size: 14,
      fontStyle: '700',
      color: act.alive ? rDef.color : Css.textDim,
    }).setOrigin(0.5, 0);
    if (rLbl.width > cellW - 24) rLbl.setScale((cellW - 24) / rLbl.width);
    const labelsH = nLbl.displayHeight + 2 + rLbl.displayHeight;
    const feetY = top + cellH - 14 - labelsH - 8;
    nLbl.setY(feetY + 8);
    rLbl.setY(nLbl.y + nLbl.displayHeight + 2);
    const scale = Math.max(0.8, Math.min(spriteScale, (feetY - top - 12) / 57));

    const anim = !act.alive ? 'idle' : isEclipseTeam(roleId) ? 'parasite' : winner === 'crew' && won ? 'dance' : 'idle';
    const { sprite } = addOperativeSprite(this.scene, cx, feetY, act.trueLook, anim, scale);
    if (!act.alive) {
      sprite.stop();
      sprite.setTint(0x6b7487).setAlpha(0.5);
    } else if (!won) {
      sprite.setAlpha(0.72);
    }
    root.add(sprite);
    if (!act.alive) {
      const headY = feetY - sprite.displayHeight * 0.88;
      root.add(addIcon(this.scene, cx + sprite.displayWidth * 0.32, headY + 18, 'skull', 30, Colors.danger).setAlpha(0.95));
    }
    root.add([nLbl, rLbl]);
  }
}
