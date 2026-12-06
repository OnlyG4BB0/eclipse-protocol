import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { BASE_ECLIPSE_VISION, crewVisionRadius, TRACKER_PULSE_RANGE } from '../../config';
import { MAPS } from '../../content/maps';
import { isEclipseTeam } from '../../content/roles';
import { getSurfaceAtWorld, hasLineOfSight } from '../../game/collision';
import type { PublicActorView, PublicSnapshot } from '../../game/state';
import { GameSession } from '../../net/session';
import { ParticlePool } from '../fx/ParticlePool';
import { matchCameraZoom } from '../viewport';
import { ensureOperativeTextures, operativeAnimKey } from '../pixel/SpriteForge';
import { UITheme } from '../ui/Theme';
import { ActorView, type LabelBox } from '../world/ActorView';
import { Lighting2D } from '../world/Lighting2D';
import { depthForBase } from '../world/Draw3D';
import { buildWorld, updateWorldDoors, type BuiltWorld } from '../world/WorldRenderer';

type CorpseView = {
  root: Phaser.GameObjects.Container;
  badge: Phaser.GameObjects.Text;
  diedAtSec: number;
  /** Last autopsy age written into `badge` (-1 = badge hidden). */
  shownAge: number;
  seenStamp: number;
};

type Toggleable = { visible: boolean; setVisible(value: boolean): unknown };
type MarkerEntry = { id: string; obj: Toggleable };
type VentEntry = { id: string; img: Phaser.GameObjects.Image };

const PARTICLE_CAPACITY = 384;
/** World px visible vertically; zoom = clamp(viewport height / CAMERA_VIEW_H, MIN, MAX). */
const CAMERA_VIEW_H = 600;
const CAMERA_ZOOM_MIN = 1.5;
const CAMERA_ZOOM_MAX = 2.0;
/** Bodies lie flat: sort them ~12px north of their feet so anyone standing on them draws on top,
 * while props / wall faces that are really behind them stay behind. */
const CORPSE_DEPTH_BIAS = 1.2;
/** A corpse spawned less than this many seconds ago gets a fresh kill splatter. */
const FRESH_KILL_SEC = 1.5;

function vfxColor(vfx: string): number {
  switch (vfx) {
    case 'radar':
      return 0xffb703;
    case 'shield':
      return 0xa855f7;
    case 'morph':
      return 0xff2a6d;
    case 'cloak':
      return 0xc084fc;
    default:
      return 0x94a3b8;
  }
}

export class MatchScene extends Phaser.Scene {
  private world: BuiltWorld | null = null;
  private lighting: Lighting2D | null = null;
  private fx: ParticlePool | null = null;
  private actorViews = new Map<string, ActorView>();
  /** Scratch for the nameplate declutter pass (reused every frame). */
  private labelViews: ActorView[] = [];
  private labelBoxes: LabelBox[] = [];
  private corpseViews = new Map<string, CorpseView>();
  private trackerGfx: Phaser.GameObjects.Graphics | null = null;
  private trackerDrawn = false;
  private unsubReturn: (() => void) | null = null;
  /** Closed doors as last applied; the same Set instance is reused until the doors change. */
  private closedSet = new Set<string>();
  private lastVfxEventId = 0;
  private currentMusicState = '';
  private animClock = 0;
  private frameStamp = 0;
  private taskMarkerList: MarkerEntry[] = [];
  private sabotageMarkerList: MarkerEntry[] = [];
  private ventList: VentEntry[] = [];

  /** Created once per scene instance so ActorView.sync never receives a fresh closure. */
  private readonly onFootstep = (x: number, y: number, isLocal: boolean): void => {
    this.spawnStepParticle(x, y, isLocal);
  };

  constructor() {
    super('MatchScene');
  }

