import Phaser from 'phaser';
import { SPRITE_WORLD_SCALE } from '../../config';
import { getVisorColor } from '../../content/cosmetics';
import type { PublicActorView } from '../../game/state';
import type { EmoteId, SuitLook } from '../../types';
import { ParticlePool } from '../fx/ParticlePool';
import { ensureOperativeTextures, ensureSharedWorldTextures, operativeAnimKey, type OperativeAnim } from '../pixel/SpriteForge';
import { UITheme } from '../ui/Theme';

/** Called every few walking steps; `isLocal` tells whether the actor is the local player. */
export type FootstepHandler = (x: number, y: number, isLocal: boolean) => void;

const SHADOW_W = 32;
const SHADOW_H = 12;
const GLOW_W = 26;
const GLOW_H = 16;

/**
 * Name tags, role badges and emote bubbles live in their own container ABOVE the fog of war
 * (Lighting2D fog 450, blackout tint 460): the shadow wedges of nearby walls must never slice the
 * local player's label. Only actors that pass the vision test are rendered at all, so this reveals
 * nothing the player could not already see.
 */
export const ACTOR_LABEL_DEPTH = 466;

/** World-space box of an actor's label stack (name + badge), before any declutter offset. */
export type LabelBox = { x: number; top: number; bottom: number; halfW: number };

const NAME_Y = -66;
const BADGE_Y = -82;

const NAME_COLOR_ALLY = '#ff4d7d';
const NAME_COLOR_SELF = '#00f5d4';
const NAME_COLOR_OTHER = '#f1f5f9';

/**
 * One operative in the world. `sync()` runs every frame for every actor, so it is written
 * to be allocation-free in steady state: no string building, Text objects are only
 * re-rasterised when their content actually changes, depth is only touched when it moves,
 * and transient FX go through the scene's shared ParticlePool instead of tweens/new objects.
 */
export class ActorView {
  readonly root: Phaser.GameObjects.Container;
  /** Text overlays (name, badge, emote) drawn above the fog; follows `root` every frame. */
  private readonly labels: Phaser.GameObjects.Container;
  /** Frame stamp written by the owner to detect views whose actor disappeared. */
  seenStamp = 0;

  private readonly scene: Phaser.Scene;
  private readonly fx: ParticlePool;
  private readonly shadow: Phaser.GameObjects.Image;
  private readonly scanPulseRing: Phaser.GameObjects.Ellipse;
  private readonly medScanRing: Phaser.GameObjects.Ellipse;
  private readonly shieldRing: Phaser.GameObjects.Ellipse;
  private readonly shieldOrb: Phaser.GameObjects.Arc;
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly visorGlow: Phaser.GameObjects.Image;
  private readonly nameLabel: Phaser.GameObjects.Text;
  private readonly badgeLabel: Phaser.GameObjects.Text;
  private readonly emoteBubble: Phaser.GameObjects.Text;
  private readonly shadowSX: number;
  private readonly shadowSY: number;

  private readonly look: SuitLook;
  private baseKey = '';
  private currentAnim: OperativeAnim | '' = '';
  private nameColor = '';
  private badgeShown = '';
  private emoteShown: EmoteId | null = null;
  private lastDepth = -1;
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
  /** Vertical declutter offset of the label stack (eased; set by MatchScene each frame). */
  private labelOffset = 0;
  private labelOnTop = false;

