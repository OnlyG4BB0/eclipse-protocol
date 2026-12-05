import type Peer from 'peerjs';
import type { MediaConnection } from 'peerjs';
import { loadPrefs, savePrefs } from '../config';
import { MAPS } from '../content/maps';
import { hasLineOfSight } from '../game/collision';
import { getMapNav } from '../game/simulation';
import type { PublicSnapshot } from '../game/state';

type PeerVoiceChannel = {
  call: MediaConnection;
  audioEl: HTMLAudioElement | null;
  gain: GainNode | null;
  panner: StereoPannerNode | null;
  filter: BiquadFilterNode | null;
};

/** Seconds used by setTargetAtTime so volume/pan changes glide instead of clicking. */
const VOICE_SMOOTH_SEC = 0.08;

/**
 * Spatial Proximity Voice Chat over WebRTC (PeerJS MediaConnection).
 * - Strictly opt-in: the mic is requested only when the user enables voice (Opzioni) or when
 *   a saved "voice on" preference is restored on a user gesture (create/join room).
 * - Full mesh: every operative with voice on calls every other room member (the host shares
 *   the peer roster), with deterministic glare resolution so each pair keeps exactly one call.
 * - Distance attenuation, wall low-pass muffling, stereo panning, meeting all-talk,
 *   living players never hear ghosts.
 */
class ProximityVoiceManager {
  private audioCtx: AudioContext | null = null;
  private localStream: MediaStream | null = null;
  private channels = new Map<string, PeerVoiceChannel>();
  private micMuted = false;
  private enabled = false;
  private peer: Peer | null = null;
  private roster = new Set<string>();
  private closedSetSig = '';
  private closedSet = new Set<string>();

  isEnabled(): boolean {
    return this.enabled;
  }

  isMicMuted(): boolean {
    return this.micMuted;
  }

  /** Number of live voice links (for UI / debugging). */
  connectedCount(): number {
    let n = 0;
    for (const ch of this.channels.values()) if (ch.gain || ch.audioEl) n++;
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
      this.syncCalls();
      return true;
    }
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      this.enabled = true;
      this.micMuted = false;
      this.applyMicMuteState();
      this.syncCalls();
      return true;
    } catch {
      this.enabled = false;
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
    this.peer = peer;
    peer.on('call', (call) => this.handleIncoming(call));
  }

  /** Forgets the room: closes every voice link but keeps the mic permission. */
  detachPeer(): void {
    this.closeAllCalls();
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
    this.syncCalls();
  }

  /** Legacy single-peer entry point: adds the peer to the roster and calls it. */
  callPeer(peer: Peer, remotePeerId: string): void {
    if (this.peer !== peer) this.attachPeer(peer);
    this.roster.add(remotePeerId);
    this.syncCalls();
  }

  /** Calls every roster member we are not yet linked with. */
  private syncCalls(): void {
    const peer = this.peer;
    if (!this.enabled || !this.localStream || !peer || peer.destroyed || !peer.id) return;
    for (const remoteId of this.roster) {
      if (this.channels.has(remoteId)) continue;
      try {
        const call = peer.call(remoteId, this.localStream);
        if (call) this.bindCall(remoteId, call);
      } catch {
        // Transient signalling error: retried on next roster sync.
      }
    }
  }

  private handleIncoming(call: MediaConnection): void {
    if (!this.enabled || !this.localStream) {
      call.close();
      return;
    }
    const remoteId = call.peer;
    const existing = this.channels.get(remoteId);
    if (existing) {
      // Glare: both sides called each other. Keep the call placed by the lower peer id.
      const myId = this.peer?.id ?? '';
      const keepMine = myId < remoteId;
      if (keepMine) {
        call.close();
        return;
      }
      this.channels.delete(remoteId);
      this.teardown(existing);
    }
    call.answer(this.localStream);
    this.bindCall(remoteId, call);
  }

  private bindCall(peerId: string, call: MediaConnection): void {
    const channel: PeerVoiceChannel = { call, audioEl: null, gain: null, panner: null, filter: null };
    this.channels.set(peerId, channel);

    call.on('stream', (remoteStream) => {
      if (this.channels.get(peerId) !== channel) return;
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
      if (ctx) {
        try {
          const src = ctx.createMediaStreamSource(remoteStream);
          const filter = ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = 18000;
          const gain = ctx.createGain();
          gain.gain.value = this.baseVolume();
          const panner = ctx.createStereoPanner();
          src.connect(filter);
          filter.connect(gain);
          gain.connect(panner);
          panner.connect(ctx.destination);
          channel.filter = filter;
          channel.gain = gain;
          channel.panner = panner;
          return;
        } catch {
          // fall through to plain element playback
        }
      }
      audioEl.muted = false;
      audioEl.volume = this.baseVolume();
    });

    const onEnd = (): void => {
      if (this.channels.get(peerId) === channel) {
        this.channels.delete(peerId);
        this.teardown(channel);
      }
    };
    call.on('close', onEnd);
    call.on('error', onEnd);
  }

  private teardown(ch: PeerVoiceChannel): void {
    try {
      ch.call.close();
    } catch {
      // ignore
    }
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
  }

  private baseVolume(): number {
    const prefs = loadPrefs();
    return prefs.muted ? 0 : prefs.voiceVol;
  }

  private setGain(ch: PeerVoiceChannel, value: number): void {
    if (ch.gain && this.audioCtx) {
      ch.gain.gain.setTargetAtTime(value, this.audioCtx.currentTime, VOICE_SMOOTH_SEC);
    } else if (ch.audioEl && !ch.audioEl.muted) {
      ch.audioEl.volume = Math.max(0, Math.min(1, value));
    }
  }

  private setPan(ch: PeerVoiceChannel, value: number): void {
    if (ch.panner && this.audioCtx) ch.panner.pan.setTargetAtTime(value, this.audioCtx.currentTime, VOICE_SMOOTH_SEC);
  }

  private setMuffle(ch: PeerVoiceChannel, freq: number): void {
    if (ch.filter && this.audioCtx) ch.filter.frequency.setTargetAtTime(freq, this.audioCtx.currentTime, VOICE_SMOOTH_SEC);
  }

  /** Lobby / no match running: everyone hears everyone at the chosen voice volume. */
  resetGains(): void {
    const v = this.baseVolume();
    for (const ch of this.channels.values()) {
      this.setGain(ch, v);
      this.setPan(ch, 0);
      this.setMuffle(ch, 18000);
    }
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
    const sig = snap.closedDoorIds.length ? snap.closedDoorIds.join(',') : '';
    if (sig !== this.closedSetSig) {
      this.closedSetSig = sig;
      this.closedSet = new Set(snap.closedDoorIds);
    }
    const maxHearDist = snap.activeSabotage?.kind === 'blackout' ? 200 : 340;
    const allTalk = snap.phase === 'meeting' || snap.phase === 'ended';

    for (const act of snap.actors) {
      if (act.id === me.id) continue;
      const peerId = peerIdByPlayerId.get(act.id);
      if (!peerId) continue;
      const ch = this.channels.get(peerId);
      if (!ch) continue;

      // Living players never hear ghosts (ghosts hear everyone).
      if (!act.alive && me.alive) {
        this.setGain(ch, 0);
        continue;
      }

      if (allTalk) {
        this.setGain(ch, baseVol);
        this.setPan(ch, 0);
        this.setMuffle(ch, 18000);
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
      this.setMuffle(ch, los ? 18000 : 950);
    }
  }
}

export const ProximityVoice = new ProximityVoiceManager();
