import type Peer from 'peerjs';
import type { MediaConnection } from 'peerjs';
import { getPrefsRevision, loadPrefs, savePrefs, VOICE_HEAR_RANGE, VOICE_HEAR_RANGE_BLACKOUT } from '../config';
import { MAPS } from '../content/maps';
import { hasLineOfSight } from '../game/collision';
import { getMapNav } from '../game/simulation';
import type { PublicSnapshot } from '../game/state';

type PeerVoiceChannel = {
  call: MediaConnection;
  /** True once the remote audio stream arrived: only then is the link really established. */
  live: boolean;
  /** We placed this call (false: we answered the remote's call). */
  outgoing: boolean;
  /** Date.now() when the call was placed / answered (glare staleness). */
  createdAt: number;
  /** Fires when no stream arrived in time: the call is dropped and placed again. */
  timeout: ReturnType<typeof setTimeout> | null;
  audioEl: HTMLAudioElement | null;
  gain: GainNode | null;
  panner: StereoPannerNode | null;
  filter: BiquadFilterNode | null;
  /** Last values sent to the audio graph, so unchanged frames schedule no automation. */
  lastGain: number;
  lastPan: number;
  lastFreq: number;
};

/** Seconds used by setTargetAtTime so volume/pan changes glide instead of clicking. */
const VOICE_SMOOTH_SEC = 0.08;
/** A call without remote audio after this long is considered dead (PeerJS never reports a refused call). */
export const VOICE_CALL_TIMEOUT_MS = 8000;
/**
 * Two calls crossing within this window are a real glare (both sides apply the same id rule).
 * An own unanswered call older than this was lost, so the remote's new call wins whatever the ids.
 */
export const VOICE_GLARE_WINDOW_MS = 2500;
/** Retry back-off after a failed / timed-out call: 2 s, 4 s, 8 s ... capped. */
const RETRY_BASE_MS = 2000;
const RETRY_MAX_MS = 30000;
const OPEN_FREQ = 18000;
const MUFFLED_FREQ = 950;

/**
 * Spatial Proximity Voice Chat over WebRTC (PeerJS MediaConnection).
 * - Strictly opt-in: the mic is requested only when the user enables voice (Opzioni) or when
 *   a saved "voice on" preference is restored on a user gesture (create/join room).
 * - Full mesh: every operative with voice on calls every other room member (the host shares
 *   the peer roster), with deterministic glare resolution so each pair keeps exactly one call.
 * - Self-healing: a link only counts once audio flows; calls that never connect (refused while the
 *   other side had voice off — PeerJS sends nothing back) time out and are placed again with back-off,
 *   and calls arriving while our mic prompt is open are parked and answered once the mic is ready.
 * - Distance attenuation, wall low-pass muffling, stereo panning, meeting / end-screen all-talk,
 *   living players never hear ghosts during the match.
 */
class ProximityVoiceManager {
  private audioCtx: AudioContext | null = null;
  private localStream: MediaStream | null = null;
  private channels = new Map<string, PeerVoiceChannel>();
  private micMuted = false;
  private enabled = false;
  /** getUserMedia prompt in progress. */
  private enabling = false;
  /** Incoming calls received while the mic prompt was open, answered once the mic is ready. */
  private parked = new Map<string, MediaConnection>();
  private peer: Peer | null = null;
  private roster = new Set<string>();
  private closedSet = new Set<string>();
  /** peerId -> consecutive failed attempts / earliest Date.now() for the next call. */
  private failures = new Map<string, number>();
  private retryAt = new Map<string, number>();
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** Cached voice volume (prefs are re-read only after savePrefs()). */
  private volRevision = -1;
  private volCache = 0.9;

  isEnabled(): boolean {
    return this.enabled;
  }

  isMicMuted(): boolean {
    return this.micMuted;
  }

  /** Number of live voice links (for UI / debugging). */
  connectedCount(): number {
    let n = 0;
    for (const ch of this.channels.values()) if (ch.live) n++;
    return n;
  }

