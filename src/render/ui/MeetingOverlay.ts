import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { getSuitColor } from '../../content/cosmetics';
import type { PublicSnapshot } from '../../game/state';
import { ensureOperativeTextures } from '../pixel/SpriteForge';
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

    const backdrop = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x040712, 0.92).setInteractive();

    const mw = Math.min(1080, w - 28);
    const mh = Math.min(640, h - 28);
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;

    const panel = this.scene.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, UITheme.borderCyan, 0.97);

    const title = this.scene.add.text(mx + 24, my + 16, 'CONSIGLIO D’EMERGENZA // TAVOLO OLOGRAFICO', {
      fontFamily: UITheme.fontDisplay,
      fontSize: '20px',
      fontStyle: '900',
      color: '#ffffff',
    });

    this.phaseText = this.scene.add.text(mx + 24, my + 44, '', {
      fontFamily: UITheme.fontMono,
      fontSize: '14px',
      fontStyle: '700',
      color: UITheme.cyan,
    });

    this.cardsLayer = this.scene.add.container(mx, my);
    this.chatLayer = this.scene.add.container(mx, my);

    root.add([backdrop, panel, title, this.phaseText, this.cardsLayer, this.chatLayer]);

    // Mount clean HTML input for chat at bottom-right of modal
    const overlayRoot = document.getElementById('ui-overlay');
    if (overlayRoot) {
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 120;
      input.placeholder = 'Scrivi rapporto o sospetto e premi Invio...';
      input.className = 'eclipse-input interactive';
      input.style.position = 'fixed';
      input.style.right = `${Math.max(24, (window.innerWidth - Math.min(1080, window.innerWidth - 28)) / 2 + 22)}px`;
      input.style.bottom = `${Math.max(22, (window.innerHeight - Math.min(640, window.innerHeight - 28)) / 2 + 20)}px`;
      input.style.width = `${Math.min(340, Math.floor(window.innerWidth * 0.34))}px`;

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
      this.inputEl = input;
    }
  }

  private rebuildCardsAndChat(snap: PublicSnapshot, onVote: (target: string | 'skip') => void): void {
    if (!this.cardsLayer || !this.chatLayer || !snap.meeting) return;
    this.cardsLayer.removeAll(true);
    this.chatLayer.removeAll(true);

    const { width: sw, height: sh } = this.scene.scale;
    const mw = Math.min(1080, sw - 28);
    const mh = Math.min(640, sh - 28);

    const leftW = Math.floor(mw * 0.6);
    const rightX = leftW + 18;
    const rightW = mw - rightX - 20;

    const me = snap.actors.find((a) => a.id === snap.meId);
    const iAmAlive = Boolean(me?.alive);
    const iAlreadyVoted = snap.meeting.votedIds.includes(snap.meId);
    const canVoteNow = snap.meeting.phase === 'vote' && iAmAlive && !iAlreadyVoted;

    // Suspect grid (2 columns)
    const cols = 2;
    const cardW = Math.floor((leftW - 36) / cols);
    const cardH = 66;

    snap.actors.forEach((act, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const cx = 20 + c * (cardW + 12);
      const cy = 78 + r * (cardH + 10);

      const g = this.scene.add.graphics();
      const selected = this.selectedVote === act.id;
      g.fillStyle(act.alive ? 0x121c36 : 0x0a0e1a, act.alive ? 0.95 : 0.65);
      g.fillRoundedRect(cx, cy, cardW, cardH, 6);
      g.lineStyle(
        selected ? 2.5 : 1.5,
        selected ? UITheme.borderAmber : act.knownEclipseAlly ? UITheme.borderCrimson : 0x263859,
        1,
      );
      g.strokeRoundedRect(cx, cy, cardW, cardH, 6);

      const texKey = ensureOperativeTextures(this.scene, act.trueLook);
      const portrait = this.scene.add
        .sprite(cx + 28, cy + 42, `${texKey}_idle_0`)
        .setScale(0.95)
        .setAlpha(act.alive ? 1 : 0.35);

      const nameTxt = this.scene.add.text(cx + 54, cy + 12, act.name, {
        fontFamily: UITheme.fontBody,
        fontSize: '16px',
        fontStyle: '700',
        color: !act.alive ? '#64748b' : act.knownEclipseAlly ? '#ff4d7d' : '#f1f5f9',
      });

      const hasVoted = snap.meeting!.votedIds.includes(act.id);
      const statusStr = !act.alive
        ? 'DECEDUTO'
        : snap.meeting!.callerId === act.id
          ? '📣 SEGNALANTE'
          : hasVoted
            ? '✓ HA VOTATO'
            : 'IN ATTESA';

      const statusTxt = this.scene.add.text(cx + 54, cy + 35, statusStr, {
        fontFamily: UITheme.fontMono,
        fontSize: '11px',
        color: hasVoted ? '#38ef7d' : '#94a3b8',
      });

      this.cardsLayer!.add([g, portrait, nameTxt, statusTxt]);

      // Show received vote pips during result phase!
      if (snap.meeting!.voteMap) {
        const voters = Object.entries(snap.meeting!.voteMap).filter(([, tgt]) => tgt === act.id);
        voters.forEach(([vId], vIdx) => {
          const voterAct = snap.actors.find((a) => a.id === vId);
          const colHex = voterAct
            ? Phaser.Display.Color.HexStringToColor(getSuitColor(voterAct.trueLook.suit).primary).color
            : 0xffffff;
          const pip = this.scene.add
            .circle(cx + cardW - 18 - vIdx * 16, cy + 20, 6, colHex)
            .setStrokeStyle(1.5, 0xffffff, 0.9);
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
            .text(cx + cardW - 10, cy + cardH / 2, 'CONFERMA ✓', {
              fontFamily: UITheme.fontMono,
              fontSize: '11px',
              fontStyle: '700',
              color: '#05070f',
              backgroundColor: '#ffb703',
              padding: { x: 6, y: 4 },
            })
            .setOrigin(1, 0.5);
          this.cardsLayer!.add(confirmBadge);
        }
      }
    });

    // Skip Vote Button
    if (canVoteNow) {
      const skipBtn = createSciFiButton(this.scene, {
        x: 20 + 95,
        y: mh - 36,
        w: 190,
        h: 40,
        label: 'SALTA VOTO (SKIP)',
        accent: UITheme.borderAmber,
        fontSize: 13,
        onClick: () => {
          SoundEngine.playSfx('vote_cast');
          onVote('skip');
        },
      });
      this.cardsLayer.add(skipBtn);
    } else {
      const hint = this.scene.add.text(
        22,
        mh - 44,
        !iAmAlive
          ? 'Sei uno spettro astrale: non puoi votare (chat solo tra spettri).'
          : iAlreadyVoted
            ? '✓ Voto registrato nel terminale. In attesa degli altri operativi...'
            : 'Tocca due volte un sospetto quando si apre il voto per espellerlo.',
        {
          fontFamily: UITheme.fontBody,
          fontSize: '14px',
          color: UITheme.textMuted,
        },
      );
      this.cardsLayer.add(hint);
    }

    // Chat Panel on the right
    const chatBg = this.scene.add.graphics();
    chatBg.fillStyle(0x070c18, 0.94);
    chatBg.fillRoundedRect(rightX, 78, rightW, mh - 148, 6);
    chatBg.lineStyle(1.5, 0x1e2e4d, 1);
    chatBg.strokeRoundedRect(rightX, 78, rightW, mh - 148, 6);
    this.chatLayer.add(chatBg);

    const recentMsgs = snap.chat.slice(-10);
    let msgY = 90;
    for (const msg of recentMsgs) {
      const suit = getSuitColor(msg.suitId);
      const sender = this.scene.add.text(
        rightX + 12,
        msgY,
        `${msg.ghostOnly ? '[SPETTRO] ' : ''}${msg.senderName}:`,
        {
          fontFamily: UITheme.fontMono,
          fontSize: '12px',
          fontStyle: '700',
          color: suit.highlight,
        },
      );
      const content = this.scene.add.text(rightX + 12, msgY + 15, msg.text, {
        fontFamily: UITheme.fontBody,
        fontSize: '14px',
        color: msg.ghostOnly ? '#94a3b8' : '#e2e8f0',
        wordWrap: { width: rightW - 24 },
      });
      this.chatLayer.add([sender, content]);
      msgY += 18 + Math.max(18, content.height + 6);
      if (msgY > mh - 95) break;
    }
  }
}
