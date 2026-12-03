import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import {
  BASE_CREW_VISION,
  BASE_ECLIPSE_VISION,
  BLACKOUT_VISION_MUL,
} from '../../config';
import { MAPS } from '../../content/maps';
import { isEclipseTeam } from '../../content/roles';
import { getSurfaceAtWorld, hasLineOfSight } from '../../game/collision';
import type { PublicSnapshot } from '../../game/state';
import { GameSession } from '../../net/session';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
import { UITheme } from '../ui/Theme';
import { ActorView } from '../world/ActorView';
import { Lighting2D } from '../world/Lighting2D';
import { buildWorld, updateWorldDoors, type BuiltWorld } from '../world/WorldRenderer';

type CorpseView = {
  root: Phaser.GameObjects.Container;
  badge: Phaser.GameObjects.Text;
  diedAtSec: number;
};

export class MatchScene extends Phaser.Scene {
  private world: BuiltWorld | null = null;
  private lighting: Lighting2D | null = null;
  private actorViews = new Map<string, ActorView>();
  private corpseViews = new Map<string, CorpseView>();
  private trackerGfx: Phaser.GameObjects.Graphics | null = null;
  private unsubReturn: (() => void) | null = null;
  private prevClosedDoors = new Set<string>();
  private lastDoorKey = '';
  private lastVfxEventId = 0;
  private currentMusicState = '';
  private animClock = 0;

  constructor() {
    super('MatchScene');
  }

  create(): void {
    const snap = GameSession.latestSnapshot;
    if (!snap) {
      this.scene.start('MenuScene');
      return;
    }

    this.prevClosedDoors.clear();
    this.lastDoorKey = '';
    this.lastVfxEventId = 0;

    const map = MAPS[snap.mapId];
    this.world = buildWorld(this, map);
    this.lighting = new Lighting2D(this, map, this.world.nav);
    this.trackerGfx = this.add.graphics().setDepth(480);

    this.cameras.main.setBounds(-260, -220, this.world.worldW + 520, this.world.worldH + 440);
    // Crisp Full HD 1080p world magnification for our 2.5D Pixel Art!
    this.cameras.main.setZoom(2.15);

    this.scene.launch('MatchHUDScene');

    this.unsubReturn = GameSession.onReturnLobby(() => {
      this.scene.stop('MatchHUDScene');
      this.scene.start('LobbyScene');
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.unsubReturn?.();
      this.scene.stop('MatchHUDScene');
      for (const av of this.actorViews.values()) av.destroy();
      this.actorViews.clear();
      for (const cv of this.corpseViews.values()) cv.root.destroy(true);
      this.corpseViews.clear();
      this.lighting?.destroy();
      this.lighting = null;
      this.world?.destroy();
      this.world = null;
      this.trackerGfx?.destroy();
      this.trackerGfx = null;
    });
  }

  private spawnStepParticle(x: number, y: number, isLocal: boolean): void {
    if (!this.world) return;
    const puff = this.add
      .image(x, y + 3, 'fx_pixel')
      .setTint(0x94a3b8)
      .setAlpha(0.5)
      .setScale(1.3)
      .setDepth(85);

    this.tweens.add({
      targets: puff,
      y: y - 7,
      alpha: 0,
      scale: 0.3,
      duration: 300,
      onComplete: () => puff.destroy(),
    });

    if (isLocal) {
      const snap = GameSession.latestSnapshot;
      if (snap) {
        const surf = getSurfaceAtWorld(this.world.nav, MAPS[snap.mapId], x, y);
        SoundEngine.playSfx(surf);
      }
    }
  }

  private spawnWorldShockwave(x: number, y: number, color: number, maxRadius: number): void {
    const ring = this.add
      .circle(x, y - 16, 12)
      .setStrokeStyle(2.5, color, 0.95)
      .setDepth(470);
    this.tweens.add({
      targets: ring,
      radius: maxRadius,
      alpha: 0,
      duration: 620,
      ease: 'Cubic.easeOut',
      onUpdate: () => {
        ring.setScale(ring.radius / 12);
      },
      onComplete: () => ring.destroy(),
    });
  }

