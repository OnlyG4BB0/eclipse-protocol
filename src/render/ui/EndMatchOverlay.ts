import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { isEclipseTeam, ROLES } from '../../content/roles';
import type { PublicSnapshot } from '../../game/state';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
import { createSciFiButton, drawSciFiPanel, UITheme } from './Theme';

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

  show(snap: PublicSnapshot, isHost: boolean, onReturnLobby: () => void, onExitMenu: () => void): void {
    if (this.isOpen() || !snap.win) return;
    const { width: w, height: h } = this.scene.scale;

    const winner = snap.win.winner;
    const myTeam = ROLES[snap.myRole].team;
    const localWon = winner === myTeam;

    SoundEngine.playSfx(localWon ? 'win_crew' : 'win_eclipse');
    SoundEngine.playMusic('menu');

    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(3200);
    this.root = root;

    const bg = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x04060e, 0.95).setInteractive();

    const mw = Math.min(880, w - 36);
    const mh = Math.min(540, h - 36);
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const accent =
      winner === 'crew' ? UITheme.borderCyan : winner === 'eclipse' ? UITheme.borderCrimson : UITheme.borderAmber;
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
      parity: 'I Parassiti hanno raggiunto la superiorità numerica sull’equipaggio.',
      meltdown: 'Il collasso critico del nucleo non è stato fermato in tempo.',
      anomaly_ejected: 'L’Anomalia Paradosso si è fatta espellere durante la votazione!',
    };

    const badge = this.scene.add
      .text(w / 2, my + 34, localWon ? '★ MISSIONE COMPIUTA ★' : '✕ MISSIONE FALLITA ✕', {
        fontFamily: UITheme.fontMono,
        fontSize: '14px',
        fontStyle: '700',
        color: localWon ? '#38ef7d' : '#ff2a6d',
      })
      .setOrigin(0.5);

    const title = this.scene.add
      .text(w / 2, my + 72, headlineText, {
        fontFamily: UITheme.fontDisplay,
        fontSize: '28px',
        fontStyle: '900',
        color: '#ffffff',
      })
      .setOrigin(0.5);

    const sub = this.scene.add
      .text(w / 2, my + 110, reasonMap[snap.win.reason], {
        fontFamily: UITheme.fontBody,
        fontSize: '18px',
        color: UITheme.textMuted,
      })
      .setOrigin(0.5);

    root.add([bg, panel, badge, title, sub]);

    // Full Roster Reveal with Mutated Parasites exposed!
    const cols = Math.min(5, snap.actors.length);
    const cellW = Math.min(150, (mw - 60) / Math.max(1, cols));

    snap.actors.forEach((act, idx) => {
      const row = Math.floor(idx / 5);
      const col = idx % 5;
      const rowCount = Math.min(5, snap.actors.length - row * 5);
      const startX = w / 2 - ((rowCount - 1) * cellW) / 2;
      const cx = startX + col * cellW;
      const cy = my + 215 + row * 128;

      const key = ensureOperativeTextures(this.scene, act.trueLook);
      const roleId = act.revealedRole ?? 'operative';
      const rDef = ROLES[roleId];
      const sp = this.scene.add.sprite(cx, cy, `${key}_idle_0`).setScale(1.65);
      sp.play(isEclipseTeam(roleId) ? `${key}_parasite` : `${key}_idle`);

      const nLbl = this.scene.add
        .text(cx, cy + 40, act.name, {
          fontFamily: UITheme.fontBody,
          fontSize: '15px',
          fontStyle: '700',
          color: '#f8fafc',
        })
        .setOrigin(0.5);

      const rLbl = this.scene.add
        .text(cx, cy + 58, rDef.name, {
          fontFamily: UITheme.fontMono,
          fontSize: '10px',
          fontStyle: '700',
          color: rDef.color,
        })
        .setOrigin(0.5);

      root.add([sp, nLbl, rLbl]);
    });

    if (isHost) {
      root.add(
        createSciFiButton(this.scene, {
          x: w / 2 - 125,
          y: my + mh - 44,
          w: 220,
          h: 46,
          label: 'TORNA IN LOBBY',
          accent: UITheme.borderCyan,
          fontSize: 14,
          onClick: () => {
            SoundEngine.playSfx('ui_click');
            onReturnLobby();
          },
        }),
      );
    }

    root.add(
      createSciFiButton(this.scene, {
        x: isHost ? w / 2 + 125 : w / 2,
        y: my + mh - 44,
        w: 220,
        h: 46,
        label: 'MENU PRINCIPALE',
        accent: UITheme.borderCrimson,
        fontSize: 14,
        onClick: () => {
          SoundEngine.playSfx('ui_back');
          onExitMenu();
        },
      }),
    );
  }
}
