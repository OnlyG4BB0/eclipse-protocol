import type Peer from 'peerjs';
import type { MediaConnection } from 'peerjs';
import { loadPrefs } from '../config';
import { MAPS } from '../content/maps';
import { hasLineOfSight } from '../game/collision';
import { getMapNav } from '../game/simulation';
import type { PublicSnapshot } from '../game/state';

type PeerVoiceChannel = {
  call: MediaConnection;
  audioEl: HTMLAudioElement;
  gain: GainNode | null;
  panner: StereoPannerNode | null;
  filter: BiquadFilterNode | null;
};

/**
 * Spatial Proximity Voice Chat over WebRTC (PeerJS MediaConnection).
 * - Strictly opt-in (mic is requested only when user explicitly enables voice).
 * - Applies distance attenuation, wall lowpass muffling, stereo panning, meeting all-talk, and ghost-only chat.
 */
class ProximityVoiceManager {
  private audioCtx: AudioContext | null = null;
  private localStream: MediaStream | null = null;
  private channels = new Map<string, PeerVoiceChannel>();
  private micMuted = false;
  private enabled = false;

  isEnabled(): boolean {
    return this.enabled;
  }

  isMicMuted(): boolean {
    return this.micMuted;
  }

  async enableMic(): Promise<boolean> {
    if (this.localStream) {
      this.enabled = true;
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
      return true;
    } catch {
      this.enabled = false;
      return false;
    }
  }

  disable(): void {
    this.enabled = false;
    for (const ch of this.channels.values()) {
      try {
        ch.call.close();
      } catch {
        // ignore
      }
      ch.audioEl.remove();
    }
    this.channels.clear();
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

  attachPeer(peer: Peer): void {
    peer.on('call', (call) => {
      if (!this.enabled || !this.localStream) {
        call.close();
        return;
      }
      call.answer(this.localStream);
      this.bindCall(call.peer, call);
    });
  }

  callPeer(peer: Peer, remotePeerId: string): void {
    if (!this.enabled || !this.localStream || this.channels.has(remotePeerId)) return;
    try {
      const call = peer.call(remotePeerId, this.localStream);
      if (call) this.bindCall(remotePeerId, call);
    } catch {
      // Ignore transient call error
    }
  }

  private bindCall(peerId: string, call: MediaConnection): void {
    call.on('stream', (remoteStream) => {
      const existing = this.channels.get(peerId);
      if (existing) existing.audioEl.remove();

      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.srcObject = remoteStream;
      audioEl.muted = true; // Output routed through Web Audio spatial chain below

      let gain: GainNode | null = null;
      let panner: StereoPannerNode | null = null;
      let filter: BiquadFilterNode | null = null;

      try {
        if (!this.audioCtx) {
          const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          if (Ctor) this.audioCtx = new Ctor();
        }
        if (this.audioCtx) {
          const src = this.audioCtx.createMediaStreamSource(remoteStream);
          filter = this.audioCtx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = 18000;
          gain = this.audioCtx.createGain();
          gain.gain.value = 0.8;
          panner = this.audioCtx.createStereoPanner();
          src.connect(filter);
          filter.connect(gain);
          gain.connect(panner);
          panner.connect(this.audioCtx.destination);
        } else {
          audioEl.muted = false;
        }
      } catch {
        audioEl.muted = false;
      }

      this.channels.set(peerId, { call, audioEl, gain, panner, filter });
    });

    call.on('close', () => {
      const ch = this.channels.get(peerId);
      if (ch) {
        ch.audioEl.remove();
        this.channels.delete(peerId);
      }
    });
  }

  /** Updates spatial gain, wall muffling, and stereo pan based on live match snapshot. */
  updateSpatial(snap: PublicSnapshot, peerIdByPlayerId: ReadonlyMap<string, string>): void {
    if (!this.enabled || this.channels.size === 0) return;
    const prefs = loadPrefs();
    const baseVol = prefs.muted ? 0 : prefs.voiceVol;
    const me = snap.actors.find((a) => a.id === snap.meId);
    if (!me) return;

    const map = MAPS[snap.mapId];
    const nav = getMapNav(snap.mapId);
    const closedSet = new Set(snap.closedDoorIds);
    const maxHearDist = snap.activeSabotage?.kind === 'blackout' ? 200 : 340;

    for (const act of snap.actors) {
      if (act.id === me.id) continue;
      const peerId = peerIdByPlayerId.get(act.id);
      if (!peerId) continue;
      const ch = this.channels.get(peerId);
      if (!ch || !ch.gain || !ch.panner || !ch.filter) continue;

      // Living players never hear ghosts
      if (!act.alive && me.alive) {
        ch.gain.gain.value = 0;
        continue;
      }

      if (snap.phase === 'meeting' || snap.phase === 'ended') {
        ch.gain.gain.value = baseVol;
        ch.panner.pan.value = 0;
        ch.filter.frequency.value = 18000;
        continue;
      }

      const dx = act.x - me.x;
      const dy = act.y - me.y;
      const dist = Math.hypot(dx, dy);
      if (dist >= maxHearDist) {
        ch.gain.gain.value = 0;
        continue;
      }

      const los = hasLineOfSight(nav, map, me.x, me.y, act.x, act.y, closedSet);
      const falloff = Math.pow(1 - dist / maxHearDist, 1.45);
      ch.gain.gain.value = baseVol * falloff * (los ? 1 : 0.45);
      ch.panner.pan.value = Math.max(-1, Math.min(1, dx / 220));
      ch.filter.frequency.value = los ? 18000 : 950;
    }
  }
}

export const ProximityVoice = new ProximityVoiceManager();
