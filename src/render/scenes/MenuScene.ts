import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { APP_CREATOR, APP_SUBTITLE, APP_TITLE, APP_VERSION, loadPrefs, savePrefs } from '../../config';
import { randomLook, SUIT_COLORS } from '../../content/cosmetics';
import { GameSession } from '../../net/session';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
import { createSciFiButton, drawSciFiPanel, UITheme } from '../ui/Theme';
import { positionOverlayInput } from '../viewport';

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

    // 1. Deep Cosmic Starfield + Animated Multi-Ring Solar Eclipse (Full HD 1080p)
    const stars = this.add.graphics();
    for (let i = 0; i < 200; i++) {
      const sx = (i * 211 + 37) % w;
      const sy = (i * 131 + 19) % h;
      const col = i % 7 === 0 ? 0xff2a6d : i % 3 === 0 ? 0x38bdf8 : 0xe2e8f0;
      stars.fillStyle(col, 0.28 + (i % 5) * 0.14);
      const sz = i % 5 === 0 ? 3 : 2;
      stars.fillRect(sx, sy, sz, sz);
    }

    const eclipseX = w * 0.69;
    const eclipseY = h * 0.44;
    const outerGlow = this.add.circle(eclipseX, eclipseY, 355, 0x7b2cbf, 0.15);
    const corona = this.add.circle(eclipseX, eclipseY, 255, 0xff2a6d, 0.28);

    const orbitRing = this.add.graphics({ x: eclipseX, y: eclipseY });
    orbitRing.lineStyle(3, 0x00f5d4, 0.45);
    orbitRing.beginPath();
    orbitRing.arc(0, 0, 290, 0, Math.PI * 1.15);
    orbitRing.strokePath();
    orbitRing.lineStyle(3, 0xff2a6d, 0.65);
    orbitRing.beginPath();
    orbitRing.arc(0, 0, 232, Math.PI * 0.6, Math.PI * 1.9);
    orbitRing.strokePath();
    this.tweens.add({ targets: orbitRing, rotation: Math.PI * 2, duration: 16000, repeat: -1 });

    this.add.circle(eclipseX, eclipseY, 195, 0x05070f, 1).setStrokeStyle(4, 0xff4d7d, 0.92);

    this.tweens.add({
      targets: [corona, outerGlow],
      scale: 1.09,
      alpha: '+=0.08',
      duration: 2400,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    // Lurking animated Cosmic Parasite inside the Eclipse!
    const lurkKey = ensureOperativeTextures(this, { suit: SUIT_COLORS[1]!.id, visor: 'crimson', helmet: 'none' });
    const lurker = this.add
      .sprite(eclipseX, eclipseY + 18, `${lurkKey}_parasite_0`)
      .setScale(4.0)
      .setTint(0x1f0524)
      .setAlpha(0.78);
    lurker.play(`${lurkKey}_parasite`);

    // 2. Patrolling Full HD 2.5D Pixel Art Squad on Bottom Deck
    const deckY = h - 108;
    const deck = this.add.graphics();
    deck.fillStyle(0x0b1224, 0.96);
    deck.fillRect(0, deckY, w, 108);
    deck.lineStyle(3, 0x1e3a5f, 1);
    deck.lineBetween(0, deckY, w, deckY);

    const used = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const lk = i === 0 ? loadPrefs().look : randomLook(used);
      const key = ensureOperativeTextures(this, lk);
      const sp = this.add
        .sprite((w / 6) * i + 90, deckY + 22, `${key}_walk_0`)
        .setScale(2.7)
        .setOrigin(0.5, 0.88);
      sp.play(i === 5 ? `${key}_parasite` : i === 2 ? `${key}_dance` : `${key}_walk`);
      this.walkers.push({ sp, speed: i === 2 ? 0 : 62 + i * 14 });
    }

    // 3. Player Status Card below Eclipse
    const prefs = loadPrefs();
    const myPreviewKey = ensureOperativeTextures(this, prefs.look);
    const cardW = 390;
    const cardH = 110;
    const cardX = eclipseX - cardW / 2;
    const cardY = eclipseY + 225;
    const badgePanel = this.add.graphics();
    drawSciFiPanel(badgePanel, cardX, cardY, cardW, cardH, UITheme.borderCyan, 0.92);
    const badgeSp = this.add
      .sprite(cardX + 62, cardY + 86, `${myPreviewKey}_idle_0`)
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
    this.add.text(cardX + 120, cardY + 60, 'TUTA PRESSURIZZATA // PRONTO', {
      fontFamily: UITheme.fontMono,
      fontSize: '15px',
      color: UITheme.textMuted,
      resolution: 2,
    });

    // 4. Left Hero Branding & Staggered Full HD Menu Buttons
    const leftX = Math.max(360, w * 0.25);

    this.add
      .text(leftX, 118, APP_SUBTITLE, {
        fontFamily: UITheme.fontMono,
        fontSize: '18px',
        fontStyle: '700',
        color: UITheme.crimson,
        letterSpacing: 3,
        resolution: 2,
      })
      .setOrigin(0.5);

    const heroTitle = this.add
      .text(leftX, 188, APP_TITLE, {
        fontFamily: UITheme.fontDisplay,
        fontSize: '64px',
        fontStyle: '900',
        color: '#ffffff',
        stroke: '#ff2a6d',
        strokeThickness: 3,
        resolution: 2,
      })
      .setOrigin(0.5);
    this.tweens.add({ targets: heroTitle, y: 182, duration: 2000, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

    const btnW = 560;
    const startY = 330;
    const gap = 104;

    const buttons = [
      createSciFiButton(this, {
        x: leftX,
        y: startY,
        w: btnW,
        h: 84,
        label: 'GIOCA CON I BOT',
        sublabel: 'Partita immediata offline contro IA tattica',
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
        h: 84,
        label: 'CREA STANZA ONLINE',
        sublabel: 'Genera codice P2P e link per invitare amici',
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
        h: 84,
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
        h: 76,
        label: 'ARMERIA TUTA',
        accent: UITheme.borderCyan,
        fontSize: 20,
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
        h: 76,
        label: 'GUIDA & AUDIO',
        accent: UITheme.borderCrimson,
        fontSize: 20,
        onHover: () => SoundEngine.playSfx('ui_hover'),
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          this.openGuideModal();
        },
      }),
    ];

    // Crisp staggered entrance slide-in
    buttons.forEach((b, i) => {
      const targetX = b.x;
      b.setX(targetX - 50).setAlpha(0);
      this.tweens.add({
        targets: b,
        x: targetX,
        alpha: 1,
        delay: i * 55,
        duration: 280,
        ease: 'Cubic.easeOut',
      });
    });

    this.statusTxt = this.add
      .text(leftX, startY + gap * 3 + 72, initialError ?? '', {
        fontFamily: UITheme.fontMono,
        fontSize: '18px',
        color: UITheme.crimson,
        resolution: 2,
      })
      .setOrigin(0.5);

    // Top-right Fullscreen + Audio Mute chips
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
        if (document.fullscreenElement) {
          void document.exitFullscreen?.();
        } else {
          void document.documentElement.requestFullscreen?.();
        }
      },
    });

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
      .text(w - 28, h - 18, `v${APP_VERSION} // FULL HD 2.5D // Creato da ${APP_CREATOR}`, {
        fontFamily: UITheme.fontMono,
        fontSize: '16px',
        color: '#8ca0bf',
        resolution: 2,
      })
      .setOrigin(1, 1);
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

  private openGuideModal(): void {
    this.clearModal();
    const { width: w, height: h } = this.scale;
    const root = this.add.container(0, 0).setDepth(1000);
    this.modalContainer = root;

    const bg = this.add.rectangle(w / 2, h / 2, w, h, 0x02040a, 0.84).setInteractive();
    bg.on('pointerdown', () => this.clearModal());

    const mw = 1040;
    const mh = 680;
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCyan, 0.98);
    const block = this.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const title = this.add.text(mx + 38, my + 32, 'MANUALE OPERATIVO & AUDIO', {
      fontFamily: UITheme.fontDisplay,
      fontSize: '30px',
      fontStyle: '900',
      color: UITheme.cyan,
      resolution: 2,
    });

    const guideText = [
      '• MOVIMENTO: WASD / Frecce (o Joystick virtuale ergonomico su mobile)',
      '• AZIONI: [E / Spazio] Usa Task / Sorveglianza / Ripara   |   [R] Segnala Corpo / Emergenza',
      '• OSPITI ECLISSI: [Q] Assimila   |   [F / C] Condotto & Uscite   |   [V] Sabota & Sigilla Porte',
      '• RUOLI SPECIALI: [X] Abilità (Mimetismo, Mutazione, Impulso Radar, Scudo Quantico)',
      '• EMOTE IN PARTITA: [1] Saluto   [2] Sospetto   [3] Danza Zero-G   [4] Scansione',
      '• MAPPA TATTICA: [M] oppure tocca la Minimappa in alto a destra',
    ].join('\n');

    const bodyTxt = this.add.text(mx + 38, my + 104, guideText, {
      fontFamily: UITheme.fontBody,
      fontSize: '25px',
      fontStyle: '600',
      color: '#e8f1ff',
      lineSpacing: 14,
      wordWrap: { width: mw - 76 },
      resolution: 2,
    });

    const prefs = loadPrefs();
    const volLabel = this.add.text(
      mx + 38,
      my + 432,
      `MUSICA: ${Math.round(prefs.musicVol * 100)}%       |       EFFETTI SFX: ${Math.round(prefs.sfxVol * 100)}%`,
      {
        fontFamily: UITheme.fontMono,
        fontSize: '22px',
        color: UITheme.amber,
        resolution: 2,
      },
    );

    const musBtn = createSciFiButton(this, {
      x: mx + 205,
      y: my + 520,
      w: 330,
      h: 66,
      label: 'CAMBIA VOL MUSICA',
      fontSize: 19,
      onClick: () => {
        const p = loadPrefs();
        p.musicVol = Math.round(((p.musicVol + 0.25) % 1.25) * 100) / 100;
        if (p.musicVol > 1) p.musicVol = 0;
        savePrefs(p);
        SoundEngine.refreshPrefs();
        SoundEngine.playSfx('ui_click');
        volLabel.setText(
          `MUSICA: ${Math.round(p.musicVol * 100)}%       |       EFFETTI SFX: ${Math.round(p.sfxVol * 100)}%`,
        );
      },
    });

    const sfxBtn = createSciFiButton(this, {
      x: mx + 570,
      y: my + 520,
      w: 330,
      h: 66,
      label: 'CAMBIA VOL SFX',
      accent: UITheme.borderAmber,
      fontSize: 19,
      onClick: () => {
        const p = loadPrefs();
        p.sfxVol = Math.round(((p.sfxVol + 0.25) % 1.25) * 100) / 100;
        if (p.sfxVol > 1) p.sfxVol = 0.25;
        savePrefs(p);
        SoundEngine.refreshPrefs();
        SoundEngine.playSfx('ui_click');
        volLabel.setText(
          `MUSICA: ${Math.round(p.musicVol * 100)}%       |       EFFETTI SFX: ${Math.round(p.sfxVol * 100)}%`,
        );
      },
    });

    const closeBtn = createSciFiButton(this, {
      x: mx + mw - 135,
      y: my + mh - 62,
      w: 205,
      h: 62,
      label: 'CHIUDI',
      accent: UITheme.borderCrimson,
      fontSize: 20,
      onClick: () => this.clearModal(),
    });

    root.add([bg, block, panel, title, bodyTxt, volLabel, musBtn, sfxBtn, closeBtn]);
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

    // Periodic cosmic shooting stars in background!
    this.starTimer -= dt;
    if (this.starTimer <= 0) {
      this.starTimer = 0.85 + Math.random() * 1.4;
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