  constructor(scene: Phaser.Scene, initialLook: SuitLook, name: string, fx?: ParticlePool) {
    this.scene = scene;
    ensureSharedWorldTextures(scene);
    this.fx = fx ?? ParticlePool.forScene(scene);
    this.look = { ...initialLook };
    this.baseKey = ensureOperativeTextures(scene, initialLook);

    // Soft contact shadow (single textured quad instead of a 64-gon shape).
    this.shadowSX = SHADOW_W / 64;
    this.shadowSY = SHADOW_H / 32;
    this.shadow = scene.add.image(1, 2, 'fx_shadow').setScale(this.shadowSX, this.shadowSY).setAlpha(0.7);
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

    this.visorGlow = scene.add
      .image(4, -30, 'fx_soft')
      .setDisplaySize(GLOW_W, GLOW_H)
      .setTint(this.visorColor(initialLook))
      .setAlpha(0.34);

    this.sprite = scene.add
      .sprite(0, 0, this.baseKey, 'idle_0')
      .setOrigin(0.5, 0.88)
      .setScale(SPRITE_WORLD_SCALE);

    this.nameLabel = scene.add
      .text(0, NAME_Y, name, {
        fontFamily: UITheme.fontBody,
        fontSize: '14px',
        fontStyle: '700',
        color: NAME_COLOR_OTHER,
        stroke: '#05070f',
        strokeThickness: 4,
        resolution: 2,
      })
      .setOrigin(0.5, 1);
    this.nameColor = NAME_COLOR_OTHER;

    this.badgeLabel = scene.add
      .text(0, BADGE_Y, '', {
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
    ]);
    this.labels = scene.add
      .container(0, 0, [this.nameLabel, this.badgeLabel, this.emoteBubble])
      .setDepth(ACTOR_LABEL_DEPTH);
  }

  private visorColor(l: SuitLook): number {
    return Phaser.Display.Color.HexStringToColor(getVisorColor(l.visor).glow).color;
  }

  /** Field-by-field compare (no string hashing every frame). */
  private lookChanged(l: SuitLook): boolean {
    const c = this.look;
    return (
      c.suit !== l.suit ||
      c.pattern !== l.pattern ||
      c.visor !== l.visor ||
      c.helmet !== l.helmet ||
      c.neck !== l.neck ||
      c.hand !== l.hand ||
      c.back !== l.back
    );
  }

  private playAnim(anim: OperativeAnim): void {
    if (this.currentAnim === anim) return;
    this.currentAnim = anim;
    this.sprite.play(operativeAnimKey(this.baseKey, anim), true);
  }

  /**
   * Depth for this actor's transient FX: y-sorted just in front of the actor (same formula as
   * `sync`), so props / wall faces standing in front of it still occlude its particles.
   */
  private fxDepth(): number {
    return 100 + Math.round(this.root.y) * 0.1 + 0.03;
  }