  private syncMusic(snap: PublicSnapshot): void {
    const target =
      snap.phase === 'ended'
        ? 'menu'
        : snap.phase === 'meeting'
          ? 'meeting'
          : snap.activeSabotage
            ? 'sabotage'
            : snap.mapId;

    if (target !== this.currentMusicState) {
      this.currentMusicState = target;
      SoundEngine.playMusic(target);
    }
  }

  override update(_time: number, delta: number): void {
    const snap = GameSession.latestSnapshot;
    if (!snap || !this.world || !this.lighting) return;

    const dt = Math.min(0.05, delta / 1000);
    this.animClock += dt;
    this.syncMusic(snap);

    const map = MAPS[snap.mapId];
    const me = snap.actors.find((a) => a.id === snap.meId) ?? snap.actors[0];
    if (!me) return;

    // Live environmental & machinery animations!
    this.world.updateAnimations(this, map, this.animClock, dt);

    // Handle world-space ability VFX shockwaves
    for (const ev of snap.recentEvents) {
      if (ev.id <= this.lastVfxEventId) continue;
      this.lastVfxEventId = ev.id;
      if (ev.kind === 'ability_vfx') {
        const col =
          ev.vfx === 'radar'
            ? 0xffb703
            : ev.vfx === 'shield'
              ? 0xa855f7
              : ev.vfx === 'morph'
                ? 0xff2a6d
                : ev.vfx === 'cloak'
                  ? 0xc084fc
                  : 0x94a3b8;
        this.spawnWorldShockwave(ev.x, ev.y, col, ev.vfx === 'radar' ? 180 : 62);
      } else if (ev.kind === 'kill_cutscene') {
        this.cameras.main.shake(320, 0.012);
      }
    }

    const camTex = snap.anyCctvActive ? 'prop_cam_on' : 'prop_cam_off';
    for (const camImg of this.world.cameraSprites) {
      if (camImg.texture.key !== camTex) camImg.setTexture(camTex);
    }

    for (const [vid, vImg] of this.world.ventSprites.entries()) {
      const want = snap.myInVentId === vid ? 'prop_vent_open' : 'prop_vent_closed';
      if (vImg.texture.key !== want) vImg.setTexture(want);
    }

    const doorKey = snap.closedDoorIds.slice().sort().join(',');
    const closedSet = new Set(snap.closedDoorIds);
    if (doorKey !== this.lastDoorKey) {
      this.lastDoorKey = doorKey;
      updateWorldDoors(this, this.world, map, closedSet, this.prevClosedDoors);
      this.prevClosedDoors = closedSet;
    }

    for (const [tid, marker] of this.world.taskMarkers.entries()) {
      const show = snap.myAssignedTasks.includes(tid) && !snap.myCompletedTasks.includes(tid);
      marker.setVisible(show);
    }
    for (const [skind, marker] of this.world.sabotageMarkers.entries()) {
      marker.setVisible(snap.activeSabotage?.kind === skind);
    }

    const iAmEclipse = isEclipseTeam(snap.myRole);
    const iAmGhost = !me.alive || snap.phase === 'ended';
    const visionRadius = iAmEclipse
      ? BASE_ECLIPSE_VISION * GameSession.settings.eclipseVisionMul
      : BASE_CREW_VISION *
        GameSession.settings.crewVisionMul *
        (snap.activeSabotage?.kind === 'blackout' ? BLACKOUT_VISION_MUL : 1);

    const activeIds = new Set<string>();
    for (const act of snap.actors) {
      activeIds.add(act.id);
      let view = this.actorViews.get(act.id);
      if (!view) {
        view = new ActorView(this, act.displayLook, act.displayName);
        this.actorViews.set(act.id, view);
      }

      const isLocal = act.id === snap.meId;
      let canSee = true;
      if (!isLocal && !iAmGhost) {
        if (!act.alive) {
          canSee = false;
        } else if (act.cloaked && !iAmEclipse) {
          canSee = false;
        } else {
          const dist = Math.hypot(act.x - me.x, act.y - me.y);
          canSee =
            dist <= visionRadius + 16 &&
            hasLineOfSight(this.world.nav, map, me.x, me.y, act.x, act.y, closedSet);
        }
      }

      view.sync(act, isLocal, canSee, dt, (fx, fy) => this.spawnStepParticle(fx, fy, isLocal));
    }

    for (const [id, av] of this.actorViews.entries()) {
      if (!activeIds.has(id)) {
        av.destroy();
        this.actorViews.delete(id);
      }
    }

    const myView = this.actorViews.get(snap.meId);
    if (myView) {
      this.cameras.main.centerOn(
        Phaser.Math.Linear(this.cameras.main.midPoint.x, myView.root.x, Math.min(1, dt * 11)),
        Phaser.Math.Linear(this.cameras.main.midPoint.y, myView.root.y, Math.min(1, dt * 11)),
      );
      this.lighting.update(
        myView.root.x,
        myView.root.y,
        visionRadius,
        iAmGhost,
        closedSet,
        snap.activeSabotage?.kind ?? null,
        dt,
      );
    }

    // Corpses play dramatic 6-frame death collapse then loop sparking corpse!
    const bodyIds = new Set<string>();
    for (const body of snap.bodies) {
      bodyIds.add(body.id);
      let cv = this.corpseViews.get(body.id);
      if (!cv) {
        const key = ensureOperativeTextures(this, body.look);
        const sp = this.add.sprite(0, 0, `${key}_death_0`).setScale(1.18);
        sp.play(`${key}_death`);
        sp.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
          if (sp.active) sp.play(`${key}_corpse`);
        });

        const badge = this.add
          .text(0, -30, '', {
            fontFamily: UITheme.fontMono,
            fontSize: '10px',
            fontStyle: '700',
            color: '#38ef7d',
            stroke: '#05070f',
            strokeThickness: 3,
            resolution: 2,
          })
          .setOrigin(0.5);
        const root = this.add.container(body.x, body.y, [sp, badge]).setDepth(92 + body.y * 0.1);
        cv = { root, badge, diedAtSec: body.diedAtSec };
        this.corpseViews.set(body.id, cv);
      }

