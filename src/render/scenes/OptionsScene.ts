import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { APP_VERSION, loadPrefs, savePrefs } from '../../config';
import { creditsBlurb, PATCH_NOTES } from '../../content/appMeta';
import { getActiveSeason, seasonLabel } from '../../content/season';
import { ProximityVoice } from '../../net/voice';
import type { QualityPreset, SeasonPreference } from '../../types';
import { createSciFiButton, drawSciFiPanel, UITheme } from '../ui/Theme';
import { bindSceneRelayout, isCompactScreen, uiFontSize } from '../viewport';
import { VISION_RAYS_BY_QUALITY } from '../world/Lighting2D';

export class OptionsScene extends Phaser.Scene {
  private returnTo = 'MenuScene';
  private voiceNote: string | null = null;
  private patchModal: Phaser.GameObjects.Container | null = null;

  constructor() {
    super('OptionsScene');
  }

  create(data?: { returnTo?: string; voiceNote?: string }): void {
    this.returnTo = data?.returnTo ?? 'MenuScene';
    this.voiceNote = data?.voiceNote ?? null;
    this.patchModal = null;
    this.buildUI();

    bindSceneRelayout(this, () => this.onResize());
  }

  private onResize(): void {
    if (this.scene.isActive('OptionsScene')) this.scene.restart({ returnTo: this.returnTo });
  }

  private buildUI(): void {
    const { width: w, height: h } = this.scale;
    const pw = Math.min(1560, w - 56);
    const ph = Math.min(960, h - 56);
    const px = w / 2 - pw / 2;
    const py = h / 2 - ph / 2;

    const panel = this.add.graphics();
    drawSciFiPanel(panel, px, py, pw, ph, UITheme.borderCyan, 0.97);

    this.add.text(px + 42, py + 32, 'OPZIONI DI SISTEMA, AUDIO & CREDITI', {
      fontFamily: UITheme.fontDisplay,
      fontSize: `${uiFontSize(32)}px`,
      fontStyle: '900',
      color: '#ffffff',
      resolution: 2,
    });

    const prefs = loadPrefs();
    const leftX = px + 46;
    const rightX = px + Math.floor(pw * 0.52);
    const colW = Math.floor(pw * 0.44);

    // —— Left Column: Audio & Voice ——
    this.add.text(leftX, py + 108, 'AUDIO & CHAT VOCALE PROSSIMITÀ:', {
      fontFamily: UITheme.fontMono,
      fontSize: `${uiFontSize(20)}px`,
      fontStyle: '700',
      color: UITheme.cyan,
      resolution: 2,
    });

    const leftRows: { label: string; value: string; accent: number; onClick: () => void }[] = [
      {
        label: 'Volume Musica OST',
        value: `${Math.round(prefs.musicVol * 100)}%`,
        accent: UITheme.borderCyan,
        onClick: () => {
          const p = loadPrefs();
          const steps = [0, 0.25, 0.5, 0.75, 1];
          const curIdx = steps.findIndex((v) => Math.abs(v - p.musicVol) < 0.12);
          p.musicVol = steps[(curIdx + 1) % steps.length]!;
          savePrefs(p);
          SoundEngine.refreshPrefs();
          this.scene.restart({ returnTo: this.returnTo });
        },
      },
      {
        label: 'Volume Effetti SFX',
        value: `${Math.round(prefs.sfxVol * 100)}%`,
        accent: UITheme.borderCyan,
        onClick: () => {
          const p = loadPrefs();
          const steps = [0, 0.25, 0.5, 0.8, 1];
          const curIdx = steps.findIndex((v) => Math.abs(v - p.sfxVol) < 0.12);
          p.sfxVol = steps[(curIdx + 1) % steps.length]!;
          savePrefs(p);
          SoundEngine.refreshPrefs();
          this.scene.restart({ returnTo: this.returnTo });
        },
      },
      {
        label: 'Volume Voce Prossimità',
        value: `${Math.round(prefs.voiceVol * 100)}%`,
        accent: UITheme.borderViolet,
        onClick: () => {
          const p = loadPrefs();
          const steps = [0.25, 0.5, 0.75, 1];
          const curIdx = steps.findIndex((v) => Math.abs(v - p.voiceVol) < 0.12);
          p.voiceVol = steps[(curIdx + 1) % steps.length]!;
          savePrefs(p);
          this.scene.restart({ returnTo: this.returnTo });
        },
      },
      {
        label: 'Chat Vocale di Prossimità',
        value: prefs.voiceEnabled ? 'ATTIVA' : 'DISATTIVA',
        accent: prefs.voiceEnabled ? 0x38ef7d : UITheme.borderCrimson,
        onClick: () => {
          const p = loadPrefs();
          if (!p.voiceEnabled) {
            void ProximityVoice.enableMic().then((ok) => {
              p.voiceEnabled = ok;
              savePrefs(p);
              this.scene.restart({
                returnTo: this.returnTo,
                voiceNote: ok
                  ? undefined
                  : window.isSecureContext
                    ? 'Microfono negato o non disponibile: consenti l’accesso al microfono e riprova.'
                    : 'Il microfono richiede HTTPS: apri il gioco dal link https (GitHub Pages) o dall’APK.',
              });
            });
          } else {
            ProximityVoice.disable();
            p.voiceEnabled = false;
            savePrefs(p);
            this.scene.restart({ returnTo: this.returnTo });
          }
        },
      },
      {
        label: 'Audio Generale',
        value: prefs.muted ? 'MUTO' : 'ATTIVO',
        accent: prefs.muted ? UITheme.borderCrimson : 0x38ef7d,
        onClick: () => {
          SoundEngine.toggleMute();
          this.scene.restart({ returnTo: this.returnTo });
        },
      },
    ];

    leftRows.forEach((row, idx) => {
      const ry = py + 162 + idx * 92;
      this.add.text(leftX, ry + 14, row.label, {
        fontFamily: UITheme.fontBody,
        fontSize: `${uiFontSize(26)}px`,
        fontStyle: '700',
        color: '#e8f1ff',
        resolution: 2,
      });
      createSciFiButton(this, {
        x: leftX + colW - 115,
        y: ry + 32,
        w: 225,
        h: 64,
        label: row.value,
        accent: row.accent,
        fontSize: 19,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          row.onClick();
        },
      });
    });

