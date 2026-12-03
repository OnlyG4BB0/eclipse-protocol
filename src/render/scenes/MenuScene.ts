import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { APP_CREATOR, APP_SUBTITLE, APP_TITLE, APP_VERSION, loadPrefs, savePrefs } from '../../config';
import { randomLook, SUIT_COLORS } from '../../content/cosmetics';
import { GameSession } from '../../net/session';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
import { createSciFiButton, drawSciFiPanel, UITheme } from '../ui/Theme';

export class MenuScene extends Phaser.Scene {
  private modalContainer: Phaser.GameObjects.Container | null = null;
  private codeInput: HTMLInputElement | null = null;
  private statusTxt: Phaser.GameObjects.Text | null = null;
  private walkers: { sp: Phaser.GameObjects.Sprite; speed: number }[] = [];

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
    this.scene.restart();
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

    // 1. Deep Cosmic Starfield + Animated Solar Eclipse
    const stars = this.add.graphics();
    for (let i = 0; i < 140; i++) {
      const sx = (i * 173 + 29) % w;
      const sy = (i * 97 + 13) % h;
      const col = i % 7 === 0 ? 0xff2a6d : i % 3 === 0 ? 0x38bdf8 : 0xe2e8f0;
      stars.fillStyle(col, 0.25 + (i % 5) * 0.14);
      stars.fillRect(sx, sy, i % 6 === 0 ? 2 : 1, i % 6 === 0 ? 2 : 1);
    }

    const eclipseX = w * 0.68;
    const eclipseY = h * 0.44;
    const outerGlow = this.add.circle(eclipseX, eclipseY, Math.min(w, h) * 0.34, 0x7b2cbf, 0.16);
    const corona = this.add.circle(eclipseX, eclipseY, Math.min(w, h) * 0.24, 0xff2a6d, 0.28);
    const disc = this.add
      .circle(eclipseX, eclipseY, Math.min(w, h) * 0.18, 0x05070f, 1)
      .setStrokeStyle(3, 0xff4d7d, 0.9);

    this.tweens.add({
      targets: [corona, outerGlow],
      scale: 1.09,
      alpha: '+=0.08',
      duration: 2600,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    // 2. Station Deck Silhouette & Patrolling 2.5D Pixel Operatives at bottom
    const deckY = h - 68;
    const deck = this.add.graphics();
    deck.fillStyle(0x0b1224, 0.95);
    deck.fillRect(0, deckY, w, 68);
    deck.lineStyle(2, 0x1e3a5f, 1);
    deck.lineBetween(0, deckY, w, deckY);

    const used = new Set<string>();
    for (let i = 0; i < 5; i++) {
      const lk = i === 0 ? loadPrefs().look : randomLook(used);
      const key = ensureOperativeTextures(this, lk);
      const sp = this.add
        .sprite((w / 5) * i + 60, deckY + 14, `${key}_walk_0`)
        .setScale(1.85)
        .setOrigin(0.5, 0.88);
      sp.play(i === 4 ? `${key}_parasite` : `${key}_walk`);
      this.walkers.push({ sp, speed: 42 + i * 9 });
    }

    // Lurking parasite silhouette inside the eclipse disc!
    const lurkKey = ensureOperativeTextures(this, { suit: SUIT_COLORS[1]!.id, visor: 'crimson', helmet: 'none' });
    const lurker = this.add
      .sprite(eclipseX, eclipseY + 14, `${lurkKey}_parasite_0`)
      .setScale(2.6)
      .setTint(0x18041c)
      .setAlpha(0.75);
    lurker.play(`${lurkKey}_parasite`);

    // 3. Left Hero Branding & Main Menu Buttons
    const leftX = Math.max(210, Math.min(310, w * 0.26));

    this.add
      .text(leftX, h * 0.13, APP_SUBTITLE, {
        fontFamily: UITheme.fontMono,
        fontSize: '12px',
        fontStyle: '700',
        color: UITheme.crimson,
        letterSpacing: 2,
      })
      .setOrigin(0.5);

    this.add
      .text(leftX, h * 0.21, APP_TITLE, {
        fontFamily: UITheme.fontDisplay,
        fontSize: w < 760 ? '30px' : '42px',
        fontStyle: '900',
        color: '#ffffff',
        stroke: '#ff2a6d',
        strokeThickness: 2,
      })
      .setOrigin(0.5);

    const prefs = loadPrefs();
    const myPreviewKey = ensureOperativeTextures(this, prefs.look);
    const badgePanel = this.add.graphics();
    drawSciFiPanel(badgePanel, eclipseX - 115, eclipseY + Math.min(w, h) * 0.21, 230, 68, UITheme.borderCyan, 0.9);
    const badgeSp = this.add
      .sprite(eclipseX - 80, eclipseY + Math.min(w, h) * 0.21 + 52, `${myPreviewKey}_idle_0`)
      .setScale(1.2)
      .setOrigin(0.5, 0.88);
    badgeSp.play(`${myPreviewKey}_idle`);
    this.add.text(eclipseX - 48, eclipseY + Math.min(w, h) * 0.21 + 14, prefs.name, {
      fontFamily: UITheme.fontDisplay,
      fontSize: '15px',
      fontStyle: '700',
      color: UITheme.cyan,
    });
    this.add.text(eclipseX - 48, eclipseY + Math.min(w, h) * 0.21 + 36, 'OPERATIVO PRONTO', {
      fontFamily: UITheme.fontMono,
      fontSize: '11px',
      color: UITheme.textMuted,
    });

    const btnW = Math.min(340, w * 0.44);
    const startY = h * 0.34;
    const gap = 60;

    createSciFiButton(this, {
      x: leftX,
      y: startY,
      w: btnW,
      h: 50,
      label: 'GIOCA CON I BOT',
      sublabel: 'Partita immediata offline contro IA tattica',
      accent: UITheme.borderCyan,
      onHover: () => SoundEngine.playSfx('ui_hover'),
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        GameSession.startSoloLobby();
        this.scene.start('LobbyScene');
      },
    });

    createSciFiButton(this, {
      x: leftX,
      y: startY + gap,
      w: btnW,
      h: 50,
      label: 'CREA STANZA ONLINE',
      sublabel: 'Genera codice P2P e link per invitare amici',
      accent: UITheme.borderViolet,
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
    });

    createSciFiButton(this, {
      x: leftX,
      y: startY + gap * 2,
      w: btnW,
      h: 50,
      label: 'ENTRA CON CODICE',
      sublabel: 'Collegati alla lobby P2P di un amico',
      accent: UITheme.borderAmber,
      onHover: () => SoundEngine.playSfx('ui_hover'),
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        this.openJoinCodeModal();
      },
    });

