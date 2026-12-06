import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { isEclipseTeam, ROLES } from '../../content/roles';
import { ROLE_REVEAL_SEC } from '../../game/setup';
import type { PublicActorView } from '../../game/state';
import type { KillStyleId, RoleId, SuitLook } from '../../types';
import { ensureOperativeTextures, operativeAnimKey } from './SpriteForge';
import { UITheme } from '../ui/Theme';
import { controlHint } from '../viewport';

export class CutsceneOverlay {
  private readonly scene: Phaser.Scene;
  private activeContainer: Phaser.GameObjects.Container | null = null;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  clear(): void {
    if (this.activeContainer) {
      this.activeContainer.destroy(true);
      this.activeContainer = null;
    }
  }

  /** Dramatic Full HD 1080p Role Reveal with staggered operative entrance & rotating Eclipse ring. */
  showRoleReveal(myRole: RoleId, actors: readonly PublicActorView[], meId: string): void {
    this.clear();
    const { width: w, height: h } = this.scene.scale;
    const roleDef = ROLES[myRole];
    const eclipse = isEclipseTeam(myRole);
    const accentHex = Phaser.Display.Color.HexStringToColor(roleDef.color).color;

    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(3000);
    this.activeContainer = root;

    const bg = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x04060e, 0.96);
    const corona = this.scene.add.circle(w / 2, h * 0.45, 235, accentHex, 0.24);
    const ringSpin = this.scene.add.graphics({ x: w / 2, y: h * 0.45 });
    ringSpin.lineStyle(4, accentHex, 0.8);
    ringSpin.beginPath();
    ringSpin.arc(0, 0, 200, 0, Math.PI * 1.4);
    ringSpin.strokePath();

    const eclipseDisc = this.scene.add
      .circle(w / 2, h * 0.45, 168, 0x05070f, 1)
      .setStrokeStyle(4, accentHex, 0.95);

    const header = this.scene.add
      .text(
        w / 2,
        h * 0.14,
        eclipse ? 'ANOMALIA RILEVATA // OSPITE DELL’ECLISSI' : 'PROTOCOLLO ASTRA // IDENTITÀ ASSEGNATA',
        {
          fontFamily: UITheme.fontMono,
          fontSize: '22px',
          fontStyle: '700',
          color: roleDef.color,
          resolution: 2,
        },
      )
      .setOrigin(0.5);

    const title = this.scene.add
      .text(w / 2, h * 0.22, roleDef.name.toUpperCase(), {
        fontFamily: UITheme.fontDisplay,
        fontSize: '62px',
        fontStyle: '900',
        color: '#ffffff',
        stroke: roleDef.color,
        strokeThickness: 3,
        resolution: 2,
      })
      .setOrigin(0.5)
      .setScale(0.75)
      .setAlpha(0);

    const desc = this.scene.add
      .text(w / 2, h * 0.81, controlHint(`${roleDef.tagline}\n${roleDef.description}`), {
        fontFamily: UITheme.fontBody,
        fontSize: '27px',
        fontStyle: '600',
        color: '#d8e4f5',
        align: 'center',
        wordWrap: { width: Math.min(1100, w - 120) },
        resolution: 2,
      })
      .setOrigin(0.5);

    root.add([bg, corona, ringSpin, eclipseDisc, header, title, desc]);

    this.scene.tweens.add({ targets: title, scale: 1, alpha: 1, duration: 420, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: ringSpin, rotation: Math.PI * 2, duration: 4200, repeat: -1 });
    this.scene.tweens.add({ targets: corona, scale: 1.15, alpha: 0.36, duration: 1100, yoyo: true, repeat: -1 });

    const showcase = eclipse
      ? actors.filter((a) => a.id === meId || a.knownEclipseAlly)
      : actors.slice(0, Math.min(5, actors.length));