    const voiceHint =
      this.voiceNote ??
      (prefs.voiceEnabled
        ? 'Online: senti chi è vicino a te (attutito dietro i muri), tutti durante le riunioni. Usa il tasto microfono in partita per mutarti.'
        : 'Disattivata: non trasmetti né ricevi audio. Attivala per parlare con chi ti è vicino nelle partite online.');
    this.add.text(leftX, py + 162 + leftRows.length * 92 + 6, voiceHint, {
      fontFamily: UITheme.fontBody,
      fontSize: `${uiFontSize(19)}px`,
      color: this.voiceNote ? '#ff8fa3' : UITheme.textMuted,
      wordWrap: { width: colW },
      resolution: 2,
    });

    // —— Right Column: Performance, Mobile Controls & Seasonal Theme ——
    this.add.text(rightX, py + 108, 'OTTIMIZZAZIONE, TOUCH & STAGIONI:', {
      fontFamily: UITheme.fontMono,
      fontSize: `${uiFontSize(20)}px`,
      fontStyle: '700',
      color: UITheme.amber,
      resolution: 2,
    });

    const qualityLabels: Record<QualityPreset, string> = {
      high: `ALTA (${VISION_RAYS_BY_QUALITY.high} RAGGI)`,
      balanced: `BILANCIATA (${VISION_RAYS_BY_QUALITY.balanced})`,
      performance: `PRESTAZIONI (${VISION_RAYS_BY_QUALITY.performance})`,
    };
    const seasonLabels: Record<SeasonPreference, string> = {
      auto: `AUTO (${seasonLabel(getActiveSeason()).split(' ')[0]})`,
      none: 'STANDARD',
      halloween: 'HALLOWEEN',
      winter: 'INVERNO',
    };

    const rightRows: { label: string; value: string; accent: number; onClick: () => void }[] = [
      {
        label: 'Qualità Grafica & Raycast',
        value: qualityLabels[prefs.quality],
        accent: UITheme.borderAmber,
        onClick: () => {
          const p = loadPrefs();
          const seq: QualityPreset[] = ['high', 'balanced', 'performance'];
          p.quality = seq[(seq.indexOf(p.quality) + 1) % seq.length]!;
          savePrefs(p);
          this.scene.restart({ returnTo: this.returnTo });
        },
      },
      {
        label: 'Scala Joystick & Tasti Touch',
        value: `${Math.round(prefs.touchScale * 100)}%`,
        accent: UITheme.borderCyan,
        onClick: () => {
          const p = loadPrefs();
          const steps = [0.75, 0.9, 1.0, 1.15, 1.35];
          const curIdx = steps.findIndex((v) => Math.abs(v - p.touchScale) < 0.08);
          p.touchScale = steps[(curIdx + 1) % steps.length]!;
          savePrefs(p);
          this.scene.restart({ returnTo: this.returnTo });
        },
      },
      {
        label: 'Mostra Contatore FPS',
        value: prefs.showFps ? 'VISIBILE' : 'NASCOSTO',
        accent: prefs.showFps ? 0x38ef7d : 0x475569,
        onClick: () => {
          const p = loadPrefs();
          p.showFps = !p.showFps;
          savePrefs(p);
          this.scene.restart({ returnTo: this.returnTo });
        },
      },
      {
        label: 'Atmosfera Evento Stagionale',
        value: seasonLabels[prefs.seasonOverride],
        accent: UITheme.borderViolet,
        onClick: () => {
          const p = loadPrefs();
          const seq: SeasonPreference[] = ['auto', 'none', 'halloween', 'winter'];
          p.seasonOverride = seq[(seq.indexOf(p.seasonOverride) + 1) % seq.length]!;
          savePrefs(p);
          SoundEngine.playMusic('menu', true);
          this.scene.restart({ returnTo: this.returnTo });
        },
      },
    ];

