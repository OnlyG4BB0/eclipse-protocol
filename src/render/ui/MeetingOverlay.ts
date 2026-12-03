import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { getSuitColor } from '../../content/cosmetics';
import type { PublicSnapshot } from '../../game/state';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
import { positionOverlayInput } from '../viewport';
import { createSciFiButton, drawSciFiPanel, UITheme } from './Theme';

export class MeetingOverlay {
  private readonly scene: Phaser.Scene;
  private root: Phaser.GameObjects.Container | null = null;
  private cardsLayer: Phaser.GameObjects.Container | null = null;
  private chatLayer: Phaser.GameObjects.Container | null = null;
  private phaseText: Phaser.GameObjects.Text | null = null;
  private inputEl: HTMLInputElement | null = null;
  private lastSignature = '';
  private selectedVote: string | null = null;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  isOpen(): boolean {
    return this.root !== null;
  }

  hasFocusedChat(): boolean {
    return this.inputEl !== null && document.activeElement === this.inputEl;
  }

  close(): void {
    if (this.root) {
      this.root.destroy(true);
      this.root = null;
      this.cardsLayer = null;
      this.chatLayer = null;
      this.phaseText = null;
    }
    if (this.inputEl) {
      this.inputEl.remove();
      this.inputEl = null;
    }
    this.lastSignature = '';
    this.selectedVote = null;
  }

  sync(
    snap: PublicSnapshot,
    onVote: (target: string | 'skip') => void,
    onSendChat: (text: string) => void,
  ): void {
    if (snap.phase !== 'meeting' || !snap.meeting) {
      if (this.isOpen()) this.close();
      return;
    }

    if (!this.root) {
      this.buildFrame(onSendChat);
    }

    const m = snap.meeting;
    const sec = Math.max(0, Math.ceil(m.timerSec));
    const phaseLabel =
      m.phase === 'discuss'
        ? `FASE DI DISCUSSIONE // VOTO TRA ${sec}s`
        : m.phase === 'vote'
          ? `VOTAZIONE ATTIVA // ${sec}s RIMASTI`
          : 'ESITO DELLA VOTAZIONE IN CORSO...';
    this.phaseText?.setText(phaseLabel);
    this.phaseText?.setColor(m.phase === 'vote' ? UITheme.amber : UITheme.cyan);

    const sig = [
      m.phase,
      m.votedIds.join(','),
      snap.chat.length,
      this.selectedVote ?? '',
      snap.actors.map((a) => `${a.id}:${a.alive ? 1 : 0}`).join(','),
    ].join('|');

    if (sig !== this.lastSignature) {
      this.lastSignature = sig;
      this.rebuildCardsAndChat(snap, onVote);
    }
  }

  private buildFrame(onSendChat: (text: string) => void): void {
    const { width: w, height: h } = this.scene.scale;
    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(2500);
    this.root = root;

    const backdrop = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x040712, 0.93).setInteractive();