    const spacing = 155;
    const startX = w / 2 - ((showcase.length - 1) * spacing) / 2;
    showcase.forEach((act, idx) => {
      const key = ensureOperativeTextures(this.scene, act.trueLook);
      const targetY = h * 0.56;
      const sp = this.scene.add
        .sprite(startX + idx * spacing, targetY + 90, key, 'idle_0')
        .setScale(act.id === meId ? 3.8 : 3.0)
        .setAlpha(0);
      sp.play(operativeAnimKey(key, eclipse && act.id === meId ? 'parasite' : 'wave'));

      const lbl = this.scene.add
        .text(startX + idx * spacing, h * 0.69, act.name, {
          fontFamily: UITheme.fontDisplay,
          fontSize: '20px',
          fontStyle: '800',
          color: act.id === meId ? roleDef.color : '#cbd5e1',
          resolution: 2,
        })
        .setOrigin(0.5)
        .setAlpha(0);
      root.add([sp, lbl]);

      this.scene.tweens.add({
        targets: sp,
        y: targetY,
        alpha: 1,
        delay: 140 + idx * 90,
        duration: 420,
        ease: 'Back.easeOut',
      });
      this.scene.tweens.add({ targets: lbl, alpha: 1, delay: 260 + idx * 90, duration: 300 });
    });

    SoundEngine.playSfx(eclipse ? 'sabotage_start' : 'task_done');

