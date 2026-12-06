import Phaser from 'phaser';
import { SoundEngine } from '../../audio/SoundEngine';
import { getSuitColor } from '../../content/cosmetics';
import type { PublicActorView, PublicSnapshot } from '../../game/state';
import { isTouchUi, positionOverlayInput } from '../viewport';
import { addIcon, setIcon, type IconName } from './Icons';
import { addOperativeSprite } from './OperativePreview';
import {
  Colors,
  createChip,
  createIconButton,
  createSciFiButton,
  Css,
  cssHex,
  drawCard,
  drawSciFiPanel,
  hexToNum,
  mixColor,
  popIn,
  Space,
  uiText,
} from './Theme';

type MeetingInfo = NonNullable<PublicSnapshot['meeting']>;
type ChatCard = { node: Phaser.GameObjects.Container; h: number };

/** Relative luminance (0..1) of a 0xRRGGBB colour. */
function luminance(color: number): number {
  const ch = (v: number): number => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch((color >> 16) & 0xff) + 0.7152 * ch((color >> 8) & 0xff) + 0.0722 * ch(color & 0xff);
}

/** Lightens a suit colour until it reads (>= 4.5:1) on the dark chat card. */
export function readableOnDark(css: string, bg = 0x0d1526): string {
  let c = hexToNum(css);
  const lb = luminance(bg);
  for (let i = 0; i < 8 && (luminance(c) + 0.05) / (lb + 0.05) < 4.5; i++) c = mixColor(c, 0xffffff, 0.25);
  return cssHex(c);
}

export class MeetingOverlay {
  private readonly scene: Phaser.Scene;
  private root: Phaser.GameObjects.Container | null = null;
  private cardsLayer: Phaser.GameObjects.Container | null = null;
  private chatLayer: Phaser.GameObjects.Container | null = null;
  private phaseText: Phaser.GameObjects.Text | null = null;
  private timerText: Phaser.GameObjects.Text | null = null;
  private timerFill: Phaser.GameObjects.Rectangle | null = null;
  private phaseIcon: Phaser.GameObjects.Image | null = null;
  private subtitleText: Phaser.GameObjects.Text | null = null;
  private inputEl: HTMLInputElement | null = null;
  private lastSignature = '';
  private lastChatSignature = '';
  private selectedVote: string | null = null;
  private lastPhase = '';
  /** `${phase}|${seconds}|${alive}` of the last header text update (Text.setColor always redraws). */
  private lastHeaderKey = '';
  private phaseTotal = 1;
  private frame = { mx: 0, my: 0, mw: 0, mh: 0, leftW: 0, rightX: 0, rightW: 0 };
  /** Chat message cards by message id: only new messages are built, the rest are just moved. */
  private chatCards = new Map<string, ChatCard>();
  private chatEmpty: Phaser.GameObjects.Text | null = null;
  private chatInputHidden = false;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  isOpen(): boolean {
    return this.root !== null;
  }

  hasFocusedChat(): boolean {
    return this.inputEl !== null && document.activeElement === this.inputEl;
  }

  /**
   * Hides the DOM chat field (it lives above the canvas, so it would draw over the ejection / result
   * cutscene and every overlay) and restores it afterwards.
   */
  setChatInputHidden(hidden: boolean): void {
    this.chatInputHidden = hidden;
    const input = this.inputEl;
    if (!input) return;
    if (hidden && document.activeElement === input) input.blur();
    input.style.visibility = hidden ? 'hidden' : '';
    input.disabled = hidden;
  }

  close(): void {
    if (this.root) {
      this.root.destroy(true);
      this.root = null;
      this.cardsLayer = null;
      this.chatLayer = null;
      this.phaseText = null;
      this.timerText = null;
      this.timerFill = null;
      this.phaseIcon = null;
      this.subtitleText = null;
    }
    this.chatCards.clear();
    this.chatEmpty = null;
    if (this.inputEl) {
      this.inputEl.remove();
      this.inputEl = null;
    }
    this.lastSignature = '';
    this.lastChatSignature = '';
    this.selectedVote = null;
    this.lastPhase = '';
    this.lastHeaderKey = '';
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
      this.buildFrame(snap.meeting, onSendChat);
    }

    const m = snap.meeting;
    if (m.phase !== this.lastPhase) {
      this.lastPhase = m.phase;
      this.phaseTotal = Math.max(1, m.timerSec);
      if (m.phase !== 'vote') this.selectedVote = null;
    }
    this.updateHeader(snap, m);

