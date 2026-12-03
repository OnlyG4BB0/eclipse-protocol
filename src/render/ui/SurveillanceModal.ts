import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { getSuitColor } from '../../content/cosmetics';
import { MAPS } from '../../content/maps';
import { tileCenter } from '../../game/collision';
import type { PublicSnapshot } from '../../game/state';
import { createSciFiButton, drawSciFiPanel, UITheme } from './Theme';

export class SurveillanceModal {
  private readonly scene: Phaser.Scene;
  private root: Phaser.GameObjects.Container | null = null;
  private dynamicLayer: Phaser.GameObjects.Container | null = null;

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
      this.dynamicLayer = null;
    }
  }

  open(snap: PublicSnapshot, onClose: () => void): void {
    this.close();
    const { width: w, height: h } = this.scene.scale;
    const map = MAPS[snap.mapId];

    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(2220);
    this.root = root;

    const backdrop = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x02040a, 0.78).setInteractive();
    backdrop.on('pointerdown', () => {
      SoundEngine.playSfx('ui_back');
      this.close();
      onClose();
    });

    const mw = Math.min(640, w - 36);
    const mh = Math.min(430, h - 36);
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.scene.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCyan, 0.97);
    const blocker = this.scene.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const title = this.scene.add.text(mx + 22, my + 18, `${map.surveillance.label.toUpperCase()} // LIVE FEED`, {
      fontFamily: UITheme.fontDisplay,
      fontSize: '18px',
      fontStyle: '800',
      color: UITheme.cyan,
    });

    const closeBtn = createSciFiButton(this.scene, {
      x: mx + mw - 42,
      y: my + 30,
      w: 56,
      h: 34,
      label: 'ESC',
      accent: UITheme.borderCrimson,
      fontSize: 12,
      onClick: () => {
        SoundEngine.playSfx('ui_back');
        this.close();
        onClose();
      },
    });

    this.dynamicLayer = this.scene.add.container(mx, my);
    root.add([backdrop, blocker, panel, title, closeBtn, this.dynamicLayer]);
    this.refresh(snap, mw, mh);
  }

  refresh(snap: PublicSnapshot, mw?: number, mh?: number): void {
    if (!this.root || !this.dynamicLayer) return;
    const { width: sw, height: sh } = this.scene.scale;
    const w = mw ?? Math.min(640, sw - 36);
    const h = mh ?? Math.min(430, sh - 36);

    this.dynamicLayer.removeAll(true);
    const map = MAPS[snap.mapId];

    if (snap.activeSabotage?.kind === 'comms') {
      const err = this.scene.add
        .text(w / 2, h / 2, '⚠ SEGNALE INTERROTTO DA JAMMING COMUNICAZIONI', {
          fontFamily: UITheme.fontMono,
          fontSize: '16px',
          fontStyle: '700',
          color: UITheme.crimson,
        })
        .setOrigin(0.5);
      this.dynamicLayer.add(err);
      return;
    }

    if (map.surveillance.kind === 'cctv') {
      // 2x2 Live Optical Radar Feeds for HELIOS-IX!
      const padX = 22;
      const padY = 62;
      const cw = (w - padX * 2 - 16) / 2;
      const ch = (h - padY - 22 - 14) / 2;

      map.cameras.forEach((cam, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const fx = padX + col * (cw + 16);
        const fy = padY + row * (ch + 14);

        const g = this.scene.add.graphics();
        g.fillStyle(0x06101c, 0.96);
        g.fillRoundedRect(fx, fy, cw, ch, 6);
        g.lineStyle(1.5, 0x1e3a5f, 1);
        g.strokeRoundedRect(fx, fy, cw, ch, 6);
        // Crosshair
        g.lineStyle(1, 0x00f5d4, 0.18);
        g.lineBetween(fx + cw / 2 - 16, fy + ch / 2, fx + cw / 2 + 16, fy + ch / 2);
        g.lineBetween(fx + cw / 2, fy + ch / 2 - 16, fx + cw / 2, fy + ch / 2 + 16);

        const camPos = tileCenter(cam.col, cam.row);
        const scale = 0.34;

        // Plot live operatives within camera FOV (240px)
        for (const act of snap.actors) {
          if (!act.alive || act.inVent || act.cloaked) continue;
          const dx = act.x - camPos.x;
          const dy = act.y - camPos.y;
          if (Math.abs(dx) < 230 && Math.abs(dy) < 165) {
            const suitHex = Phaser.Display.Color.HexStringToColor(getSuitColor(act.displayLook.suit).primary).color;
            g.fillStyle(suitHex, 1);
            g.fillCircle(fx + cw / 2 + dx * scale, fy + ch / 2 + dy * scale, 6);
            g.lineStyle(1.5, 0xffffff, 0.8);
            g.strokeCircle(fx + cw / 2 + dx * scale, fy + ch / 2 + dy * scale, 6);
          }
        }
        // Plot corpses in camera FOV!
        for (const body of snap.bodies) {
          const dx = body.x - camPos.x;
          const dy = body.y - camPos.y;
          if (Math.abs(dx) < 230 && Math.abs(dy) < 165) {
            g.fillStyle(0xff2a6d, 1);
            g.fillRect(fx + cw / 2 + dx * scale - 5, fy + ch / 2 + dy * scale - 3, 10, 6);
          }
        }

        const lbl = this.scene.add.text(fx + 10, fy + 8, `● REC  ${cam.name}`, {
          fontFamily: UITheme.fontMono,
          fontSize: '11px',
          fontStyle: '700',
          color: '#38ef7d',
        });
        this.dynamicLayer!.add([g, lbl]);
      });
    } else if (map.surveillance.kind === 'motion_log') {
      // Villa Erebus Laser Sensor Chronological Feed
      const info = this.scene.add.text(24, 58, 'REGISTRAZIONI SENSORI OTTICI (ULTIMI PASSAGGI RILEVATI):', {
        fontFamily: UITheme.fontMono,
        fontSize: '12px',
        color: UITheme.textMuted,
      });
      this.dynamicLayer.add(info);

      if (snap.sensorLogs.length === 0) {
        const empty = this.scene.add
          .text(w / 2, h / 2 + 12, 'Nessun passaggio registrato dai fasci laser.', {
            fontFamily: UITheme.fontBody,
            fontSize: '17px',
            color: UITheme.textDim,
          })
          .setOrigin(0.5);
        this.dynamicLayer.add(empty);
      } else {
        snap.sensorLogs.slice(0, 9).forEach((entry, idx) => {
          const ago = Math.max(0, Math.floor(snap.elapsedSec - entry.timeSec));
          const y = 90 + idx * 34;
          const suit = getSuitColor(entry.suitId);
          const dot = this.scene.add.circle(34, y + 9, 6, Phaser.Display.Color.HexStringToColor(suit.primary).color);
          const line = this.scene.add.text(50, y, `[${ago}s fa]  ${entry.actorName}  →  ${entry.sensorName}`, {
            fontFamily: UITheme.fontMono,
            fontSize: '13px',
            color: '#e2e8f0',
          });
          this.dynamicLayer!.add([dot, line]);
        });
      }
    } else {
      // Abyss-04 Full-Station Bio-Sonar Map!
      const g = this.scene.add.graphics();
      const bx = 34;
      const by = 64;
      const bw = w - 68;
      const bh = h - 90;
      g.fillStyle(0x041521, 0.96);
      g.fillRoundedRect(bx, by, bw, bh, 8);
      g.lineStyle(1.5, 0x00f5d4, 0.55);
      g.strokeRoundedRect(bx, by, bw, bh, 8);

      const sx = bw / (map.cols * 24);
      const sy = bh / (map.rows * 24);

      for (const rm of map.rooms) {
        g.fillStyle(0x0d3b54, 0.65);
        g.fillRoundedRect(bx + rm.col * 24 * sx, by + rm.row * 24 * sy, rm.w * 24 * sx, rm.h * 24 * sy, 3);
      }

      // Anonymous acoustic pings for all living non-vent operatives!
      for (const act of snap.actors) {
        if (!act.alive || act.inVent) continue;
        g.fillStyle(0x00f5d4, 0.95);
        g.fillCircle(bx + act.x * sx, by + act.y * sy, 5);
        g.lineStyle(1, 0x00f5d4, 0.45);
        g.strokeCircle(bx + act.x * sx, by + act.y * sy, 10);
      }
      this.dynamicLayer.add(g);
    }
  }
}
