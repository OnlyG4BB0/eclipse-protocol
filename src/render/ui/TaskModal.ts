import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { TASK_TEMPLATES } from '../../content/tasks';
import type { TaskKind } from '../../types';
import { createModalCloseButton, createSciFiButton, drawSciFiPanel, UITheme } from './Theme';
import { uiFontSize } from '../viewport';

export class TaskModal {
  private readonly scene: Phaser.Scene;
  private root: Phaser.GameObjects.Container | null = null;
  private selectedWireLeft: number | null = null;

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
    this.selectedWireLeft = null;
  }

  open(taskId: string, kind: TaskKind, onComplete: (taskId: string) => void, onCancel: () => void): void {
    this.close();
    const { width: w, height: h } = this.scene.scale;
    const tpl = TASK_TEMPLATES[kind];

    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(2200);
    this.root = root;

    const backdrop = this.scene.add
      .rectangle(w / 2, h / 2, w, h, 0x03050c, 0.76)
      .setInteractive();
    backdrop.on('pointerdown', () => {
      SoundEngine.playSfx('ui_back');
      this.close();
      onCancel();
    });

    const mw = 920;
    const mh = 660;
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.scene.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCyan, 0.98);
    const blocker = this.scene.add.rectangle(w / 2, h / 2, mw, mh, 0x000000, 0).setInteractive();

    const title = this.scene.add.text(mx + 38, my + 28, tpl.title.toUpperCase(), {
      fontFamily: UITheme.fontDisplay,
      fontSize: `${uiFontSize(28)}px`,
      fontStyle: '900',
      color: UITheme.cyan,
      resolution: 2,
    });
    const sub = this.scene.add.text(mx + 38, my + 68, tpl.subtitle, {
      fontFamily: UITheme.fontBody,
      fontSize: `${uiFontSize(23)}px`,
      fontStyle: '600',
      color: UITheme.textMuted,
      resolution: 2,
    });

    const closeBtn = createModalCloseButton(this.scene, mx + mw - 24, my + 50, () => {
      SoundEngine.playSfx('ui_back');
      this.close();
      onCancel();
    });

    const body = this.scene.add.container(mx + mw / 2, my + mh / 2 + 36);
    root.add([backdrop, blocker, panel, title, sub, closeBtn, body]);

    const succeed = (): void => {
      SoundEngine.playSfx('task_done');
      const okBanner = this.scene.add
        .text(0, 0, '✓ PROTOCOLLO COMPLETATO', {
          fontFamily: UITheme.fontDisplay,
          fontSize: `${uiFontSize(36)}px`,
          fontStyle: '900',
          color: '#38ef7d',
          backgroundColor: 'rgba(6, 18, 28, 0.96)',
          padding: { x: 28, y: 16 },
          resolution: 2,
        })
        .setOrigin(0.5);
      body.add(okBanner);
      this.scene.time.delayedCall(460, () => {
        this.close();
        onComplete(taskId);
      });
    };

    switch (kind) {
      case 'wires':
        this.buildWiresGame(body, succeed);
        break;
      case 'oscilloscope':
        this.buildOscilloscopeGame(body, succeed);
        break;
      case 'keypad':
        this.buildKeypadGame(body, succeed);
        break;
      case 'biopurge':
        this.buildBioPurgeGame(body, succeed);
        break;
      case 'hexshield':
        this.buildHexShieldGame(body, succeed);
        break;
      case 'medscan':
        this.buildMedScanGame(body, succeed);
        break;
    }
  }

  private buildWiresGame(body: Phaser.GameObjects.Container, onWin: () => void): void {
    const colors = [0x00f5d4, 0xff2a6d, 0xffb703, 0xa855f7];
    const rightOrder = [...colors].sort(() => Math.random() - 0.5);
    const connected = new Set<number>();
    const cableGfx = this.scene.add.graphics();
    body.add(cableGfx);

    const leftNodes: Phaser.GameObjects.Arc[] = [];
    const redrawCables = (): void => {
      cableGfx.clear();
      for (const idx of connected) {
        const col = colors[idx]!;
        const rIdx = rightOrder.indexOf(col);
        const ly = -150 + idx * 100;
        const ry = -150 + rIdx * 100;
        cableGfx.lineStyle(10, col, 0.95);
        cableGfx.lineBetween(-290, ly, 290, ry);
      }
    };

    colors.forEach((col, i) => {
      const ly = -150 + i * 100;
      const lBtn = this.scene.add
        .circle(-290, ly, 31, col, 0.95)
        .setStrokeStyle(4, 0xffffff, 0.65)
        .setInteractive({ useHandCursor: true });
      leftNodes.push(lBtn);

      lBtn.on('pointerdown', () => {
        if (connected.has(i)) return;
        this.selectedWireLeft = i;
        leftNodes.forEach((n, idx) => n.setScale(idx === i ? 1.24 : 1));
        SoundEngine.playSfx('task_tick');
      });
      body.add(lBtn);
    });

    rightOrder.forEach((col, rIdx) => {
      const ry = -150 + rIdx * 100;
      const rBtn = this.scene.add
        .circle(290, ry, 31, col, 0.95)
        .setStrokeStyle(4, 0xffffff, 0.65)
        .setInteractive({ useHandCursor: true });

      rBtn.on('pointerdown', () => {
        if (this.selectedWireLeft === null) return;
        const leftColor = colors[this.selectedWireLeft]!;
        if (leftColor === col) {
          connected.add(this.selectedWireLeft);
          leftNodes[this.selectedWireLeft]?.setScale(1);
          this.selectedWireLeft = null;
          SoundEngine.playSfx('task_tick');
          redrawCables();
          if (connected.size === colors.length) onWin();
        } else {
          SoundEngine.playSfx('task_fail');
        }
      });
      body.add(rBtn);
    });
  }

  private buildOscilloscopeGame(body: Phaser.GameObjects.Container, onWin: () => void): void {
    const targetFreq = 1 + Math.floor(Math.random() * 4);
    const targetAmp = 2 + Math.floor(Math.random() * 3);
    let curFreq = targetFreq === 2 ? 4 : 2;
    let curAmp = targetAmp === 3 ? 1 : 3;
    let solved = false;

    const screen = this.scene.add.graphics();
    body.add(screen);

    const drawWaves = (): void => {
      screen.clear();
      screen.fillStyle(0x060c1a, 1);
      screen.fillRoundedRect(-350, -195, 700, 260, 10);
      screen.lineStyle(2, 0x1e293b, 1);
      screen.strokeRoundedRect(-350, -195, 700, 260, 10);

      screen.lineStyle(4, 0xffb703, 0.65);
      screen.beginPath();
      for (let x = -330; x <= 330; x += 6) {
        const y = -65 + Math.sin(((x + 330) / 660) * Math.PI * 2 * targetFreq) * (targetAmp * 22);
        if (x === -330) screen.moveTo(x, y);
        else screen.lineTo(x, y);
      }
      screen.strokePath();

      screen.lineStyle(5, 0x00f5d4, 1);
      screen.beginPath();
      for (let x = -330; x <= 330; x += 6) {
        const y = -65 + Math.sin(((x + 330) / 660) * Math.PI * 2 * curFreq) * (curAmp * 22);
        if (x === -330) screen.moveTo(x, y);
        else screen.lineTo(x, y);
      }
      screen.strokePath();
    };

    drawWaves();

    const check = (): void => {
      drawWaves();
      SoundEngine.playSfx('task_tick');
      if (!solved && curFreq === targetFreq && curAmp === targetAmp) {
        solved = true;
        onWin();
      }
    };

    body.add([
      createSciFiButton(this.scene, {
        x: -180,
        y: 136,
        w: 300,
        h: 74,
        label: 'FREQUENZA +',
        fontSize: 21,
        onClick: () => {
          curFreq = (curFreq % 4) + 1;
          check();
        },
      }),
      createSciFiButton(this.scene, {
        x: 180,
        y: 136,
        w: 300,
        h: 74,
        label: 'AMPIEZZA +',
        accent: UITheme.borderAmber,
        fontSize: 21,
        onClick: () => {
          curAmp = (curAmp % 4) + 1;
          check();
        },
      }),
    ]);
  }

  private buildKeypadGame(body: Phaser.GameObjects.Container, onWin: () => void): void {
    const seq: number[] = [];
    while (seq.length < 4) {
      const r = Math.floor(Math.random() * 9);
      if (!seq.includes(r)) seq.push(r);
    }
    let step = 0;

    const hint = this.scene.add
      .text(0, -195, `SEQUENZA: ${seq.map((n) => n + 1).join('  -  ')}`, {
        fontFamily: UITheme.fontMono,
        fontSize: `${uiFontSize(28)}px`,
        fontStyle: '700',
        color: '#ffb703',
        resolution: 2,
      })
      .setOrigin(0.5);
    body.add(hint);

    for (let i = 0; i < 9; i++) {
      const col = (i % 3) - 1;
      const row = Math.floor(i / 3) - 1;
      const bx = col * 134;
      const by = row * 108 + 14;

      const tile = this.scene.add
        .rectangle(bx, by, 110, 88, 0x16223b, 0.96)
        .setStrokeStyle(3, 0x2d436e, 1)
        .setInteractive({ useHandCursor: true });
      const lbl = this.scene.add
        .text(bx, by, `${i + 1}`, {
          fontFamily: UITheme.fontDisplay,
          fontSize: `${uiFontSize(34)}px`,
          fontStyle: '900',
          color: '#eef6ff',
          resolution: 2,
        })
        .setOrigin(0.5);

      tile.on('pointerdown', () => {
        if (seq[step] === i) {
          tile.setFillStyle(0x0d9488, 1);
          SoundEngine.playSfx('task_tick');
          step++;
          if (step >= seq.length) onWin();
        } else {
          step = 0;
          SoundEngine.playSfx('task_fail');
        }
      });

      body.add([tile, lbl]);
    }
  }

  private buildBioPurgeGame(body: Phaser.GameObjects.Container, onWin: () => void): void {
    const chamber = this.scene.add
      .rectangle(0, -10, 680, 380, 0x07131c, 0.97)
      .setStrokeStyle(3, 0x38ef7d, 0.75);
    body.add(chamber);

    let remaining = 6;
    for (let i = 0; i < 6; i++) {
      const sx = -250 + Math.random() * 500;
      const sy = -135 + Math.random() * 255;
      const spore = this.scene.add
        .circle(sx, sy, 34, 0xff2a6d, 0.92)
        .setStrokeStyle(4, 0xc084fc, 1)
        .setInteractive({ useHandCursor: true });

      this.scene.tweens.add({
        targets: spore,
        x: sx + (Math.random() - 0.5) * 65,
        y: sy + (Math.random() - 0.5) * 65,
        duration: 850 + Math.random() * 500,
        yoyo: true,
        repeat: -1,
      });

      spore.on('pointerdown', () => {
        spore.disableInteractive();
        SoundEngine.playSfx('task_tick');
        this.scene.tweens.add({
          targets: spore,
          scale: 0,
          alpha: 0,
          duration: 150,
          onComplete: () => {
            spore.destroy();
            remaining--;
            if (remaining === 0) onWin();
          },
        });
      });

      body.add(spore);
    }
  }

  private buildHexShieldGame(body: Phaser.GameObjects.Container, onWin: () => void): void {
    const coords: [number, number][] = [
      [0, -116],
      [-114, -58],
      [114, -58],
      [0, 0],
      [-114, 58],
      [114, 58],
      [0, 116],
    ];
    const active = coords.map((_, idx) => idx % 3 === 0);
    let done = false;

    coords.forEach(([cx, cy], idx) => {
      const cell = this.scene.add
        .circle(cx, cy, 46, active[idx] ? 0x00f5d4 : 0x1e293b, 0.92)
        .setStrokeStyle(4, 0x38bdf8, 0.95)
        .setInteractive({ useHandCursor: true });

      cell.on('pointerdown', () => {
        if (done) return;
        active[idx] = !active[idx];
        cell.setFillStyle(active[idx] ? 0x00f5d4 : 0x1e293b, 0.92);
        SoundEngine.playSfx('task_tick');
        if (active.every(Boolean)) {
          done = true;
          onWin();
        }
      });

      body.add(cell);
    });
  }

  private buildMedScanGame(body: Phaser.GameObjects.Container, onWin: () => void): void {
    const frame = this.scene.add
      .rectangle(0, -24, 460, 300, 0x071921, 0.96)
      .setStrokeStyle(3, 0x38ef7d, 0.85);
    const beam = this.scene.add.rectangle(0, -155, 420, 10, 0x38ef7d, 0.95);
    const status = this.scene.add
      .text(0, 165, 'AVVIA SCANSIONE BIOMETRICA', {
        fontFamily: UITheme.fontMono,
        fontSize: `${uiFontSize(22)}px`,
        fontStyle: '700',
        color: '#38ef7d',
        resolution: 2,
      })
      .setOrigin(0.5);

    let started = false;
    const btn = createSciFiButton(this.scene, {
      x: 0,
      y: -24,
      w: 320,
      h: 78,
      label: 'SCANSIONA DNA',
      accent: 0x38ef7d,
      fontSize: 22,
      onClick: () => {
        if (started) return;
        started = true;
        btn.setVisible(false);
        status.setText('ANALISI SPETTRALE IN CORSO... 0%');
        SoundEngine.playSfx('ability');

        this.scene.tweens.add({
          targets: beam,
          y: 105,
          duration: 1150,
          yoyo: true,
          onUpdate: (tw) => {
            const pct = Math.min(100, Math.round(tw.totalProgress * 100));
            status.setText(`ANALISI BIOMETRICA... ${pct}% // NESSUN PARASSITA`);
          },
          onComplete: () => onWin(),
        });
      },
    });

    body.add([frame, beam, status, btn]);
  }
}
