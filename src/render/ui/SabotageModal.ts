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

    const backdrop = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x04020a, 0.78).setInteractive();
    backdrop.on('pointerdown', () => this.close());

    const mw = 1040;
    const mh = 680;
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.scene.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCrimson, 0.98);
    const blocker = this.scene.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const title = this.scene.add.text(mx + 36, my + 28, 'RETE DI SABOTAGGIO // PROTOCOLLO ECLISSI', {
      fontFamily: UITheme.fontDisplay,
      fontSize: '28px',
      fontStyle: '900',
      color: UITheme.crimson,
      resolution: 2,
    });

    const cdStatus =
      activeSabotage !== null
        ? `SABOTAGGIO GIÀ IN CORSO: ${activeSabotage.toUpperCase()}`
        : sabotageCooldown > 0
          ? `RICARICA SABOTAGGIO SISTEMI: ${Math.ceil(sabotageCooldown)}s`
          : 'SISTEMI VULNERABILI — SELEZIONA BERSAGLIO';

    const sub = this.scene.add.text(mx + 36, my + 70, cdStatus, {
      fontFamily: UITheme.fontMono,
      fontSize: '20px',
      color: sabotageCooldown > 0 || activeSabotage ? UITheme.amber : '#38ef7d',
      resolution: 2,
    });

    const closeBtn = createSciFiButton(this.scene, {
      x: mx + mw - 72,
      y: my + 50,
      w: 96,
      h: 54,
      label: 'ESC',
      accent: UITheme.borderCrimson,
      fontSize: 18,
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
        y: my + 170 + i * 102,
        w: mw - 76,
        h: 84,
        label: opt.name,
        sublabel: opt.desc,
        accent: UITheme.borderCrimson,
        fontSize: 22,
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

    const doorRoomIds = [...new Set(map.doors.map((d) => d.roomId))];
    const doorLbl = this.scene.add.text(mx + 38, my + 485, 'SIGILLA PARATIE STAGNE (10 SECONDI):', {
      fontFamily: UITheme.fontMono,
      fontSize: '19px',
      fontStyle: '700',
      color: UITheme.textMuted,
      resolution: 2,
    });
    root.add(doorLbl);

    const colW = (mw - 76) / Math.max(1, doorRoomIds.length);
    doorRoomIds.forEach((rid, idx) => {
      const rm = map.rooms.find((r) => r.id === rid);
      const b = createSciFiButton(this.scene, {
        x: mx + 38 + colW * (idx + 0.5),
        y: my + 575,
        w: colW - 16,
        h: 72,
        label: (rm?.name ?? rid).slice(0, 14).toUpperCase(),
        accent: UITheme.borderViolet,
        fontSize: 17,
        onClick: () => {
          SoundEngine.playSfx('door_slam');
          onCloseDoors(rid);
          this.close();
        },
      });
      root.add(b);
    });
  }

  openRepairConsole(kind: SabotageKind, onFixed: () => void): void {
    this.close();
    const { width: w, height: h } = this.scene.scale;
    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(2250);
    this.root = root;

    const backdrop = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x03050c, 0.8).setInteractive();
    backdrop.on('pointerdown', () => this.close());

    const mw = 840;
    const mh = 560;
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

    const title = this.scene.add.text(mx + 36, my + 32, titles[kind], {
      fontFamily: UITheme.fontDisplay,
      fontSize: '26px',
      fontStyle: '900',
      color: UITheme.amber,
      resolution: 2,
    });

    const closeBtn = createSciFiButton(this.scene, {
      x: mx + mw - 72,
      y: my + 50,
      w: 96,
      h: 54,
      label: 'ESC',
      accent: UITheme.borderCrimson,
      fontSize: 18,
      onClick: () => this.close(),
    });

    const body = this.scene.add.container(w / 2, h / 2 + 36);
    root.add([backdrop, blocker, panel, title, closeBtn, body]);

    if (kind === 'blackout') {
      const states = [false, true, false, false, true];
      states.forEach((_, idx) => {
        const bx = -240 + idx * 120;
        const sw = this.scene.add
          .rectangle(bx, 0, 84, 165, states[idx] ? 0x10b981 : 0x334155, 1)
          .setStrokeStyle(3, 0x94a3b8, 1)
          .setInteractive({ useHandCursor: true });
        const lbl = this.scene.add
          .text(bx, 118, states[idx] ? 'ON' : 'OFF', {
            fontFamily: UITheme.fontMono,
            fontSize: '22px',
            fontStyle: '700',
            color: '#ffffff',
            resolution: 2,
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
      let locks = 0;
      const info = this.scene.add
        .text(0, -135, 'ATTIVA I 3 BLOCCHI MAGNETICI DI SICUREZZA', {
          fontFamily: UITheme.fontMono,
          fontSize: '22px',
          color: '#f8fafc',
          resolution: 2,
        })
        .setOrigin(0.5);
      body.add(info);

      for (let i = 0; i < 3; i++) {
        let engaged = false;
        const bx = -220 + i * 220;
        const pad = this.scene.add
          .circle(bx, 22, 66, 0x7f1d1d, 0.96)
          .setStrokeStyle(5, 0xff2a6d, 1)
          .setInteractive({ useHandCursor: true });
        const pTxt = this.scene.add
          .text(bx, 22, `LOCK ${i + 1}`, {
            fontFamily: UITheme.fontDisplay,
            fontSize: '20px',
            fontStyle: '900',
            color: '#ffffff',
            resolution: 2,
          })
          .setOrigin(0.5);

        pad.on('pointerdown', () => {
          if (engaged) return;
          engaged = true;
          locks++;
          pad.setFillStyle(0x059669, 1).setStrokeStyle(5, 0x38ef7d, 1);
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
