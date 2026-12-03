import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { MAP_LIST, MAPS } from '../../content/maps';
import { GameSession } from '../../net/session';
import type { MapId } from '../../types';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
import { createSciFiButton, drawSciFiPanel, UITheme } from '../ui/Theme';

export class LobbyScene extends Phaser.Scene {
  private unsubSession: (() => void) | null = null;
  private unsubStart: (() => void) | null = null;
  private dynamicContainer: Phaser.GameObjects.Container | null = null;
  private toastText: Phaser.GameObjects.Text | null = null;

  constructor() {
    super('LobbyScene');
  }

  create(): void {
    if (GameSession.mode === 'idle') {
      GameSession.startSoloLobby();
    }

    SoundEngine.playMusic('menu');
    this.buildStaticShell();
    this.renderLobbyState();

    this.unsubSession = GameSession.subscribe(() => {
      if (GameSession.mode === 'idle') {
        this.scene.start('MenuScene', { joinError: GameSession.statusError ?? undefined });
        return;
      }
      this.renderLobbyState();
    });

    this.unsubStart = GameSession.onMatchStart(() => {
      this.scene.start('MatchScene');
    });

    this.scale.on('resize', this.onResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.unsubSession?.();
      this.unsubStart?.();
      this.scale.off('resize', this.onResize, this);
    });
  }

  private onResize(): void {
    this.scene.restart();
  }

  private showToast(msg: string): void {
    this.toastText?.setText(msg).setAlpha(1);
    this.tweens.add({
      targets: this.toastText,
      alpha: 0,
      delay: 1800,
      duration: 400,
    });
  }

  private buildStaticShell(): void {
    const { width: w, height: h } = this.scale;
    const pw = Math.min(1060, w - 28);
    const ph = Math.min(620, h - 28);
    const px = w / 2 - pw / 2;
    const py = h / 2 - ph / 2;

    const panel = this.add.graphics();
    drawSciFiPanel(panel, px, py, pw, ph, UITheme.borderCyan, 0.96);

    const headerTitle =
      GameSession.mode === 'solo'
        ? 'PONTE DI BRIEFING // MISSIONE CON BOT'
        : `LOBBY MULTIPLAYER P2P // CODICE: ${GameSession.roomCode}`;

    this.add.text(px + 24, py + 18, headerTitle, {
      fontFamily: UITheme.fontDisplay,
      fontSize: '20px',
      fontStyle: '900',
      color: '#ffffff',
    });

    // Top-right Copy Code / Copy Link / Armory / Leave buttons
    if (GameSession.mode !== 'solo') {
      createSciFiButton(this, {
        x: px + pw - 395,
        y: py + 32,
        w: 135,
        h: 36,
        label: 'COPIA CODICE',
        accent: UITheme.borderAmber,
        fontSize: 11,
        onClick: () => {
          void navigator.clipboard?.writeText(GameSession.roomCode);
          SoundEngine.playSfx('ui_click');
          this.showToast(`Codice ${GameSession.roomCode} copiato!`);
        },
      });

      createSciFiButton(this, {
        x: px + pw - 245,
        y: py + 32,
        w: 145,
        h: 36,
        label: 'COPIA LINK INVITO',
        accent: UITheme.borderViolet,
        fontSize: 11,
        onClick: () => {
          void navigator.clipboard?.writeText(GameSession.getShareableUrl());
          SoundEngine.playSfx('ui_click');
          this.showToast('Link diretto copiato negli appunti!');
        },
      });
    }

    createSciFiButton(this, {
      x: px + pw - 90,
      y: py + 32,
      w: 140,
      h: 36,
      label: 'ABBANDONA',
      accent: UITheme.borderCrimson,
      fontSize: 12,
      onClick: () => {
        SoundEngine.playSfx('ui_back');
        GameSession.disconnect();
        this.scene.start('MenuScene');
      },
    });

    this.dynamicContainer = this.add.container(px, py);
    this.toastText = this.add
      .text(w / 2, py + 58, '', {
        fontFamily: UITheme.fontMono,
        fontSize: '13px',
        fontStyle: '700',
        color: '#38ef7d',
      })
      .setOrigin(0.5)
      .setAlpha(0);
  }

  private renderLobbyState(): void {
    if (!this.dynamicContainer) return;
    this.dynamicContainer.removeAll(true);

    const { width: sw, height: sh } = this.scale;
    const pw = Math.min(1060, sw - 28);
    const ph = Math.min(620, sh - 28);

    const leftW = Math.floor(pw * 0.48);
    const rightX = leftW + 24;
    const rightW = pw - rightX - 24;

    // 1. Crew Roster Grid (up to 10 operatives)
    const rosterLbl = this.add.text(
      24,
      68,
      `SQUADRA OPERATIVA (${GameSession.slots.length} / ${GameSession.settings.maxPlayers}):`,
      {
        fontFamily: UITheme.fontMono,
        fontSize: '13px',
        fontStyle: '700',
        color: UITheme.cyan,
      },
    );
    this.dynamicContainer.add(rosterLbl);

    const cols = 2;
    const cardW = Math.floor((leftW - 36) / cols);
    const cardH = 66;

    GameSession.slots.forEach((slot, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const cx = 24 + c * (cardW + 10);
      const cy = 96 + r * (cardH + 10);

      const g = this.add.graphics();
      g.fillStyle(slot.id === GameSession.myId ? 0x16284c : 0x0f182e, 0.95);
      g.fillRoundedRect(cx, cy, cardW, cardH, 6);
      g.lineStyle(1.5, slot.id === GameSession.myId ? UITheme.borderCyan : 0x223456, 1);
      g.strokeRoundedRect(cx, cy, cardW, cardH, 6);

      const key = ensureOperativeTextures(this, slot.look);
      const sp = this.add.sprite(cx + 28, cy + 52, `${key}_idle_0`).setOrigin(0.5, 0.88).setScale(1.05);
      sp.play(`${key}_idle`);

      const name = this.add.text(cx + 54, cy + 12, slot.name, {
        fontFamily: UITheme.fontBody,
        fontSize: '16px',
        fontStyle: '700',
        color: slot.id === GameSession.myId ? UITheme.cyan : '#f1f5f9',
      });

      const tag = this.add.text(cx + 54, cy + 36, slot.isHost ? '★ COMANDANTE' : slot.isBot ? 'IA TATTICA' : 'ONLINE P2P', {
        fontFamily: UITheme.fontMono,
        fontSize: '10px',
        color: slot.isHost ? UITheme.amber : '#94a3b8',
      });

      this.dynamicContainer!.add([g, sp, name, tag]);
    });

    // Customize Suit Button inside Lobby
    const armoryBtn = createSciFiButton(this, {
      x: 24 + 105,
      y: ph - 42,
      w: 210,
      h: 44,
      label: 'PERSONALIZZA TUTA',
      accent: UITheme.borderViolet,
      fontSize: 13,
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        this.scene.start('ArmoryScene', { returnTo: 'LobbyScene' });
      },
    });
    this.dynamicContainer.add(armoryBtn);

    // 2. Right Panel: Map Selector + Match Rules
    const isAuth = GameSession.isAuthority();
    const s = GameSession.settings;

    const mapHdr = this.add.text(rightX, 68, 'DESTINAZIONE MISSIONE:', {
      fontFamily: UITheme.fontMono,
      fontSize: '13px',
      fontStyle: '700',
      color: UITheme.cyan,
    });
    this.dynamicContainer.add(mapHdr);

    const mapChoices: { id: MapId | 'random'; title: string }[] = [
      ...MAP_LIST.map((m) => ({ id: m.id, title: m.name.replace('STAZIONE ', '') })),
      { id: 'random', title: 'CASUALE' },
    ];

    const mBtnW = Math.floor((rightW - 18) / 2);
    mapChoices.forEach((mc, idx) => {
      const c = idx % 2;
      const r = Math.floor(idx / 2);
      const selected = s.mapId === mc.id;
      const btn = createSciFiButton(this, {
        x: rightX + c * (mBtnW + 12) + mBtnW / 2,
        y: 115 + r * 50,
        w: mBtnW,
        h: 42,
        label: mc.title,
        accent: selected ? UITheme.borderCyan : 0x334155,
        fill: selected ? 0x163452 : UITheme.bgCard,
        fontSize: 12,
        onClick: () => {
          if (!isAuth) return;
          SoundEngine.playSfx('ui_click');
          GameSession.updateSettings({ mapId: mc.id });
        },
      });
      this.dynamicContainer!.add(btn);
    });

    const activeMapInfo =
      s.mapId === 'random'
        ? 'Selezione casuale tra Helios-IX, Villa Erebus e Abyss-04.'
        : `${MAPS[s.mapId].subtitle}\n★ ${MAPS[s.mapId].mechanicSummary}`;

    const mapDesc = this.add.text(rightX, 198, activeMapInfo, {
      fontFamily: UITheme.fontBody,
      fontSize: '14px',
      fontStyle: '600',
      color: UITheme.textMuted,
      wordWrap: { width: rightW },
    });
    this.dynamicContainer.add(mapDesc);

    // Match Parameter Steppers
    const paramsHdr = this.add.text(rightX, 262, 'PARAMETRI PROTOCOLLO:', {
      fontFamily: UITheme.fontMono,
      fontSize: '13px',
      fontStyle: '700',
      color: UITheme.amber,
    });
    this.dynamicContainer.add(paramsHdr);

    const rows: { label: string; value: string; onStep: () => void }[] = [
      {
        label: 'Ospiti dell’Eclissi (Impostori)',
        value: `${s.eclipseCount}`,
        onStep: () => GameSession.updateSettings({ eclipseCount: (s.eclipseCount % 3) + 1 }),
      },
      {
        label: 'Operativi IA (Bot)',
        value: `${s.botCount}`,
        onStep: () => GameSession.updateSettings({ botCount: (s.botCount + 1) % 10 }),
      },
      {
        label: 'Ricarica Assimilazione',
        value: `${s.killCooldownSec}s`,
        onStep: () => {
          const seq = [15, 22, 28, 35];
          const next = seq[(seq.indexOf(s.killCooldownSec) + 1) % seq.length] ?? 22;
          GameSession.updateSettings({ killCooldownSec: next });
        },
      },
      {
        label: 'Ruoli Speciali & Abilità [X]',
        value: s.specialRoles ? 'ATTIVI' : 'CLASSICO',
        onStep: () => GameSession.updateSettings({ specialRoles: !s.specialRoles }),
      },
      {
        label: 'Task per Operativo',
        value: `${s.tasksPerPlayer}`,
        onStep: () => {
          const seq = [4, 5, 7];
          const next = seq[(seq.indexOf(s.tasksPerPlayer) + 1) % seq.length] ?? 5;
          GameSession.updateSettings({ tasksPerPlayer: next });
        },
      },
    ];

    rows.forEach((row, idx) => {
      const ry = 294 + idx * 42;
      const lbl = this.add.text(rightX, ry + 8, row.label, {
        fontFamily: UITheme.fontBody,
        fontSize: '16px',
        fontStyle: '600',
        color: '#e2e8f0',
      });

      const valBtn = createSciFiButton(this, {
        x: rightX + rightW - 65,
        y: ry + 16,
        w: 125,
        h: 34,
        label: row.value,
        accent: isAuth ? UITheme.borderCyan : 0x475569,
        fontSize: 13,
        onClick: () => {
          if (!isAuth) return;
          SoundEngine.playSfx('ui_click');
          row.onStep();
        },
      });
      this.dynamicContainer!.add([lbl, valBtn]);
    });

    // Launch Mission Button (Host / Solo) or Waiting Status (Client)
    if (isAuth) {
      const startBtn = createSciFiButton(this, {
        x: rightX + rightW / 2,
        y: ph - 42,
        w: rightW,
        h: 50,
        label: 'AVVIA PROTOCOLLO ECLIPSE ▶',
        accent: 0x38ef7d,
        fill: 0x0b2e26,
        fontSize: 16,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          GameSession.startMatch();
        },
      });
      this.dynamicContainer.add(startBtn);
    } else {
      const waitTxt = this.add
        .text(rightX + rightW / 2, ph - 42, 'In attesa che il Comandante avvii la missione...', {
          fontFamily: UITheme.fontMono,
          fontSize: '13px',
          color: UITheme.amber,
        })
        .setOrigin(0.5);
      this.dynamicContainer.add(waitTxt);
    }
  }
}