  /** Must be called from a user gesture at least once so mobile browsers allow audio output. */
  private ensureAudioContext(): void {
    try {
      if (!this.audioCtx) {
        const Ctor =
          window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Ctor) this.audioCtx = new Ctor();
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }
    } catch {
      this.audioCtx = null;
    }
  }

  async enableMic(): Promise<boolean> {
    this.ensureAudioContext();
    if (this.localStream) {
      this.enabled = true;
      this.answerParked();
      this.syncCalls();
      return true;
    }
    if (!navigator.mediaDevices?.getUserMedia) return false;
    this.enabling = true;
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      this.enabling = false;
      this.enabled = true;
      this.micMuted = false;
      this.applyMicMuteState();
      // Answer first: syncCalls then skips those peers instead of creating a glare.
      this.answerParked();
      this.syncCalls();
      return true;
    } catch {
      this.enabling = false;
      this.enabled = false;
      this.rejectParked();
      return false;
    }
  }

  /**
   * Restores a saved "voice on" preference. Call it from a user gesture (e.g. Crea/Unisciti)
   * so the permission prompt and AudioContext are allowed. Returns the final enabled state.
   */
  async restoreFromPrefs(): Promise<boolean> {
    if (!loadPrefs().voiceEnabled) return this.enabled;
    if (this.enabled) return true;
    const ok = await this.enableMic();
    if (!ok) {
      // Permission revoked or no mic: reflect the real state in Opzioni.
      const p = loadPrefs();
      p.voiceEnabled = false;
      savePrefs(p);
    }
    return ok;
  }

  disable(): void {
    this.enabled = false;
    this.rejectParked();
    this.closeAllCalls();
    if (this.localStream) {
      for (const t of this.localStream.getTracks()) t.stop();
      this.localStream = null;
    }
  }

  toggleMicMute(): boolean {
    this.micMuted = !this.micMuted;
    this.applyMicMuteState();
    return this.micMuted;
  }

  private applyMicMuteState(): void {
    if (!this.localStream) return;
    for (const track of this.localStream.getAudioTracks()) {
      track.enabled = !this.micMuted;
    }
  }

  /** Binds the PeerJS instance of the current room (host or client). */
  attachPeer(peer: Peer): void {
    if (this.peer === peer) return;
    this.closeAllCalls();
    this.rejectParked();
    this.peer = peer;
    peer.on('call', (call) => {
      // Ignore calls delivered to a peer of a room we already left.
      if (this.peer === peer) this.handleIncoming(call);
    });
  }

  /** Forgets the room: closes every voice link but keeps the mic permission. */
  detachPeer(): void {
    this.closeAllCalls();
    this.rejectParked();
    this.peer = null;
    this.roster.clear();
  }

  /** Room members' PeerJS ids (excluding or including our own — ours is ignored). */
  setRoster(peerIds: Iterable<string>): void {
    this.roster = new Set(peerIds);
    if (this.peer?.id) this.roster.delete(this.peer.id);
    // Drop links to operatives who left the room.
    for (const [pid, ch] of this.channels) {
      if (!this.roster.has(pid)) {
        this.channels.delete(pid);
        this.teardown(ch);
      }
    }
    for (const pid of [...this.failures.keys()]) {
      if (!this.roster.has(pid)) {
        this.failures.delete(pid);
        this.retryAt.delete(pid);
      }
    }
    this.syncCalls();
  }

  /** Legacy single-peer entry point: adds the peer to the roster and calls it. */
  callPeer(peer: Peer, remotePeerId: string): void {
    if (this.peer !== peer) this.attachPeer(peer);
    this.roster.add(remotePeerId);
    this.syncCalls();
  }

  /** Calls every roster member we are not yet linked with (respecting the retry back-off). */
  private syncCalls(): void {
    const peer = this.peer;
    if (!this.enabled || !this.localStream || !peer || peer.destroyed || !peer.id) return;
    const now = Date.now();
    let nextRetry = Infinity;
    for (const remoteId of this.roster) {
      if (this.channels.has(remoteId)) continue;
      const at = this.retryAt.get(remoteId) ?? 0;
      if (at > now) {
        nextRetry = Math.min(nextRetry, at);
        continue;
      }
      try {
        const call = peer.call(remoteId, this.localStream);
        if (call) this.bindCall(remoteId, call, true);
      } catch {
        // Transient signalling error: retried with back-off.
        this.noteFailure(remoteId);
        nextRetry = Math.min(nextRetry, this.retryAt.get(remoteId) ?? now + RETRY_BASE_MS);
      }
    }
    if (nextRetry !== Infinity) this.scheduleSync(nextRetry - now);
  }

  private scheduleSync(delayMs: number): void {
    if (this.retryTimer !== null) return;
    this.retryTimer = setTimeout(
      () => {
        this.retryTimer = null;
        this.syncCalls();
      },
      Math.max(50, delayMs),
    );
  }

  private noteFailure(peerId: string): void {
    const n = (this.failures.get(peerId) ?? 0) + 1;
    this.failures.set(peerId, n);
    this.retryAt.set(peerId, Date.now() + Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (n - 1)));
  }

  private handleIncoming(call: MediaConnection): void {
    const remoteId = call.peer;
    if (!this.enabled || !this.localStream) {
      if (this.enabling) {
        // Mic prompt still open: keep the call and answer it once the mic is granted.
        const prev = this.parked.get(remoteId);
        if (prev && prev !== call) this.safeClose(prev);
        this.parked.set(remoteId, call);
        return;
      }
      // PeerJS sends nothing back for an unanswered call: the caller's timeout retries later.
      this.safeClose(call);
      return;
    }
    const existing = this.channels.get(remoteId);
    if (existing) {
      // Glare: both sides called each other. Within the glare window both sides apply the same
      // rule (keep the call placed by the lower peer id). Any other case means the remote has no
      // working link to us (its call is newer than our answered/stale attempt): take the new call.
      const myId = this.peer?.id ?? '';
      const realGlare =
        existing.outgoing && !existing.live && Date.now() - existing.createdAt < VOICE_GLARE_WINDOW_MS;
      if (realGlare && myId < remoteId) {
        this.safeClose(call);
        return;
      }
      this.channels.delete(remoteId);
      this.teardown(existing);
    }
    this.answerCall(remoteId, call);
  }

  private answerCall(remoteId: string, call: MediaConnection): void {
    if (!this.localStream) return;
    try {
      call.answer(this.localStream);
    } catch {
      this.safeClose(call);
      return;
    }
    this.bindCall(remoteId, call, false);
  }

  private answerParked(): void {
    if (this.parked.size === 0) return;
    const parked = [...this.parked.values()];
    this.parked.clear();
    for (const call of parked) this.handleIncoming(call);
  }

  private rejectParked(): void {
    const parked = [...this.parked.values()];
    this.parked.clear();
    for (const call of parked) this.safeClose(call);
  }

  private bindCall(peerId: string, call: MediaConnection, outgoing: boolean): void {
    const channel: PeerVoiceChannel = {
      call,
      live: false,
      outgoing,
      createdAt: Date.now(),
      timeout: null,
      audioEl: null,
      gain: null,
      panner: null,
      filter: null,
      lastGain: NaN,
      lastPan: NaN,
      lastFreq: NaN,
    };
    this.channels.set(peerId, channel);

    channel.timeout = setTimeout(() => {
      channel.timeout = null;
      if (this.channels.get(peerId) !== channel || channel.live) return;
      // Refused (remote voice off) or never connected: drop it and call again later.
      this.channels.delete(peerId);
      this.teardown(channel);
      this.noteFailure(peerId);
      this.syncCalls();
    }, VOICE_CALL_TIMEOUT_MS);

    call.on('stream', (remoteStream) => {
      if (this.channels.get(peerId) !== channel) return;
      channel.live = true;
      if (channel.timeout !== null) {
        clearTimeout(channel.timeout);
        channel.timeout = null;
      }
      this.failures.delete(peerId);
      this.retryAt.delete(peerId);
      if (channel.audioEl) channel.audioEl.remove();
      this.ensureAudioContext();

      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.srcObject = remoteStream;
      // Chrome only pulls a remote WebRTC track into Web Audio while a media element plays it.
      audioEl.muted = true;
      void audioEl.play().catch(() => undefined);
      channel.audioEl = audioEl;

      const ctx = this.audioCtx;
      const vol = this.baseVolume();
      if (ctx) {
        try {
          const src = ctx.createMediaStreamSource(remoteStream);
          const filter = ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = OPEN_FREQ;
          const gain = ctx.createGain();
          gain.gain.value = vol;
          const panner = ctx.createStereoPanner();
          src.connect(filter);
          filter.connect(gain);
          gain.connect(panner);
          panner.connect(ctx.destination);
          channel.filter = filter;
          channel.gain = gain;
          channel.panner = panner;
          channel.lastGain = vol;
          channel.lastPan = 0;
          channel.lastFreq = OPEN_FREQ;
          return;
        } catch {
          // fall through to plain element playback
        }
      }
      audioEl.muted = false;
      audioEl.volume = vol;
      channel.lastGain = vol;
    });

    const onEnd = (): void => {
      if (this.channels.get(peerId) === channel) {
        this.channels.delete(peerId);
        this.teardown(channel);
        // Remote hung up or the link broke: call again (with back-off) while they are in the room.
        this.noteFailure(peerId);
        this.syncCalls();
      }
    };
    call.on('close', onEnd);
    call.on('error', onEnd);
  }

  private safeClose(call: MediaConnection): void {
    try {
      call.close();
    } catch {
      // ignore
    }
  }

  private teardown(ch: PeerVoiceChannel): void {
    if (ch.timeout !== null) {
      clearTimeout(ch.timeout);
      ch.timeout = null;
    }
    this.safeClose(ch.call);
    ch.audioEl?.remove();
    if (ch.audioEl) ch.audioEl.srcObject = null;
    try {
      ch.panner?.disconnect();
    } catch {
      // ignore
    }
  }

  closeAllCalls(): void {
    const all = [...this.channels.values()];
    this.channels.clear();
    for (const ch of all) this.teardown(ch);
    this.failures.clear();
    this.retryAt.clear();
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  /** Voice volume from Opzioni; prefs are parsed again only after savePrefs(). */
  private baseVolume(): number {
    const rev = getPrefsRevision();
    if (rev !== this.volRevision) {
      this.volRevision = rev;
      const prefs = loadPrefs();
      this.volCache = prefs.muted ? 0 : prefs.voiceVol;
    }
    return this.volCache;
  }

  private setGain(ch: PeerVoiceChannel, value: number): void {
    if (Math.abs(value - ch.lastGain) < 0.01 && !(value === 0 && ch.lastGain !== 0)) return;
    ch.lastGain = value;
    if (ch.gain && this.audioCtx) {
      ch.gain.gain.setTargetAtTime(value, this.audioCtx.currentTime, VOICE_SMOOTH_SEC);
    } else if (ch.audioEl && !ch.audioEl.muted) {
      ch.audioEl.volume = Math.max(0, Math.min(1, value));
    }
  }

  private setPan(ch: PeerVoiceChannel, value: number): void {
    if (Math.abs(value - ch.lastPan) < 0.01) return;
    ch.lastPan = value;
    if (ch.panner && this.audioCtx) ch.panner.pan.setTargetAtTime(value, this.audioCtx.currentTime, VOICE_SMOOTH_SEC);
  }

  private setMuffle(ch: PeerVoiceChannel, freq: number): void {
    if (Math.abs(freq - ch.lastFreq) < 50) return;
    ch.lastFreq = freq;
    if (ch.filter && this.audioCtx) ch.filter.frequency.setTargetAtTime(freq, this.audioCtx.currentTime, VOICE_SMOOTH_SEC);
  }

  /** Lobby / no match running: everyone hears everyone at the chosen voice volume. */
  resetGains(): void {
    this.volRevision = -1;
    const v = this.baseVolume();
    for (const ch of this.channels.values()) {
      this.setGain(ch, v);
      this.setPan(ch, 0);
      this.setMuffle(ch, OPEN_FREQ);
    }
  }

  /** Same closed doors as the cached set? (no per-frame string building / allocation). */
  private doorsUnchanged(ids: readonly string[]): boolean {
    if (ids.length !== this.closedSet.size) return false;
    for (let i = 0; i < ids.length; i++) {
      if (!this.closedSet.has(ids[i]!)) return false;
    }
    return true;
  }

  /** Updates spatial gain, wall muffling, and stereo pan based on live match snapshot. */
  updateSpatial(snap: PublicSnapshot, peerIdByPlayerId: ReadonlyMap<string, string>): void {
    if (!this.enabled || this.channels.size === 0) return;
    const baseVol = this.baseVolume();
    let me: PublicSnapshot['actors'][number] | undefined;
    for (const a of snap.actors) {
      if (a.id === snap.meId) {
        me = a;
        break;
      }
    }
    if (!me) return;

    const map = MAPS[snap.mapId];
    const nav = getMapNav(snap.mapId);
    if (!this.doorsUnchanged(snap.closedDoorIds)) this.closedSet = new Set(snap.closedDoorIds);
    const maxHearDist = snap.activeSabotage?.kind === 'blackout' ? VOICE_HEAR_RANGE_BLACKOUT : VOICE_HEAR_RANGE;
    const ended = snap.phase === 'ended';
    const allTalk = snap.phase === 'meeting' || ended;

    for (const act of snap.actors) {
      if (act.id === me.id) continue;
      const peerId = peerIdByPlayerId.get(act.id);
      if (!peerId) continue;
      const ch = this.channels.get(peerId);
      if (!ch) continue;

      // Living players never hear ghosts (ghosts hear everyone) — until the end screen, where
      // every role is revealed and everyone can talk.
      if (!act.alive && me.alive && !ended) {
        this.setGain(ch, 0);
        continue;
      }

      if (allTalk) {
        this.setGain(ch, baseVol);
        this.setPan(ch, 0);
        this.setMuffle(ch, OPEN_FREQ);
        continue;
      }

      const dx = act.x - me.x;
      const dy = act.y - me.y;
      const dist = Math.hypot(dx, dy);
      if (dist >= maxHearDist) {
        this.setGain(ch, 0);
        continue;
      }

      const los = hasLineOfSight(nav, map, me.x, me.y, act.x, act.y, this.closedSet);
      const falloff = Math.pow(1 - dist / maxHearDist, 1.45);
      this.setGain(ch, baseVol * falloff * (los ? 1 : 0.45));
      this.setPan(ch, Math.max(-1, Math.min(1, dx / 220)));
      this.setMuffle(ch, los ? OPEN_FREQ : MUFFLED_FREQ);
    }
  }
}

export const ProximityVoice = new ProximityVoiceManager();