  /** Radial spark burst + soft puff, all through the pooled particle system. */
  private spawnBurst(color: number, count: number, smoke = false): void {
    const ox = this.root.x;
    const oy = this.root.y - 20;
    const fx = this.fx;
    const fxDepth = this.fxDepth();
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 70 + Math.random() * 70;
      fx.emit('fx_spark', ox, oy, Math.cos(ang) * speed, Math.sin(ang) * speed, 0.36 + Math.random() * 0.14, color, 1, 1.2, 0, 0.2, fxDepth + 0.02, 3.2);
    }
    fx.emit('fx_soft', ox, oy, 0, 0, 0.32, color, 0.55, 0.35, 0, 1.1, fxDepth + 0.01, 0, true);
    if (smoke) {
      for (let i = 0; i < 5; i++) {
        const ang = Math.random() * Math.PI * 2;
        fx.emit(
          'fx_soft',
          this.root.x + Math.cos(ang) * 8,
          this.root.y - 4 + Math.sin(ang) * 3,
          Math.cos(ang) * 22,
          -18 - Math.random() * 16,
          0.6 + Math.random() * 0.25,
          0x94a3b8,
          0.42,
          0.22,
          0,
          0.55,
          fxDepth,
          1.5,
        );
      }
    }
  }

  private updateEmoteVisuals(emote: EmoteId | null, dt: number): void {
    if (emote !== this.emoteShown) {
      this.emoteShown = emote;
      if (emote === 'wave') this.emoteBubble.setText('SALUTO // OK').setColor('#00f5d4');
      else if (emote === 'alert') this.emoteBubble.setText('⚠ SOSPETTO!').setColor('#ffb703');
      else if (emote === 'dance') this.emoteBubble.setText('♪ ZERO-G ♪').setColor('#c084fc');
      else if (emote === 'scan') this.emoteBubble.setText('◉ SCANSIONE').setColor('#38ef7d');
      this.emoteBubble.setVisible(emote !== null);
      this.scanPulseRing.setVisible(emote === 'scan');
    }
    if (!emote) return;

    this.emoteBubble.y = -92 + Math.sin(this.phaseT * 10) * 3;

    if (emote === 'dance') {
      this.noteTimer += dt;
      if (this.noteTimer >= 0.32) {
        this.noteTimer = 0;
        this.fx.emit(
          'fx_note',
          this.root.x + (Math.random() - 0.5) * 26,
          this.root.y - 54,
          (Math.random() - 0.5) * 14,
          -48,
          0.55,
          Math.random() > 0.5 ? 0x00f5d4 : 0xc084fc,
          1,
          1.5,
          0,
          1.5,
          this.fxDepth() + 0.01,
        );
      }
    } else if (emote === 'scan') {
      const prog = (this.phaseT * 1.8) % 1;
      this.scanPulseRing.setScale(0.7 + prog * 2.1).setAlpha(1 - prog);
    }
  }

  private hideEmote(): void {
    if (this.emoteShown === null) return;
    this.emoteShown = null;
    this.emoteBubble.setVisible(false);
    this.scanPulseRing.setVisible(false);
  }

  sync(
    actor: PublicActorView,
    isLocal: boolean,
    visible: boolean,
    dt: number,
    onFootstep?: FootstepHandler,
  ): void {
    this.phaseT += dt;
    const root = this.root;

    const jumpX = actor.x - root.x;
    const jumpY = actor.y - root.y;
    if (!this.initializedPos || isLocal || jumpX * jumpX + jumpY * jumpY > 96 * 96) {
      root.setPosition(actor.x, actor.y);
      this.initializedPos = true;
    } else {
      const lerp = Math.min(1, dt * 16);
      root.x += (actor.x - root.x) * lerp;
      root.y += (actor.y - root.y) * lerp;
    }
    this.targetX = actor.x;
    this.targetY = actor.y;
    // setDepth queues a full display-list sort, so only touch it when the value moves.
    const depth = 100 + Math.round(root.y) * 0.1;
    if (depth !== this.lastDepth) {
      this.lastDepth = depth;
      root.setDepth(depth);
    }

    // Mimic Morph VFX burst whenever displayLook changes.
    if (this.lookChanged(actor.displayLook)) {
      Object.assign(this.look, actor.displayLook);
      this.baseKey = ensureOperativeTextures(this.scene, actor.displayLook);
      this.currentAnim = '';
      this.visorGlow.setTint(this.visorColor(actor.displayLook));
      if (visible) this.spawnBurst(0xff2a6d, 10);
    }

    // Wraith Cloak transition VFX burst
    if (actor.cloaked !== this.wasCloaked) {
      this.wasCloaked = actor.cloaked;
      if (visible) this.spawnBurst(0xa855f7, 8);
    }

    if (this.nameLabel.text !== actor.displayName) this.nameLabel.setText(actor.displayName);
    const nameColor = actor.knownEclipseAlly ? NAME_COLOR_ALLY : isLocal ? NAME_COLOR_SELF : NAME_COLOR_OTHER;
    if (nameColor !== this.nameColor) {
      // Text.setColor re-rasterises the label and re-uploads its texture: never every frame.
      this.nameColor = nameColor;
      this.nameLabel.setColor(nameColor);
    }

    const badge = actor.badgeText ?? '';
    if (badge !== this.badgeShown) {
      this.badgeShown = badge;
      if (badge) this.badgeLabel.setText(badge).setVisible(true);
      else this.badgeLabel.setVisible(false);
    }

    // Vent Dive / Pop-Out animation + steam/spark burst
    if (actor.inVent !== this.wasInVent) {
      this.wasInVent = actor.inVent;
      this.ventTweening = true;
      if (visible) this.spawnBurst(0x94a3b8, 8, true);
      this.scene.tweens.killTweensOf(this.sprite);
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
    const labels = this.labels;
    if (root.visible !== shouldRender) root.setVisible(shouldRender);
    if (labels.visible !== shouldRender) labels.setVisible(shouldRender);
    if (!shouldRender) {
      this.labelOffset = 0;
      return;
    }
    // The local player's name is always drawn above everyone else's.
    if (isLocal !== this.labelOnTop) {
      this.labelOnTop = isLocal;
      labels.setDepth(ACTOR_LABEL_DEPTH + (isLocal ? 0.5 : 0));
    }
    labels.x = root.x;
    labels.y = root.y + this.labelOffset;

    // Facing flip with subtle springy turn squash
    if (actor.facing !== this.lastFacing) {
      this.lastFacing = actor.facing;
      this.flipBounce = 1.0;
    }
    this.flipBounce = Math.max(0, this.flipBounce - dt * 6);
    this.sprite.flipX = actor.facing < 0;
    this.visorGlow.x = actor.facing < 0 ? -4 : 4;

    if (!actor.alive) {
      this.playAnim('ghost');
      root.alpha = 0.52;
      labels.alpha = 0.52;
      this.shadow.visible = false;
      this.sprite.rotation = 0;
      this.sprite.y = Math.sin(this.phaseT * 3.4) * 4 - 4;
      this.medScanRing.visible = false;
      this.shieldRing.visible = false;
      this.shieldOrb.visible = false;
      this.hideEmote();
      return;
    }

    this.shadow.visible = !actor.cloaked;
    root.alpha = actor.cloaked ? 0.32 : 1;
    // Vent dive: the tag fades with the sprite instead of floating over an empty hatch.
    labels.alpha = root.alpha * (this.ventTweening ? this.sprite.alpha : 1);

    // Orbiting Quantum Guardian Shield visual
    this.shieldRing.visible = actor.shieldedVisible;
    this.shieldOrb.visible = actor.shieldedVisible;
    if (actor.shieldedVisible) {
      this.shieldRing.alpha = 0.45 + Math.sin(this.phaseT * 6) * 0.25;
      this.shieldOrb.x = Math.cos(this.phaseT * 4.2) * 24;
      this.shieldOrb.y = -24 + Math.sin(this.phaseT * 4.2) * 18;
    }

    // Visual MedScan hologram sweep
    this.medScanRing.visible = actor.medScanning;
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

    // Expressive running lean + squash-and-stretch + turn spring
    if (!this.ventTweening) {
      this.sprite.y = 0;
      const targetRot = actor.moving ? actor.facing * 0.055 : 0;
      this.sprite.rotation += (targetRot - this.sprite.rotation) * Math.min(1, dt * 14);
      const runSquash = actor.moving ? Math.sin(this.phaseT * 18) * 0.055 : 0;
      const turnSq = this.flipBounce * 0.12;
      this.sprite.setScale(
        SPRITE_WORLD_SCALE * (1 + runSquash - turnSq),
        SPRITE_WORLD_SCALE * (1 - runSquash + turnSq * 0.6),
      );
      const shadowK = actor.moving ? 0.92 + Math.abs(runSquash) : 1;
      this.shadow.setScale(this.shadowSX * shadowK, this.shadowSY);
    }

    if (actor.moving && !actor.cloaked && onFootstep) {
      this.stepTimer += dt;
      if (this.stepTimer >= 0.24) {
        this.stepTimer = 0;
        onFootstep(this.targetX, this.targetY, isLocal);
      }
    } else {
      this.stepTimer = 0.16;
    }
  }

  /** Writes the label stack's world box into `out` (no allocation). False when labels are hidden. */
  labelBox(out: LabelBox): boolean {
    if (!this.labels.visible || this.labels.alpha <= 0.05) return false;
    const name = this.nameLabel;
    let top = NAME_Y - name.height;
    let halfW = name.width * 0.5;
    if (this.badgeLabel.visible) {
      top = Math.min(top, BADGE_Y - this.badgeLabel.height);
      halfW = Math.max(halfW, this.badgeLabel.width * 0.5);
    }
    out.x = this.root.x;
    out.top = this.root.y + top;
    out.bottom = this.root.y + NAME_Y;
    out.halfW = halfW;
    return true;
  }

  /** Eases the label stack towards a vertical offset chosen by the scene's declutter pass. */
  setLabelOffset(target: number, dt: number): void {
    const k = Math.min(1, dt * 14);
    this.labelOffset += (target - this.labelOffset) * k;
    if (Math.abs(target - this.labelOffset) < 0.25) this.labelOffset = target;
    this.labels.y = this.root.y + this.labelOffset;
  }

  destroy(): void {
    this.scene.tweens.killTweensOf(this.sprite);
    this.root.destroy(true);
    this.labels.destroy(true);
  }
}
