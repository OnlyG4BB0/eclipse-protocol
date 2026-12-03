import Phaser from 'phaser';
import { SPRITE_WORLD_SCALE } from '../../config';
import { getVisorColor } from '../../content/cosmetics';
import type { PublicActorView } from '../../game/state';
import type { EmoteId, SuitLook } from '../../types';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
import { UITheme } from '../ui/Theme';

export class ActorView {
  readonly root: Phaser.GameObjects.Container;
  private readonly scene: Phaser.Scene;
  private readonly shadow: Phaser.GameObjects.Ellipse;
  private readonly scanPulseRing: Phaser.GameObjects.Ellipse;
  private readonly medScanRing: Phaser.GameObjects.Ellipse;
  private readonly shieldRing: Phaser.GameObjects.Ellipse;
  private readonly shieldOrb: Phaser.GameObjects.Arc;
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly visorGlow: Phaser.GameObjects.Ellipse;
  private readonly nameLabel: Phaser.GameObjects.Text;
  private readonly badgeLabel: Phaser.GameObjects.Text;
  private readonly emoteBubble: Phaser.GameObjects.Text;

  private baseKey = '';
  private currentLookHash = '';
  private currentAnim = '';
  private targetX = 0;
  private targetY = 0;
  private initializedPos = false;
  private lastFacing: 1 | -1 = 1;
  private wasInVent = false;
  private wasCloaked = false;
  private ventTweening = false;
  private flipBounce = 0;
  private stepTimer = 0;
  private noteTimer = 0;
  private phaseT = Math.random() * 10;

  constructor(scene: Phaser.Scene, initialLook: SuitLook, name: string) {
    this.scene = scene;
    this.baseKey = ensureOperativeTextures(scene, initialLook);
    this.currentLookHash = this.hashLook(initialLook);

    this.shadow = scene.add.ellipse(0, 2, 30, 11, 0x03050a, 0.54);
    this.scanPulseRing = scene.add
      .ellipse(0, 2, 26, 12)
      .setStrokeStyle(2, 0x00f5d4, 0.9)
      .setVisible(false);
    this.medScanRing = scene.add
      .ellipse(0, 2, 42, 18)
      .setStrokeStyle(2, 0x38ef7d, 0.9)
      .setVisible(false);
    this.shieldRing = scene.add
      .ellipse(0, -24, 46, 56)
      .setStrokeStyle(2, 0xa855f7, 0.8)
      .setVisible(false);
    this.shieldOrb = scene.add.circle(24, -24, 3.5, 0xe9d5ff, 0.95).setVisible(false);

    const visorHex = Phaser.Display.Color.HexStringToColor(getVisorColor(initialLook.visor).glow).color;
    this.visorGlow = scene.add.ellipse(4, -30, 24, 14, visorHex, 0.18);

    this.sprite = scene.add
      .sprite(0, 0, `${this.baseKey}_idle_0`)
      .setOrigin(0.5, 0.88)
      .setScale(SPRITE_WORLD_SCALE);

    this.nameLabel = scene.add
      .text(0, -66, name, {
        fontFamily: UITheme.fontBody,
        fontSize: '14px',
        fontStyle: '700',
        color: '#f1f5f9',
        stroke: '#05070f',
        strokeThickness: 4,
        resolution: 2,
      })
      .setOrigin(0.5, 1);

    this.badgeLabel = scene.add
      .text(0, -82, '', {
        fontFamily: UITheme.fontMono,
        fontSize: '10px',
        fontStyle: '700',
        color: '#ff2a6d',
        stroke: '#05070f',
        strokeThickness: 3,
        resolution: 2,
      })
      .setOrigin(0.5, 1)
      .setVisible(false);

    this.emoteBubble = scene.add
      .text(0, -96, '', {
        fontFamily: UITheme.fontDisplay,
        fontSize: '12px',
        fontStyle: '900',
        color: '#00f5d4',
        backgroundColor: 'rgba(6, 12, 26, 0.86)',
        padding: { x: 8, y: 3 },
        resolution: 2,
      })
      .setOrigin(0.5, 1)
      .setVisible(false);

    this.root = scene.add.container(0, 0, [
      this.shadow,
      this.scanPulseRing,
      this.medScanRing,
      this.visorGlow,
      this.sprite,
      this.shieldRing,
      this.shieldOrb,
      this.nameLabel,
      this.badgeLabel,
      this.emoteBubble,
    ]);
  }

  private hashLook(l: SuitLook): string {
    return `${l.suit}|${l.pattern}|${l.visor}|${l.helmet}|${l.neck}|${l.hand}|${l.back}`;
  }

  private playAnim(suffix: string): void {
    const key = `${this.baseKey}_${suffix}`;
    if (this.currentAnim === key) return;
    this.currentAnim = key;
    this.sprite.play(key, true);
  }

