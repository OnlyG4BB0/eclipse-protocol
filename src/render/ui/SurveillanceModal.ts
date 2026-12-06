import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { CCTV_VIEW_HALF_H, CCTV_VIEW_HALF_W } from '../../config';
import { getSuitColor } from '../../content/cosmetics';
import { MAPS } from '../../content/maps';
import { tileCenter } from '../../game/collision';
import type { PublicSnapshot } from '../../game/state';
import { createModalCloseButton, drawSciFiPanel, UITheme } from './Theme';
import { uiFontSize } from '../viewport';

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

    const backdrop = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x02040a, 0.8).setInteractive();
    backdrop.on('pointerdown', () => {
      SoundEngine.playSfx('ui_back');
      this.close();
      onClose();
    });

    const mw = 1140;
    const mh = 760;
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.scene.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCyan, 0.98);
    const blocker = this.scene.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const title = this.scene.add.text(mx + 36, my + 28, `${map.surveillance.label.toUpperCase()} // LIVE FEED`, {
      fontFamily: UITheme.fontDisplay,
      fontSize: `${uiFontSize(28)}px`,
      fontStyle: '900',
      color: UITheme.cyan,
      resolution: 2,
    });

    const closeBtn = createModalCloseButton(this.scene, mx + mw - 24, my + 50, () => {
      SoundEngine.playSfx('ui_back');
      this.close();
      onClose();
    });

    this.dynamicLayer = this.scene.add.container(mx, my);
    root.add([backdrop, blocker, panel, title, closeBtn, this.dynamicLayer]);
    this.refresh(snap, mw, mh);
  }

  refresh(snap: PublicSnapshot, mw?: number, mh?: number): void {
    if (!this.root || !this.dynamicLayer) return;
    const w = mw ?? 1140;
    const h = mh ?? 760;

    this.dynamicLayer.removeAll(true);
    const map = MAPS[snap.mapId];

    if (snap.activeSabotage?.kind === 'comms') {
      const err = this.scene.add
        .text(w / 2, h / 2, '⚠ SEGNALE INTERROTTO DA JAMMING COMUNICAZIONI', {
          fontFamily: UITheme.fontMono,
          fontSize: `${uiFontSize(24)}px`,
          fontStyle: '700',
          color: UITheme.crimson,
          resolution: 2,
        })
        .setOrigin(0.5);
      this.dynamicLayer.add(err);
      return;
    }

    if (map.surveillance.kind === 'cctv') {
      const padX = 36;
      const padY = 104;
      const cw = (w - padX * 2 - 24) / 2;
      const ch = (h - padY - 36 - 22) / 2;

      map.cameras.forEach((cam, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const fx = padX + col * (cw + 24);
        const fy = padY + row * (ch + 22);

        const g = this.scene.add.graphics();
        g.fillStyle(0x06101c, 0.96);
        g.fillRoundedRect(fx, fy, cw, ch, 10);
        g.lineStyle(2, 0x1e3a5f, 1);
        g.strokeRoundedRect(fx, fy, cw, ch, 10);
        g.lineStyle(1.5, 0x00f5d4, 0.22);
        g.lineBetween(fx + cw / 2 - 24, fy + ch / 2, fx + cw / 2 + 24, fy + ch / 2);
        g.lineBetween(fx + cw / 2, fy + ch / 2 - 24, fx + cw / 2, fy + ch / 2 + 24);

        const camPos = tileCenter(cam.col, cam.row);
        const scale = 0.58;

        for (const act of snap.actors) {
          if (!act.alive || act.inVent || act.cloaked) continue;
          const dx = act.x - camPos.x;
          const dy = act.y - camPos.y;
          if (Math.abs(dx) < CCTV_VIEW_HALF_W && Math.abs(dy) < CCTV_VIEW_HALF_H) {
            const suitHex = Phaser.Display.Color.HexStringToColor(getSuitColor(act.displayLook.suit).primary).color;
            g.fillStyle(suitHex, 1);
            g.fillCircle(fx + cw / 2 + dx * scale, fy + ch / 2 + dy * scale, 10);
            g.lineStyle(2.5, 0xffffff, 0.85);
            g.strokeCircle(fx + cw / 2 + dx * scale, fy + ch / 2 + dy * scale, 10);
          }
        }
        for (const body of snap.bodies) {
          const dx = body.x - camPos.x;
          const dy = body.y - camPos.y;
          if (Math.abs(dx) < CCTV_VIEW_HALF_W && Math.abs(dy) < CCTV_VIEW_HALF_H) {
            g.fillStyle(0xff2a6d, 1);
            g.fillRect(fx + cw / 2 + dx * scale - 9, fy + ch / 2 + dy * scale - 5, 18, 10);
          }
        }

        const lbl = this.scene.add.text(fx + 16, fy + 14, `● REC  ${cam.name}`, {
          fontFamily: UITheme.fontMono,
          fontSize: `${uiFontSize(18)}px`,
          fontStyle: '700',
          color: '#38ef7d',
          resolution: 2,
        });
        this.dynamicLayer!.add([g, lbl]);
      });
    } else if (map.surveillance.kind === 'motion_log') {
      const info = this.scene.add.text(38, 100, 'REGISTRAZIONI SENSORI OTTICI (ULTIMI PASSAGGI RILEVATI):', {
        fontFamily: UITheme.fontMono,
        fontSize: `${uiFontSize(19)}px`,
        color: UITheme.textMuted,
        resolution: 2,
      });
      this.dynamicLayer.add(info);

      if (snap.sensorLogs.length === 0) {
        const empty = this.scene.add
          .text(w / 2, h / 2 + 16, 'Nessun passaggio registrato dai fasci laser.', {
            fontFamily: UITheme.fontBody,
            fontSize: `${uiFontSize(27)}px`,
            color: UITheme.textDim,
            resolution: 2,
          })
          .setOrigin(0.5);
        this.dynamicLayer.add(empty);
      } else {
        snap.sensorLogs.slice(0, 9).forEach((entry, idx) => {
          const ago = Math.max(0, Math.floor(snap.elapsedSec - entry.timeSec));
          const y = 152 + idx * 58;
          const suit = getSuitColor(entry.suitId);
          const dot = this.scene.add.circle(56, y + 14, 10, Phaser.Display.Color.HexStringToColor(suit.primary).color);
          const line = this.scene.add.text(82, y, `[${ago}s fa]  ${entry.actorName}  →  ${entry.sensorName}`, {
            fontFamily: UITheme.fontMono,
            fontSize: `${uiFontSize(21)}px`,
            color: '#e8f1ff',
            resolution: 2,
          });
          this.dynamicLayer!.add([dot, line]);
        });
      }
    } else {
      const g = this.scene.add.graphics();
      const bx = 52;
      const by = 112;
      const bw = w - 104;
      const bh = h - 156;
      g.fillStyle(0x041521, 0.96);
      g.fillRoundedRect(bx, by, bw, bh, 12);
      g.lineStyle(2.5, 0x00f5d4, 0.6);
      g.strokeRoundedRect(bx, by, bw, bh, 12);

      const sx = bw / (map.cols * 24);
      const sy = bh / (map.rows * 24);

      for (const rm of map.rooms) {
        g.fillStyle(0x0d3b54, 0.72);
        g.fillRoundedRect(bx + rm.col * 24 * sx, by + rm.row * 24 * sy, rm.w * 24 * sx, rm.h * 24 * sy, 5);
      }

      for (const act of snap.actors) {
        if (!act.alive || act.inVent) continue;
        g.fillStyle(0x00f5d4, 0.95);
        g.fillCircle(bx + act.x * sx, by + act.y * sy, 9);
        g.lineStyle(2, 0x00f5d4, 0.5);
        g.strokeCircle(bx + act.x * sx, by + act.y * sy, 18);
      }
      this.dynamicLayer.add(g);
    }
  }
}