  create(): void {
    const snap = GameSession.latestSnapshot;
    if (!snap) {
      this.scene.start('MenuScene');
      return;
    }

    this.closedSet = new Set<string>();
    this.lastVfxEventId = 0;
    this.trackerDrawn = false;
    // The scene instance is reused across matches: reset per-match clocks and the music state so
    // the first frame of a new match always picks its track again.
    this.currentMusicState = '';
    this.animClock = 0;
    this.frameStamp = 0;

    const map = MAPS[snap.mapId];
    this.world = buildWorld(this, map);
    this.fx = ParticlePool.forScene(this, PARTICLE_CAPACITY);
    this.lighting = new Lighting2D(this, map, this.world.nav);
    this.trackerGfx = this.add.graphics().setDepth(480);

    // Static world lookups flattened once so the frame loop never iterates Map entries.
    this.taskMarkerList = [];
    this.world.taskMarkers.forEach((obj, id) => this.taskMarkerList.push({ id, obj }));
    this.sabotageMarkerList = [];
    this.world.sabotageMarkers.forEach((obj, id) => this.sabotageMarkerList.push({ id, obj }));
    this.ventList = [];
    this.world.ventSprites.forEach((img, id) => this.ventList.push({ id, img }));

    this.cameras.main.setBounds(-260, -220, this.world.worldW + 520, this.world.worldH + 440);
    this.applyCameraZoom();
    this.scale.on(Phaser.Scale.Events.RESIZE, this.applyCameraZoom, this);

    // Always pass explicit data: Phaser only replaces settings.data when the argument is truthy, so a
    // bare launch would inherit the { restarted: true } of the previous match's last HUD rebuild
    // (skipping the role reveal, dropping early events and carrying stats over).
    this.scene.launch('MatchHUDScene', { restarted: false });

    this.unsubReturn = GameSession.onReturnLobby(() => {
      this.scene.stop('MatchHUDScene');
      this.scene.start('LobbyScene');
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.applyCameraZoom, this);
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
      // The shared pool destroys itself on SHUTDOWN.
      this.fx = null;
      this.taskMarkerList = [];
      this.sabotageMarkerList = [];
      this.ventList = [];
    });
  }

  /**
   * World framing derived from the viewport height so every resolution shows about
   * CAMERA_VIEW_H world px vertically (1080p -> zoom 1.8 -> ~1070x600 world px at 16:9; phones
   * ~2.16 -> ~500 px): on the 112x76 maps that is a good chunk of a room plus the corridor around you.
   */
  /**
   * Nameplates of operatives standing close together would draw over each other: the local
   * player's label stays put, then the others (nearest to the camera first) each take the lowest
   * free slot of up to 5 label-heights above their actor. O(n²) on ≤ 15 visible labels.
   */
  private declutterLabels(myView: ActorView | undefined, dt: number): void {
    const views = this.labelViews;
    views.length = 0;
    for (const v of this.actorViews.values()) if (v !== myView) views.push(v);
    views.sort((a, b) => b.root.y - a.root.y);
    if (myView) views.unshift(myView);

    const boxes = this.labelBoxes;
    let placed = 0;
    for (const v of views) {
      const box = boxes[placed] ?? (boxes[placed] = { x: 0, top: 0, bottom: 0, halfW: 0 });
      if (!v.labelBox(box)) continue;
      const step = box.bottom - box.top + 2;
      let off = 0;
      if (v !== myView) {
        for (let k = 0; k < 6; k++) {
          off = -k * step;
          let hit = false;
          for (let j = 0; j < placed; j++) {
            const o = boxes[j]!;
            if (
              Math.abs(o.x - box.x) < o.halfW + box.halfW + 2 &&
              box.top + off < o.bottom &&
              box.bottom + off > o.top
            ) {
              hit = true;
              break;
            }
          }
          if (!hit) break;
        }
      }
      box.top += off;
      box.bottom += off;
      placed++;
      v.setLabelOffset(off, dt);
    }
  }

  private applyCameraZoom(): void {
    const cam = this.cameras.main;
    const h = cam.height || this.scale.height;
    // Phones get the shared +20% readability boost (operatives stay big enough to read on a 6" screen).
    const zoom = matchCameraZoom(Phaser.Math.Clamp(h / CAMERA_VIEW_H, CAMERA_ZOOM_MIN, CAMERA_ZOOM_MAX));
    if (Math.abs(cam.zoom - zoom) > 1e-3) cam.setZoom(zoom);
  }

  private spawnStepParticle(x: number, y: number, isLocal: boolean): void {
    const fx = this.fx;
    if (!this.world || !fx) return;
    // Small dust kick: one rising grain + two soft puffs drifting sideways.
    fx.emit('fx_pixel', x, y + 3, 0, -24, 0.3, 0x94a3b8, 0.5, 1.3, 0, 0.3, 85);
    fx.emit('fx_soft', x - 4, y + 2, -14, -4, 0.42, 0x64748b, 0.28, 0.12, 0, 0.3, 84, 3);
    fx.emit('fx_soft', x + 4, y + 2, 14, -4, 0.42, 0x64748b, 0.28, 0.12, 0, 0.3, 84, 3);

    if (isLocal) {
      const snap = GameSession.latestSnapshot;
      if (snap) {
        const surf = getSurfaceAtWorld(this.world.nav, MAPS[snap.mapId], x, y);
        SoundEngine.playSfx(surf);
      }
    }
  }

  private spawnWorldShockwave(x: number, y: number, color: number, maxRadius: number): void {
    const fx = this.fx;
    if (!fx) return;
    const cy = y - 16;
    // fx_ring is 64px wide with its stroke at radius 27.
    const s0 = 12 / 27;
    const s1 = maxRadius / 27;
    fx.emit('fx_ring', x, cy, 0, 0, 0.62, color, 0.95, s0, 0, s1, 470, 0, true);
    fx.emit('fx_ring', x, cy, 0, 0, 0.45, 0xffffff, 0.5, s0 * 0.6, 0, s1 * 0.7, 470, 0, true);
    fx.emit('fx_soft', x, cy, 0, 0, 0.35, color, 0.6, 0.5, 0, 1.6, 469, 0, true);
    const sparks = maxRadius > 100 ? 14 : 8;
    for (let i = 0; i < sparks; i++) {
      const a = (i / sparks) * Math.PI * 2 + Math.random() * 0.3;
      const sp = maxRadius * (1.6 + Math.random() * 0.8);
      fx.emit('fx_spark', x, cy, Math.cos(a) * sp, Math.sin(a) * sp, 0.5, color, 1, 1.1, 0, 0.3, 470, 3.5, true);
    }
  }

  /** Crimson splatter + sparks when a fresh body appears in view. */
  private spawnKillSplatter(x: number, y: number): void {
    const fx = this.fx;
    if (!fx) return;
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 40 + Math.random() * 90;
      fx.emit(
        'fx_pixel',
        x,
        y - 10,
        Math.cos(a) * sp,
        Math.sin(a) * sp * 0.6 - 50,
        0.5 + Math.random() * 0.35,
        i % 3 === 0 ? 0xff2a6d : 0x9f1239,
        1,
        0.9 + Math.random() * 0.7,
        220,
        0.5,
        depthForBase(y) + 0.05,
        1.2,
      );
    }
    fx.emit('fx_soft', x, y - 12, 0, 0, 0.4, 0xff2a6d, 0.7, 0.4, 0, 1.5, depthForBase(y) + 0.06, 0, true);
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

  /** Allocation-free "did the set of closed doors change?" check. */
  private doorsChanged(ids: readonly string[]): boolean {
    if (ids.length !== this.closedSet.size) return true;
    for (let i = 0; i < ids.length; i++) {
      if (!this.closedSet.has(ids[i]!)) return true;
    }
    return false;
  }

  private findMe(snap: PublicSnapshot): PublicActorView | undefined {
    const actors = snap.actors;
    for (let i = 0; i < actors.length; i++) {
      if (actors[i]!.id === snap.meId) return actors[i];
    }
    return actors[0];
  }

  override update(_time: number, delta: number): void {
    const snap = GameSession.latestSnapshot;
    const world = this.world;
    const lighting = this.lighting;
    if (!snap || !world || !lighting) return;

    const dt = Math.min(0.05, delta / 1000);
    this.animClock += dt;
    const stamp = ++this.frameStamp;
    this.syncMusic(snap);

    const map = MAPS[snap.mapId];
    const me = this.findMe(snap);
    if (!me) return;

    // Live environmental & machinery animations!
    world.updateAnimations(this, map, this.animClock, dt);

    const camTex = snap.anyCctvActive ? 'prop_cam_on' : 'prop_cam_off';
    const cams = world.cameraSprites;
    for (let i = 0; i < cams.length; i++) {
      const camImg = cams[i]!;
      if (camImg.texture.key !== camTex) camImg.setTexture(camTex);
    }

    for (let i = 0; i < this.ventList.length; i++) {
      const v = this.ventList[i]!;
      const want = snap.myInVentId === v.id ? 'prop_vent_open' : 'prop_vent_closed';
      if (v.img.texture.key !== want) v.img.setTexture(want);
    }

    if (this.doorsChanged(snap.closedDoorIds)) {
      const next = new Set(snap.closedDoorIds);
      updateWorldDoors(this, world, map, next, this.closedSet);
      this.closedSet = next;
    }
    const closedSet = this.closedSet;

    for (let i = 0; i < this.taskMarkerList.length; i++) {
      const m = this.taskMarkerList[i]!;
      const show = snap.myAssignedTasks.includes(m.id) && !snap.myCompletedTasks.includes(m.id);
      if (m.obj.visible !== show) m.obj.setVisible(show);
    }
    const sabKind = snap.activeSabotage?.kind ?? null;
    for (let i = 0; i < this.sabotageMarkerList.length; i++) {
      const m = this.sabotageMarkerList[i]!;
      const show = sabKind === m.id;
      if (m.obj.visible !== show) m.obj.setVisible(show);
    }

    const iAmEclipse = isEclipseTeam(snap.myRole);
    const iAmGhost = !me.alive || snap.phase === 'ended';
    const visionRadius = iAmEclipse
      ? BASE_ECLIPSE_VISION * GameSession.settings.eclipseVisionMul
      : crewVisionRadius(GameSession.settings.crewVisionMul, sabKind === 'blackout');

    // World-space ability VFX shockwaves. They render above the fog of war, so a burst is only shown
    // when this player could actually see where it happened (own ability, ghosts, or in vision + LOS):
    // a vent / cloak / morph behind a wall must not light up through the darkness.
    const events = snap.recentEvents;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i]!;
      if (ev.id <= this.lastVfxEventId) continue;
      this.lastVfxEventId = ev.id;
      if (ev.kind === 'ability_vfx') {
        let visible = iAmGhost || ev.actorId === snap.meId;
        if (!visible) {
          const dx = ev.x - me.x;
          const dy = ev.y - me.y;
          const r = visionRadius + 16;
          visible = dx * dx + dy * dy <= r * r && hasLineOfSight(world.nav, map, me.x, me.y, ev.x, ev.y, closedSet);
        }
        if (visible) this.spawnWorldShockwave(ev.x, ev.y, vfxColor(ev.vfx), ev.vfx === 'radar' ? 180 : 62);
      } else if (ev.kind === 'kill_cutscene') {
        this.cameras.main.shake(320, 0.012);
      }
    }

    const actors = snap.actors;
    for (let i = 0; i < actors.length; i++) {
      const act = actors[i]!;
      let view = this.actorViews.get(act.id);
      if (!view) {
        view = new ActorView(this, act.displayLook, act.displayName, this.fx ?? undefined);
        this.actorViews.set(act.id, view);
      }
      view.seenStamp = stamp;

      const isLocal = act.id === snap.meId;
      let canSee = true;
      if (!isLocal && !iAmGhost) {
        if (!act.alive) {
          canSee = false;
        } else if (act.cloaked && !iAmEclipse) {
          canSee = false;
        } else {
          const dx = act.x - me.x;
          const dy = act.y - me.y;
          const r = visionRadius + 16;
          canSee =
            dx * dx + dy * dy <= r * r &&
            hasLineOfSight(world.nav, map, me.x, me.y, act.x, act.y, closedSet);
        }
      }

      view.sync(act, isLocal, canSee, dt, this.onFootstep);
    }

    // Only walk the map for stale views when something actually disappeared.
    if (this.actorViews.size > actors.length) {
      this.actorViews.forEach((av, id, views) => {
        if (av.seenStamp !== stamp) {
          av.destroy();
          views.delete(id);
        }
      });
    }

    const myView = this.actorViews.get(snap.meId);
    this.declutterLabels(myView, dt);
    if (myView) {
      const cam = this.cameras.main;
      const k = Math.min(1, dt * 11);
      cam.centerOn(
        cam.midPoint.x + (myView.root.x - cam.midPoint.x) * k,
        cam.midPoint.y + (myView.root.y - cam.midPoint.y) * k,
      );
      lighting.update(myView.root.x, myView.root.y, visionRadius, iAmGhost, closedSet, sabKind, dt);
    }

    // Corpses play a 6-frame death collapse, then loop the sparking corpse animation.
    const bodies = snap.bodies;
    const isMedic = snap.myRole === 'medic';
    for (let i = 0; i < bodies.length; i++) {
      const body = bodies[i]!;
      let cv = this.corpseViews.get(body.id);
      let fresh = false;
      if (!cv) {
        cv = this.createCorpseView(body.id, body.look, body.x, body.y, body.diedAtSec);
        fresh = snap.elapsedSec - body.diedAtSec < FRESH_KILL_SEC;
      }
      cv.seenStamp = stamp;

      let visible = iAmGhost;
      if (!visible) {
        const dx = body.x - me.x;
        const dy = body.y - me.y;
        const r = visionRadius + 14;
        visible = dx * dx + dy * dy <= r * r && hasLineOfSight(world.nav, map, me.x, me.y, body.x, body.y, closedSet);
      }
      if (cv.root.visible !== visible) cv.root.setVisible(visible);
      if (fresh && visible) this.spawnKillSplatter(body.x, body.y);

      if (visible && isMedic) {
        const ageSec = Math.max(0, Math.floor(snap.elapsedSec - body.diedAtSec));
        if (ageSec !== cv.shownAge) {
          // Only re-rasterise the label once per second, not every frame.
          if (cv.shownAge < 0) cv.badge.setVisible(true);
          cv.shownAge = ageSec;
          cv.badge.setText(`AUTOPSIA: ${ageSec}s FA`);
        }
      } else if (cv.shownAge >= 0) {
        cv.shownAge = -1;
        cv.badge.setVisible(false);
      }
    }

    if (this.corpseViews.size > bodies.length) {
      this.corpseViews.forEach((cv, bid, views) => {
        if (cv.seenStamp !== stamp) {
          cv.root.destroy(true);
          views.delete(bid);
        }
      });
    }

    const tracker = this.trackerGfx;
    if (tracker) {
      if (this.trackerDrawn) {
        tracker.clear();
        this.trackerDrawn = false;
      }
      if (snap.myTrackerActive) {
        const pulse = 15 + Math.sin(this.animClock * 9) * 5;
        for (let i = 0; i < actors.length; i++) {
          const act = actors[i]!;
          if (!act.alive || act.id === snap.meId) continue;
          const dx = act.x - me.x;
          const dy = act.y - me.y;
          if (dx * dx + dy * dy <= TRACKER_PULSE_RANGE * TRACKER_PULSE_RANGE) {
            tracker.lineStyle(2.2, 0xffb703, 0.88);
            tracker.strokeCircle(act.x, act.y - 16, pulse);
            tracker.fillStyle(0xffb703, 0.65);
            tracker.fillCircle(act.x, act.y - 16, 4.5);
            this.trackerDrawn = true;
          }
        }
      }
    }
  }

  private createCorpseView(
    id: string,
    look: PublicSnapshot['bodies'][number]['look'],
    x: number,
    y: number,
    diedAtSec: number,
  ): CorpseView {
    const key = ensureOperativeTextures(this, look);
    const sp = this.add.sprite(0, 0, key, 'death_0').setScale(1.18);
    sp.play(operativeAnimKey(key, 'death'));
    sp.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
      if (sp.active) sp.play(operativeAnimKey(key, 'corpse'));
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
      .setOrigin(0.5)
      .setVisible(false);
    const root = this.add.container(x, y, [sp, badge]).setDepth(depthForBase(y) - CORPSE_DEPTH_BIAS);
    const cv: CorpseView = { root, badge, diedAtSec, shownAge: -1, seenStamp: 0 };
    this.corpseViews.set(id, cv);
    return cv;
  }
}