  private spawnBurst(color: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const dist = 16 + Math.random() * 22;
      const px = this.scene.add
        .image(this.root.x, this.root.y - 20, 'fx_spark')
        .setTint(color)
        .setDepth(260)
        .setScale(1.2);
      this.scene.tweens.add({
        targets: px,
        x: this.root.x + Math.cos(ang) * dist,
        y: this.root.y - 20 + Math.sin(ang) * dist,
        alpha: 0,
        scale: 0.2,
        duration: 360 + Math.random() * 140,
        ease: 'Quad.easeOut',
        onComplete: () => px.destroy(),
      });
    }
  }

  private updateEmoteVisuals(emote: EmoteId | null, dt: number): void {
    if (!emote) {
      this.emoteBubble.setVisible(false);
      this.scanPulseRing.setVisible(false);
      return;
    }

    const bob = Math.sin(this.phaseT * 10) * 3;
    this.emoteBubble.y = -92 + bob;
    this.emoteBubble.setVisible(true);

    if (emote === 'wave') {
      this.emoteBubble.setText('SALUTO // OK').setColor('#00f5d4');
      this.scanPulseRing.setVisible(false);
    } else if (emote === 'alert') {
      this.emoteBubble.setText('⚠ SOSPETTO!').setColor('#ffb703');
      this.scanPulseRing.setVisible(false);
    } else if (emote === 'dance') {
      this.emoteBubble.setText('♪ ZERO-G ♪').setColor('#c084fc');
      this.scanPulseRing.setVisible(false);
      this.noteTimer += dt;
      if (this.noteTimer >= 0.32) {
        this.noteTimer = 0;
        const note = this.scene.add
          .text(this.root.x + (Math.random() - 0.5) * 26, this.root.y - 54, '♪', {
            fontFamily: UITheme.fontMono,
            fontSize: '14px',
            color: Math.random() > 0.5 ? '#00f5d4' : '#c084fc',
            resolution: 2,
          })
          .setDepth(260);
        this.scene.tweens.add({
          targets: note,
          y: note.y - 26,
          alpha: 0,
          duration: 550,
          onComplete: () => note.destroy(),
        });
      }
    } else if (emote === 'scan') {
      this.emoteBubble.setText('◉ SCANSIONE').setColor('#38ef7d');
      this.scanPulseRing.setVisible(true);
      const prog = (this.phaseT * 1.8) % 1;
      this.scanPulseRing.setScale(0.7 + prog * 2.1).setAlpha(1 - prog);
    }
  }

  sync(
    actor: PublicActorView,
    isLocal: boolean,
    visible: boolean,
    dt: number,
    onFootstep?: (x: number, y: number) => void,
  ): void {
    this.phaseT += dt;

    if (!this.initializedPos || isLocal || Phaser.Math.Distance.Between(this.root.x, this.root.y, actor.x, actor.y) > 96) {
      this.root.setPosition(actor.x, actor.y);
      this.initializedPos = true;
    } else {
      const lerp = Math.min(1, dt * 16);
      this.root.x = Phaser.Math.Linear(this.root.x, actor.x, lerp);
      this.root.y = Phaser.Math.Linear(this.root.y, actor.y, lerp);
    }
    this.targetX = actor.x;
    this.targetY = actor.y;
    this.root.setDepth(100 + this.root.y * 0.1);

    // Mimic Morph VFX Burst whenever displayLook changes dynamically!
    const nextHash = this.hashLook(actor.displayLook);
    if (nextHash !== this.currentLookHash) {
      this.currentLookHash = nextHash;
      this.baseKey = ensureOperativeTextures(this.scene, actor.displayLook);
      this.currentAnim = '';
      const vColor = Phaser.Display.Color.HexStringToColor(getVisorColor(actor.displayLook.visor).glow).color;
      this.visorGlow.setFillStyle(vColor, 0.18);
      if (visible) this.spawnBurst(0xff2a6d, 10);
    }

    // Wraith Cloak transition VFX burst
    if (actor.cloaked !== this.wasCloaked) {
      this.wasCloaked = actor.cloaked;
      if (visible) this.spawnBurst(0xa855f7, 8);
    }

    if (this.nameLabel.text !== actor.displayName) {
      this.nameLabel.setText(actor.displayName);
    }
    this.nameLabel.setColor(actor.knownEclipseAlly ? '#ff4d7d' : isLocal ? '#00f5d4' : '#f1f5f9');

    if (actor.badgeText) {
      this.badgeLabel.setText(actor.badgeText).setVisible(true);
    } else {
      this.badgeLabel.setVisible(false);
    }

    // Vent Dive / Pop-Out animation + steam/spark burst
    if (actor.inVent !== this.wasInVent) {
      this.wasInVent = actor.inVent;
      this.ventTweening = true;
      if (visible) this.spawnBurst(0x94a3b8, 8);
      if (actor.inVent) {
        this.scene.tweens.add({
          targets: this.sprite,
          scaleX: SPRITE_WORLD_SCALE * 0.22,
          scaleY: SPRITE_WORLD_SCALE * 1.4,
          y: 14,
          alpha: 0,
          duration: 210,
          ease: 'Back.easeIn',
          onComplete: () => {
            this.ventTweening = false;
          },
        });
      } else {
        this.sprite.setPosition(0, 14).setAlpha(0).setScale(SPRITE_WORLD_SCALE * 0.3, SPRITE_WORLD_SCALE * 1.4);
        this.scene.tweens.add({
          targets: this.sprite,
          scaleX: SPRITE_WORLD_SCALE,
          scaleY: SPRITE_WORLD_SCALE,
          y: 0,
          alpha: 1,
          duration: 240,
          ease: 'Back.easeOut',
          onComplete: () => {
            this.ventTweening = false;
          },
        });
      }
    }

    const shouldRender = visible && (!actor.inVent || this.ventTweening);
    this.root.setVisible(shouldRender);
    if (!shouldRender) return;

    // Facing flip with subtle springy turn squash!
    if (actor.facing !== this.lastFacing) {
      this.lastFacing = actor.facing;
      this.flipBounce = 1.0;
    }
    this.flipBounce = Math.max(0, this.flipBounce - dt * 6);
    this.sprite.setFlipX(actor.facing < 0);
    this.visorGlow.x = actor.facing < 0 ? -4 : 4;

    if (!actor.alive) {
      this.playAnim('ghost');
      this.root.setAlpha(0.52);
      this.shadow.setVisible(false);
      this.sprite.setRotation(0);
      this.sprite.y = Math.sin(this.phaseT * 3.4) * 4 - 4;
      this.medScanRing.setVisible(false);
      this.shieldRing.setVisible(false);
      this.shieldOrb.setVisible(false);
      this.updateEmoteVisuals(null, dt);
      return;
    }

    this.shadow.setVisible(!actor.cloaked);
    this.root.setAlpha(actor.cloaked ? 0.32 : 1);

    // Orbiting Quantum Guardian Shield visual
    this.shieldRing.setVisible(actor.shieldedVisible);
    this.shieldOrb.setVisible(actor.shieldedVisible);
    if (actor.shieldedVisible) {
      this.shieldRing.setAlpha(0.45 + Math.sin(this.phaseT * 6) * 0.25);
      this.shieldOrb.x = Math.cos(this.phaseT * 4.2) * 24;
      this.shieldOrb.y = -24 + Math.sin(this.phaseT * 4.2) * 18;
    }

    // Visual MedScan hologram sweep
    this.medScanRing.setVisible(actor.medScanning);
    if (actor.medScanning) {
      const scanWave = (Math.sin(this.phaseT * 6.5) + 1) * 0.5;
      this.medScanRing.y = 2 - scanWave * 46;
      this.medScanRing.setScale(1 + scanWave * 0.14, 1);
    }

    // Choose best animation state
    if (actor.mutatedForm) {
      this.playAnim('parasite');
    } else if (actor.emote === 'dance' && !actor.moving) {
      this.playAnim('dance');
    } else if (actor.emote === 'wave' && !actor.moving) {
      this.playAnim('wave');
    } else if (actor.scanning || actor.medScanning || (actor.emote === 'scan' && !actor.moving)) {
      this.playAnim('scan');
    } else if (actor.moving) {
      this.playAnim('walk');
    } else {
      this.playAnim('idle');
    }

    this.updateEmoteVisuals(actor.emote, dt);

    // Expressive running lean + squash-and-stretch + turn spring!
    if (!this.ventTweening) {
      this.sprite.y = 0;
      const targetRot = actor.moving ? actor.facing * 0.055 : 0;
      this.sprite.rotation = Phaser.Math.Linear(this.sprite.rotation, targetRot, Math.min(1, dt * 14));
      const runSquash = actor.moving ? Math.sin(this.phaseT * 18) * 0.055 : 0;
      const turnSq = this.flipBounce * 0.12;
      this.sprite.setScale(
        SPRITE_WORLD_SCALE * (1 + runSquash - turnSq),
        SPRITE_WORLD_SCALE * (1 - runSquash + turnSq * 0.6),
      );
      this.shadow.setScale(actor.moving ? 0.92 + Math.abs(runSquash) : 1, 1);
    }

    if (actor.moving && actor.alive && !actor.cloaked && onFootstep) {
      this.stepTimer += dt;
      if (this.stepTimer >= 0.24) {
        this.stepTimer = 0;
        onFootstep(this.targetX, this.targetY);
      }
    } else {
      this.stepTimer = 0.16;
    }
  }

  destroy(): void {
    this.root.destroy(true);
  }
}