    createSciFiButton(this, {
      x: leftX - btnW * 0.26,
      y: startY + gap * 3,
      w: btnW * 0.48,
      h: 46,
      label: 'ARMERIA',
      accent: UITheme.borderCyan,
      fontSize: 13,
      onHover: () => SoundEngine.playSfx('ui_hover'),
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        this.scene.start('ArmoryScene', { returnTo: 'MenuScene' });
      },
    });

    createSciFiButton(this, {
      x: leftX + btnW * 0.26,
      y: startY + gap * 3,
      w: btnW * 0.48,
      h: 46,
      label: 'GUIDA & AUDIO',
      accent: UITheme.borderCrimson,
      fontSize: 13,
      onHover: () => SoundEngine.playSfx('ui_hover'),
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        this.openGuideModal();
      },
    });

    this.statusTxt = this.add
      .text(leftX, startY + gap * 3 + 42, initialError ?? '', {
        fontFamily: UITheme.fontMono,
        fontSize: '12px',
        color: UITheme.crimson,
      })
      .setOrigin(0.5);

    // Top-right Mute button & Footer version
    const muteBtn = createSciFiButton(this, {
      x: w - 76,
      y: 34,
      w: 120,
      h: 36,
      label: SoundEngine.isMuted() ? 'AUDIO: OFF' : 'AUDIO: ON',
      accent: SoundEngine.isMuted() ? UITheme.borderCrimson : UITheme.borderCyan,
      fontSize: 12,
      onClick: () => {
        SoundEngine.toggleMute();
        this.scene.restart();
      },
    });
    void muteBtn;
    void disc;

    this.add
      .text(w - 18, h - 14, `v${APP_VERSION} // Creato da ${APP_CREATOR}`, {
        fontFamily: UITheme.fontMono,
        fontSize: '11px',
        color: '#64748b',
      })
      .setOrigin(1, 1);
  }

  private openJoinCodeModal(): void {
    this.clearModal();
    const { width: w, height: h } = this.scale;
    const root = this.add.container(0, 0).setDepth(1000);
    this.modalContainer = root;

    const bg = this.add.rectangle(w / 2, h / 2, w, h, 0x02040a, 0.78).setInteractive();
    bg.on('pointerdown', () => this.clearModal());

    const mw = 400;
    const mh = 250;
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderAmber, 0.98);
    const block = this.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const title = this.add
      .text(w / 2, my + 32, 'INSERISCI CODICE STANZA', {
        fontFamily: UITheme.fontDisplay,
        fontSize: '18px',
        fontStyle: '800',
        color: UITheme.amber,
      })
      .setOrigin(0.5);

    const errLbl = this.add
      .text(w / 2, my + 148, '', {
        fontFamily: UITheme.fontMono,
        fontSize: '12px',
        color: UITheme.crimson,
      })
      .setOrigin(0.5);

    const overlay = document.getElementById('ui-overlay');
    if (overlay) {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.maxLength = 5;
      inp.placeholder = 'ES: K7X9P';
      inp.className = 'eclipse-input interactive';
      inp.style.position = 'fixed';
      inp.style.left = `${window.innerWidth / 2 - 110}px`;
      inp.style.top = `${window.innerHeight / 2 - 28}px`;
      inp.style.width = '220px';
      inp.style.textAlign = 'center';
      inp.style.fontSize = '22px';
      inp.style.letterSpacing = '6px';
      inp.style.textTransform = 'uppercase';
      overlay.appendChild(inp);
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
      x: w / 2 - 68,
      y: my + mh - 44,
      w: 145,
      h: 42,
      label: 'CONNETTI',
      accent: UITheme.borderCyan,
      fontSize: 13,
      onClick: doJoin,
    });

    const cancelBtn = createSciFiButton(this, {
      x: w / 2 + 82,
      y: my + mh - 44,
      w: 120,
      h: 42,
      label: 'CHIUDI',
      accent: UITheme.borderCrimson,
      fontSize: 13,
      onClick: () => this.clearModal(),
    });

    root.add([bg, block, panel, title, errLbl, joinBtn, cancelBtn]);
  }

  private openGuideModal(): void {
    this.clearModal();
    const { width: w, height: h } = this.scale;
    const root = this.add.container(0, 0).setDepth(1000);
    this.modalContainer = root;

    const bg = this.add.rectangle(w / 2, h / 2, w, h, 0x02040a, 0.82).setInteractive();
    bg.on('pointerdown', () => this.clearModal());

    const mw = Math.min(640, w - 36);
    const mh = Math.min(430, h - 36);
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCyan, 0.98);
    const block = this.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const title = this.add.text(mx + 24, my + 20, 'MANUALE OPERATIVO & AUDIO', {
      fontFamily: UITheme.fontDisplay,
      fontSize: '19px',
      fontStyle: '800',
      color: UITheme.cyan,
    });

    const guideText = [
      '• MOVIMENTO: WASD / Frecce (o Joystick virtuale su mobile)',
      '• AZIONI: [E / Spazio] Usa Task / Sorveglianza / Ripara   |   [R] Segnala Corpo / Emergenza',
      '• OSPITI ECLISSI: [Q] Assimila   |   [F] Condotto   |   [V] Sabota & Sigilla Porte',
      '• RUOLI SPECIALI: [X] Attiva Abilità (Mimetismo, Mutazione, Impulso Radar, Scudo Quantico)',
      '• MAPPA TATTICA: [M] Mostra / Nascondi planimetria stazione',
    ].join('\n');

    const bodyTxt = this.add.text(mx + 24, my + 64, guideText, {
      fontFamily: UITheme.fontBody,
      fontSize: '16px',
      fontStyle: '600',
      color: '#e2e8f0',
      lineSpacing: 8,
      wordWrap: { width: mw - 48 },
    });

    const prefs = loadPrefs();
    const volLabel = this.add.text(
      mx + 24,
      my + 258,
      `MUSICA: ${Math.round(prefs.musicVol * 100)}%     |     EFFETTI SFX: ${Math.round(prefs.sfxVol * 100)}%`,
      {
        fontFamily: UITheme.fontMono,
        fontSize: '14px',
        color: UITheme.amber,
      },
    );

    const musBtn = createSciFiButton(this, {
      x: mx + 125,
      y: my + 312,
      w: 195,
      h: 40,
      label: 'CAMBIA VOL MUSICA',
      fontSize: 12,
      onClick: () => {
        const p = loadPrefs();
        p.musicVol = Math.round(((p.musicVol + 0.25) % 1.25) * 100) / 100;
        if (p.musicVol > 1) p.musicVol = 0;
        savePrefs(p);
        SoundEngine.refreshPrefs();
        SoundEngine.playSfx('ui_click');
        volLabel.setText(`MUSICA: ${Math.round(p.musicVol * 100)}%     |     EFFETTI SFX: ${Math.round(p.sfxVol * 100)}%`);
      },
    });

    const sfxBtn = createSciFiButton(this, {
      x: mx + 345,
      y: my + 312,
      w: 195,
      h: 40,
      label: 'CAMBIA VOL SFX',
      accent: UITheme.borderAmber,
      fontSize: 12,
      onClick: () => {
        const p = loadPrefs();
        p.sfxVol = Math.round(((p.sfxVol + 0.25) % 1.25) * 100) / 100;
        if (p.sfxVol > 1) p.sfxVol = 0.25;
        savePrefs(p);
        SoundEngine.refreshPrefs();
        SoundEngine.playSfx('ui_click');
        volLabel.setText(`MUSICA: ${Math.round(p.musicVol * 100)}%     |     EFFETTI SFX: ${Math.round(p.sfxVol * 100)}%`);
      },
    });

    const closeBtn = createSciFiButton(this, {
      x: mx + mw - 86,
      y: my + mh - 40,
      w: 130,
      h: 40,
      label: 'CHIUDI',
      accent: UITheme.borderCrimson,
      fontSize: 13,
      onClick: () => this.clearModal(),
    });

    root.add([bg, block, panel, title, bodyTxt, volLabel, musBtn, sfxBtn, closeBtn]);
  }

  override update(_time: number, delta: number): void {
    const dt = delta / 1000;
    const w = this.scale.width;
    for (const walker of this.walkers) {
      walker.sp.x += walker.speed * dt;
      if (walker.sp.x > w + 50) walker.sp.x = -50;
    }
  }
}
