import { loadPrefs, savePrefs } from '../config';
import { getActiveSeason } from '../content/season';

export type MusicTrackId = 'menu' | 'helios' | 'erebus' | 'abyss' | 'security87' | 'meeting' | 'sabotage';
type ResolvedTrackId = MusicTrackId | 'menu_halloween' | 'menu_winter';

export type SfxId =
  | 'ui_hover'
  | 'ui_click'
  | 'ui_back'
  | 'step_metal'
  | 'step_tile'
  | 'step_stone'
  | 'step_water'
  | 'vent'
  | 'kill'
  | 'report'
  | 'emergency'
  | 'sabotage_start'
  | 'sabotage_fix'
  | 'task_tick'
  | 'task_done'
  | 'task_fail'
  | 'vote_cast'
  | 'eject'
  | 'ability'
  | 'shield_break'
  | 'door_slam'
  | 'win_crew'
  | 'win_eclipse';

type TrackSpec = {
  bpm: number;
  roots: readonly number[];
  chords: readonly (readonly number[])[];
  /** 32-step (4 bars x 8 eighth notes) melody offsets from bar root; null = rest */
  melody: readonly (number | null)[];
  bassPattern: readonly number[];
  padWave: OscillatorType;
  leadWave: OscillatorType;
  filterHz: number;
  drums: 'soft' | 'driving' | 'clock' | 'none';
  sonar?: boolean;
  bell?: boolean;
  urgent?: boolean;
};

