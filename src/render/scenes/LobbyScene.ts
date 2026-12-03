import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { MAP_LIST, MAPS } from '../../content/maps';
import { ROLES, TOGGLEABLE_ROLES } from '../../content/roles';
import { GameSession } from '../../net/session';
import type { MapId } from '../../types';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
import { createSciFiButton, drawSciFiPanel, UITheme } from '../ui/Theme';

export class LobbyScene extends Phaser.Scene {
  private unsubSession: (() => void) | null = null;
  private unsubStart: (() => void) | null = null;
  private dynamicContainer: Phaser.GameObjects.Container | null = null;
  private toastText: Phaser.GameObjects.Text | null = null;
  private rightTab: 'rules' | 'roles' = 'rules';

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
    if (this.scene.isActive('LobbyScene')) this.scene.restart();
  }

  private showToast(msg: string): void {
    this.toastText?.setText(msg).setAlpha(1);
    this.tweens.add({
      targets: this.toastText,
      alpha: 0,
      delay: 1900,
      duration: 420,
    });
  }

  private buildStaticShell(): void {
    const { width: w, height: h } = this.scale;
    const pw = Math.min(1680, w - 48);
    const ph = Math.min(980, h - 48);
    const px = w / 2 - pw / 2;
    const py = h / 2 - ph / 2;

    const panel = this.add.graphics();
    drawSciFiPanel(panel, px, py, pw, ph, UITheme.borderCyan, 0.96);

    const headerTitle =
      GameSession.mode === 'solo'
        ? 'PONTE DI BRIEFING // MISSIONE CON BOT'
        : `LOBBY MULTIPLAYER P2P // CODICE: ${GameSession.roomCode}`;

    this.add.text(px + 38, py + 30, headerTitle, {
      fontFamily: UITheme.fontDisplay,
      fontSize: '30px',
      fontStyle: '900',
      color: '#ffffff',
      resolution: 2,
    });

    if (GameSession.mode !== 'solo') {
      createSciFiButton(this, {
        x: px + pw - 625,
        y: py + 52,
        w: 215,
        h: 58,
        label: 'COPIA CODICE',
        accent: UITheme.borderAmber,
        fontSize: 17,
        onClick: () => {
          void navigator.clipboard?.writeText(GameSession.roomCode);
          SoundEngine.playSfx('ui_click');
          this.showToast(`Codice ${GameSession.roomCode} copiato!`);
        },
      });

      createSciFiButton(this, {
        x: px + pw - 385,
        y: py + 52,
        w: 235,
        h: 58,
        label: 'COPIA LINK INVITO',
        accent: UITheme.borderViolet,
        fontSize: 17,
        onClick: () => {
          void navigator.clipboard?.writeText(GameSession.getShareableUrl());
          SoundEngine.playSfx('ui_click');
          this.showToast('Link diretto copiato negli appunti!');
        },
      });
    }

    createSciFiButton(this, {
      x: px + pw - 140,
      y: py + 52,
      w: 215,
      h: 58,
      label: 'ABBANDONA',
      accent: UITheme.borderCrimson,
      fontSize: 18,
      onClick: () => {
        SoundEngine.playSfx('ui_back');
        GameSession.disconnect();
        this.scene.start('MenuScene');
      },
    });

    this.dynamicContainer = this.add.container(px, py);
    this.toastText = this.add
      .text(w / 2, py + 94, '', {
        fontFamily: UITheme.fontMono,
        fontSize: '20px',
        fontStyle: '700',
        color: '#38ef7d',
        resolution: 2,
      })
      .setOrigin(0.5)
      .setAlpha(0);
  }

  private renderLobbyState(): void {
    if (!this.dynamicContainer) return;
    this.dynamicContainer.removeAll(true);

    const { width: sw, height: sh } = this.scale;
    const pw = Math.min(1680, sw - 48);
    const ph = Math.min(980, sh - 48);

    const leftW = Math.floor(pw * 0.46);
    const rightX = leftW + 38;
    const rightW = pw - rightX - 38;

    const rosterLbl = this.add.text(
      38,
      110,
      `SQUADRA OPERATIVA (${GameSession.slots.length} / ${GameSession.settings.maxPlayers}):`,
      {
        fontFamily: UITheme.fontMono,
        fontSize: '20px',
        fontStyle: '700',
        color: UITheme.cyan,
        resolution: 2,
      },
    );
    this.dynamicContainer.add(rosterLbl);

    const cols = 2;
    const cardW = Math.floor((leftW - 56) / cols);
    const cardH = 114;

    GameSession.slots.forEach((slot, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const cx = 38 + c * (cardW + 18);
      const cy = 154 + r * (cardH + 16);

      const g = this.add.graphics();
      g.fillStyle(slot.id === GameSession.myId ? 0x16284c : 0x0f182e, 0.96);
      g.fillRoundedRect(cx, cy, cardW, cardH, 10);
      g.lineStyle(2.5, slot.id === GameSession.myId ? UITheme.borderCyan : 0x223456, 1);
      g.strokeRoundedRect(cx, cy, cardW, cardH, 10);

      const key = ensureOperativeTextures(this, slot.look);
      const sp = this.add.sprite(cx + 48, cy + 92, `${key}_idle_0`).setOrigin(0.5, 0.88).setScale(1.78);
      sp.play(slot.id === GameSession.myId ? `${key}_wave` : `${key}_idle`);

      const name = this.add.text(cx + 92, cy + 20, slot.name, {
        fontFamily: UITheme.fontBody,
        fontSize: '26px',
        fontStyle: '700',
        color: slot.id === GameSession.myId ? UITheme.cyan : '#f1f5f9',
        resolution: 2,
      });

      const tag = this.add.text(
        cx + 92,
        cy + 62,
        slot.isHost ? '★ COMANDANTE' : slot.isBot ? 'IA TATTICA' : 'ONLINE P2P',
        {
          fontFamily: UITheme.fontMono,
          fontSize: '15px',
          color: slot.isHost ? UITheme.amber : '#94a3b8',
          resolution: 2,
        },
      );

      this.dynamicContainer!.add([g, sp, name, tag]);
    });

    const armoryBtn = createSciFiButton(this, {
      x: 38 + 185,
      y: ph - 66,
      w: 370,
      h: 72,
      label: 'PERSONALIZZA TUTA EVA',
      accent: UITheme.borderViolet,
      fontSize: 20,
      onClick: () => {
        SoundEngine.playSfx('ui_click');
        this.scene.start('ArmoryScene', { returnTo: 'LobbyScene' });
      },
    });
    this.dynamicContainer.add(armoryBtn);

    // Right Column Tabs: MAPPA & REGOLE  |  RUOLI SPECIALI
    const isAuth = GameSession.isAuthority();
    const s = GameSession.settings;

    const tabW = Math.floor((rightW - 18) / 2);
    this.dynamicContainer.add([
      createSciFiButton(this, {
        x: rightX + tabW / 2,
        y: 124,
        w: tabW,
        h: 58,
        label: 'MAPPE & REGOLE',
        accent: this.rightTab === 'rules' ? UITheme.borderCyan : 0x334155,
        fill: this.rightTab === 'rules' ? 0x163452 : UITheme.bgCard,
        fontSize: 18,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          this.rightTab = 'rules';
          this.renderLobbyState();
        },
      }),
      createSciFiButton(this, {
        x: rightX + tabW + 18 + tabW / 2,
        y: 124,
        w: tabW,
        h: 58,
        label: 'RUOLI SPECIALI',
        accent: this.rightTab === 'roles' ? UITheme.borderCrimson : 0x334155,
        fill: this.rightTab === 'roles' ? 0x2c1428 : UITheme.bgCard,
        fontSize: 18,
        onClick: () => {
          SoundEngine.playSfx('ui_click');
          this.rightTab = 'roles';
          this.renderLobbyState();
        },
      }),
    ]);

    if (this.rightTab === 'rules') {
      const mapChoices: { id: MapId | 'random'; title: string }[] = [
        ...MAP_LIST.map((m) => ({ id: m.id, title: m.name.replace('STAZIONE ', '').replace('COMPLESSO ', '') })),
        { id: 'random', title: 'CASUALE' },
      ];

      const mBtnW = Math.floor((rightW - 28) / 3);
      mapChoices.forEach((mc, idx) => {
        const c = idx % 3;
        const r = Math.floor(idx / 3);
        const selected = s.mapId === mc.id;
        const btn = createSciFiButton(this, {
          x: rightX + c * (mBtnW + 14) + mBtnW / 2,
          y: 204 + r * 76,
          w: mBtnW,
          h: 62,
          label: mc.title,
          accent: selected ? UITheme.borderCyan : 0x334155,
          fill: selected ? 0x163452 : UITheme.bgCard,
          fontSize: 16,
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
          ? 'Selezione casuale tra Helios-IX, Villa Erebus, Abyss-04 e Security-87.'
          : `${MAPS[s.mapId].subtitle}\n★ ${MAPS[s.mapId].mechanicSummary}`;

      this.dynamicContainer.add(
        this.add.text(rightX, 336, activeMapInfo, {
          fontFamily: UITheme.fontBody,
          fontSize: '21px',
          fontStyle: '600',
          color: UITheme.textMuted,
          wordWrap: { width: rightW },
          resolution: 2,
        }),
      );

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
        const ry = 442 + idx * 72;
        const lbl = this.add.text(rightX, ry + 14, row.label, {
          fontFamily: UITheme.fontBody,
          fontSize: '25px',
          fontStyle: '600',
          color: '#e8f1ff',
          resolution: 2,
        });

        const valBtn = createSciFiButton(this, {
          x: rightX + rightW - 105,
          y: ry + 26,
          w: 205,
          h: 56,
          label: row.value,
          accent: isAuth ? UITheme.borderCyan : 0x475569,
          fontSize: 19,
          onClick: () => {
            if (!isAuth) return;
            SoundEngine.playSfx('ui_click');
            row.onStep();
          },
        });
        this.dynamicContainer!.add([lbl, valBtn]);
      });
    } else {
      // Individual Role Toggles Tab!
      const roleCols = 2;
      const rCardW = Math.floor((rightW - 18) / roleCols);
      TOGGLEABLE_ROLES.forEach((rid, idx) => {
        const rd = ROLES[rid];
        const c = idx % roleCols;
        const r = Math.floor(idx / roleCols);
        const on = s.enabledRoles?.[rid] !== false;
        const accentHex = Phaser.Display.Color.HexStringToColor(rd.color).color;

        const btn = createSciFiButton(this, {
          x: rightX + c * (rCardW + 18) + rCardW / 2,
          y: 230 + r * 145,
          w: rCardW,
          h: 122,
          label: `${on ? '✓' : '✕'} ${rd.name.toUpperCase()}`,
          sublabel: rd.tagline.slice(0, 44),
          accent: on ? accentHex : 0x334155,
          fill: on ? 0x13203b : 0x0b0f1c,
          fontSize: 16,
          onClick: () => {
            if (!isAuth) return;
            SoundEngine.playSfx('ui_click');
            GameSession.updateSettings({
              enabledRoles: { ...s.enabledRoles, [rid]: !on },
            });
          },
        });
        this.dynamicContainer!.add(btn);
      });
    }

    if (isAuth) {
      this.dynamicContainer.add(
        createSciFiButton(this, {
          x: rightX + rightW / 2,
          y: ph - 66,
          w: rightW,
          h: 82,
          label: 'AVVIA PROTOCOLLO ECLIPSE ▶',
          accent: 0x38ef7d,
          fill: 0x0b2e26,
          fontSize: 26,
          onClick: () => {
            SoundEngine.playSfx('ui_click');
            GameSession.startMatch();
          },
        }),
      );
    } else {
      this.dynamicContainer.add(
        this.add
          .text(rightX + rightW / 2, ph - 66, 'In attesa che il Comandante avvii la missione...', {
            fontFamily: UITheme.fontMono,
            fontSize: '20px',
            color: UITheme.amber,
            resolution: 2,
          })
          .setOrigin(0.5),
      );
    }
  }
}
