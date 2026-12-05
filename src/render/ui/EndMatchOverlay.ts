import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { isEclipseTeam, ROLES } from '../../content/roles';
import type { PublicSnapshot } from '../../game/state';
import { ensureOperativeTextures, operativeAnimKey } from '../pixel/SpriteForge';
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

    const bg = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x04060e, 0.96).setInteractive();

    const mw = Math.min(1480, w - 60);
    const mh = Math.min(900, h - 60);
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
      .text(w / 2, my + 56, localWon ? '★ MISSIONE COMPIUTA ★' : '✕ MISSIONE FALLITA ✕', {
        fontFamily: UITheme.fontMono,
        fontSize: '22px',
        fontStyle: '700',
        color: localWon ? '#38ef7d' : '#ff2a6d',
        resolution: 2,
      })
      .setOrigin(0.5);

    const title = this.scene.add
      .text(w / 2, my + 114, headlineText, {
        fontFamily: UITheme.fontDisplay,
        fontSize: '44px',
        fontStyle: '900',
        color: '#ffffff',
        resolution: 2,
      })
      .setOrigin(0.5);

    const sub = this.scene.add
      .text(w / 2, my + 172, reasonMap[snap.win.reason], {
        fontFamily: UITheme.fontBody,
        fontSize: '28px',
        color: UITheme.textMuted,
        resolution: 2,
      })
      .setOrigin(0.5);

    root.add([bg, panel, badge, title, sub]);

    const cols = Math.min(5, snap.actors.length);
    const cellW = Math.min(255, (mw - 96) / Math.max(1, cols));

    snap.actors.forEach((act, idx) => {
      const row = Math.floor(idx / 5);
      const col = idx % 5;
      const rowCount = Math.min(5, snap.actors.length - row * 5);
      const startX = w / 2 - ((rowCount - 1) * cellW) / 2;
      const cx = startX + col * cellW;
      const cy = my + 345 + row * 225;

      const key = ensureOperativeTextures(this.scene, act.trueLook);
      const roleId = act.revealedRole ?? 'operative';
      const rDef = ROLES[roleId];
      const sp = this.scene.add.sprite(cx, cy, key, 'idle_0').setScale(2.75);
      sp.play(operativeAnimKey(key, isEclipseTeam(roleId) ? 'parasite' : winner === 'crew' ? 'dance' : 'idle'));

      const nLbl = this.scene.add
        .text(cx, cy + 72, act.name, {
          fontFamily: UITheme.fontBody,
          fontSize: '24px',
          fontStyle: '700',
          color: '#f8fafc',
          resolution: 2,
        })
        .setOrigin(0.5);

      const rLbl = this.scene.add
        .text(cx, cy + 102, rDef.name, {
          fontFamily: UITheme.fontMono,
          fontSize: '16px',
          fontStyle: '700',
          color: rDef.color,
          resolution: 2,
        })
        .setOrigin(0.5);

      root.add([sp, nLbl, rLbl]);
    });

    if (isHost) {
      root.add(
        createSciFiButton(this.scene, {
          x: w / 2 - 200,
          y: my + mh - 74,
          w: 350,
          h: 74,
          label: 'TORNA IN LOBBY',
          accent: UITheme.borderCyan,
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
        y: my + mh - 74,
        w: 350,
        h: 74,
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
}