    rightRows.forEach((row, idx) => {
      const ry = py + 162 + idx * 92;
      this.add.text(rightX, ry + 14, row.label, {
        fontFamily: UITheme.fontBody,
        fontSize: `${uiFontSize(26)}px`,
        fontStyle: '700',
        color: '#e8f1ff',
        resolution: 2,
      });
      createSciFiButton(this, {
        x: rightX + colW - 130,
        y: ry + 32,
        w: 260,
        h: 64,
        label: row.value,
        accent: row.accent,
        fontSize: 16,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          row.onClick();
        },
      });
    });

    // Credits banner
    const credBox = this.add.graphics();
    drawSciFiPanel(credBox, leftX, py + ph - 258, pw - 92, 128, UITheme.borderViolet, 0.92, 0x0e152b);
    this.add.text(leftX + 28, py + ph - 238, `CREDITI  //  ECLIPSE PROTOCOL v${APP_VERSION}`, {
      fontFamily: UITheme.fontMono,
      fontSize: `${uiFontSize(18)}px`,
      fontStyle: '700',
      color: UITheme.violet,
      resolution: 2,
    });
    this.add.text(leftX + 28, py + ph - 196, creditsBlurb(), {
      fontFamily: UITheme.fontDisplay,
      fontSize: `${uiFontSize(24)}px`,
      fontStyle: '800',
      color: '#ffffff',
      resolution: 2,
    });
    const credLine = this.add.text(
      leftX + 28,
      py + ph - 158,
      isCompactScreen()
        ? 'Collab Pack Cosplay, 4 mappe 2.5D e cross-play P2P Web + Android.'
        : 'Include Cosplay Collab Pack (Spring-Mech, Ghost-Mask, Fredbear-Unit, Freddy-Unit), 4 mappe 2.5D e cross-play P2P Web + Android APK.',
      {
        fontFamily: UITheme.fontBody,
        fontSize: `${uiFontSize(21)}px`,
        color: UITheme.textMuted,
        resolution: 2,
      },
    );
    const credMaxW = pw - 92 - 56; // keep it inside the banner
    if (credLine.width > credMaxW) credLine.setScale(credMaxW / credLine.width);

    // Bottom Navigation Buttons
    createSciFiButton(this, {
      x: leftX + 185,
      y: py + ph - 66,
      w: 360,
      h: 72,
      label: 'CRONOLOGIA NOVITÀ',
      accent: UITheme.borderAmber,
      fontSize: 20,
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        this.openPatchNotesModal();
      },
    });

    createSciFiButton(this, {
      x: px + pw - 190,
      y: py + ph - 66,
      w: 290,
      h: 72,
      label: 'TORNA INDIETRO',
      accent: UITheme.borderCyan,
      fontSize: 21,
      onClick: () => {
        SoundEngine.playSfx('ui_back');
        this.scene.start(this.returnTo);
      },
    });
  }

  private openPatchNotesModal(): void {
    if (this.patchModal) {
      this.patchModal.destroy(true);
      this.patchModal = null;
    }
    const { width: w, height: h } = this.scale;
    const root = this.add.container(0, 0).setDepth(1200);
    this.patchModal = root;

    const bg = this.add.rectangle(w / 2, h / 2, w, h, 0x02040a, 0.85).setInteractive();
    bg.on('pointerdown', () => {
      root.destroy(true);
      this.patchModal = null;
    });

    const mw = 1140;
    const mh = 780;
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;
    const panel = this.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderAmber, 0.98);
    const block = this.add.rectangle(w / 2, h / 2, mw, mh, 0, 0).setInteractive();

    const title = this.add.text(mx + 38, my + 30, 'NOTE DI RILASCIO // ECLIPSE PROTOCOL', {
      fontFamily: UITheme.fontDisplay,
      fontSize: `${uiFontSize(28)}px`,
      fontStyle: '900',
      color: UITheme.amber,
      resolution: 2,
    });

    const lines: string[] = [];
    for (const note of PATCH_NOTES) {
      lines.push(`▸ ${note.title}`);
      for (const b of note.bullets) lines.push(`   • ${b}`);
      lines.push('');
    }

    const txt = this.add.text(mx + 38, my + 90, lines.join('\n'), {
      fontFamily: UITheme.fontBody,
      fontSize: `${uiFontSize(22)}px`,
      fontStyle: '600',
      color: '#e8f1ff',
      lineSpacing: 6,
      wordWrap: { width: mw - 76 },
      resolution: 2,
    });

    const closeBtn = createSciFiButton(this, {
      x: mx + mw - 140,
      y: my + mh - 60,
      w: 210,
      h: 64,
      label: 'HO CAPITO',
      accent: UITheme.borderCyan,
      fontSize: 20,
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        root.destroy(true);
        this.patchModal = null;
      },
    });

    root.add([bg, block, panel, title, txt, closeBtn]);
  }
}
