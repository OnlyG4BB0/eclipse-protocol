import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { APP_SUBTITLE, APP_TITLE, APP_VERSION, loadPrefs, savePrefs } from '../../config';
import { creditsBlurb, latestPatchNotes } from '../../content/appMeta';
import { COLLAB_PRESETS, randomLook, SUIT_COLORS } from '../../content/cosmetics';
import { getActiveSeason, seasonLabel } from '../../content/season';
import { GameSession } from '../../net/session';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
import { createSciFiButton, drawSciFiPanel, UITheme } from '../ui/Theme';
import { isNativeApp, isTouchDevice, positionOverlayInput } from '../viewport';

export class MenuScene extends Phaser.Scene {
  private modalContainer: Phaser.GameObjects.Container | null = null;
  private codeInput: HTMLInputElement | null = null;
  private statusTxt: Phaser.GameObjects.Text | null = null;
  private walkers: { sp: Phaser.GameObjects.Sprite; speed: number }[] = [];
  private starTimer = 0;

  constructor() {
    super('MenuScene');
  }

  create(data?: { joinError?: string }): void {
    this.walkers = [];
    this.clearModal();

    const unlockAudio = (): void => {
      SoundEngine.unlock();
      SoundEngine.playMusic('menu');
    };
    this.input.once('pointerdown', unlockAudio);
    this.input.keyboard?.once('keydown', unlockAudio);
    SoundEngine.playMusic('menu');

    this.buildSceneLayout(data?.joinError);

    // Show Patch Notes popup automatically once per version!
    const prefs = loadPrefs();
    if (!data?.joinError && prefs.seenVersion !== APP_VERSION) {
      this.openLatestPatchModal();
    }

    this.scale.on('resize', this.onResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', this.onResize, this);
      this.clearModal();
    });
  }

  private onResize(): void {
    if (this.scene.isActive('MenuScene')) this.scene.restart();
  }

  private clearModal(): void {
    if (this.modalContainer) {
      this.modalContainer.destroy(true);
      this.modalContainer = null;
    }
    if (this.codeInput) {
      this.codeInput.remove();
      this.codeInput = null;
    }
  }

  private buildSceneLayout(initialError?: string): void {
    const { width: w, height: h } = this.scale;
    const season = getActiveSeason();

    // 1. Deep Starfield + Seasonal Atmospheric Solar Eclipse
    const stars = this.add.graphics();
    const starAccent = season === 'halloween' ? 0xff7b00 : season === 'winter' ? 0x67e8f9 : 0xff2a6d;
    for (let i = 0; i < 190; i++) {
      const sx = (i * 211 + 37) % w;
      const sy = (i * 131 + 19) % h;
      const col = i % 6 === 0 ? starAccent : i % 3 === 0 ? 0x38bdf8 : 0xe2e8f0;
      stars.fillStyle(col, 0.28 + (i % 5) * 0.14);
      const sz = i % 5 === 0 ? 3 : 2;
      stars.fillRect(sx, sy, sz, sz);
    }

    const eclipseX = w * 0.69;
    const eclipseY = h * 0.44;
    const outerCol = season === 'halloween' ? 0xff7b00 : season === 'winter' ? 0x38bdf8 : 0x7b2cbf;
    const coronaCol = season === 'halloween' ? 0xc026d3 : season === 'winter' ? 0x67e8f9 : 0xff2a6d;

    const outerGlow = this.add.circle(eclipseX, eclipseY, 355, outerCol, 0.16);
    const corona = this.add.circle(eclipseX, eclipseY, 255, coronaCol, 0.28);

    const orbitRing = this.add.graphics({ x: eclipseX, y: eclipseY });
    orbitRing.lineStyle(3, 0x00f5d4, 0.45);
    orbitRing.beginPath();
    orbitRing.arc(0, 0, 290, 0, Math.PI * 1.15);
    orbitRing.strokePath();
    orbitRing.lineStyle(3, coronaCol, 0.68);
    orbitRing.beginPath();
    orbitRing.arc(0, 0, 232, Math.PI * 0.6, Math.PI * 1.9);
    orbitRing.strokePath();
    this.tweens.add({ targets: orbitRing, rotation: Math.PI * 2, duration: 16000, repeat: -1 });

    this.add.circle(eclipseX, eclipseY, 195, 0x05070f, 1).setStrokeStyle(4, coronaCol, 0.92);

    this.tweens.add({
      targets: [corona, outerGlow],
      scale: 1.09,
      alpha: '+=0.08',
      duration: 2400,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    const lurkKey = ensureOperativeTextures(this, {
      suit: SUIT_COLORS[1]!.id,
      pattern: 'none',
      visor: 'crimson',
      helmet: 'none',
      neck: 'none',
      hand: 'none',
      back: 'eva',
    });
    const lurker = this.add
      .sprite(eclipseX, eclipseY + 18, `${lurkKey}_parasite_0`)
      .setScale(4.0)
      .setTint(0x1f0524)
      .setAlpha(0.78);
    lurker.play(`${lurkKey}_parasite`);

    // 2. Patrolling Parade featuring Player + Collab Cosplay Squad!
    const deckY = h - 108;
    const deck = this.add.graphics();
    deck.fillStyle(0x0b1224, 0.96);
    deck.fillRect(0, deckY, w, 108);
    deck.lineStyle(3, 0x1e3a5f, 1);
    deck.lineBetween(0, deckY, w, deckY);

    const used = new Set<string>();
    const paradeLooks = [
      loadPrefs().look,
      COLLAB_PRESETS[0]!.look,
      COLLAB_PRESETS[2]!.look,
      COLLAB_PRESETS[3]!.look,
      randomLook(used),
      COLLAB_PRESETS[5]!.look,
    ];
    paradeLooks.forEach((lk, i) => {
      const key = ensureOperativeTextures(this, lk);
      const sp = this.add
        .sprite((w / 6) * i + 90, deckY + 22, `${key}_walk_0`)
        .setScale(2.7)
        .setOrigin(0.5, 0.88);
      sp.play(i === 5 ? `${key}_parasite` : i === 2 ? `${key}_dance` : `${key}_walk`);
      this.walkers.push({ sp, speed: i === 2 ? 0 : 62 + i * 12 });
    });

    // 3. Player Status Card + Seasonal Chip
    const prefs = loadPrefs();
    const myPreviewKey = ensureOperativeTextures(this, prefs.look);
    const cardW = 410;
    const cardH = 112;
    const cardX = eclipseX - cardW / 2;
    const cardY = eclipseY + 225;
    const badgePanel = this.add.graphics();
    drawSciFiPanel(badgePanel, cardX, cardY, cardW, cardH, UITheme.borderCyan, 0.92);
    const badgeSp = this.add
      .sprite(cardX + 62, cardY + 88, `${myPreviewKey}_idle_0`)
      .setScale(1.85)
      .setOrigin(0.5, 0.88);
    badgeSp.play(`${myPreviewKey}_wave`);
    this.add.text(cardX + 120, cardY + 22, prefs.name, {
      fontFamily: UITheme.fontDisplay,
      fontSize: '26px',
      fontStyle: '800',
      color: UITheme.cyan,
      resolution: 2,
    });
    this.add.text(
      cardX + 120,
      cardY + 60,
      season !== 'none' ? `EVENTO: ${seasonLabel(season)}` : 'TUTA EVA // PRONTO',
      {
        fontFamily: UITheme.fontMono,
        fontSize: '15px',
        color: season !== 'none' ? UITheme.amber : UITheme.textMuted,
        resolution: 2,
      },
    );

    // 4. Left Hero Branding & Menu Buttons
    const leftX = Math.max(360, w * 0.25);
    this.add
      .text(leftX, 108, APP_SUBTITLE, {
        fontFamily: UITheme.fontMono,
        fontSize: '18px',
        fontStyle: '700',
        color: UITheme.crimson,
        letterSpacing: 3,
        resolution: 2,
      })
      .setOrigin(0.5);

    const heroTitle = this.add
      .text(leftX, 178, APP_TITLE, {
        fontFamily: UITheme.fontDisplay,
        fontSize: '64px',
        fontStyle: '900',
        color: '#ffffff',
        stroke: '#ff2a6d',
        strokeThickness: 3,
        resolution: 2,
      })
      .setOrigin(0.5);
    this.tweens.add({ targets: heroTitle, y: 172, duration: 2000, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

    const btnW = 560;
    const startY = 308;
    const gap = 98;

    const buttons = [
      createSciFiButton(this, {
        x: leftX,
        y: startY,
        w: btnW,
        h: 82,
        label: 'GIOCA CON I BOT',
        sublabel: 'Partita immediata offline su 4 mappe 2.5D',
        accent: UITheme.borderCyan,
        fontSize: 24,
        onHover: () => SoundEngine.playSfx('ui_hover'),
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          GameSession.startSoloLobby();
          this.scene.start('LobbyScene');
        },
      }),
      createSciFiButton(this, {
        x: leftX,
        y: startY + gap,
        w: btnW,
        h: 82,
        label: 'CREA STANZA ONLINE',
        sublabel: 'Codice P2P cross-play Web + App Android',
        accent: UITheme.borderViolet,
        fontSize: 24,
        onHover: () => SoundEngine.playSfx('ui_hover'),
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          this.statusTxt?.setText('Inizializzazione nodo P2P in corso...');
          GameSession.createOnlineRoom()
            .then(() => this.scene.start('LobbyScene'))
            .catch((err: unknown) => {
              const msg = err instanceof Error ? err.message : 'Errore rete';
              this.statusTxt?.setText(`Errore creazione stanza: ${msg}`);
            });
        },
      }),
      createSciFiButton(this, {
        x: leftX,
        y: startY + gap * 2,
        w: btnW,
        h: 82,
        label: 'ENTRA CON CODICE',
        sublabel: 'Collegati alla lobby P2P di un amico',
        accent: UITheme.borderAmber,
        fontSize: 24,
        onHover: () => SoundEngine.playSfx('ui_hover'),
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          this.openJoinCodeModal();
        },
      }),
      createSciFiButton(this, {
        x: leftX - btnW * 0.258,
        y: startY + gap * 3,
        w: btnW * 0.48,
        h: 74,
        label: 'ARMERIA & COLLAB',
        accent: UITheme.borderCyan,
        fontSize: 19,
        onHover: () => SoundEngine.playSfx('ui_hover'),
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          this.scene.start('ArmoryScene', { returnTo: 'MenuScene' });
        },
      }),
      createSciFiButton(this, {
        x: leftX + btnW * 0.258,
        y: startY + gap * 3,
        w: btnW * 0.48,
        h: 74,
        label: 'OPZIONI & CREDITI',
        accent: UITheme.borderCrimson,
        fontSize: 19,
        onHover: () => SoundEngine.playSfx('ui_hover'),
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          this.scene.start('OptionsScene', { returnTo: 'MenuScene' });
        },
      }),
    ];

    // Direct Android APK download button when visiting from mobile/web (hidden inside native APK!)
    if (!isNativeApp()) {
      const apkBtn = createSciFiButton(this, {
        x: leftX,
        y: startY + gap * 4 - 4,
        w: btnW,
        h: 72,
        label: isTouchDevice() ? '⬇ SCARICA APP ANDROID (.APK)' : '⬇ SCARICA APK PER TELEFONO',
        sublabel: 'Versione Android nativa ottimizzata con cross-play P2P',
        accent: 0x38ef7d,
        fill: 0x0a2620,
        fontSize: 20,
        onHover: () => SoundEngine.playSfx('ui_hover'),
        onClick: () => {
          SoundEngine.playSfx('task_done');
          const a = document.createElement('a');
          a.href = './downloads/eclipse-protocol.apk';
          a.download = 'eclipse-protocol.apk';
          document.body.appendChild(a);
          a.click();
          a.remove();
          this.statusTxt?.setColor('#38ef7d').setText('Download di eclipse-protocol.apk avviato!');
        },
      });
      buttons.push(apkBtn);
    }

    buttons.forEach((b, i) => {
      const targetX = b.x;
      b.setX(targetX - 45).setAlpha(0);
      this.tweens.add({
        targets: b,
        x: targetX,
        alpha: 1,
        delay: i * 48,
        duration: 260,
        ease: 'Cubic.easeOut',
      });
    });

    this.statusTxt = this.add
      .text(leftX, startY + gap * 4 + 54, initialError ?? '', {
        fontFamily: UITheme.fontMono,
        fontSize: '18px',
        color: UITheme.crimson,
        resolution: 2,
      })
      .setOrigin(0.5);

    // Top-right Utility Chips
    if (!isNativeApp()) {
      createSciFiButton(this, {
        x: w - 295,
        y: 54,
        w: 185,
        h: 54,
        label: 'FULLSCREEN',
        accent: UITheme.borderViolet,
        fontSize: 16,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          if (document.fullscreenElement) void document.exitFullscreen?.();
          else void document.documentElement.requestFullscreen?.();
        },
      });
    }

    createSciFiButton(this, {
      x: w - 102,
      y: 54,
      w: 175,
      h: 54,
      label: SoundEngine.isMuted() ? 'AUDIO: OFF' : 'AUDIO: ON',
      accent: SoundEngine.isMuted() ? UITheme.borderCrimson : UITheme.borderCyan,
      fontSize: 16,
      onClick: () => {
        SoundEngine.toggleMute();
        this.scene.restart();
      },
    });

    this.add
      .text(w - 28, h - 18, `v${APP_VERSION}  //  ${creditsBlurb()}`, {
        fontFamily: UITheme.fontMono,
        fontSize: '16px',
        color: '#9fb4d1',
        resolution: 2,
      })
      .setOrigin(1, 1);
  }

  private openLatestPatchModal(): void {
    this.clearModal();
    const { width: w, height: h } = this.scale;
    const note = latestPatchNotes();

    const root = this.add.container(0, 0).setDepth(1200);
    this.modalContainer = root;

    const bg = this.add.rectangle(w / 2, h / 2, w, h, 0x02040a, 0.84).setInteractive();
    const mw = 1080;
    const mh = 680;
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCyan, 0.98);
    const block = this.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const title = this.add.text(mx + 38, my + 32, note.title.toUpperCase(), {
      fontFamily: UITheme.fontDisplay,
      fontSize: '27px',
      fontStyle: '900',
      color: UITheme.cyan,
      resolution: 2,
    });

    const bullets = this.add.text(mx + 38, my + 96, note.bullets.map((b) => `▸  ${b}`).join('\n\n'), {
      fontFamily: UITheme.fontBody,
      fontSize: '24px',
      fontStyle: '600',
      color: '#eef6ff',
      wordWrap: { width: mw - 76 },
      resolution: 2,
    });

    const dismiss = (): void => {
      const p = loadPrefs();
      p.seenVersion = APP_VERSION;
      savePrefs(p);
      SoundEngine.playSfx('ui_click');
      this.clearModal();
    };

    bg.on('pointerdown', dismiss);
    const okBtn = createSciFiButton(this, {
      x: w / 2,
      y: my + mh - 64,
      w: 280,
      h: 68,
      label: 'HO CAPITO ✓',
      accent: 0x38ef7d,
      fontSize: 22,
      onClick: dismiss,
    });

    root.add([bg, block, panel, title, bullets, okBtn]);
  }

  private openJoinCodeModal(): void {
    this.clearModal();
    const { width: w, height: h } = this.scale;
    const root = this.add.container(0, 0).setDepth(1000);
    this.modalContainer = root;

    const bg = this.add.rectangle(w / 2, h / 2, w, h, 0x02040a, 0.8).setInteractive();
    bg.on('pointerdown', () => this.clearModal());

    const mw = 640;
    const mh = 390;
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderAmber, 0.98);
    const block = this.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const title = this.add
      .text(w / 2, my + 52, 'INSERISCI CODICE STANZA', {
        fontFamily: UITheme.fontDisplay,
        fontSize: '28px',
        fontStyle: '900',
        color: UITheme.amber,
        resolution: 2,
      })
      .setOrigin(0.5);

    const errLbl = this.add
      .text(w / 2, my + 242, '', {
        fontFamily: UITheme.fontMono,
        fontSize: '18px',
        color: UITheme.crimson,
        resolution: 2,
      })
      .setOrigin(0.5);

    const overlay = document.getElementById('ui-overlay');
    if (overlay) {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.maxLength = 5;
      inp.placeholder = 'K7X9P';
      inp.className = 'eclipse-input interactive';
      inp.style.textAlign = 'center';
      inp.style.fontSize = 'clamp(16px, 3.2vmin, 30px)';
      inp.style.letterSpacing = '6px';
      inp.style.textTransform = 'uppercase';
      overlay.appendChild(inp);
      positionOverlayInput(inp, w / 2 - 180, my + 122, 360, 74, this);
      inp.focus();
      this.codeInput = inp;
    }

    const doJoin = (): void => {
      const val = this.codeInput?.value ?? '';
      errLbl.setColor(UITheme.cyan).setText('Connessione al peer host...');
      GameSession.joinOnlineRoom(val)
        .then(() => {
          this.clearModal();
          this.scene.start('LobbyScene');
        })
        .catch((err: unknown) => {
          errLbl.setColor(UITheme.crimson).setText(err instanceof Error ? err.message : 'Codice non trovato');
        });
    };

    const joinBtn = createSciFiButton(this, {
      x: w / 2 - 115,
      y: my + mh - 64,
      w: 230,
      h: 64,
      label: 'CONNETTI',
      accent: UITheme.borderCyan,
      fontSize: 20,
      onClick: doJoin,
    });

    const cancelBtn = createSciFiButton(this, {
      x: w / 2 + 135,
      y: my + mh - 64,
      w: 195,
      h: 64,
      label: 'CHIUDI',
      accent: UITheme.borderCrimson,
      fontSize: 20,
      onClick: () => this.clearModal(),
    });

    root.add([bg, block, panel, title, errLbl, joinBtn, cancelBtn]);
  }

  override update(_time: number, delta: number): void {
    const dt = delta / 1000;
    const { width: w, height: h } = this.scale;
    for (const walker of this.walkers) {
      if (walker.speed > 0) {
        walker.sp.x += walker.speed * dt;
        if (walker.sp.x > w + 90) walker.sp.x = -90;
      }
    }

    this.starTimer -= dt;
    if (this.starTimer <= 0) {
      this.starTimer = 0.95 + Math.random() * 1.4;
      const sx = w * (0.35 + Math.random() * 0.65);
      const sy = Math.random() * h * 0.45;
      const streak = this.add.rectangle(sx, sy, 28, 3, 0x00f5d4, 0.75).setAngle(22);
      this.tweens.add({
        targets: streak,
        x: sx - 260,
        y: sy + 105,
        alpha: 0,
        duration: 620,
        onComplete: () => streak.destroy(),
      });
    }
  }
}