const TRACK_SPECS: Record<ResolvedTrackId, TrackSpec> = {
  menu: {
    bpm: 92,
    roots: [36, 39, 32, 34], // Cm - Eb - Ab - Bb
    chords: [
      [0, 7, 12, 15],
      [0, 7, 11, 14],
      [0, 7, 12, 16],
      [0, 7, 12, 14],
    ],
    melody: [
      12, null, 15, 14, 12, null, 7, 10,
      11, null, 14, 15, 19, null, 14, null,
      16, null, 19, 16, 12, null, 15, 12,
      14, 12, 10, 7, 10, null, 12, null,
    ],
    bassPattern: [0, 0, 12, 0, 7, 0, 10, 0],
    padWave: 'sawtooth',
    leadWave: 'triangle',
    filterHz: 1150,
    drums: 'soft',
  },
  menu_halloween: {
    bpm: 102,
    roots: [40, 45, 36, 38], // Em - Am - C - Dm
    chords: [
      [0, 3, 7, 10],
      [0, 3, 7, 10],
      [0, 4, 7, 11],
      [0, 3, 7, 8],
    ],
    melody: [
      12, 15, 19, 15, 14, 12, 11, 12,
      12, 15, 17, 19, 20, 19, 15, null,
      16, 19, 24, 19, 16, 14, 12, 14,
      15, 14, 12, 10, 8, 12, 15, null,
    ],
    bassPattern: [0, 7, 0, 12, 0, 7, 0, 10],
    padWave: 'triangle',
    leadWave: 'sine',
    filterHz: 1400,
    drums: 'soft',
    bell: true,
  },
  menu_winter: {
    bpm: 86,
    roots: [41, 36, 38, 43], // Fmaj7 - Cmaj7 - Dm7 - Gsus
    chords: [
      [0, 4, 7, 11],
      [0, 4, 7, 11],
      [0, 3, 7, 10],
      [0, 5, 7, 12],
    ],
    melody: [
      16, null, 19, 23, 24, null, 19, 16,
      19, null, 24, 23, 19, null, 16, null,
      15, 17, 19, 22, 19, 17, 15, 12,
      17, null, 19, 17, 14, null, 12, null,
    ],
    bassPattern: [0, 12, 7, 12, 0, 12, 7, 12],
    padWave: 'sine',
    leadWave: 'sine',
    filterHz: 1650,
    drums: 'none',
    bell: true,
  },
  helios: {
    bpm: 84,
    roots: [38, 34, 36, 33], // Dm - Bb - C - A
    chords: [
      [0, 7, 12, 15],
      [0, 7, 12, 16],
      [0, 7, 12, 14],
      [0, 7, 12, 15],
    ],
    melody: [
      15, null, 12, null, 19, 17, 15, null,
      16, null, 19, null, 14, null, 12, null,
      14, 16, 19, null, 16, 14, 12, null,
      15, null, 12, 10, 7, null, null, null,
    ],
    bassPattern: [0, 0, 0, 12, 7, 0, 10, 0],
    padWave: 'triangle',
    leadWave: 'sine',
    filterHz: 880,
    drums: 'soft',
  },
  erebus: {
    bpm: 76,
    roots: [33, 29, 32, 28], // Am - F - G#dim - E
    chords: [
      [0, 3, 7, 12],
      [0, 4, 7, 11],
      [0, 3, 6, 12],
      [0, 4, 7, 12],
    ],
    melody: [
      12, 15, 19, null, 17, 15, 14, null,
      16, null, 19, 16, 12, null, 11, null,
      15, 18, 15, 12, 9, null, 12, null,
      16, null, 19, 16, 12, 11, 7, null,
    ],
    bassPattern: [0, 7, 12, 7, 0, 7, 12, 7],
    padWave: 'sawtooth',
    leadWave: 'triangle',
    filterHz: 760,
    drums: 'none',
    bell: true,
  },
  abyss: {
    bpm: 70,
    roots: [31, 27, 29, 26], // Gm - Eb - F - D
    chords: [
      [0, 7, 12, 15],
      [0, 7, 12, 16],
      [0, 7, 12, 14],
      [0, 6, 12, 15],
    ],
    melody: [
      12, null, null, 15, 19, null, 15, null,
      16, null, 12, null, null, 19, 16, null,
      14, null, 17, null, 14, 12, null, null,
      15, null, 12, null, 6, null, null, null,
    ],
    bassPattern: [0, 0, 7, 0, 12, 0, 7, 0],
    padWave: 'sine',
    leadWave: 'sine',
    filterHz: 600,
    drums: 'none',
    sonar: true,
  },
  security87: {
    bpm: 96,
    roots: [37, 35, 33, 32], // C#m - B - A - G#
    chords: [
      [0, 3, 7, 10],
      [0, 4, 7, 11],
      [0, 4, 7, 11],
      [0, 3, 7, 11],
    ],
    melody: [
      12, 15, 19, 15, 12, null, 19, 18,
      16, 19, 23, 19, 16, null, 14, null,
      16, 19, 24, 19, 16, 14, 12, null,
      15, 14, 12, 11, 15, null, 19, null,
    ],
    bassPattern: [0, 12, 0, 7, 0, 12, 7, 10],
    padWave: 'triangle',
    leadWave: 'square',
    filterHz: 1120,
    drums: 'soft',
    bell: true,
  },
  meeting: {
    bpm: 86,
    roots: [36, 35, 32, 31],
    chords: [
      [0, 7, 12, 15],
      [0, 6, 12, 15],
      [0, 7, 12, 16],
      [0, 7, 12, 14],
    ],
    melody: [
      12, null, 15, null, 14, null, 12, null,
      11, null, 14, null, 12, null, null, null,
      12, null, 16, null, 15, null, 12, null,
      14, null, 12, null, 10, null, null, null,
    ],
    bassPattern: [0, 0, 12, 0, 7, 0, 12, 0],
    padWave: 'triangle',
    leadWave: 'sine',
    filterHz: 720,
    drums: 'clock',
  },
  sabotage: {
    bpm: 136,
    roots: [36, 36, 39, 35],
    chords: [
      [0, 6, 12],
      [0, 7, 12],
      [0, 6, 12],
      [0, 6, 12],
    ],
    melody: [
      12, 18, 12, 15, 12, 18, 24, 18,
      12, 18, 12, 15, 19, 18, 15, 12,
      15, 21, 15, 18, 15, 21, 24, 21,
      18, 15, 12, 11, 18, 15, 12, 6,
    ],
    bassPattern: [0, 12, 0, 12, 6, 12, 0, 12],
    padWave: 'sawtooth',
    leadWave: 'square',
    filterHz: 1700,
    drums: 'driving',
    urgent: true,
  },
};

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function resolveTrackId(track: MusicTrackId): ResolvedTrackId {
  if (track === 'menu') {
    const season = getActiveSeason();
    if (season === 'halloween') return 'menu_halloween';
    if (season === 'winter') return 'menu_winter';
  }
  return track;
}

