import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { APP_SUBTITLE, APP_TITLE, APP_VERSION, loadPrefs, savePrefs } from '../../config';
import { creditsBlurb, latestPatchNotes } from '../../content/appMeta';
import { COLLAB_PRESETS, randomLook, SUIT_COLORS } from '../../content/cosmetics';
import { MAP_LIST } from '../../content/maps';
import { getActiveSeason, seasonLabel } from '../../content/season';
import { GameSession } from '../../net/session';
import { resetOperativeAtlasIfLarge } from '../pixel/SpriteForge';
import { addIcon } from '../ui/Icons';
import { addOperativeSprite } from '../ui/OperativePreview';
import {
  addScrim,
  Colors,
  createChip,
  createIconButton,
  createSciFiButton,
  Css,
  drawCard,
  drawSciFiPanel,
  fadeInScene,
  goToScene,
  popIn,
  Space,
  staggerIn,
  uiText,
  UITheme,
} from '../ui/Theme';
import { bindSceneRelayout, isCompactScreen, isNativeApp, isPrimaryTouch, positionOverlayInput } from '../viewport';

export class MenuScene extends Phaser.Scene {
  private modalContainer: Phaser.GameObjects.Container | null = null;
  private codeInput: HTMLInputElement | null = null;
  private statusTxt: Phaser.GameObjects.Text | null = null;
  private walkers: { sp: Phaser.GameObjects.Sprite; speed: number }[] = [];
  private starTimer = 0;
  private busy = false;

  constructor() {
    super('MenuScene');
  }

