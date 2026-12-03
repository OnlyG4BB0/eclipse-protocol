import Phaser from 'phaser';
import { SPRITE_WORLD_SCALE } from '../../config';
import { getVisorColor } from '../../content/cosmetics';
import type { PublicActorView } from '../../game/state';
import type { SuitLook } from '../../types';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
import { UITheme } from '../ui/Theme';

export class ActorView {
  readonly root: Phaser.GameObjects.Container;
  private readonly scene: Phaser.Scene;
  private readonly shadow: Phaser.GameObjects.Ellipse;
  private readonly medScanRing: Phaser.GameObjects.Ellipse;
  private readonly shieldRing: Phaser.GameObjects.Ellipse;
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly visorGlow: Phaser.GameObjects.Ellipse;
  private readonly nameLabel: Phaser.GameObjects.Text;
  private readonly badgeLabel: Phaser.GameObjects.Text;

  private baseKey = '';
  private currentLookHash = '';
  private currentAnim = '';
  private targetX = 0;
  private targetY = 0;
  private initializedPos = false;
  private wasInVent = false;
  private ventTweening = false;
  private stepTimer = 0;
  private phaseT = Math.random() * 10;

  constructor(scene: Phaser.Scene, initialLook: SuitLook, name: string) {
    this.scene = scene;
    this.baseKey = ensureOperativeTextures(scene, initialLook);
    this.currentLookHash = this.hashLook(initialLook);

    this.shadow = scene.add.ellipse(0, 2, 30, 11, 0x03050a, 0.52);
    this.medScanRing = scene.add
      .ellipse(0, 2, 42, 18)
      .setStrokeStyle(2, 0x38ef7d, 0.9)
      .setVisible(false);
    this.shieldRing = scene.add
      .ellipse(0, -22, 42, 52)
      .setStrokeStyle(1.5, 0xa855f7, 0.7)
      .setVisible(false);

    const visorHex = Phaser.Display.Color.HexStringToColor(getVisorColor(initialLook.visor).glow).color;
    this.visorGlow = scene.add.ellipse(4, -30, 22, 14, visorHex, 0.16);

    this.sprite = scene.add
      .sprite(0, 0, `${this.baseKey}_idle_0`)
      .setOrigin(0.5, 0.88)
      .setScale(SPRITE_WORLD_SCALE);

    this.nameLabel = scene.add
      .text(0, -64, name, {
        fontFamily: UITheme.fontBody,
        fontSize: '13px',
        fontStyle: '700',
        color: '#f1f5f9',
        stroke: '#05070f',
        strokeThickness: 4,
      })
      .setOrigin(0.5, 1);

    this.badgeLabel = scene.add
      .text(0, -79, '', {
        fontFamily: UITheme.fontMono,
        fontSize: '10px',
        fontStyle: '700',
        color: '#ff2a6d',
        stroke: '#05070f',
        strokeThickness: 3,
      })
      .setOrigin(0.5, 1)
      .setVisible(false);

    this.root = scene.add.container(0, 0, [
      this.shadow,
      this.medScanRing,
      this.visorGlow,
      this.sprite,
      this.shieldRing,
      this.nameLabel,
      this.badgeLabel,
    ]);
  }

  private hashLook(l: SuitLook): string {
    return `${l.suit}|${l.visor}|${l.helmet}`;
  }

  private playAnim(suffix: string): void {
    const key = `${this.baseKey}_${suffix}`;
    if (this.currentAnim === key) return;
    this.currentAnim = key;
    this.sprite.play(key, true);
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

    // Update look (supports Mimic shapeshifting seamlessly!)
    const nextHash = this.hashLook(actor.displayLook);
    if (nextHash !== this.currentLookHash) {
      this.currentLookHash = nextHash;
      this.baseKey = ensureOperativeTextures(this.scene, actor.displayLook);
      this.currentAnim = '';
      const vColor = Phaser.Display.Color.HexStringToColor(getVisorColor(actor.displayLook.visor).glow).color;
      this.visorGlow.setFillStyle(vColor, 0.16);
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

    // Vent hop animation
    if (actor.inVent !== this.wasInVent) {
      this.wasInVent = actor.inVent;
      this.ventTweening = true;
      if (actor.inVent) {
        this.scene.tweens.add({
          targets: this.sprite,
          scaleX: SPRITE_WORLD_SCALE * 0.25,
          scaleY: SPRITE_WORLD_SCALE * 1.35,
          y: 12,
          alpha: 0,
          duration: 190,
          ease: 'Back.easeIn',
          onComplete: () => {
            this.ventTweening = false;
          },
        });
      } else {
        this.sprite.setPosition(0, 12).setAlpha(0).setScale(SPRITE_WORLD_SCALE * 0.3, SPRITE_WORLD_SCALE * 1.35);
        this.scene.tweens.add({
          targets: this.sprite,
          scaleX: SPRITE_WORLD_SCALE,
          scaleY: SPRITE_WORLD_SCALE,
          y: 0,
          alpha: 1,
          duration: 210,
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

    // Facing flip
    this.sprite.setFlipX(actor.facing < 0);
    this.visorGlow.x = actor.facing < 0 ? -4 : 4;

    // Visual states: Ghost, Cloaked Wraith, MedScan, Shield, or Standard
    if (!actor.alive) {
      this.playAnim('ghost');
      this.root.setAlpha(0.52);
      this.shadow.setVisible(false);
      this.sprite.y = Math.sin(this.phaseT * 3.2) * 3.5 - 4;
      this.medScanRing.setVisible(false);
      this.shieldRing.setVisible(false);
      return;
    }

    this.shadow.setVisible(!actor.cloaked);
    if (actor.cloaked) {
      // Ally/self sees translucent shimmer; enemies won't receive `visible = true`
      this.root.setAlpha(0.34);
    } else {
      this.root.setAlpha(1);
    }

    this.shieldRing.setVisible(actor.shieldedVisible);
    if (actor.shieldedVisible) {
      this.shieldRing.setAlpha(0.45 + Math.sin(this.phaseT * 5) * 0.2);
    }

    this.medScanRing.setVisible(actor.medScanning);
    if (actor.medScanning) {
      const scanWave = (Math.sin(this.phaseT * 6) + 1) * 0.5;
      this.medScanRing.y = 2 - scanWave * 42;
      this.medScanRing.setScale(1 + scanWave * 0.12, 1);
    }

    if (actor.mutatedForm) {
      this.playAnim('parasite');
    } else if (actor.scanning || actor.medScanning) {
      this.playAnim('scan');
    } else if (actor.moving) {
      this.playAnim('walk');
    } else {
      this.playAnim('idle');
    }

    if (!this.ventTweening) {
      this.sprite.y = 0;
      const squash = actor.moving ? Math.sin(this.phaseT * 18) * 0.045 : 0;
      this.sprite.setScale(SPRITE_WORLD_SCALE * (1 + squash), SPRITE_WORLD_SCALE * (1 - squash));
    }

    if (actor.moving && actor.alive && !actor.cloaked && onFootstep) {
      this.stepTimer += dt;
      if (this.stepTimer >= 0.26) {
        this.stepTimer = 0;
        onFootstep(this.targetX, this.targetY);
      }
    } else {
      this.stepTimer = 0.18;
    }
  }

  destroy(): void {
    this.root.destroy(true);
  }
}