class SoundEngineImpl {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private activeTrack: ResolvedTrackId | null = null;
  private desiredTrack: MusicTrackId | null = null;
  private stepIndex = 0;
  private nextStepTime = 0;
  private timerId: ReturnType<typeof setInterval> | null = null;

  private prefs = loadPrefs();

  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.masterGain = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();

      // Atmospheric ping-pong style space reverb/echo bus
      this.delayNode = this.ctx.createDelay(1.0);
      this.delayNode.delayTime.value = 0.27;
      const delayFeedback = this.ctx.createGain();
      delayFeedback.gain.value = 0.3;
      const delayFilter = this.ctx.createBiquadFilter();
      delayFilter.type = 'lowpass';
      delayFilter.frequency.value = 1850;

      this.delayNode.connect(delayFilter);
      delayFilter.connect(delayFeedback);
      delayFeedback.connect(this.delayNode);
      this.delayNode.connect(this.musicBus);

      this.musicBus.connect(this.masterGain);
      this.sfxBus.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.buildNoiseBuffer(this.ctx);
      this.syncGains();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }

    if (this.desiredTrack) {
      const resolved = resolveTrackId(this.desiredTrack);
      if (this.activeTrack !== resolved) {
        this.startTrackLoop(resolved);
      }
    }
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.5;
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private syncGains(): void {
    if (!this.masterGain || !this.musicBus || !this.sfxBus || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.prefs.muted ? 0 : 0.92, now, 0.02);
    this.musicBus.gain.setTargetAtTime(this.prefs.musicVol * 0.44, now, 0.03);
    this.sfxBus.gain.setTargetAtTime(this.prefs.sfxVol * 0.85, now, 0.02);
  }

  refreshPrefs(): void {
    this.prefs = loadPrefs();
    this.syncGains();
  }

  toggleMute(): boolean {
    this.prefs = loadPrefs();
    this.prefs.muted = !this.prefs.muted;
    savePrefs(this.prefs);
    this.syncGains();
    return this.prefs.muted;
  }

  isMuted(): boolean {
    return this.prefs.muted;
  }

  playMusic(track: MusicTrackId, forceRestart = false): void {
    this.desiredTrack = track;
    if (!this.ctx || this.ctx.state !== 'running') return;
    const resolved = resolveTrackId(track);
    if (!forceRestart && this.activeTrack === resolved) return;
    this.startTrackLoop(resolved);
  }

  stopMusic(): void {
    this.desiredTrack = null;
    this.activeTrack = null;
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private startTrackLoop(track: ResolvedTrackId): void {
    if (!this.ctx) return;
    if (this.timerId !== null) clearInterval(this.timerId);
    this.activeTrack = track;
    this.stepIndex = 0;
    this.nextStepTime = this.ctx.currentTime + 0.05;
    this.timerId = setInterval(() => this.scheduleSteps(), 55);
  }

  private scheduleSteps(): void {
    if (!this.ctx || !this.musicBus || !this.activeTrack) return;
    const spec = TRACK_SPECS[this.activeTrack];
    const eighthDur = 60 / spec.bpm / 2;

    while (this.nextStepTime < this.ctx.currentTime + 0.18) {
      this.triggerMusicStep(spec, this.stepIndex, this.nextStepTime, eighthDur);
      this.nextStepTime += eighthDur;
      this.stepIndex = (this.stepIndex + 1) % 32;
    }
  }

  private triggerMusicStep(spec: TrackSpec, step: number, t: number, dur: number): void {
    if (!this.ctx || !this.musicBus) return;
    const bar = Math.floor(step / 8) % 4;
    const sBar = step % 8;
    const root = spec.roots[bar]!;
    const chord = spec.chords[bar]!;

    // 1. Lush Detuned Stereo Synth Pad on bar start
    if (sBar === 0) {
      for (const iv of chord) {
        const baseFreq = midiToFreq(root + 12 + iv);
        this.synthNote(baseFreq * 0.996, t, dur * 7.8, spec.padWave, 0.048, spec.filterHz, true);
        this.synthNote(baseFreq * 1.004, t, dur * 7.8, spec.padWave, 0.048, spec.filterHz, false);
      }
    }

    // 2. Rhythmic Synth Bassline
    const bassIv = spec.bassPattern[sBar]!;
    if (sBar % 2 === 0 || spec.urgent) {
      this.synthNote(midiToFreq(root + bassIv), t, dur * 0.9, 'triangle', 0.15, 340, false);
    }

    // 3. Expressive Composed Lead Melody (+ optional crystalline Music-Box Bell overtone!)
    const melIv = spec.melody[step];
    if (melIv !== null && melIv !== undefined) {
      const f = midiToFreq(root + 24 + melIv);
      const peak = spec.urgent ? 0.08 : 0.095;
      this.synthNote(f, t, dur * (spec.bell ? 1.45 : 1.1), spec.leadWave, peak, spec.filterHz * 2.1, true);
      if (spec.bell) {
        this.synthNote(f * 2, t, dur * 0.65, 'sine', 0.045, 4200, true);
      }
    }

    // 4. Synthesized Percussion Groove
    if (spec.drums === 'soft') {
      if (sBar === 0 || sBar === 5) this.drumKick(t, 0.22);
      if (sBar === 4) this.noiseBurst(t, 0.075, 1900, 0.06, this.musicBus);
      if (sBar % 2 === 1) this.noiseBurst(t, 0.022, 6800, 0.028, this.musicBus);
    } else if (spec.drums === 'driving') {
      if (sBar % 2 === 0) this.drumKick(t, 0.3);
      if (sBar === 2 || sBar === 6) this.noiseBurst(t, 0.1, 1650, 0.12, this.musicBus);
      this.noiseBurst(t, 0.02, 7200, 0.04, this.musicBus);
    } else if (spec.drums === 'clock') {
      if (sBar % 2 === 0) this.noiseBurst(t, 0.018, 3100, 0.042, this.musicBus);
      if (sBar === 0) this.drumKick(t, 0.14);
    }

    // 5. Signature Atmospheric Accents (Submarine Sonar / Sabotage Klaxon)
    if (spec.sonar && (step === 4 || step === 20)) {
      this.synthNote(midiToFreq(root + 48), t, 1.35, 'sine', 0.12, 2800, true);
    }
    if (spec.urgent && sBar === 4) {
      this.pitchSweep(600, 410, t, dur * 1.9, 'sawtooth', 0.065, this.musicBus);
    }
  }

  private drumKick(start: number, peak: number): void {
    if (!this.ctx || !this.musicBus) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(132, start);
    osc.frequency.exponentialRampToValueAtTime(38, start + 0.14);
    gain.gain.setValueAtTime(peak, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
    osc.connect(gain);
    gain.connect(this.musicBus);
    osc.start(start);
    osc.stop(start + 0.18);
  }

  private synthNote(
    freq: number,
    start: number,
    dur: number,
    wave: OscillatorType,
    peak: number,
    cutoff: number,
    sendDelay: boolean,
  ): void {
    if (!this.ctx || !this.musicBus) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = wave;
    osc.frequency.setValueAtTime(freq, start);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, start);
    filter.Q.value = 1.2;

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + Math.min(0.045, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicBus);
    if (sendDelay && this.delayNode) {
      gain.connect(this.delayNode);
    }

    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private pitchSweep(
    f0: number,
    f1: number,
    start: number,
    dur: number,
    wave: OscillatorType,
    peak: number,
    dest: AudioNode,
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, f1), start + dur);

    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private noiseBurst(start: number, dur: number, bandpassHz: number, peak: number, dest: AudioNode): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(bandpassHz, start);
    filter.Q.value = 1.8;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peak, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(start);
    src.stop(start + dur + 0.02);
  }

  playSfx(id: SfxId): void {
    this.unlock();
    if (!this.ctx || !this.sfxBus || this.prefs.muted) return;
    const t = this.ctx.currentTime;
    const out = this.sfxBus;

    switch (id) {
      case 'ui_hover':
        this.pitchSweep(920, 1180, t, 0.035, 'sine', 0.08, out);
        break;
      case 'ui_click':
        this.pitchSweep(680, 1360, t, 0.06, 'triangle', 0.18, out);
        break;
      case 'ui_back':
        this.pitchSweep(740, 410, t, 0.075, 'triangle', 0.16, out);
        break;
      case 'step_metal':
        this.noiseBurst(t, 0.04, 1550 + Math.random() * 250, 0.09, out);
        this.pitchSweep(190, 95, t, 0.035, 'triangle', 0.08, out);
        break;
      case 'step_tile':
        this.noiseBurst(t, 0.03, 2400 + Math.random() * 300, 0.07, out);
        break;
      case 'step_stone':
        this.noiseBurst(t, 0.045, 820 + Math.random() * 160, 0.1, out);
        break;
      case 'step_water':
        this.noiseBurst(t, 0.06, 1100 + Math.random() * 400, 0.09, out);
        this.pitchSweep(420, 660, t, 0.045, 'sine', 0.05, out);
        break;
      case 'vent':
        this.noiseBurst(t, 0.14, 900, 0.24, out);
        this.pitchSweep(280, 110, t, 0.16, 'sawtooth', 0.2, out);
        this.pitchSweep(140, 290, t + 0.06, 0.12, 'triangle', 0.14, out);
        break;
      case 'kill':
        this.pitchSweep(160, 32, t, 0.45, 'sawtooth', 0.42, out);
        this.pitchSweep(1450, 280, t + 0.02, 0.32, 'sawtooth', 0.28, out);
        this.noiseBurst(t, 0.22, 3200, 0.34, out);
        break;
      case 'report':
        this.pitchSweep(523, 523, t, 0.12, 'sawtooth', 0.26, out);
        this.pitchSweep(784, 784, t + 0.13, 0.14, 'sawtooth', 0.28, out);
        this.pitchSweep(1046, 980, t + 0.28, 0.32, 'sawtooth', 0.3, out);
        break;
      case 'emergency':
        for (let i = 0; i < 3; i++) {
          this.pitchSweep(440, 880, t + i * 0.22, 0.19, 'sawtooth', 0.26, out);
        }
        break;
      case 'sabotage_start':
        this.pitchSweep(480, 110, t, 0.38, 'sawtooth', 0.3, out);
        this.pitchSweep(310, 290, t + 0.2, 0.25, 'square', 0.2, out);
        break;
      case 'sabotage_fix':
        this.pitchSweep(392, 523, t, 0.1, 'triangle', 0.22, out);
        this.pitchSweep(523, 784, t + 0.1, 0.18, 'triangle', 0.25, out);
        break;
      case 'task_tick':
        this.pitchSweep(880, 1120, t, 0.045, 'sine', 0.15, out);
        break;
      case 'task_done':
        this.pitchSweep(523.25, 523.25, t, 0.09, 'triangle', 0.22, out);
        this.pitchSweep(659.25, 659.25, t + 0.09, 0.09, 'triangle', 0.22, out);
        this.pitchSweep(1046.5, 1046.5, t + 0.18, 0.24, 'triangle', 0.26, out);
        break;
      case 'task_fail':
        this.pitchSweep(220, 145, t, 0.22, 'sawtooth', 0.24, out);
        break;
      case 'vote_cast':
        this.pitchSweep(620, 930, t, 0.07, 'square', 0.14, out);
        break;
      case 'eject':
        this.noiseBurst(t, 0.85, 650, 0.28, out);
        this.pitchSweep(320, 58, t + 0.1, 0.8, 'sine', 0.26, out);
        break;
      case 'ability':
        this.pitchSweep(340, 1280, t, 0.22, 'sine', 0.22, out);
        this.noiseBurst(t, 0.12, 2200, 0.12, out);
        break;
      case 'shield_break':
        this.noiseBurst(t, 0.2, 3800, 0.3, out);
        this.pitchSweep(1320, 440, t, 0.25, 'triangle', 0.28, out);
        break;
      case 'door_slam':
        this.noiseBurst(t, 0.16, 420, 0.3, out);
        this.pitchSweep(130, 42, t, 0.2, 'triangle', 0.32, out);
        break;
      case 'win_crew':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
          this.pitchSweep(f, f, t + idx * 0.13, 0.36, 'triangle', 0.24, out);
        });
        break;
      case 'win_eclipse':
        [261.63, 246.94, 196.0, 130.81].forEach((f, idx) => {
          this.pitchSweep(f, f * 0.96, t + idx * 0.16, 0.48, 'sawtooth', 0.24, out);
        });
        break;
    }
  }
}

export const SoundEngine = new SoundEngineImpl();