    const mw = Math.min(1680, w - 48);
    const mh = Math.min(980, h - 48);
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.scene.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCyan, 0.98);

    const title = this.scene.add.text(mx + 38, my + 26, 'CONSIGLIO D’EMERGENZA // TAVOLO OLOGRAFICO', {
      fontFamily: UITheme.fontDisplay,
      fontSize: '30px',
      fontStyle: '900',
      color: '#ffffff',
      resolution: 2,
    });

    this.phaseText = this.scene.add.text(mx + 38, my + 70, '', {
      fontFamily: UITheme.fontMono,
      fontSize: '21px',
      fontStyle: '700',
      color: UITheme.cyan,
      resolution: 2,
    });

    this.cardsLayer = this.scene.add.container(mx, my);
    this.chatLayer = this.scene.add.container(mx, my);

    root.add([backdrop, panel, title, this.phaseText, this.cardsLayer, this.chatLayer]);

    // Mount percentage-aligned HTML input inside #ui-overlay (works in desktop & CSS force-landscape!)
    const leftW = Math.floor(mw * 0.58);
    const rightX = mx + leftW + 30;
    const rightW = mw - leftW - 64;

    const overlayRoot = document.getElementById('ui-overlay');
    if (overlayRoot) {
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 120;
      input.placeholder = 'Scrivi rapporto o sospetto e premi Invio...';
      input.className = 'eclipse-input interactive';
      input.style.fontSize = 'clamp(13px, 2.2vmin, 20px)';

      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && input.value.trim()) {
          SoundEngine.playSfx('ui_click');
          onSendChat(input.value.trim());
          input.value = '';
        } else if (e.key === 'Escape') {
          input.blur();
        }
      });

      overlayRoot.appendChild(input);
      positionOverlayInput(input, rightX, my + mh - 94, rightW, 64, this.scene);
      this.inputEl = input;
    }
  }

  private rebuildCardsAndChat(snap: PublicSnapshot, onVote: (target: string | 'skip') => void): void {
    if (!this.cardsLayer || !this.chatLayer || !snap.meeting) return;
    this.cardsLayer.removeAll(true);
    this.chatLayer.removeAll(true);

    const { width: sw, height: sh } = this.scene.scale;
    const mw = Math.min(1680, sw - 48);
    const mh = Math.min(980, sh - 48);

    const leftW = Math.floor(mw * 0.58);
    const rightX = leftW + 30;
    const rightW = mw - rightX - 34;

    const me = snap.actors.find((a) => a.id === snap.meId);
    const iAmAlive = Boolean(me?.alive);
    const iAlreadyVoted = snap.meeting.votedIds.includes(snap.meId);
    const canVoteNow = snap.meeting.phase === 'vote' && iAmAlive && !iAlreadyVoted;

    const cols = 2;
    const cardW = Math.floor((leftW - 56) / cols);
    const cardH = 114;

    snap.actors.forEach((act, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const cx = 36 + c * (cardW + 18);
      const cy = 122 + r * (cardH + 16);

      const g = this.addGraphics();
      const selected = this.selectedVote === act.id;
      g.fillStyle(act.alive ? 0x121c36 : 0x0a0e1a, act.alive ? 0.96 : 0.65);
      g.fillRoundedRect(cx, cy, cardW, cardH, 10);
      g.lineStyle(
        selected ? 3.5 : 2,
        selected ? UITheme.borderAmber : act.knownEclipseAlly ? UITheme.borderCrimson : 0x263859,
        1,
      );
      g.strokeRoundedRect(cx, cy, cardW, cardH, 10);

      const texKey = ensureOperativeTextures(this.scene, act.trueLook);
      const portrait = this.scene.add
        .sprite(cx + 48, cy + 88, `${texKey}_idle_0`)
        .setOrigin(0.5, 0.88)
        .setScale(1.65)
        .setAlpha(act.alive ? 1 : 0.35);
      if (act.alive) portrait.play(`${texKey}_idle`);

      const nameTxt = this.scene.add.text(cx + 94, cy + 20, act.name, {
        fontFamily: UITheme.fontBody,
        fontSize: '26px',
        fontStyle: '700',
        color: !act.alive ? '#64748b' : act.knownEclipseAlly ? '#ff4d7d' : '#f1f5f9',
        resolution: 2,
      });

      const hasVoted = snap.meeting!.votedIds.includes(act.id);
      const statusStr = !act.alive
        ? 'DECEDUTO'
        : snap.meeting!.callerId === act.id
          ? '📣 SEGNALANTE'
          : hasVoted
            ? '✓ HA VOTATO'
            : 'IN ATTESA';

      const statusTxt = this.scene.add.text(cx + 94, cy + 60, statusStr, {
        fontFamily: UITheme.fontMono,
        fontSize: '16px',
        color: hasVoted ? '#38ef7d' : '#94a3b8',
        resolution: 2,
      });

      this.cardsLayer!.add([g, portrait, nameTxt, statusTxt]);

      if (snap.meeting!.voteMap) {
        const voters = Object.entries(snap.meeting!.voteMap).filter(([, tgt]) => tgt === act.id);
        voters.forEach(([vId], vIdx) => {
          const voterAct = snap.actors.find((a) => a.id === vId);
          const colHex = voterAct
            ? Phaser.Display.Color.HexStringToColor(getSuitColor(voterAct.trueLook.suit).primary).color
            : 0xffffff;
          const pip = this.scene.add
            .circle(cx + cardW - 28 - vIdx * 28, cy + 32, 11, colHex)
            .setStrokeStyle(2.5, 0xffffff, 0.95);
          this.cardsLayer!.add(pip);
        });
      }

      if (canVoteNow && act.alive && act.id !== snap.meId) {
        const hit = this.scene.add
          .rectangle(cx + cardW / 2, cy + cardH / 2, cardW, cardH, 0xffffff, 0)
          .setInteractive({ useHandCursor: true });
        hit.on('pointerdown', () => {
          if (this.selectedVote === act.id) {
            SoundEngine.playSfx('vote_cast');
            onVote(act.id);
            this.selectedVote = null;
          } else {
            SoundEngine.playSfx('ui_hover');
            this.selectedVote = act.id;
            this.lastSignature = '';
          }
        });
        this.cardsLayer!.add(hit);

        if (selected) {
          const confirmBadge = this.scene.add
            .text(cx + cardW - 16, cy + cardH / 2, 'CONFERMA ✓', {
              fontFamily: UITheme.fontMono,
              fontSize: '17px',
              fontStyle: '700',
              color: '#05070f',
              backgroundColor: '#ffb703',
              padding: { x: 10, y: 7 },
              resolution: 2,
            })
            .setOrigin(1, 0.5);
          this.cardsLayer!.add(confirmBadge);
        }
      }
    });

    if (canVoteNow) {
      const skipBtn = createSciFiButton(this.scene, {
        x: 36 + 165,
        y: mh - 62,
        w: 330,
        h: 66,
        label: 'SALTA VOTO (SKIP)',
        accent: UITheme.borderAmber,
        fontSize: 20,
        onClick: () => {
          SoundEngine.playSfx('vote_cast');
          onVote('skip');
        },
      });
      this.cardsLayer.add(skipBtn);
    } else {
      const hint = this.scene.add.text(
        38,
        mh - 74,
        !iAmAlive
          ? 'Sei uno spettro astrale: non puoi votare (chat solo tra spettri).'
          : iAlreadyVoted
            ? '✓ Voto registrato nel terminale. In attesa degli altri operativi...'
            : 'Tocca due volte un sospetto quando si apre il voto per espellerlo.',
        {
          fontFamily: UITheme.fontBody,
          fontSize: '22px',
          color: UITheme.textMuted,
          resolution: 2,
        },
      );
      this.cardsLayer.add(hint);
    }

    const chatBg = this.addGraphics();
    chatBg.fillStyle(0x070c18, 0.95);
    chatBg.fillRoundedRect(rightX, 122, rightW, mh - 234, 10);
    chatBg.lineStyle(2, 0x1e2e4d, 1);
    chatBg.strokeRoundedRect(rightX, 122, rightW, mh - 234, 10);
    this.chatLayer.add(chatBg);

    const recentMsgs = snap.chat.slice(-11);
    let msgY = 142;
    for (const msg of recentMsgs) {
      const suit = getSuitColor(msg.suitId);
      const sender = this.scene.add.text(
        rightX + 20,
        msgY,
        `${msg.ghostOnly ? '[SPETTRO] ' : ''}${msg.senderName}:`,
        {
          fontFamily: UITheme.fontMono,
          fontSize: '18px',
          fontStyle: '700',
          color: suit.highlight,
          resolution: 2,
        },
      );
      const content = this.scene.add.text(rightX + 20, msgY + 24, msg.text, {
        fontFamily: UITheme.fontBody,
        fontSize: '22px',
        color: msg.ghostOnly ? '#94a3b8' : '#e8f1ff',
        wordWrap: { width: rightW - 40 },
        resolution: 2,
      });
      this.chatLayer.add([sender, content]);
      msgY += 28 + Math.max(28, content.height + 10);
      if (msgY > mh - 145) break;
    }
  }

  private addGraphics(): Phaser.GameObjects.Graphics {
    return this.scene.add.graphics();
  }
}
