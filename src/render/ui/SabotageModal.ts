import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { BLACKOUT_VISION_MUL } from '../../config';
import { MAPS } from '../../content/maps';
import type { PublicSnapshot } from '../../game/state';
import { GameSession } from '../../net/session';
import type { SabotageKind } from '../../types';
import { createModalCloseButton, createSciFiButton, Css, drawSciFiPanel, uiText, UITheme } from './Theme';
import { isCompactScreen, uiFontSize } from '../viewport';

type TriggerRow = { btn: Phaser.GameObjects.Container; badge: Phaser.GameObjects.Text };

/** Italian display names of the sabotage kinds (never show the raw ids). */
export const SABOTAGE_NAMES: Record<SabotageKind, string> = {
  blackout: 'BLACKOUT OTTICO',
  meltdown: 'COLLASSO CRITICO',
  comms: 'JAMMING COMUNICAZIONI',
};

const SAB_OPTIONS: { kind: SabotageKind; name: string; desc: string }[] = [
  { kind: 'blackout', name: 'BLACKOUT OTTICO', desc: `Riduce fino al ${Math.round((1 - BLACKOUT_VISION_MUL) * 100)}% la visuale dell’equipaggio` },
  { kind: 'meltdown', name: 'COLLASSO CRITICO (42s)', desc: 'Vittoria immediata se non viene disinnescato' },
  { kind: 'comms', name: 'JAMMING COMUNICAZIONI', desc: 'Oscura task, progresso e telecamere/sensori' },
];

