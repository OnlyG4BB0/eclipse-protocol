import Peer, { type DataConnection } from 'peerjs';
import {
  DEFAULT_SETTINGS,
  loadPrefs,
  PEER_ICE_SERVERS,
  PEER_ROOM_PREFIX,
  PROTOCOL_VERSION,
  PUBLIC_SITE_URL,
  SIM_DT,
  SIM_TICK_HZ,
} from '../config';
import { BOT_CALLSIGNS, randomLook } from '../content/cosmetics';
import { BotDirector } from '../game/botAi';
import { createMatchState, uniquePlayerNames } from '../game/setup';
import {
  appendChat,
  buildPublicSnapshot,
  completeTask,
  stepMatch,
  triggerEmote,
  tryCloseRoomDoors,
  tryFixSabotage,
  tryKill,
  tryReportOrEmergency,
  tryRoleAbility,
  tryTriggerSabotage,
  tryVentAction,
} from '../game/simulation';
import type { LobbySlot, MatchEvent, MatchState, PlayerInputCmd, PublicSnapshot } from '../game/state';
import { castVote } from '../game/voting';
import type { EmoteId, MatchSettings, SabotageKind, SuitLook } from '../types';
import { isMismatchedHello, isValidClientMsg, VERSION_MISMATCH_REASON, type ClientToHostMsg, type HostToClientMsg } from './protocol';
import { InputThrottle, logSignature, mergePendingEvents, restoreOmittedLogs } from './netUtils';
import { filterSnapshotForViewer } from './snapshotFilter';
import { ProximityVoice } from './voice';

/** Events kept for frames that have not rendered yet (several snapshots between two frames). */
const MAX_PENDING_EVENTS = 64;
/** Client input: at most one message per sim tick, plus a keep-alive while nothing changes. */
const INPUT_MIN_INTERVAL_MS = 1000 / SIM_TICK_HZ;
const INPUT_KEEPALIVE_MS = 250;

/** True when the page runs inside the Capacitor APK (origin https://localhost). */
function isNativeShell(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return true;
  // Capacitor's androidScheme 'https' serves the bundle from https://localhost (no port); dev servers use a port.
  try {
    const loc = window.location;
    return loc.hostname === 'localhost' && loc.protocol === 'https:' && loc.port === '';
  } catch {
    return false;
  }
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  let out = '';
  for (let i = 0; i < 5; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]!;
  }
  return out;
}

export type SessionMode = 'idle' | 'solo' | 'host' | 'client';

type Listener = () => void;

class GameSessionManager {
  mode: SessionMode = 'idle';
  roomCode = '';
  myId = 'local_host';
  statusError: string | null = null;

  slots: LobbySlot[] = [];
  settings: MatchSettings = { ...DEFAULT_SETTINGS };
  latestSnapshot: PublicSnapshot | null = null;

  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private clientConns = new Map<string, DataConnection>();
  private peerIdByPlayerId = new Map<string, string>();
  private clientLastEventId = new Map<string, number>();
  private clientChatSig = new Map<string, string>();
  private clientSensorSig = new Map<string, string>();

  /**
   * Events of every snapshot received since the last rendered frame. Each snapshot only carries the
   * events since the previous one, and the scenes read latestSnapshot once per frame: without this,
   * the events of a snapshot replaced before the next frame (network burst, slow phone, background
   * tab) were never seen. The scenes skip ids they already handled, so repeating is harmless.
   */
  private pendingEvents: MatchEvent[] = [];
  private pendingClearScheduled = false;

  /** Client input: sent on change (at most once per sim tick) plus a keep-alive; taps are never lost. */
  private readonly inputThrottle = new InputThrottle(
    (cmd) => this.sendToHost({ t: 'input', cmd }),
    INPUT_MIN_INTERVAL_MS,
    INPUT_KEEPALIVE_MS,
  );

  private match: MatchState | null = null;
  private inputs = new Map<string, PlayerInputCmd>();
  private botDirector = new BotDirector();
  private simInterval: ReturnType<typeof setInterval> | null = null;
  private localLastEventId = 0;