  create(data?: { joinError?: string }): void {
    this.walkers = [];
    this.busy = false;
    this.clearModal();
    resetOperativeAtlasIfLarge(this);
    fadeInScene(this);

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

    this.input.keyboard?.on('keydown-ESC', this.onEsc, this);
    bindSceneRelayout(this, () => this.onResize());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.keyboard?.off('keydown-ESC', this.onEsc, this);
      this.clearModal();
    });
  }

  private onEsc(): void {
    if (this.modalContainer && this.codeInput) this.clearModal();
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

  private setStatus(msg: string, color: string = Css.danger): void {
    this.statusTxt?.setColor(color).setText(msg);
  }

  private buildBackdrop(w: number, h: number): { eclipseX: number; eclipseY: number } {
    const season = getActiveSeason();

    // 1. Deep starfield (static, drawn once)
    const stars = this.add.graphics();
    const starAccent = season === 'halloween' ? 0xff7b00 : season === 'winter' ? 0x67e8f9 : 0xff2a6d;
    for (let i = 0; i < 190; i++) {
      const sx = (i * 211 + 37) % w;
      const sy = (i * 131 + 19) % h;
      const col = i % 6 === 0 ? starAccent : i % 3 === 0 ? 0x38bdf8 : 0xe2e8f0;
      stars.fillStyle(col, 0.22 + (i % 5) * 0.12);
      const sz = i % 5 === 0 ? 3 : 2;
      stars.fillRect(sx, sy, sz, sz);
    }

    // left readability vignette behind the menu column
    const vignette = this.add.graphics();
    for (let i = 0; i < 12; i++) {
      vignette.fillStyle(Colors.void, 0.06);
      vignette.fillRect(0, 0, w * (0.52 - i * 0.025), h);
    }

    // 2. Seasonal solar eclipse
    const eclipseX = w * 0.7;
    const eclipseY = h * 0.42;
    const outerCol = season === 'halloween' ? 0xff7b00 : season === 'winter' ? 0x38bdf8 : 0x7b2cbf;
    const coronaCol = season === 'halloween' ? 0xc026d3 : season === 'winter' ? 0x67e8f9 : 0xff2a6d;

    const outerGlow = this.add.circle(eclipseX, eclipseY, 360, outerCol, 0.14);
    const midGlow = this.add.circle(eclipseX, eclipseY, 300, outerCol, 0.12);
    const corona = this.add.circle(eclipseX, eclipseY, 250, coronaCol, 0.26);

    const orbitRing = this.add.graphics({ x: eclipseX, y: eclipseY });
    orbitRing.lineStyle(2, Colors.primary, 0.4);
    orbitRing.beginPath();
    orbitRing.arc(0, 0, 292, 0, Math.PI * 1.15);
    orbitRing.strokePath();
    orbitRing.lineStyle(3, coronaCol, 0.62);
    orbitRing.beginPath();
    orbitRing.arc(0, 0, 232, Math.PI * 0.6, Math.PI * 1.9);
    orbitRing.strokePath();
    orbitRing.fillStyle(Colors.primary, 0.9);
    orbitRing.fillCircle(292, 0, 5);
    this.tweens.add({ targets: orbitRing, rotation: Math.PI * 2, duration: 18000, repeat: -1 });

    this.add.circle(eclipseX, eclipseY, 195, Colors.void, 1).setStrokeStyle(4, coronaCol, 0.92);

    this.tweens.add({
      targets: [corona, outerGlow, midGlow],
      scale: 1.08,
      alpha: '+=0.06',
      duration: 2600,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    const lurkerLook = {
      suit: SUIT_COLORS[1]!.id,
      pattern: 'none',
      visor: 'crimson',
      helmet: 'none',
      neck: 'none',
      hand: 'none',
      back: 'eva',
    } as const;
    // The Eclipse figure is the hero visual of the menu: a lit core behind it, a glowing rim (larger
    // additive silhouette) and a lighter body tint so it reads on the dark disc instead of vanishing.
    const core = this.add.circle(eclipseX, eclipseY + 10, 150, coronaCol, 0.16).setBlendMode(Phaser.BlendModes.ADD);
    const { sprite: rim } = addOperativeSprite(this, eclipseX, eclipseY + 18, lurkerLook, 'parasite', 4.24);
    rim.setOrigin(0.5, 0.5).setTintFill(coronaCol).setAlpha(0.5).setBlendMode(Phaser.BlendModes.ADD);
    const { sprite: lurker } = addOperativeSprite(this, eclipseX, eclipseY + 18, lurkerLook, 'parasite', 4.0);
    lurker.setOrigin(0.5, 0.5).setTint(0xc04a78).setAlpha(0.96);
    this.tweens.add({
      targets: [rim, core],
      alpha: { from: 0.32, to: 0.62 },
      duration: 1800,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    // 3. Patrol deck with the player + collab cosplay squad
    const deckY = h - 108;
    const deck = this.add.graphics();
    deck.fillStyle(0x0a1122, 0.97);
    deck.fillRect(0, deckY, w, 108);
    deck.fillStyle(Colors.primary, 0.05);
    deck.fillRect(0, deckY, w, 10);
    deck.lineStyle(2, Colors.lineStrong, 1);
    deck.lineBetween(0, deckY, w, deckY);
    deck.lineStyle(1, Colors.line, 0.8);
    for (let x = 0; x < w; x += 96) deck.lineBetween(x, deckY + 12, x - 40, h);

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
      const anim = i === 5 ? 'parasite' : i === 2 ? 'dance' : 'walk';
      const { sprite } = addOperativeSprite(this, (w / 6) * i + 90, deckY + 22, lk, anim, 2.7);
      this.walkers.push({ sp: sprite, speed: i === 2 ? 0 : 62 + i * 12 });
    });

    return { eclipseX, eclipseY };
  }

  private buildSceneLayout(initialError?: string): void {
    const { width: w, height: h } = this.scale;
    const season = getActiveSeason();
    const { eclipseX, eclipseY } = this.buildBackdrop(w, h);

    // —— Left column: brand + menu ——
    const colX = Math.round(Math.max(96, w * 0.065));
    const colW = 620;

    const eyebrow = uiText(this, colX, 128, APP_SUBTITLE, 'label', { color: Css.danger, size: 17 });
    eyebrow.setLetterSpacing(4);
    const accentRule = this.add.graphics();
    accentRule.fillStyle(Colors.danger, 1);
    accentRule.fillRect(colX, 160, 56, 3);
    accentRule.fillStyle(Colors.danger, 0.35);
    accentRule.fillRect(colX + 64, 160, 18, 3);

    const [word1, ...rest] = APP_TITLE.split(' ');
    const title1 = uiText(this, colX - 4, 176, word1 ?? APP_TITLE, 'display', { size: 92 });
    title1.setLetterSpacing(6);
    const title2 = uiText(this, colX - 2, 270, rest.join(' '), 'display', { size: 92 });
    title2.setLetterSpacing(6);
    const grad = title2.context.createLinearGradient(0, 0, title2.width, 0);
    grad.addColorStop(0, '#ff2a6d');
    grad.addColorStop(1, '#a78bfa');
    title2.setFill(grad);

    const tagline = uiText(
      this,
      colX,
      380,
      'Deduzione sociale sci-fi in Pixel Art 2.5D — con i bot offline o con gli amici in P2P.',
      'body',
      { color: Css.textMuted, wordWrap: { width: colW } },
    );

    const ctaY = 520;
    const halfW = (colW - Space.md) / 2;

    const playBtn = createSciFiButton(this, {
      x: colX + colW / 2,
      y: ctaY,
      w: colW,
      h: 104,
      label: 'GIOCA CON I BOT',
      sublabel: `Partita immediata offline su ${MAP_LIST.length} mappe 2.5D`,
      icon: 'play',
      variant: 'primary',
      accent: Colors.primary,
      fontSize: 30,
      onHover: () => SoundEngine.playSfx('ui_hover'),
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        GameSession.startSoloLobby();
        goToScene(this, 'LobbyScene');
      },
    });

    const createBtn = createSciFiButton(this, {
      x: colX + halfW / 2,
      y: ctaY + 118,
      w: halfW,
      h: 92,
      label: 'CREA STANZA',
      sublabel: 'Codice P2P · Web + Android',
      icon: 'users',
      accent: Colors.special,
      fontSize: 21,
      onHover: () => SoundEngine.playSfx('ui_hover'),
      onClick: () => {
        if (this.busy) return;
        this.busy = true;
        SoundEngine.playSfx('ui_click');
        this.setStatus('Inizializzazione nodo P2P in corso...', Css.primary);
        GameSession.createOnlineRoom()
          .then(() => this.scene.start('LobbyScene'))
          .catch((err: unknown) => {
            this.busy = false;
            const msg = err instanceof Error ? err.message : 'Errore rete';
            this.setStatus(`Errore creazione stanza: ${msg}`);
          });
      },
    });

    const joinBtn = createSciFiButton(this, {
      x: colX + halfW + Space.md + halfW / 2,
      y: ctaY + 118,
      w: halfW,
      h: 92,
      label: 'ENTRA CON CODICE',
      sublabel: 'Lobby P2P di un amico',
      icon: 'link',
      accent: Colors.warning,
      fontSize: 21,
      onHover: () => SoundEngine.playSfx('ui_hover'),
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        this.openJoinCodeModal();
      },
    });

    const armoryBtn = createSciFiButton(this, {
      x: colX + halfW / 2,
      y: ctaY + 222,
      w: halfW,
      h: 70,
      label: 'ARMERIA & COLLAB',
      icon: 'armory',
      accent: Colors.special,
      fontSize: 17,
      onHover: () => SoundEngine.playSfx('ui_hover'),
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        goToScene(this, 'ArmoryScene', { returnTo: 'MenuScene' });
      },
    });

    const optionsBtn = createSciFiButton(this, {
      x: colX + halfW + Space.md + halfW / 2,
      y: ctaY + 222,
      w: halfW,
      h: 70,
      label: 'OPZIONI & CREDITI',
      icon: 'settings',
      accent: Colors.primary,
      fontSize: 17,
      onHover: () => SoundEngine.playSfx('ui_hover'),
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        goToScene(this, 'OptionsScene', { returnTo: 'MenuScene' });
      },
    });

    const entries: Phaser.GameObjects.Container[] = [playBtn, createBtn, joinBtn, armoryBtn, optionsBtn];

    // Direct Android APK download (hidden inside the native APK)
    if (!isNativeApp()) {
      const apkBtn = createSciFiButton(this, {
        x: colX + colW / 2,
        y: ctaY + 306,
        w: colW,
        h: 62,
        label: isPrimaryTouch() ? 'SCARICA APP ANDROID (.APK)' : 'SCARICA APK PER TELEFONO',
        icon: 'download',
        variant: 'ghost',
        accent: Colors.success,
        fontSize: 16,
        onHover: () => SoundEngine.playSfx('ui_hover'),
        onClick: () => {
          SoundEngine.playSfx('task_done');
          const a = document.createElement('a');
          a.href = './downloads/eclipse-protocol.apk';
          a.download = 'eclipse-protocol.apk';
          document.body.appendChild(a);
          a.click();
          a.remove();
          this.setStatus('Download di eclipse-protocol.apk avviato!', Css.success);
        },
      });
      entries.push(apkBtn);
    }

    this.statusTxt = uiText(this, colX, ctaY + 356, initialError ?? '', 'bodySm', {
      color: Css.danger,
      fontFamily: UITheme.fontMono,
      size: 18,
      wordWrap: { width: colW },
    });

    staggerIn(this, [eyebrow, title1, title2, tagline], { dy: 0, dx: -30, step: 60, duration: 320 });
    staggerIn(this, entries, { dy: 0, dx: -40, delay: 160, step: 50 });

    // —— Right: player identity card under the eclipse ——
    const prefs = loadPrefs();
    const cardW = isCompactScreen() ? 580 : 460;
    const cardH = 124;
    const cardX = eclipseX - cardW / 2;
    const cardY = eclipseY + 244;
    const card = this.add.container(0, 0);
    const cg = this.add.graphics();
    drawCard(cg, cardX, cardY, cardW, cardH, { fill: Colors.surface0, stroke: Colors.lineStrong, radius: 16, shadow: true });
    cg.fillStyle(Colors.primary, 0.08);
    cg.fillCircle(cardX + 66, cardY + cardH / 2, 46);
    cg.lineStyle(1.5, Colors.primary, 0.45);
    cg.strokeCircle(cardX + 66, cardY + cardH / 2, 46);
    const { sprite: badgeSp } = addOperativeSprite(this, cardX + 66, cardY + 106, prefs.look, 'wave', 1.7);
    const nameTxt = uiText(this, cardX + 132, cardY + 24, prefs.name, 'h2', { color: Css.primary, size: 26 });
    const chip = createChip(
      this,
      cardX + 132,
      cardY + 86,
      season !== 'none' ? `Evento: ${seasonLabel(season)}` : 'Tuta EVA · Pronto',
      { accent: season !== 'none' ? Colors.warning : Colors.success, icon: season !== 'none' ? 'star' : 'check', size: 13 },
    );
    const chipMax = cardW - 132 - 64;
    if (chip.width > chipMax) chip.setScale(chipMax / chip.width);
    if (nameTxt.width > chipMax) nameTxt.setScale(chipMax / nameTxt.width);
    const editIc = addIcon(this, cardX + cardW - 36, cardY + cardH / 2, 'chevronRight', 26, Colors.textMuted);
    const hit = this.add
      .rectangle(cardX + cardW / 2, cardY + cardH / 2, cardW, cardH, 0xffffff, 0)
      .setInteractive({ useHandCursor: true });
    // Navigate only for a press that STARTED on the card: a tap on a modal backdrop above the card
    // closes the modal on pointerdown and must not open the Armory on the matching pointerup.
    let cardPressed = false;
    hit.on('pointerover', () => editIc.setTint(Colors.primary));
    hit.on('pointerout', () => {
      cardPressed = false;
      editIc.setTint(Colors.textMuted);
    });
    hit.on('pointerdown', () => {
      cardPressed = true;
    });
    hit.on('pointerup', () => {
      if (!cardPressed) return;
      cardPressed = false;
      SoundEngine.playSfx('ui_click');
      goToScene(this, 'ArmoryScene', { returnTo: 'MenuScene' });
    });
    card.add([cg, badgeSp, nameTxt, chip, editIc, hit]);
    popIn(this, card, 420);

    // —— Top-right utilities ——
    // phones: the enlarged captions under the icons need more room
    const compact = isCompactScreen();
    let tx = w - (compact ? 92 : 64);
    createIconButton(this, {
      x: tx,
      y: 64,
      icon: SoundEngine.isMuted() ? 'soundOff' : 'sound',
      accent: SoundEngine.isMuted() ? Colors.danger : Colors.primary,
      active: SoundEngine.isMuted(),
      tooltip: SoundEngine.isMuted() ? 'AUDIO OFF' : 'AUDIO ON',
      onClick: () => {
        SoundEngine.toggleMute();
        this.scene.restart();
      },
    });
    tx -= compact ? 150 : 84;
    if (!isNativeApp()) {
      createIconButton(this, {
        x: tx,
        y: 64,
        icon: 'fullscreen',
        accent: Colors.special,
        tooltip: 'SCHERMO',
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          if (document.fullscreenElement) void document.exitFullscreen?.()?.catch(() => undefined);
          else void document.documentElement.requestFullscreen?.()?.catch(() => undefined);
        },
      });
    }

    // —— Footer ——
    uiText(this, w - 28, h - 18, `v${APP_VERSION}  //  ${creditsBlurb()}`, 'caption', {
      color: '#8ea3c4',
      size: 15,
    }).setOrigin(1, 1);
  }

  private buildModalFrame(
    mw: number,
    mh: number,
    accent: number,
    onBackdrop: (() => void) | null,
    depth: number,
  ): { root: Phaser.GameObjects.Container; mx: number; my: number } {
    this.clearModal();
    const { width: w, height: h } = this.scale;
    const root = this.add.container(0, 0).setDepth(depth);
    this.modalContainer = root;
    const bg = addScrim(this, 0.84, onBackdrop ?? undefined);
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;
    const panel = this.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, accent, 0.98);
    const block = this.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();
    root.add([bg, block, panel]);
    popIn(this, root);
    return { root, mx, my };
  }

  private openLatestPatchModal(): void {
    const note = latestPatchNotes();
    const mw = 1100;
    const mh = 720;
    const dismiss = (): void => {
      const p = loadPrefs();
      p.seenVersion = APP_VERSION;
      savePrefs(p);
      SoundEngine.playSfx('ui_click');
      this.clearModal();
    };
    const { root, mx, my } = this.buildModalFrame(mw, mh, Colors.primary, dismiss, 1200);

    const eyebrow = createChip(this, mx + 44, my + 50, `Aggiornamento v${note.version}`, {
      accent: Colors.primary,
      icon: 'star',
    });
    const title = uiText(this, mx + 44, my + 82, note.title, 'h1', {
      size: 28,
      wordWrap: { width: mw - 88 },
    });
    root.add([eyebrow, title]);

    let by = my + 82 + title.height + Space.lg;
    for (const b of note.bullets) {
      const dot = addIcon(this, mx + 56, by + 14, 'check', 20, Colors.success);
      const t = uiText(this, mx + 80, by, b, 'body', { size: 22, wordWrap: { width: mw - 130 } });
      root.add([dot, t]);
      by += t.height + 14;
    }

    const okBtn = createSciFiButton(this, {
      x: mx + mw / 2,
      y: my + mh - 64,
      w: 300,
      h: 70,
      label: 'HO CAPITO',
      icon: 'check',
      variant: 'primary',
      accent: Colors.success,
      fontSize: 22,
      onClick: dismiss,
    });
    root.add(okBtn);
  }

  private openJoinCodeModal(): void {
    const { width: w } = this.scale;
    const mw = 680;
    const mh = 420;
    const { root, mx, my } = this.buildModalFrame(mw, mh, Colors.warning, () => this.clearModal(), 1000);

    const ic = addIcon(this, mx + 64, my + 64, 'link', 34, Colors.warning);
    const title = uiText(this, mx + 98, my + 44, 'ENTRA CON CODICE', 'h1', { size: 28, color: Css.warning });
    const sub = uiText(this, mx + 98, my + 84, 'Chiedi all’host il codice di 5 caratteri della stanza.', 'bodySm', {
      color: Css.textMuted,
    });

    const errLbl = uiText(this, w / 2, my + 262, '', 'caption', { size: 17, color: Css.danger }).setOrigin(0.5);

    const doJoin = (): void => {
      const val = this.codeInput?.value ?? '';
      errLbl.setColor(Css.primary).setText('Connessione al peer host...');
      GameSession.joinOnlineRoom(val)
        .then(() => {
          this.clearModal();
          this.scene.start('LobbyScene');
        })
        .catch((err: unknown) => {
          errLbl.setColor(Css.danger).setText(err instanceof Error ? err.message : 'Codice non trovato');
        });
    };

    const overlay = document.getElementById('ui-overlay');
    if (overlay) {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.maxLength = 5;
      inp.placeholder = 'K7X9P';
      inp.className = 'eclipse-input interactive';
      inp.style.textAlign = 'center';
      inp.style.fontSize = 'clamp(16px, 3.2vmin, 30px)';
      inp.style.letterSpacing = '8px';
      inp.style.textTransform = 'uppercase';
      inp.style.borderColor = 'rgba(255, 183, 3, 0.6)';
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') doJoin();
        else if (e.key === 'Escape') this.clearModal();
      });
      overlay.appendChild(inp);
      positionOverlayInput(inp, w / 2 - 200, my + 146, 400, 80, this);
      inp.focus();
      this.codeInput = inp;
    }

    const joinBtn = createSciFiButton(this, {
      x: mx + mw / 2 - 120,
      y: my + mh - 64,
      w: 260,
      h: 68,
      label: 'CONNETTI',
      icon: 'play',
      variant: 'primary',
      accent: Colors.warning,
      fontSize: 20,
      onClick: doJoin,
    });

    const cancelBtn = createSciFiButton(this, {
      x: mx + mw / 2 + 150,
      y: my + mh - 64,
      w: 200,
      h: 68,
      label: 'CHIUDI',
      variant: 'ghost',
      accent: Colors.danger,
      fontSize: 18,
      onClick: () => this.clearModal(),
    });

    root.add([ic, title, sub, errLbl, joinBtn, cancelBtn]);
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
      const sx = w * (0.4 + Math.random() * 0.6);
      const sy = Math.random() * h * 0.45;
      const streak = this.add.rectangle(sx, sy, 30, 2, Colors.primary, 0.75).setAngle(22);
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