    const sig = [
      m.phase,
      m.votedIds.join(','),
      this.selectedVote ?? '',
      m.voteMap ? Object.entries(m.voteMap).map(([k, v]) => `${k}>${v}`).join(',') : '',
      snap.actors.map((a) => `${a.id}:${a.alive ? 1 : 0}`).join(','),
    ].join('|');

    if (sig !== this.lastSignature) {
      this.lastSignature = sig;
      this.rebuildCards(snap, onVote);
    }

    const chatSig = `${snap.chat.length}|${snap.chat[snap.chat.length - 1]?.id ?? ''}`;
    if (chatSig !== this.lastChatSignature) {
      this.lastChatSignature = chatSig;
      this.rebuildChat(snap);
    }
  }

  private updateHeader(snap: PublicSnapshot, m: MeetingInfo): void {
    const sec = Math.max(0, Math.ceil(m.timerSec));
    const phaseColor = m.phase === 'vote' ? Css.warning : m.phase === 'discuss' ? Css.primary : Css.special;
    // The countdown bar is smooth (cheap rectangle resize) ...
    if (this.timerFill) {
      const frac = m.phase === 'result' ? 0 : Phaser.Math.Clamp(m.timerSec / this.phaseTotal, 0, 1);
      this.timerFill.width = Math.max(0, 352 * frac);
      this.timerFill.fillColor = hexToNum(phaseColor);
    }
    // ... but the Text canvases are only redrawn when what they show changes (once per second).
    const me = snap.actors.find((a) => a.id === snap.meId);
    const key = `${m.phase}|${sec}|${me && !me.alive ? 0 : 1}`;
    if (key === this.lastHeaderKey) return;
    this.lastHeaderKey = key;
    const phaseLabel =
      m.phase === 'discuss' ? 'DISCUSSIONE · VOTO TRA' : m.phase === 'vote' ? 'VOTAZIONE ATTIVA' : 'ESITO DELLA VOTAZIONE';
    this.phaseText?.setText(phaseLabel).setColor(phaseColor);
    this.timerText?.setText(m.phase === 'result' ? '—' : `${sec}s`).setColor(phaseColor);
    if (this.phaseText && this.timerText) {
      // the label must stop before the countdown (phone font sizes made them overlap)
      const maxW = 400 - 64 - 20 - this.timerText.displayWidth - 14;
      this.phaseText.setScale(this.phaseText.width > maxW ? maxW / this.phaseText.width : 1);
    }
    const icon: IconName = m.phase === 'vote' ? 'vote' : m.phase === 'discuss' ? 'chat' : 'clock';
    if (this.phaseIcon && this.phaseIcon.getData('icon') !== icon) {
      this.phaseIcon.setData('icon', icon);
      setIcon(this.phaseIcon, icon, 30);
    }
    this.phaseIcon?.setTint(hexToNum(phaseColor));

    const callerName = m.callerName;
    const sub =
      m.reason === 'body'
        ? `${callerName} ha segnalato il corpo di ${m.reportedVictimName ?? 'un operativo'}`
        : `${callerName} ha attivato il pulsante d’emergenza`;
    this.subtitleText?.setText(me && !me.alive ? `${sub}  ·  Sei uno spettro: chat solo tra spettri` : sub);
  }

  private buildFrame(m: MeetingInfo, onSendChat: (text: string) => void): void {
    const { width: w, height: h } = this.scene.scale;
    const root = this.scene.add.container(0, 0).setScrollFactor(0).setDepth(2500);
    this.root = root;
    this.lastHeaderKey = ''; // fresh, empty Text objects below

    const backdrop = this.scene.add.rectangle(w / 2, h / 2, w, h, 0x03050c, 0.94).setInteractive();

    const mw = Math.min(1680, w - 48);
    const mh = Math.min(1000, h - 48);
    const mx = w / 2 - mw / 2;
    const my = h / 2 - mh / 2;
    const leftW = Math.floor(mw * 0.6);
    const rightX = mx + leftW + 24;
    const rightW = mw - leftW - 24 - 36;
    this.frame = { mx, my, mw, mh, leftW, rightX, rightW };

    const accent = m.reason === 'body' ? Colors.danger : Colors.warning;
    const panel = this.scene.add.graphics();
    drawSciFiPanel(panel, mx, my, mw, mh, accent, 0.98);

    // Header: event icon + title + subtitle
    const hg = this.scene.add.graphics();
    hg.fillStyle(accent, 0.14);
    hg.fillCircle(mx + 72, my + 70, 38);
    hg.lineStyle(2, accent, 0.9);
    hg.strokeCircle(mx + 72, my + 70, 38);
    const evIcon = addIcon(this.scene, mx + 72, my + 70, m.reason === 'body' ? 'report' : 'emergency', 40, accent);
    const title = uiText(this.scene, mx + 128, my + 36, 'RIUNIONE D’EMERGENZA', 'h1', { size: 30 });
    this.subtitleText = uiText(this.scene, mx + 130, my + 80, '', 'bodySm', { color: Css.textMuted, size: 20 });

    // Phase / timer block (top-right)
    const tx = mx + mw - 36 - 400;
    const tg = this.scene.add.graphics();
    drawCard(tg, tx, my + 26, 400, 88, { fill: Colors.surface0, stroke: Colors.lineStrong, radius: 14 });
    this.phaseIcon = addIcon(this.scene, tx + 36, my + 58, 'chat', 30, Colors.primary);
    this.phaseIcon.setData('icon', 'chat');
    this.phaseText = uiText(this.scene, tx + 64, my + 58, '', 'label', { size: 14 }).setOrigin(0, 0.5);
    this.timerText = uiText(this.scene, tx + 380, my + 58, '', 'number', { size: 30 }).setOrigin(1, 0.5);
    const trackBg = this.scene.add.rectangle(tx + 24, my + 96, 352, 6, Colors.surface3, 1).setOrigin(0, 0.5);
    this.timerFill = this.scene.add.rectangle(tx + 24, my + 96, 352, 6, Colors.primary, 1).setOrigin(0, 0.5);

    this.cardsLayer = this.scene.add.container(mx, my);
    this.chatLayer = this.scene.add.container(0, 0);

    // Chat panel chrome (static)
    const chatTop = my + 150;
    const chatH = mh - 150 - 36;
    const cg = this.scene.add.graphics();
    drawCard(cg, rightX, chatTop, rightW, chatH, { fill: 0x070c18, stroke: Colors.line, radius: 14 });
    cg.lineStyle(1, Colors.line, 1);
    cg.lineBetween(rightX + 16, chatTop + 56, rightX + rightW - 16, chatTop + 56);
    const chatIc = addIcon(this.scene, rightX + 34, chatTop + 28, 'chat', 24, Colors.primary);
    const chatTitle = uiText(this.scene, rightX + 58, chatTop + 28, 'Canale di bordo', 'label', { color: Css.primary }).setOrigin(
      0,
      0.5,
    );

    root.add([
      backdrop,
      panel,
      hg,
      evIcon,
      title,
      this.subtitleText,
      tg,
      this.phaseIcon,
      this.phaseText,
      this.timerText,
      trackBg,
      this.timerFill,
      cg,
      chatIc,
      chatTitle,
      this.cardsLayer,
      this.chatLayer,
    ]);

    // Chat input (percentage-aligned HTML input inside #ui-overlay; works with CSS force-landscape)
    const inputY = chatTop + chatH - 16 - 60;
    const sendSize = 56;
    const sendMessage = (): void => {
      const input = this.inputEl;
      if (!input || !input.value.trim()) return;
      SoundEngine.playSfx('ui_click');
      onSendChat(input.value.trim());
      input.value = '';
    };

    const overlayRoot = document.getElementById('ui-overlay');
    if (overlayRoot) {
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 120;
      input.placeholder = isTouchUi() ? 'Scrivi un sospetto…' : 'Scrivi un sospetto e premi Invio…';
      input.enterKeyHint = 'send';
      input.autocomplete = 'off';
      input.className = 'eclipse-input interactive';
      input.style.fontSize = 'clamp(13px, 2.2vmin, 20px)';

      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && input.value.trim()) {
          sendMessage();
        } else if (e.key === 'Escape') {
          input.blur();
        }
      });

      overlayRoot.appendChild(input);
      positionOverlayInput(input, rightX + 16, inputY, rightW - 32 - sendSize - Space.sm, 60, this.scene);
      this.inputEl = input;
      if (this.chatInputHidden) this.setChatInputHidden(true);
    }

    const sendBtn = createIconButton(this.scene, {
      x: rightX + rightW - 16 - sendSize / 2,
      y: inputY + 30,
      size: sendSize,
      icon: 'send',
      accent: Colors.primary,
      onClick: sendMessage,
    });
    root.add(sendBtn);

    popIn(this.scene, root, 200);
  }

  private statusFor(
    act: PublicActorView,
    m: MeetingInfo,
  ): { label: string; icon: IconName; accent: number } {
    if (!act.alive) return { label: 'Deceduto', icon: 'skull', accent: Colors.textDim };
    if (m.callerId === act.id)
      return { label: 'Segnalante', icon: m.reason === 'body' ? 'report' : 'emergency', accent: Colors.warning };
    if (m.votedIds.includes(act.id)) return { label: 'Ha votato', icon: 'check', accent: Colors.success };
    return { label: 'In attesa', icon: 'clock', accent: Colors.textDim };
  }

  private rebuildCards(snap: PublicSnapshot, onVote: (target: string | 'skip') => void): void {
    if (!this.cardsLayer || !snap.meeting) return;
    this.cardsLayer.removeAll(true);
    const layer = this.cardsLayer;
    const m = snap.meeting;
    const { mh, leftW } = this.frame;

    const me = snap.actors.find((a) => a.id === snap.meId);
    const iAmAlive = Boolean(me?.alive);
    const iAlreadyVoted = m.votedIds.includes(snap.meId);
    const canVoteNow = m.phase === 'vote' && iAmAlive && !iAlreadyVoted;

    const cols = 2;
    const gap = Space.sm;
    const left = 36;
    const top = 150;
    const cardW = Math.floor((leftW - left - gap) / cols);
    const rows = Math.max(1, Math.ceil(snap.actors.length / cols));
    const cardH = Math.min(108, Math.floor((mh - top - 120 - (rows - 1) * gap) / rows));

    snap.actors.forEach((act, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const cx = left + c * (cardW + gap);
      const cy = top + r * (cardH + gap);
      const selected = this.selectedVote === act.id;
      const votable = canVoteNow && act.alive && act.id !== snap.meId;
      const isMe = act.id === snap.meId;
      const ally = act.knownEclipseAlly;

      const g = this.scene.add.graphics();
      const draw = (hover: boolean): void => {
        g.clear();
        const stroke = selected ? Colors.warning : ally ? Colors.danger : hover ? Colors.lineStrong : isMe ? Colors.primary : Colors.line;
        drawCard(g, cx, cy, cardW, cardH, {
          fill: !act.alive
            ? 0x090d19
            : selected
              ? mixColor(Colors.surface1, Colors.warning, 0.14)
              : hover
                ? Colors.surface2
                : Colors.surface1,
          fillAlpha: act.alive ? 0.97 : 0.7,
          stroke,
          strokeWidth: selected ? 3 : ally || isMe ? 2 : 1.5,
          radius: 12,
        });
        g.fillStyle(0x000000, 0.3);
        g.fillCircle(cx + 50, cy + cardH / 2, cardH * 0.38);
      };
      draw(false);

      const { sprite: portrait } = addOperativeSprite(
        this.scene,
        cx + 50,
        cy + cardH * 0.86,
        act.trueLook,
        'idle',
        Math.min(1.6, cardH / 66),
      );
      portrait.setAlpha(act.alive ? 1 : 0.32);
      if (!act.alive) portrait.stop();

      const nameTxt = uiText(this.scene, cx + 98, cy + cardH * 0.2, act.name, 'body', {
        size: 24,
        fontStyle: '700',
        color: !act.alive ? '#64748b' : ally ? '#ff4d7d' : isMe ? Css.primary : Css.textPrimary,
      });
      if (nameTxt.width > cardW - 230) nameTxt.setScale((cardW - 230) / nameTxt.width);
      const st = this.statusFor(act, m);
      const chip = createChip(this.scene, cx + 98, cy + cardH * 0.72, st.label, { accent: st.accent, icon: st.icon, size: 12 });
      const kids: Phaser.GameObjects.GameObject[] = [g, portrait, nameTxt, chip];

      if (!act.alive) kids.push(addIcon(this.scene, cx + 50, cy + cardH / 2, 'skull', 30, Colors.danger).setAlpha(0.85));
      if (act.alive && m.votedIds.includes(act.id)) {
        // "I voted" sticker on the portrait
        kids.push(this.scene.add.circle(cx + 78, cy + 22, 12, Colors.success, 1));
        kids.push(addIcon(this.scene, cx + 78, cy + 22, 'check', 15, Colors.void));
      }
      if (ally) {
        const allyChip = createChip(this.scene, 0, cy + 22, 'Alleato', { accent: Colors.danger, size: 11 });
        allyChip.setX(cx + cardW - 12 - allyChip.width); // right-aligned inside the card
        kids.push(allyChip);
      } else if (isMe) {
        kids.push(uiText(this.scene, cx + cardW - 16, cy + 12, 'TU', 'caption', { color: Css.primary, size: 12 }).setOrigin(1, 0));
      }

      if (m.voteMap) {
        const voters = Object.entries(m.voteMap).filter(([, tgt]) => tgt === act.id);
        voters.forEach(([vId], vIdx) => {
          const voterAct = snap.actors.find((a) => a.id === vId);
          const colHex = voterAct ? hexToNum(getSuitColor(voterAct.trueLook.suit).primary) : 0xffffff;
          kids.push(
            this.scene.add
              .circle(cx + cardW - 26 - vIdx * 26, cy + cardH - 26, 10, colHex)
              .setStrokeStyle(2.5, 0xffffff, 0.95),
          );
        });
        if (voters.length > 0) {
          kids.push(
            uiText(this.scene, cx + cardW - 26 - voters.length * 26 - 4, cy + cardH - 26, `${voters.length}`, 'h3', {
              color: Css.warning,
            }).setOrigin(1, 0.5),
          );
        }
      }

      layer.add(kids);

      if (votable) {
        const hit = this.scene.add
          .rectangle(cx + cardW / 2, cy + cardH / 2, cardW, cardH, 0xffffff, 0)
          .setInteractive({ useHandCursor: true });
        hit.on('pointerover', () => !selected && draw(true));
        hit.on('pointerout', () => !selected && draw(false));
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
        layer.add(hit);

        if (selected) {
          const confirmBtn = createSciFiButton(this.scene, {
            x: cx + cardW - 88,
            y: cy + cardH / 2,
            w: 156,
            h: Math.min(56, cardH - 24),
            label: 'CONFERMA',
            icon: 'vote',
            variant: 'primary',
            accent: Colors.warning,
            fontSize: 15,
            onClick: () => {
              if (this.selectedVote !== act.id) return;
              SoundEngine.playSfx('vote_cast');
              onVote(act.id);
              this.selectedVote = null;
              this.lastSignature = '';
            },
          });
          layer.add(confirmBtn);
          this.scene.tweens.add({ targets: confirmBtn, scale: { from: 0.85, to: 1 }, duration: 140, ease: 'Back.easeOut' });
        }
      }
    });

    // —— Footer: skip / status hint ——
    const footY = mh - 66;
    if (canVoteNow) {
      const skipBtn = createSciFiButton(this.scene, {
        x: left + 170,
        y: footY,
        w: 340,
        h: 68,
        label: 'SALTA VOTO',
        sublabel: 'Nessuna espulsione',
        icon: 'skip',
        variant: 'ghost',
        accent: Colors.warning,
        fontSize: 19,
        onClick: () => {
          SoundEngine.playSfx('vote_cast');
          onVote('skip');
        },
      });
      layer.add(skipBtn);
      layer.add(
        uiText(this.scene, left + 360, footY, 'Tocca un sospetto per selezionarlo, poi conferma il voto.', 'bodySm', {
          color: Css.textMuted,
          size: 19,
          wordWrap: { width: leftW - left - 380 },
        }).setOrigin(0, 0.5),
      );
    } else {
      const hint = !iAmAlive
        ? 'Sei uno spettro astrale: non puoi votare (chat solo tra spettri).'
        : iAlreadyVoted
          ? 'Voto registrato nel terminale. In attesa degli altri operativi...'
          : m.phase === 'discuss'
            ? 'Discuti con la squadra: il voto si apre allo scadere del timer.'
            : 'Tocca due volte un sospetto quando si apre il voto per espellerlo.';
      const icon: IconName = !iAmAlive ? 'skull' : iAlreadyVoted ? 'check' : 'info';
      layer.add(addIcon(this.scene, left + 16, footY, icon, 26, iAlreadyVoted ? Colors.success : Colors.textMuted));
      layer.add(
        uiText(this.scene, left + 44, footY, hint, 'bodySm', { color: Css.textMuted, size: 21 }).setOrigin(0, 0.5),
      );
    }

    if (m.voteMap) {
      const skippers = Object.entries(m.voteMap).filter(([, tgt]) => tgt === 'skip');
      if (skippers.length > 0) {
        const sx = leftW - 40;
        skippers.forEach(([vId], i) => {
          const voterAct = snap.actors.find((a) => a.id === vId);
          const colHex = voterAct ? hexToNum(getSuitColor(voterAct.trueLook.suit).primary) : 0xffffff;
          layer.add(this.scene.add.circle(sx - i * 26, footY, 10, colHex).setStrokeStyle(2.5, 0xffffff, 0.95));
        });
        layer.add(
          uiText(this.scene, sx - skippers.length * 26 - 6, footY, `SALTATI ${skippers.length}`, 'label', {
            color: Css.warning,
            size: 13,
          }).setOrigin(1, 0.5),
        );
      }
    }
  }

  private rebuildChat(snap: PublicSnapshot): void {
    const layer = this.chatLayer;
    if (!layer) return;
    const { my, mh, rightX, rightW } = this.frame;
    const top = my + 150 + 68;
    const bottom = my + mh - 36 - 16 - 60 - Space.md;
    const innerX = rightX + 16;
    const innerW = rightW - 32;

    if (snap.chat.length === 0) {
      if (!this.chatEmpty) {
        const emptyMsg = 'Nessun messaggio.\nCondividi i tuoi sospetti!';
        this.chatEmpty = uiText(this.scene, rightX + rightW / 2, (top + bottom) / 2, emptyMsg, 'bodySm', {
          color: Css.textDim,
          align: 'center',
        }).setOrigin(0.5);
        layer.add(this.chatEmpty);
      }
      return;
    }
    if (this.chatEmpty) {
      this.chatEmpty.destroy();
      this.chatEmpty = null;
    }

    // Lay out from the newest message upwards; build cards only for messages not seen before.
    const keep = new Set<string>();
    let y = bottom;
    for (let i = snap.chat.length - 1; i >= 0 && y > top; i--) {
      const msg = snap.chat[i]!;
      let card = this.chatCards.get(msg.id);
      if (!card) {
        card = this.buildChatCard(msg, msg.senderId === snap.meId, innerW);
        this.chatCards.set(msg.id, card);
        layer.add(card.node);
      }
      const by = y - card.h;
      if (by < top) break;
      card.node.setPosition(innerX, by).setVisible(true);
      keep.add(msg.id);
      y = by - Space.xs;
    }
    for (const [id, card] of this.chatCards) {
      if (keep.has(id)) continue;
      card.node.destroy(true);
      this.chatCards.delete(id);
    }
  }

  private buildChatCard(msg: PublicSnapshot['chat'][number], mine: boolean, innerW: number): ChatCard {
    const suit = getSuitColor(msg.suitId);
    const bg = mine ? mixColor(0x0b1222, Colors.primary, 0.08) : msg.ghostOnly ? 0x0a0d16 : 0x0d1526;
    const sender = uiText(this.scene, 22, 10, `${msg.ghostOnly ? '[SPETTRO] ' : ''}${msg.senderName}`, 'caption', {
      size: 15,
      fontStyle: '700',
      // dark suits (Ossidiana, Notte Spettrale...) are lightened to stay readable on the card
      color: readableOnDark(suit.highlight, bg),
    });
    const content = uiText(this.scene, 22, 14 + sender.height, msg.text, 'bodySm', {
      size: 21,
      color: msg.ghostOnly ? '#94a3b8' : Css.textPrimary,
      wordWrap: { width: innerW - 40 },
    });
    const bh = 14 + sender.height + 4 + content.height + 12;
    const g = this.scene.add.graphics();
    drawCard(g, 0, 0, innerW, bh, {
      fill: bg,
      stroke: mine ? mixColor(Colors.line, Colors.primary, 0.5) : Colors.line,
      strokeWidth: 1,
      radius: 10,
    });
    g.fillStyle(hexToNum(suit.primary), 1);
    g.fillRoundedRect(8, 12, 4, bh - 24, 2);
    const node = this.scene.add.container(0, 0, [g, sender, content]).setVisible(false);
    return { node, h: bh };
  }
}
