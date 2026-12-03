import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { isEclipseTeam, ROLES } from '../../content/roles';
import type { PublicActorView } from '../../game/state';
import type { KillStyleId, RoleId, SuitLook } from '../../types';
import { ensureOperativeTextures } from './SpriteForge';
import { UITheme } from '../ui/Theme';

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

  /** Dramatic Role Reveal at Match Start. */
  showRoleReveal(myRole: RoleId, actors: readonly PublicActorView[], meId: string): void {
    this.clear();
    const { width: w, height: h } = this.scene.scale;
    const roleDef = ROLES[myRole];
    const eclipse = isEclipseTeam(myRole);

    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(3000);
    this.activeContainer = root;

    const bg = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x04060e, 0.96);
    const corona = this.scene.add.circle(
      w / 2,
      h * 0.44,
      145,
      Phaser.Display.Color.HexStringToColor(roleDef.color).color,
      0.22,
    );
    const eclipseDisc = this.scene.add
      .circle(w / 2, h * 0.44, 108, 0x05070f, 1)
      .setStrokeStyle(3, Phaser.Display.Color.HexStringToColor(roleDef.color).color, 0.9);

    const header = this.scene.add
      .text(w / 2, h * 0.16, eclipse ? 'ANOMALIA RILEVATA // OSPITE DELL’ECLISSI' : 'PROTOCOLLO ASTRA // IDENTITÀ ASSEGNATA', {
        fontFamily: UITheme.fontMono,
        fontSize: '14px',
        fontStyle: '700',
        color: roleDef.color,
      })
      .setOrigin(0.5);

    const title = this.scene.add
      .text(w / 2, h * 0.25, roleDef.name.toUpperCase(), {
        fontFamily: UITheme.fontDisplay,
        fontSize: '40px',
        fontStyle: '900',
        color: '#ffffff',
        stroke: roleDef.color,
        strokeThickness: 2,
      })
      .setOrigin(0.5);

    const desc = this.scene.add
      .text(w / 2, h * 0.76, `${roleDef.tagline}\n${roleDef.description}`, {
        fontFamily: UITheme.fontBody,
        fontSize: '18px',
        fontStyle: '600',
        color: '#cbd5e1',
        align: 'center',
        wordWrap: { width: Math.min(680, w - 60) },
      })
      .setOrigin(0.5);

    root.add([bg, corona, eclipseDisc, header, title, desc]);

    // Line up local player + Eclipse teammates (if Eclipse) or squad preview
    const showcase = eclipse
      ? actors.filter((a) => a.id === meId || a.knownEclipseAlly)
      : actors.slice(0, Math.min(5, actors.length));

    const spacing = 84;
    const startX = w / 2 - ((showcase.length - 1) * spacing) / 2;
    showcase.forEach((act, idx) => {
      const key = ensureOperativeTextures(this.scene, act.trueLook);
      const sp = this.scene.add
        .sprite(startX + idx * spacing, h * 0.53, `${key}_idle_0`)
        .setScale(act.id === meId ? 2.5 : 1.95);
      sp.play(eclipse && act.id === meId ? `${key}_parasite` : `${key}_idle`);
      const lbl = this.scene.add
        .text(startX + idx * spacing, h * 0.64, act.name, {
          fontFamily: UITheme.fontBody,
          fontSize: '14px',
          fontStyle: '700',
          color: act.id === meId ? roleDef.color : '#94a3b8',
        })
        .setOrigin(0.5);
      root.add([sp, lbl]);
    });

    SoundEngine.playSfx(eclipse ? 'sabotage_start' : 'task_done');

    this.scene.tweens.add({
      targets: corona,
      scale: 1.18,
      alpha: 0.35,
      duration: 1200,
      yoyo: true,
      repeat: 1,
    });

    this.scene.time.delayedCall(3300, () => {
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

  /** Full-screen Cosmic Horror Kill Cutscene! */
  showKillCutscene(killerLook: SuitLook, victimLook: SuitLook, victimName: string, style: KillStyleId): void {
    this.clear();
    SoundEngine.playSfx('kill');
    this.scene.cameras.main.shake(360, 0.016);

    const { width: w, height: h } = this.scene.scale;
    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(3100);
    this.activeContainer = root;

    const backdrop = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x06020a, 0.92);
    const slashBar = this.scene.add
      .rectangle(w / 2, h / 2, w, 190, 0x1e0518, 0.96)
      .setStrokeStyle(3, 0xff2a6d, 0.95);

    const kKey = ensureOperativeTextures(this.scene, killerLook);
    const vKey = ensureOperativeTextures(this.scene, victimLook);

    const killerSp = this.scene.add.sprite(w / 2 - 130, h / 2 + 24, `${kKey}_parasite_0`).setScale(2.8);
    killerSp.play(`${kKey}_parasite`);

    const victimSp = this.scene.add.sprite(w / 2 + 95, h / 2 + 28, `${vKey}_idle_0`).setScale(2.5).setFlipX(true);

    const fxGfx = this.scene.add.graphics();
    const subtitle =
      style === 'tendrils'
        ? 'ASSIMILAZIONE BIO-COSMICA'
        : style === 'visor_shatter'
          ? 'FRATTURA CRITICA DEL VISORE'
          : 'COLLASSO NELLA SINGOLARITÀ';

    const titleTxt = this.scene.add
      .text(w / 2, h / 2 - 125, `${subtitle} // ${victimName.toUpperCase()}`, {
        fontFamily: UITheme.fontDisplay,
        fontSize: '22px',
        fontStyle: '800',
        color: '#ff2a6d',
        stroke: '#05070f',
        strokeThickness: 4,
      })
      .setOrigin(0.5);

    root.add([backdrop, slashBar, fxGfx, victimSp, killerSp, titleTxt]);

    // Lunge animation + pixel tendrils/sparks
    this.scene.tweens.add({
      targets: killerSp,
      x: w / 2 + 18,
      duration: 260,
      ease: 'Cubic.easeIn',
      onComplete: () => {
        fxGfx.lineStyle(5, 0xff2a6d, 1);
        fxGfx.lineBetween(w / 2 - 40, h / 2 - 10, w / 2 + 125, h / 2 + 15);
        fxGfx.lineStyle(3, 0xc084fc, 0.9);
        fxGfx.lineBetween(w / 2 - 30, h / 2 + 12, w / 2 + 135, h / 2 - 22);
        victimSp.setTexture(`${vKey}_corpse_0`).setFlipX(false).setY(h / 2 + 44);
      },
    });

    this.scene.time.delayedCall(1550, () => {
      if (this.activeContainer !== root) return;
      this.scene.tweens.add({
        targets: root,
        alpha: 0,
        duration: 250,
        onComplete: () => {
          if (this.activeContainer === root) this.clear();
        },
      });
    });
  }

  /** Emergency / Body Reported Dramatic Banner. */
  showMeetingBanner(callerName: string, reason: 'body' | 'emergency', victimName: string | null): void {
    this.clear();
    SoundEngine.playSfx(reason === 'body' ? 'report' : 'emergency');

    const { width: w, height: h } = this.scene.scale;
    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(3050);
    this.activeContainer = root;

    const accent = reason === 'body' ? 0xff2a6d : 0xffb703;
    const bg = this.scene.add.rectangle(w / 2, h / 2, w, 150, 0x090d1c, 0.96).setStrokeStyle(3, accent, 1);

    const headline = this.scene.add
      .text(w / 2, h / 2 - 20, reason === 'body' ? '⚠ CORPO BIOLOGICO SEGNALATO' : '★ CONVOCAZIONE D’EMERGENZA', {
        fontFamily: UITheme.fontDisplay,
        fontSize: '30px',
        fontStyle: '900',
        color: reason === 'body' ? '#ff2a6d' : '#ffb703',
      })
      .setOrigin(0.5);

    const detail = this.scene.add
      .text(
        w / 2,
        h / 2 + 24,
        reason === 'body'
          ? `${callerName} ha trovato i resti di ${victimName ?? 'un operativo'}`
          : `${callerName} ha attivato il protocollo d’emergenza centrale`,
        {
          fontFamily: UITheme.fontBody,
          fontSize: '20px',
          fontStyle: '700',
          color: '#f1f5f9',
        },
      )
      .setOrigin(0.5);

    root.add([bg, headline, detail]);

    this.scene.time.delayedCall(1600, () => {
      if (this.activeContainer === root) this.clear();
    });
  }

  /** Airlock / Void Ejection Cutscene at the end of voting! */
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

    const bg = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x03050c, 0.97);
    root.add(bg);

    // Starfield streaks
    const stars = this.scene.add.graphics();
    stars.fillStyle(0x93c5fd, 0.7);
    for (let i = 0; i < 65; i++) {
      stars.fillRect((i * 137) % w, (i * 89) % h, (i % 3) + 1, (i % 2) + 1);
    }
    root.add(stars);

    if (ejectedName && ejectedLook) {
      const key = ensureOperativeTextures(this.scene, ejectedLook);
      const sp = this.scene.add.sprite(-60, h * 0.46, `${key}_idle_0`).setScale(2.4);
      const revealParasite = confirmEjects && ejectedRole && isEclipseTeam(ejectedRole);
      sp.play(revealParasite ? `${key}_parasite` : `${key}_idle`);
      root.add(sp);

      this.scene.tweens.add({
        targets: sp,
        x: w + 80,
        angle: 540,
        duration: 4200,
        ease: 'Sine.easeInOut',
      });
    }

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
      .text(w / 2, h * 0.66, message, {
        fontFamily: UITheme.fontDisplay,
        fontSize: '24px',
        fontStyle: '800',
        color: '#f8fafc',
      })
      .setOrigin(0.5);

    const subTxt = this.scene.add
      .text(w / 2, h * 0.74, sub, {
        fontFamily: UITheme.fontMono,
        fontSize: '16px',
        fontStyle: '700',
        color: ejectedRole && isEclipseTeam(ejectedRole) ? '#38ef7d' : '#ff2a6d',
      })
      .setOrigin(0.5);

    root.add([txt, subTxt]);

    this.scene.time.delayedCall(4100, () => {
      if (this.activeContainer === root) this.clear();
    });
  }
}