      const dist = Math.hypot(body.x - me.x, body.y - me.y);
      const visible =
        iAmGhost ||
        (dist <= visionRadius + 14 && hasLineOfSight(this.world.nav, map, me.x, me.y, body.x, body.y, closedSet));
      cv.root.setVisible(visible);

      if (visible && snap.myRole === 'medic') {
        const ageSec = Math.max(0, Math.floor(snap.elapsedSec - body.diedAtSec));
        cv.badge.setText(`AUTOPSIA: ${ageSec}s FA`).setVisible(true);
      } else {
        cv.badge.setVisible(false);
      }
    }

    for (const [bid, cv] of this.corpseViews.entries()) {
      if (!bodyIds.has(bid)) {
        cv.root.destroy(true);
        this.corpseViews.delete(bid);
      }
    }

    this.trackerGfx?.clear();
    if (snap.myTrackerActive && this.trackerGfx) {
      for (const act of snap.actors) {
        if (!act.alive || act.id === snap.meId) continue;
        const d = Math.hypot(act.x - me.x, act.y - me.y);
        if (d <= 440) {
          this.trackerGfx.lineStyle(2.2, 0xffb703, 0.88);
          this.trackerGfx.strokeCircle(act.x, act.y - 16, 15 + Math.sin(this.animClock * 9) * 5);
          this.trackerGfx.fillStyle(0xffb703, 0.65);
          this.trackerGfx.fillCircle(act.x, act.y - 16, 4.5);
        }
      }
    }
  }
}