export class SabotageModal {
  private readonly scene: Phaser.Scene;
  private root: Phaser.GameObjects.Container | null = null;
  private trigger: { sub: Phaser.GameObjects.Text; rows: TriggerRow[]; key: string } | null = null;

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
    this.trigger = null;
  }

  /** True while the Eclipse sabotage picker (not a repair console) is open. */
  isTriggerMenuOpen(): boolean {
    return this.root !== null && this.trigger !== null;
  }

  openTriggerMenu(
    snap: PublicSnapshot,
    onTriggerSabotage: (kind: SabotageKind) => void,
    onCloseDoors: (roomId: string) => void,
  ): void {
    this.close();
    const { width: w, height: h } = this.scene.scale;
    const map = MAPS[snap.mapId];

    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(2250);
    this.root = root;

    const backdrop = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x04020a, 0.78).setInteractive();
    backdrop.on('pointerdown', () => this.close());

    const doorRoomIds = [...new Set(map.doors.map((d) => d.roomId))];
    // phones: two wide columns, so full room names stay legible at the enlarged font
    const doorCols = isCompactScreen()
      ? Math.min(2, Math.max(1, doorRoomIds.length))
      : doorRoomIds.length <= 4
        ? Math.max(1, doorRoomIds.length)
        : Math.ceil(doorRoomIds.length / 2);
    const doorRows = Math.ceil(doorRoomIds.length / doorCols);
    const doorBtnH = doorRows > 1 ? 64 : 72;

    const mw = Math.min(1040, w - 48);
    const mh = Math.min(h - 32, 518 + doorRows * (doorBtnH + 12));
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.scene.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCrimson, 0.98);
    const blocker = this.scene.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const title = uiText(this.scene, mx + 36, my + 28, 'RETE DI SABOTAGGIO // PROTOCOLLO ECLISSI', 'h1', {
      size: 28,
      color: UITheme.crimson,
    });
    const closeBtn = createModalCloseButton(this.scene, mx + mw - 24, my + 50, () => this.close());
    const maxTitleW = mw - 72 - (closeBtn.getBounds().width + 24);
    if (title.width > maxTitleW) title.setScale(maxTitleW / title.width);

    const sub = uiText(this.scene, mx + 36, my + 74, '', 'body', { size: 20, fontFamily: UITheme.fontMono });

    root.add([backdrop, blocker, panel, title, sub, closeBtn]);

    const optionRows: TriggerRow[] = [];
    SAB_OPTIONS.forEach((opt, i) => {
      const y = my + 170 + i * 102;
      const btn = createSciFiButton(this.scene, {
        x: mx + mw / 2,
        y,
        w: mw - 76,
        h: 84,
        label: opt.name,
        sublabel: opt.desc,
        accent: UITheme.borderCrimson,
        fontSize: 22,
        align: 'left',
        onClick: () => {
          // Read the LIVE state: the cooldown may have ended since the menu was opened.
          const live = GameSession.latestSnapshot;
          if (!live || live.activeSabotage || live.sabotageCooldown > 0) {
            SoundEngine.playSfx('task_fail');
            return;
          }
          SoundEngine.playSfx('ui_click');
          onTriggerSabotage(opt.kind);
          this.close();
        },
      });
      const badge = uiText(this.scene, mx + mw - 64, y, '', 'h3', { size: 22, color: UITheme.amber }).setOrigin(1, 0.5);
      root.add([btn, badge]);
      optionRows.push({ btn, badge });
    });

    const doorLblY = my + 170 + SAB_OPTIONS.length * 102 - 26;
    const doorLbl = uiText(this.scene, mx + 38, doorLblY, 'SIGILLA PARATIE STAGNE (10 SECONDI):', 'label', {
      size: 19,
      color: UITheme.textMuted,
    });
    root.add(doorLbl);

    const colW = (mw - 76) / doorCols;
    doorRoomIds.forEach((rid, idx) => {
      const rm = map.rooms.find((r) => r.id === rid);
      const row = Math.floor(idx / doorCols);
      const col = idx % doorCols;
      const inRow = Math.min(doorCols, doorRoomIds.length - row * doorCols);
      const rowOffset = ((doorCols - inRow) * colW) / 2;
      const b = createSciFiButton(this.scene, {
        x: mx + 38 + rowOffset + colW * (col + 0.5),
        y: doorLblY + 44 + doorBtnH / 2 + row * (doorBtnH + 12),
        w: colW - 16,
        h: doorBtnH,
        // Full room name: the button shrinks a long name to fit instead of cutting it.
        label: (rm?.name ?? rid).toUpperCase(),
        icon: 'door',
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

    this.trigger = { sub, rows: optionRows, key: '' };
    this.refresh(snap);
  }

  /** Live cooldown / state update for the open sabotage picker (called every HUD frame). */
  refresh(snap: PublicSnapshot): void {
    const t = this.trigger;
    if (!this.root || !t) return;
    const active = snap.activeSabotage?.kind ?? null;
    const cd = active ? 0 : Math.max(0, Math.ceil(snap.sabotageCooldown));
    const key = `${active ?? ''}|${cd}`;
    if (key === t.key) return;
    t.key = key;
    const ready = !active && cd <= 0;
    t.sub
      .setText(
        active
          ? `SABOTAGGIO GIÀ IN CORSO: ${SABOTAGE_NAMES[active]}`
          : cd > 0
            ? `RICARICA SABOTAGGIO SISTEMI: ${cd}s`
            : 'SISTEMI VULNERABILI — SELEZIONA BERSAGLIO',
      )
      .setColor(ready ? Css.success : UITheme.amber);
    for (const row of t.rows) {
      row.btn.setAlpha(ready ? 1 : 0.42);
      row.badge.setText(active ? 'IN CORSO' : cd > 0 ? `${cd}s` : '').setVisible(!ready);
    }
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
      fontSize: `${uiFontSize(26)}px`,
      fontStyle: '900',
      color: UITheme.amber,
      resolution: 2,
    });

    const closeBtn = createModalCloseButton(this.scene, mx + mw - 24, my + 50, () => this.close());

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
            fontSize: `${uiFontSize(22)}px`,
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
          fontSize: `${uiFontSize(22)}px`,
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
            fontSize: `${uiFontSize(20)}px`,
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
