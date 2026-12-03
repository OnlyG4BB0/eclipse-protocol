import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { MAPS } from '../../content/maps';
import type { MapId, SabotageKind } from '../../types';
import { createSciFiButton, drawSciFiPanel, UITheme } from './Theme';

export class SabotageModal {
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

  /** Tactical Sabotage & Door Seal Menu for Eclipse Team. */
  openTriggerMenu(
    mapId: MapId,
    sabotageCooldown: number,
    activeSabotage: SabotageKind | null,
    onTriggerSabotage: (kind: SabotageKind) => void,
    onCloseDoors: (roomId: string) => void,
  ): void {
    this.close();
    const { width: w, height: h } = this.scene.scale;
    const map = MAPS[mapId];

    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(2250);
    this.root = root;

    const backdrop = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x04020a, 0.76).setInteractive();
    backdrop.on('pointerdown', () => this.close());

    const mw = Math.min(620, w - 36);
    const mh = Math.min(410, h - 36);
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.scene.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCrimson, 0.97);
    const blocker = this.scene.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const title = this.scene.add.text(mx + 22, my + 18, 'RETE DI SABOTAGGIO // PROTOCOLLO ECLISSI', {
      fontFamily: UITheme.fontDisplay,
      fontSize: '18px',
      fontStyle: '800',
      color: UITheme.crimson,
    });

    const cdStatus =
      activeSabotage !== null
        ? `SABOTAGGIO GIÀ IN CORSO: ${activeSabotage.toUpperCase()}`
        : sabotageCooldown > 0
          ? `RICARICA SABOTAGGIO SISTEMI: ${Math.ceil(sabotageCooldown)}s`
          : 'SISTEMI VULNERABILI — SELEZIONA BERSAGLIO';

    const sub = this.scene.add.text(mx + 22, my + 44, cdStatus, {
      fontFamily: UITheme.fontMono,
      fontSize: '13px',
      color: sabotageCooldown > 0 || activeSabotage ? UITheme.amber : '#38ef7d',
    });

    const closeBtn = createSciFiButton(this.scene, {
      x: mx + mw - 42,
      y: my + 30,
      w: 56,
      h: 34,
      label: 'ESC',
      accent: UITheme.borderCrimson,
      fontSize: 12,
      onClick: () => this.close(),
    });

    root.add([backdrop, blocker, panel, title, sub, closeBtn]);

    const sabOptions: { kind: SabotageKind; name: string; desc: string }[] = [
      { kind: 'blackout', name: 'BLACKOUT OTTICO', desc: 'Riduce del 65% la visuale dell’equipaggio' },
      { kind: 'meltdown', name: 'COLLASSO CRITICO (42s)', desc: 'Vittoria immediata se non viene disinnescato' },
      { kind: 'comms', name: 'JAMMING COMUNICAZIONI', desc: 'Oscura task, progresso e telecamere/sensori' },
    ];

    sabOptions.forEach((opt, i) => {
      const btn = createSciFiButton(this.scene, {
        x: mx + mw / 2,
        y: my + 105 + i * 60,
        w: mw - 48,
        h: 50,
        label: opt.name,
        sublabel: opt.desc,
        accent: UITheme.borderCrimson,
        fontSize: 14,
        onClick: () => {
          if (activeSabotage || sabotageCooldown > 0) {
            SoundEngine.playSfx('task_fail');
            return;
          }
          SoundEngine.playSfx('ui_click');
          onTriggerSabotage(opt.kind);
          this.close();
        },
      });
      root.add(btn);
    });

    // Door sealing buttons
    const doorRoomIds = [...new Set(map.doors.map((d) => d.roomId))];
    const doorLbl = this.scene.add.text(mx + 24, my + 286, 'SIGILLA PARATIE STAGNE (10 SECONDI):', {
      fontFamily: UITheme.fontMono,
      fontSize: '12px',
      fontStyle: '700',
      color: UITheme.textMuted,
    });
    root.add(doorLbl);

    const colW = (mw - 48) / Math.max(1, doorRoomIds.length);
    doorRoomIds.forEach((rid, idx) => {
      const rm = map.rooms.find((r) => r.id === rid);
      const b = createSciFiButton(this.scene, {
        x: mx + 24 + colW * (idx + 0.5),
        y: my + 340,
        w: colW - 10,
        h: 44,
        label: (rm?.name ?? rid).slice(0, 14).toUpperCase(),
        accent: UITheme.borderViolet,
        fontSize: 11,
        onClick: () => {
          SoundEngine.playSfx('door_slam');
          onCloseDoors(rid);
          this.close();
        },
      });
      root.add(b);
    });
  }

  /** Interactive Sabotage Repair Console for Crewmates (or bluffing Parasites!). */
  openRepairConsole(kind: SabotageKind, onFixed: () => void): void {
    this.close();
    const { width: w, height: h } = this.scene.scale;
    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(2250);
    this.root = root;

    const backdrop = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x03050c, 0.78).setInteractive();
    backdrop.on('pointerdown', () => this.close());

    const mw = Math.min(500, w - 40);
    const mh = 340;
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.scene.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderAmber, 0.98);
    const blocker = this.scene.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const titles: Record<SabotageKind, string> = {
      blackout: 'RIPRISTINO INTERRUTTORI DI POTENZA',
      meltdown: 'DISINNESCO D’EMERGENZA DEL NUCLEO',
      comms: 'RICALIBRAZIONE PORTANTE COMMS',
    };

    const title = this.scene.add.text(mx + 22, my + 20, titles[kind], {
      fontFamily: UITheme.fontDisplay,
      fontSize: '17px',
      fontStyle: '800',
      color: UITheme.amber,
    });

    const closeBtn = createSciFiButton(this.scene, {
      x: mx + mw - 42,
      y: my + 30,
      w: 56,
      h: 34,
      label: 'ESC',
      accent: UITheme.borderCrimson,
      fontSize: 12,
      onClick: () => this.close(),
    });

    const body = this.scene.add.container(w / 2, h / 2 + 24);
    root.add([backdrop, blocker, panel, title, closeBtn, body]);

    if (kind === 'blackout') {
      const states = [false, true, false, false, true];
      states.forEach((_, idx) => {
        const bx = -140 + idx * 70;
        const sw = this.scene.add
          .rectangle(bx, 0, 48, 96, states[idx] ? 0x10b981 : 0x334155, 1)
          .setStrokeStyle(2, 0x94a3b8, 1)
          .setInteractive({ useHandCursor: true });
        const lbl = this.scene.add
          .text(bx, 68, states[idx] ? 'ON' : 'OFF', {
            fontFamily: UITheme.fontMono,
            fontSize: '13px',
            color: '#ffffff',
          })
          .setOrigin(0.5);

        sw.on('pointerdown', () => {
          states[idx] = !states[idx];
          sw.setFillStyle(states[idx] ? 0x10b981 : 0x334155, 1);
          lbl.setText(states[idx] ? 'ON' : 'OFF');
          SoundEngine.playSfx('task_tick');
          if (states.every(Boolean)) {
            SoundEngine.playSfx('sabotage_fix');
            this.close();
            onFixed();
          }
        });
        body.add([sw, lbl]);
      });
    } else {
      // Rapid 3-lock emergency override stabilization
      let locks = 0;
      const info = this.scene.add
        .text(0, -76, 'ATTIVA I 3 BLOCCHI MAGNETICI DI SICUREZZA', {
          fontFamily: UITheme.fontMono,
          fontSize: '14px',
          color: '#f8fafc',
        })
        .setOrigin(0.5);
      body.add(info);

      for (let i = 0; i < 3; i++) {
        let engaged = false;
        const bx = -130 + i * 130;
        const pad = this.scene.add
          .circle(bx, 12, 38, 0x7f1d1d, 0.95)
          .setStrokeStyle(3, 0xff2a6d, 1)
          .setInteractive({ useHandCursor: true });
        const pTxt = this.scene.add
          .text(bx, 12, `LOCK ${i + 1}`, {
            fontFamily: UITheme.fontDisplay,
            fontSize: '12px',
            fontStyle: '800',
            color: '#ffffff',
          })
          .setOrigin(0.5);

        pad.on('pointerdown', () => {
          if (engaged) return;
          engaged = true;
          locks++;
          pad.setFillStyle(0x059669, 1).setStrokeStyle(3, 0x38ef7d, 1);
          SoundEngine.playSfx('task_tick');
          if (locks >= 3) {
            SoundEngine.playSfx('sabotage_fix');
            this.close();
            onFixed();
          }
        });
        body.add([pad, pTxt]);
      }
    }
  }
}