    // Kept in step with the simulation: bots stay put for ROLE_REVEAL_SEC, so the reveal holds until
    // ~2.4 s before that (fade included), leaving a short beat to look around before bots move.
    this.scene.time.delayedCall(Math.max(3400, ROLE_REVEAL_SEC * 1000 - 2400), () => {
      if (this.activeContainer !== root) return;
      this.scene.tweens.add({
        targets: root,
        alpha: 0,
        duration: 380,
        onComplete: () => {
          if (this.activeContainer === root) this.clear();
        },
      });
    });
  }

  /** Multi-stage Full HD Cosmic Horror Kill Cutscene with Parasite Lunge, Death Collapse & Particle Burst! */
  showKillCutscene(killerLook: SuitLook, victimLook: SuitLook, victimName: string, style: KillStyleId): void {
    this.clear();
    SoundEngine.playSfx('kill');
    this.scene.cameras.main.shake(420, 0.018);

    const { width: w, height: h } = this.scene.scale;
    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(3100);
    this.activeContainer = root;

    const backdrop = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x06020a, 0.93);
    const slashBar = this.scene.add
      .rectangle(w / 2, h / 2, w, 310, 0x1e0518, 0.96)
      .setStrokeStyle(4, 0xff2a6d, 0.95);
    const flash = this.scene.add.rectangle(w / 2, h / 2, w, h, 0xff2a6d, 0);

    const kKey = ensureOperativeTextures(this.scene, killerLook);
    const vKey = ensureOperativeTextures(this.scene, victimLook);

    // Feet stay ~20 px inside the 310 px band (they used to touch its bottom border).
    const killerSp = this.scene.add.sprite(w / 2 - 260, h / 2 + 8, kKey, 'lunge_0').setScale(4.4);
    killerSp.play(operativeAnimKey(kKey, 'lunge'));

    const victimSp = this.scene.add.sprite(w / 2 + 170, h / 2 + 14, vKey, 'idle_0').setScale(4.0).setFlipX(true);

    const fxGfx = this.scene.add.graphics();
    const subtitle =
      style === 'tendrils'
        ? 'ASSIMILAZIONE BIO-COSMICA'
        : style === 'visor_shatter'
          ? 'FRATTURA CRITICA DEL VISORE'
          : 'COLLASSO NELLA SINGOLARITÀ';

    const titleTxt = this.scene.add
      .text(w / 2, h / 2 - 205, `${subtitle} // ${victimName.toUpperCase()}`, {
        fontFamily: UITheme.fontDisplay,
        fontSize: '36px',
        fontStyle: '900',
        color: '#ff2a6d',
        stroke: '#05070f',
        strokeThickness: 6,
        resolution: 2,
      })
      .setOrigin(0.5);

    root.add([backdrop, slashBar, fxGfx, victimSp, killerSp, titleTxt, flash]);

    // Stage 1: Rapid Parasite lunge -> Stage 2: Impact flash + tendrils + 6-frame death collapse + sparks!
    this.scene.tweens.add({
      targets: killerSp,
      x: w / 2 + 26,
      duration: 280,
      ease: 'Cubic.easeIn',
      onComplete: () => {
        flash.setAlpha(0.55);
        this.scene.tweens.add({ targets: flash, alpha: 0, duration: 240 });

        fxGfx.lineStyle(8, 0xff2a6d, 1);
        fxGfx.lineBetween(w / 2 - 70, h / 2 - 20, w / 2 + 225, h / 2 + 24);
        fxGfx.lineStyle(5, 0xc084fc, 0.95);
        fxGfx.lineBetween(w / 2 - 40, h / 2 + 24, w / 2 + 240, h / 2 - 36);
        fxGfx.lineStyle(3, 0xffffff, 0.9);
        fxGfx.lineBetween(w / 2 - 20, h / 2, w / 2 + 210, h / 2 + 4);

        victimSp.setFlipX(false).setY(h / 2 + 34);
        victimSp.play(operativeAnimKey(vKey, 'death'));

        for (let i = 0; i < 24; i++) {
          const ang = Math.random() * Math.PI * 2;
          const dist = 70 + Math.random() * 190;
          const spk = this.scene.add
            .image(w / 2 + 150, h / 2 + 10, 'fx_spark')
            .setTint(i % 2 === 0 ? 0xff2a6d : 0xc084fc)
            .setScale(2.5);
          root.add(spk);
          this.scene.tweens.add({
            targets: spk,
            x: spk.x + Math.cos(ang) * dist,
            y: spk.y + Math.sin(ang) * dist,
            alpha: 0,
            scale: 0.4,
            duration: 520 + Math.random() * 260,
            ease: 'Quad.easeOut',
          });
        }
      },
    });

    this.scene.time.delayedCall(1750, () => {
      if (this.activeContainer !== root) return;
      this.scene.tweens.add({
        targets: root,
        alpha: 0,
        duration: 280,
        onComplete: () => {
          if (this.activeContainer === root) this.clear();
        },
      });
    });
  }

  /** Animated Emergency / Body Reported Banner with siren pulses. */
  showMeetingBanner(callerName: string, reason: 'body' | 'emergency', victimName: string | null): void {
    this.clear();
    SoundEngine.playSfx(reason === 'body' ? 'report' : 'emergency');

    const { width: w, height: h } = this.scene.scale;
    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(3050);
    this.activeContainer = root;

    const accent = reason === 'body' ? 0xff2a6d : 0xffb703;
    const bg = this.scene.add
      .rectangle(w / 2, h / 2, w, 240, 0x090d1c, 0.96)
      .setStrokeStyle(5, accent, 1)
      .setScale(1, 0.1);

    const headline = this.scene.add
      .text(w / 2, h / 2 - 36, reason === 'body' ? '⚠ CORPO BIOLOGICO SEGNALATO' : '★ CONVOCAZIONE D’EMERGENZA', {
        fontFamily: UITheme.fontDisplay,
        fontSize: '48px',
        fontStyle: '900',
        color: reason === 'body' ? '#ff2a6d' : '#ffb703',
        resolution: 2,
      })
      .setOrigin(0.5)
      .setAlpha(0);

    const detail = this.scene.add
      .text(
        w / 2,
        h / 2 + 40,
        reason === 'body'
          ? `${callerName} ha trovato i resti di ${victimName ?? 'un operativo'}`
          : `${callerName} ha attivato il protocollo d’emergenza centrale`,
        {
          fontFamily: UITheme.fontBody,
          fontSize: '30px',
          fontStyle: '700',
          color: '#f1f5f9',
          resolution: 2,
        },
      )
      .setOrigin(0.5)
      .setAlpha(0);

    root.add([bg, headline, detail]);
    this.scene.tweens.add({ targets: bg, scaleY: 1, duration: 220, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: [headline, detail], alpha: 1, delay: 120, duration: 200 });

    this.scene.time.delayedCall(1650, () => {
      if (this.activeContainer === root) this.clear();
    });
  }

  /** Dramatic Airlock Ejection Cutscene with parting blast doors, star streaks & spinning exile! */
  showEjection(
    ejectedName: string | null,
    ejectedLook: SuitLook | null,
    ejectedRole: RoleId | null,
    tie: boolean,
    confirmEjects: boolean,
  ): void {
    this.clear();
    SoundEngine.playSfx('eject');

    const { width: w, height: h } = this.scene.scale;
    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(3100);
    this.activeContainer = root;

    const bg = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x03050c, 0.98);
    const eclipseGlow = this.scene.add.circle(w * 0.78, h * 0.36, 175, 0xff2a6d, 0.22);
    const eclipseCore = this.scene.add.circle(w * 0.78, h * 0.36, 130, 0x04060d, 1).setStrokeStyle(3, 0xff2a6d, 0.85);
    root.add([bg, eclipseGlow, eclipseCore]);

    // Animated streaking stars!
    for (let i = 0; i < 60; i++) {
      const st = this.scene.add.rectangle(
        (i * 197) % w,
        (i * 113) % h,
        6 + (i % 12),
        2,
        i % 4 === 0 ? 0x00f5d4 : 0x93c5fd,
        0.75,
      );
      root.add(st);
      this.scene.tweens.add({
        targets: st,
        x: st.x - 240,
        duration: 4000,
      });
    }

    if (ejectedName && ejectedLook) {
      const key = ensureOperativeTextures(this.scene, ejectedLook);
      const sp = this.scene.add.sprite(-100, h * 0.45, key, 'idle_0').setScale(3.6);
      const revealParasite = confirmEjects && ejectedRole && isEclipseTeam(ejectedRole);
      sp.play(operativeAnimKey(key, revealParasite ? 'parasite' : 'idle'));
      root.add(sp);

      this.scene.tweens.add({
        targets: sp,
        x: w + 120,
        y: h * 0.42,
        angle: 620,
        duration: 4200,
        ease: 'Sine.easeInOut',
      });
    }

    // Airlock Doors parting dramatically at start!
    const doorL = this.scene.add.rectangle(w * 0.25, h / 2, w * 0.5, h, 0x111a2e, 1).setStrokeStyle(4, 0x334155);
    const doorR = this.scene.add.rectangle(w * 0.75, h / 2, w * 0.5, h, 0x111a2e, 1).setStrokeStyle(4, 0x334155);
    root.add([doorL, doorR]);
    this.scene.tweens.add({ targets: doorL, x: -w * 0.3, duration: 520, ease: 'Cubic.easeInOut' });
    this.scene.tweens.add({ targets: doorR, x: w * 1.3, duration: 520, ease: 'Cubic.easeInOut' });

    let message = tie ? 'Nessun espulso. (Pareggio nei voti)' : 'Nessun espulso. (Votazione saltata)';
    let sub = '';
    if (ejectedName) {
      message = `${ejectedName} è stato espulso nel vuoto cosmico.`;
      if (confirmEjects && ejectedRole) {
        const rd = ROLES[ejectedRole];
        sub =
          rd.team === 'eclipse'
            ? `${ejectedName} ERA un Ospite dell’Eclissi (${rd.name}).`
            : rd.id === 'anomaly'
              ? `ALLERTA CRITICA: ${ejectedName} era l’ANOMALIA PARADOSSO!`
              : `${ejectedName} NON era un Ospite dell’Eclissi.`;
      }
    }

    const txt = this.scene.add
      .text(w / 2, h * 0.68, message, {
        fontFamily: UITheme.fontDisplay,
        fontSize: '38px',
        fontStyle: '900',
        color: '#f8fafc',
        resolution: 2,
      })
      .setOrigin(0.5)
      .setAlpha(0);

    const subTxt = this.scene.add
      .text(w / 2, h * 0.77, sub, {
        fontFamily: UITheme.fontMono,
        fontSize: '25px',
        fontStyle: '700',
        color: ejectedRole && isEclipseTeam(ejectedRole) ? '#38ef7d' : '#ff2a6d',
        resolution: 2,
      })
      .setOrigin(0.5)
      .setAlpha(0);

    root.add([txt, subTxt]);
    this.scene.tweens.add({ targets: txt, alpha: 1, delay: 480, duration: 350 });
    this.scene.tweens.add({ targets: subTxt, alpha: 1, delay: 1150, duration: 350 });

    this.scene.time.delayedCall(4200, () => {
      if (this.activeContainer === root) this.clear();
    });
  }
}