  private listeners = new Set<Listener>();
  private onMatchStartCbs = new Set<() => void>();
  private onReturnLobbyCbs = new Set<() => void>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onMatchStart(fn: () => void): () => void {
    this.onMatchStartCbs.add(fn);
    return () => this.onMatchStartCbs.delete(fn);
  }

  onReturnLobby(fn: () => void): () => void {
    this.onReturnLobbyCbs.add(fn);
    return () => this.onReturnLobbyCbs.delete(fn);
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  isAuthority(): boolean {
    return this.mode === 'solo' || this.mode === 'host';
  }

  updateVoiceSpatial(): void {
    if (this.latestSnapshot) {
      ProximityVoice.updateSpatial(this.latestSnapshot, this.peerIdByPlayerId);
    }
  }

  /**
   * Invite link. Inside the APK (https://localhost) or any non-web origin it always points to the
   * public site, so the link works for whoever receives it; on the web it keeps the current page.
   */
  getShareableUrl(): string {
    let base = PUBLIC_SITE_URL;
    try {
      const loc = window.location;
      if (!isNativeShell() && (loc.protocol === 'https:' || loc.protocol === 'http:')) {
        base = loc.href;
      }
    } catch {
      // keep the public site
    }
    const url = new URL(base);
    url.hash = '';
    url.searchParams.delete('room');
    url.searchParams.set('room', this.roomCode);
    return url.toString();
  }

  /**
   * Copies text to the clipboard. Resolves true only when the copy really happened: the async
   * Clipboard API rejects in Android WebView / Capacitor or when the page is not focused, so it
   * falls back to a hidden textarea + execCommand('copy'). Never rejects.
   */
  async copyText(text: string): Promise<boolean> {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fall back below
    }
    try {
      if (typeof document === 'undefined') return false;
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  /**
   * Publishes a new snapshot: its recentEvents are merged with the events of snapshots that no
   * frame has rendered yet (deduplicated, bounded), then cleared after the next animation frame.
   */
  private setLatestSnapshot(snap: PublicSnapshot | null): void {
    if (!snap) {
      this.latestSnapshot = null;
      this.pendingEvents = [];
      return;
    }
    if (snap.recentEvents.length > 0 || this.pendingEvents.length > 0) {
      mergePendingEvents(this.pendingEvents, snap.recentEvents, MAX_PENDING_EVENTS);
      snap.recentEvents = this.pendingEvents.slice();
      this.schedulePendingClear();
    }
    this.latestSnapshot = snap;
  }

  private schedulePendingClear(): void {
    if (this.pendingClearScheduled) return;
    this.pendingClearScheduled = true;
    const clear = (): void => {
      this.pendingClearScheduled = false;
      this.pendingEvents = [];
    };
    // Registered after Phaser's own rAF for the next frame, so the game step reads the merged
    // list first. Without rAF (tests / headless) fall back to a short timer.
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(clear);
    else setTimeout(clear, 50);
  }

  disconnect(): void {
    if (this.simInterval !== null) {
      clearInterval(this.simInterval);
      this.simInterval = null;
    }
    for (const c of this.clientConns.values()) {
      try {
        c.close();
      } catch {
        // ignore
      }
    }
    this.clientConns.clear();
    this.peerIdByPlayerId.clear();
    ProximityVoice.detachPeer();
    this.clientLastEventId.clear();
    this.clientChatSig.clear();
    this.clientSensorSig.clear();
    this.inputThrottle.reset();
    if (this.hostConn) {
      try {
        this.hostConn.close();
      } catch {
        // ignore
      }
      this.hostConn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.match = null;
    this.setLatestSnapshot(null);
    this.inputs.clear();
    this.mode = 'idle';
    this.roomCode = '';
    this.notify();
  }

  startSoloLobby(): void {
    this.disconnect();
    const prefs = loadPrefs();
    this.mode = 'solo';
    this.myId = 'p_host';
    this.roomCode = 'LOCAL';
    this.statusError = null;
    this.settings = { ...DEFAULT_SETTINGS, botCount: 7 };
    this.slots = [
      {
        id: this.myId,
        name: prefs.name,
        look: { ...prefs.look },
        isBot: false,
        isHost: true,
      },
    ];
    this.syncBotSlots();
    this.notify();
  }

  async createOnlineRoom(): Promise<string> {
    this.disconnect();
    // Called from the "Crea stanza" click: safe moment to re-arm a saved proximity-voice preference.
    void ProximityVoice.restoreFromPrefs();
    const prefs = loadPrefs();
    const code = generateRoomCode();
    const peerId = `${PEER_ROOM_PREFIX}${code}`;

    return new Promise<string>((resolve, reject) => {
      const peer = new Peer(peerId, { config: { iceServers: PEER_ICE_SERVERS } });
      let settled = false;

      peer.on('open', () => {
        settled = true;
        this.peer = peer;
        ProximityVoice.attachPeer(peer);
        this.mode = 'host';
        this.myId = 'p_host';
        this.roomCode = code;
        this.statusError = null;
        this.settings = { ...DEFAULT_SETTINGS, botCount: 5 };
        this.slots = [
          {
            id: this.myId,
            name: prefs.name,
            look: { ...prefs.look },
            isBot: false,
            isHost: true,
          },
        ];
        this.syncBotSlots();
        this.notify();
        resolve(code);
      });

      peer.on('connection', (conn) => this.handleIncomingPeer(conn));

      peer.on('error', (err) => {
        this.statusError = `Errore rete P2P: ${err.message}`;
        this.notify();
        if (!settled) {
          settled = true;
          reject(err);
        }
      });
    });
  }

  async joinOnlineRoom(rawCode: string): Promise<void> {
    this.disconnect();
    void ProximityVoice.restoreFromPrefs();
    const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    if (code.length < 4) {
      throw new Error('Inserisci un codice stanza valido (5 caratteri).');
    }

    const prefs = loadPrefs();
    return new Promise<void>((resolve, reject) => {
      const peer = new Peer({ config: { iceServers: PEER_ICE_SERVERS } });
      let settled = false;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.disconnect();
          reject(new Error('Connessione scaduta: verifica il codice stanza e che l’host usi la stessa versione del gioco.'));
        }
      }, 9000);

      peer.on('open', () => {
        this.peer = peer;
        ProximityVoice.attachPeer(peer);
        const hostPeerId = `${PEER_ROOM_PREFIX}${code}`;
        const conn = peer.connect(hostPeerId, { reliable: true });
        this.hostConn = conn;
        this.peerIdByPlayerId.set('p_host', hostPeerId);

        conn.on('open', () => {
          this.mode = 'client';
          this.roomCode = code;
          this.statusError = null;
          this.sendToHost({
            t: 'hello',
            ver: PROTOCOL_VERSION,
            name: prefs.name,
            look: prefs.look,
          });
        });

        conn.on('data', (raw) => {
          const msg = raw as HostToClientMsg;
          if (!msg || typeof msg !== 'object') return;
          if (msg.t === 'lobby_state' && msg.ver !== PROTOCOL_VERSION) {
            if (!settled) {
              settled = true;
              clearTimeout(timeout);
              this.disconnect();
              reject(new Error(VERSION_MISMATCH_REASON));
            }
            return;
          }
          if (msg.t === 'lobby_state') {
            this.myId = msg.yourId;
            this.roomCode = msg.roomCode;
            this.slots = msg.slots;
            this.settings = msg.settings;
            if (!settled) {
              settled = true;
              clearTimeout(timeout);
              resolve();
            }
            this.notify();
          } else if (msg.t === 'match_start') {
            this.setLatestSnapshot(null);
            this.inputThrottle.reset();
            this.setLatestSnapshot(msg.snapshot);
            this.notify();
            for (const fn of this.onMatchStartCbs) fn();
          } else if (msg.t === 'snapshot') {
            const snap = msg.snapshot;
            const prev = this.latestSnapshot;
            restoreOmittedLogs(snap, prev, msg.sameChat, msg.sameSensors);
            this.setLatestSnapshot(snap);
            this.notify();
          } else if (msg.t === 'voice_roster') {
            this.applyVoiceRoster(msg.peers);
          } else if (msg.t === 'return_lobby') {
            ProximityVoice.resetGains();
            this.setLatestSnapshot(null);
            this.slots = msg.slots;
            this.settings = msg.settings;
            this.notify();
            for (const fn of this.onReturnLobbyCbs) fn();
          } else if (msg.t === 'kicked') {
            this.statusError = msg.reason;
            this.disconnect();
            if (!settled) {
              settled = true;
              clearTimeout(timeout);
              reject(new Error(msg.reason));
            }
          }
        });

        conn.on('close', () => {
          // Closed by us (kicked / version mismatch / leaving): keep the more precise reason.
          if (this.hostConn !== conn) return;
          this.statusError = 'L’host ha chiuso la stanza.';
          this.disconnect();
        });
      });

      peer.on('error', (err) => {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          this.disconnect();
          reject(new Error(`Impossibile collegarsi alla stanza ${code}: ${err.message}`));
        }
      });
    });
  }

  private handleIncomingPeer(conn: DataConnection): void {
    const clientId = `p_${Math.random().toString(36).slice(2, 8)}`;

    conn.on('data', (raw) => {
      if (isMismatchedHello(raw)) {
        // Different build (other maps / ids): tell the player to update instead of ignoring them.
        conn.send({ t: 'kicked', reason: VERSION_MISMATCH_REASON } satisfies HostToClientMsg);
        setTimeout(() => {
          try {
            conn.close();
          } catch {
            // ignore
          }
        }, 800);
        return;
      }
      if (!isValidClientMsg(raw)) return;
      this.handleClientMessage(clientId, conn, raw);
    });

    conn.on('close', () => {
      this.clientConns.delete(clientId);
      this.clientLastEventId.delete(clientId);
      this.clientChatSig.delete(clientId);
      this.clientSensorSig.delete(clientId);
      this.inputs.delete(clientId);
      this.peerIdByPlayerId.delete(clientId);
      this.slots = this.slots.filter((s) => s.id !== clientId);
      if (this.match) this.broadcastVoiceRoster();
      if (this.match) {
        const pl = this.match.players.find((p) => p.id === clientId);
        if (pl) pl.alive = false;
      } else {
        this.syncBotSlots();
        this.broadcastLobby();
      }
      this.notify();
    });
  }

  private handleClientMessage(clientId: string, conn: DataConnection, msg: ClientToHostMsg): void {
    if (msg.t === 'hello') {
      if (this.match !== null) {
        conn.send({ t: 'kicked', reason: 'La missione è già in corso.' } satisfies HostToClientMsg);
        return;
      }
      const humanCount = this.slots.filter((s) => !s.isBot).length;
      if (humanCount >= this.settings.maxPlayers) {
        conn.send({ t: 'kicked', reason: 'La stanza è piena.' } satisfies HostToClientMsg);
        return;
      }
      this.clientConns.set(clientId, conn);
      this.peerIdByPlayerId.set(clientId, conn.peer);
      this.clientLastEventId.set(clientId, 0);
      // Bots stay in this.slots: syncBotSlots() keeps their looks (humans first, then bots), so a join
      // never re-rolls every bot's suit (each new look costs ~65 atlas frames on every client).
      this.slots.push({
        id: clientId,
        name: msg.name.trim().slice(0, 14) || 'Operativo',
        look: msg.look,
        isBot: false,
        isHost: false,
      });
      this.syncBotSlots();
      this.broadcastLobby();
      this.notify();
      return;
    }

    if (!this.clientConns.has(clientId)) return;

    switch (msg.t) {
      case 'update_look': {
        const s = this.slots.find((sl) => sl.id === clientId);
        if (s) {
          s.name = msg.name.trim().slice(0, 14) || s.name;
          s.look = msg.look;
          this.dedupeSlotNames();
          this.broadcastLobby();
          this.notify();
        }
        break;
      }
      case 'input':
        this.inputs.set(clientId, msg.cmd);
        break;
      case 'action':
        if (!this.match) break;
        this.applyPlayerAction(clientId, msg.kind, msg.targetId);
        break;
      case 'emote':
        if (this.match) triggerEmote(this.match, clientId, msg.emote);
        break;
      case 'sabotage':
        if (this.match) tryTriggerSabotage(this.match, clientId, msg.sabotage);
        break;
      case 'close_doors':
        if (this.match) tryCloseRoomDoors(this.match, clientId, msg.roomId);
        break;
      case 'task_done':
        if (this.match) completeTask(this.match, clientId, msg.taskId);
        break;
      case 'vote':
        if (this.match) castVote(this.match, clientId, msg.target);
        break;
      case 'chat':
        if (this.match) appendChat(this.match, clientId, msg.text);
        break;
    }
  }

  updateSettings(patch: Partial<MatchSettings>): void {
    if (!this.isAuthority()) return;
    this.settings = { ...this.settings, ...patch };
    this.syncBotSlots();
    this.broadcastLobby();
    this.notify();
  }

  updateLocalProfile(name: string, look: SuitLook): void {
    if (this.isAuthority()) {
      const me = this.slots.find((s) => s.id === this.myId);
      if (me) {
        me.name = name;
        me.look = { ...look };
        this.dedupeSlotNames();
        this.broadcastLobby();
        this.notify();
      }
    } else if (this.mode === 'client') {
      this.sendToHost({ t: 'update_look', name, look });
    }
  }

  /**
   * Fills the lobby with bots up to the requested count. Existing bots keep their look: every new
   * look costs ~65 sprite frames in the operative atlas, so re-rolling all bots on each settings
   * change / join / leave grew GPU memory without bound. A bot only gets a new look when it is new
   * or a human now wears its suit colour.
   */
  private syncBotSlots(): void {
    const humans = this.slots.filter((s) => !s.isBot);
    const prevBots = new Map<string, LobbySlot>();
    for (const s of this.slots) if (s.isBot) prevBots.set(s.id, s);
    const maxBotsAllowed = Math.max(0, this.settings.maxPlayers - humans.length);
    const targetBots = Math.min(this.settings.botCount, maxBotsAllowed);

    const usedSuits = new Set(humans.map((h) => h.look.suit));
    const bots: LobbySlot[] = [];
    const needLook: number[] = [];
    for (let i = 0; i < targetBots; i++) {
      const id = `bot_${i + 1}`;
      const callsign = BOT_CALLSIGNS[i % BOT_CALLSIGNS.length]!;
      const prev = prevBots.get(id);
      let look = prev?.look ?? null;
      if (look && usedSuits.has(look.suit)) look = null;
      if (look) usedSuits.add(look.suit);
      else needLook.push(i);
      bots.push({ id, name: callsign, look: look ?? randomLook(), isBot: true, isHost: false });
    }
    // Roll the missing looks last, so they avoid every suit already kept.
    for (const i of needLook) bots[i]!.look = randomLook(usedSuits);
    this.slots = [...humans, ...bots];
    this.dedupeSlotNames();
  }

  /** Lobby names are unique (as in the match): humans keep theirs, duplicates become "Nome 2", "Nome 3"… */
  private dedupeSlotNames(): void {
    const names = uniquePlayerNames(this.slots);
    this.slots.forEach((s, i) => {
      s.name = names[i] ?? s.name;
    });
  }

  /** Client side: learn every member's PeerJS id and (re)build the voice mesh. */
  private applyVoiceRoster(peers: Record<string, string>): void {
    if (!peers || typeof peers !== 'object') return;
    this.peerIdByPlayerId.clear();
    const ids: string[] = [];
    for (const [playerId, peerId] of Object.entries(peers)) {
      if (typeof peerId !== 'string' || playerId === this.myId) continue;
      this.peerIdByPlayerId.set(playerId, peerId);
      ids.push(peerId);
    }
    ProximityVoice.setRoster(ids);
  }

  /** Host side: share the PeerJS roster so every client can call every other client (full mesh). */
  private broadcastVoiceRoster(): void {
    if (this.mode !== 'host' || !this.peer) return;
    const peers: Record<string, string> = { p_host: this.peer.id };
    for (const [cid, conn] of this.clientConns.entries()) peers[cid] = conn.peer;
    ProximityVoice.setRoster([...this.clientConns.values()].map((c) => c.peer));
    const msg = { t: 'voice_roster', peers } satisfies HostToClientMsg;
    for (const conn of this.clientConns.values()) {
      try {
        conn.send(msg);
      } catch {
        // ignore closed channel
      }
    }
  }

  private broadcastLobby(): void {
    if (this.mode !== 'host') return;
    this.broadcastVoiceRoster();
    for (const [cid, conn] of this.clientConns.entries()) {
      conn.send({
        t: 'lobby_state',
        ver: PROTOCOL_VERSION,
        yourId: cid,
        roomCode: this.roomCode,
        slots: this.slots,
        settings: this.settings,
      } satisfies HostToClientMsg);
    }
  }

  startMatch(): boolean {
    if (!this.isAuthority()) return false;
    if (this.slots.length < 4) {
      this.statusError = 'Servono almeno 4 partecipanti (aggiungi bot o attendi giocatori).';
      this.notify();
      return false;
    }

    this.botDirector.reset();
    this.inputs.clear();
    this.match = createMatchState(this.slots, this.settings);
    this.localLastEventId = 0;
    for (const cid of this.clientConns.keys()) {
      this.clientLastEventId.set(cid, 0);
      this.clientChatSig.delete(cid);
      this.clientSensorSig.delete(cid);
    }

    this.inputThrottle.reset();
    this.setLatestSnapshot(null);
    this.setLatestSnapshot(buildPublicSnapshot(this.match, this.myId, 0));
    if (this.match.events.length > 0) {
      this.localLastEventId = this.match.events[this.match.events.length - 1]!.id;
    }

    for (const [cid, conn] of this.clientConns.entries()) {
      const snap = filterSnapshotForViewer(buildPublicSnapshot(this.match, cid, 0), this.match);
      this.clientChatSig.set(cid, logSignature(snap.chat));
      this.clientSensorSig.set(cid, logSignature(snap.sensorLogs));
      conn.send({ t: 'match_start', snapshot: snap } satisfies HostToClientMsg);
    }

    if (this.simInterval !== null) clearInterval(this.simInterval);
    this.simInterval = setInterval(() => this.authorityTick(), 1000 / SIM_TICK_HZ);

    this.notify();
    for (const fn of this.onMatchStartCbs) fn();
    return true;
  }

  returnToLobby(): void {
    if (!this.isAuthority()) return;
    ProximityVoice.resetGains();
    if (this.simInterval !== null) {
      clearInterval(this.simInterval);
      this.simInterval = null;
    }
    this.match = null;
    this.setLatestSnapshot(null);
    this.syncBotSlots();
    for (const conn of this.clientConns.values()) {
      conn.send({
        t: 'return_lobby',
        slots: this.slots,
        settings: this.settings,
      } satisfies HostToClientMsg);
    }
    this.notify();
    for (const fn of this.onReturnLobbyCbs) fn();
  }

  private authorityTick(): void {
    if (!this.match) return;

    this.botDirector.update(this.match, this.inputs, SIM_DT);
    stepMatch(this.match, this.inputs, SIM_DT);

    const lastGlobalEventId =
      this.match.events.length > 0 ? this.match.events[this.match.events.length - 1]!.id : this.localLastEventId;

    this.setLatestSnapshot(buildPublicSnapshot(this.match, this.myId, this.localLastEventId));
    this.localLastEventId = lastGlobalEventId;

    for (const [cid, conn] of this.clientConns.entries()) {
      const prevId = this.clientLastEventId.get(cid) ?? 0;
      const snap = filterSnapshotForViewer(buildPublicSnapshot(this.match, cid, prevId), this.match);
      this.clientLastEventId.set(cid, lastGlobalEventId);
      // Chat (up to 50 x 140 chars) and the sensor log only travel when they changed.
      const chatSig = logSignature(snap.chat);
      const sameChat = this.clientChatSig.get(cid) === chatSig;
      if (sameChat) snap.chat = [];
      else this.clientChatSig.set(cid, chatSig);
      const sensorSig = logSignature(snap.sensorLogs);
      const sameSensors = this.clientSensorSig.get(cid) === sensorSig;
      if (sameSensors) snap.sensorLogs = [];
      else this.clientSensorSig.set(cid, sensorSig);
      try {
        conn.send({ t: 'snapshot', snapshot: snap, sameChat, sameSensors } satisfies HostToClientMsg);
      } catch {
        // Channel closing: its 'close' handler cleans up.
      }
    }

    this.notify();
  }

  private sendToHost(msg: ClientToHostMsg): void {
    if (this.hostConn && this.hostConn.open) {
      this.hostConn.send(msg);
    }
  }

  // —— Unified Action API called by Scenes ——

  /**
   * Movement / modal state from the HUD, called every rendered frame. The host keeps the last
   * command, so a client only sends when something changed (at most once per sim tick) plus a
   * keep-alive, instead of one message per frame (60-144 per second).
   */
  sendInput(cmd: PlayerInputCmd): void {
    if (this.isAuthority()) {
      this.inputs.set(this.myId, cmd);
      return;
    }
    if (this.mode !== 'client') return;
    this.inputThrottle.push(cmd);
  }

  performAction(
    kind: 'kill' | 'vent' | 'vent_cycle' | 'ability' | 'report' | 'fix_sabotage',
    targetId?: string,
  ): void {
    if (this.isAuthority()) {
      if (this.match) this.applyPlayerAction(this.myId, kind, targetId);
    } else if (this.mode === 'client') {
      this.sendToHost(targetId ? { t: 'action', kind, targetId } : { t: 'action', kind });
    }
  }

  private applyPlayerAction(
    actorId: string,
    kind: 'kill' | 'vent' | 'vent_cycle' | 'ability' | 'report' | 'fix_sabotage',
    targetId?: string,
  ): void {
    if (!this.match) return;
    switch (kind) {
      case 'kill':
        tryKill(this.match, actorId, targetId);
        break;
      case 'vent':
        tryVentAction(this.match, actorId, false);
        break;
      case 'vent_cycle':
        tryVentAction(this.match, actorId, true);
        break;
      case 'ability':
        tryRoleAbility(this.match, actorId);
        break;
      case 'report':
        tryReportOrEmergency(this.match, actorId);
        break;
      case 'fix_sabotage':
        tryFixSabotage(this.match, actorId);
        break;
    }
  }

  sendEmote(emote: EmoteId): void {
    if (this.isAuthority()) {
      if (this.match) triggerEmote(this.match, this.myId, emote);
    } else {
      this.sendToHost({ t: 'emote', emote });
    }
  }

  triggerSabotage(kind: SabotageKind): void {
    if (this.isAuthority()) {
      if (this.match) tryTriggerSabotage(this.match, this.myId, kind);
    } else {
      this.sendToHost({ t: 'sabotage', sabotage: kind });
    }
  }

  closeDoors(roomId: string): void {
    if (this.isAuthority()) {
      if (this.match) tryCloseRoomDoors(this.match, this.myId, roomId);
    } else {
      this.sendToHost({ t: 'close_doors', roomId });
    }
  }

  finishTask(taskId: string): void {
    if (this.isAuthority()) {
      if (this.match) completeTask(this.match, this.myId, taskId);
    } else {
      this.sendToHost({ t: 'task_done', taskId });
    }
  }

  submitVote(target: string | 'skip'): void {
    if (this.isAuthority()) {
      if (this.match) castVote(this.match, this.myId, target);
    } else {
      this.sendToHost({ t: 'vote', target });
    }
  }

  sendChat(text: string): void {
    if (this.isAuthority()) {
      if (this.match) appendChat(this.match, this.myId, text);
    } else {
      this.sendToHost({ t: 'chat', text });
    }
  }
}

export const GameSession = new GameSessionManager();
