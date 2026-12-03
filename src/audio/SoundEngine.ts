import { loadPrefs, savePrefs } from '../config';

export type MusicTrackId = 'menu' | 'helios' | 'erebus' | 'abyss' | 'meeting' | 'sabotage';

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
  intervals: readonly (readonly number[])[];
  arpPattern: readonly number[];
  padWave: OscillatorType;
  arpWave: OscillatorType;
  filterHz: number;
  sonar?: boolean;
  chimes?: boolean;
  urgent?: boolean;
};

const TRACK_SPECS: Record<MusicTrackId, TrackSpec> = {
  menu: {
    bpm: 88,
    roots: [36, 39, 32, 34], // Cm - Ebmaj - Abmaj - Bb
    intervals: [
      [0, 7, 12, 15],
      [0, 7, 11, 14],
      [0, 7, 12, 16],
      [0, 7, 12, 14],
    ],
    arpPattern: [0, 7, 12, 15, 19, 15, 12, 7],
    padWave: 'sawtooth',
    arpWave: 'triangle',
    filterHz: 950,
  },
  helios: {
    bpm: 78,
    roots: [38, 34, 36, 33], // Dm - Bb - C - A7sus
    intervals: [
      [0, 7, 12, 15],
      [0, 7, 12, 16],
      [0, 7, 12, 14],
      [0, 7, 12, 15],
    ],
    arpPattern: [0, 12, 7, 15, 0, 12, 19, 15],
    padWave: 'triangle',
    arpWave: 'sine',
    filterHz: 720,
  },
  erebus: {
    bpm: 72,
    roots: [33, 29, 32, 28], // Am - F - G#dim - E
    intervals: [
      [0, 7, 12, 15],
      [0, 7, 12, 16],
      [0, 6, 12, 15],
      [0, 7, 12, 16],
    ],
    arpPattern: [0, 15, 12, 7, 19, 15, 11, 7],
    padWave: 'sine',
    arpWave: 'triangle',
    filterHz: 680,
    chimes: true,
  },
  abyss: {
    bpm: 68,
    roots: [31, 27, 29, 26], // Gm - Eb - F - D
    intervals: [
      [0, 7, 12, 15],
      [0, 7, 12, 16],
      [0, 7, 12, 14],
      [0, 6, 12, 15],
    ],
    arpPattern: [0, 7, 12, 7, 0, 15, 12, 7],
    padWave: 'sine',
    arpWave: 'sine',
    filterHz: 520,
    sonar: true,
  },
  meeting: {
    bpm: 84,
    roots: [36, 35, 32, 31],
    intervals: [
      [0, 7, 12, 15],
      [0, 6, 12, 15],
      [0, 7, 12, 16],
      [0, 7, 12, 14],
    ],
    arpPattern: [0, 0, 12, 0, 7, 0, 12, 0],
    padWave: 'triangle',
    arpWave: 'sine',
    filterHz: 640,
  },
  sabotage: {
    bpm: 132,
    roots: [36, 36, 39, 35],
    intervals: [
      [0, 6, 12],
      [0, 7, 12],
      [0, 6, 12],
      [0, 6, 12],
    ],
    arpPattern: [0, 12, 0, 12, 15, 12, 6, 12],
    padWave: 'sawtooth',
    arpWave: 'square',
    filterHz: 1450,
    urgent: true,
  },
};

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

class SoundEngineImpl {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private activeTrack: MusicTrackId | null = null;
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

      // Lush stereo-style space echo feedback loop for synths
      this.delayNode = this.ctx.createDelay(1.0);
      this.delayNode.delayTime.value = 0.28;
      const delayFeedback = this.ctx.createGain();
      delayFeedback.gain.value = 0.26;
      const delayFilter = this.ctx.createBiquadFilter();
      delayFilter.type = 'lowpass';
      delayFilter.frequency.value = 1600;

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
      void this.ctx.resume();
    }

    if (this.desiredTrack && this.activeTrack !== this.desiredTrack) {
      this.startTrackLoop(this.desiredTrack);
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
    this.masterGain.gain.setTargetAtTime(this.prefs.muted ? 0 : 0.9, now, 0.02);
    this.musicBus.gain.setTargetAtTime(this.prefs.musicVol * 0.42, now, 0.03);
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

  playMusic(track: MusicTrackId): void {
    this.desiredTrack = track;
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this.activeTrack === track) return;
    this.startTrackLoop(track);
  }

  stopMusic(): void {
    this.desiredTrack = null;
    this.activeTrack = null;
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private startTrackLoop(track: MusicTrackId): void {
    if (!this.ctx) return;
    if (this.timerId !== null) clearInterval(this.timerId);
    this.activeTrack = track;
    this.stepIndex = 0;
    this.nextStepTime = this.ctx.currentTime + 0.05;
    this.timerId = setInterval(() => this.scheduleSteps(), 60);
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
    const stepInBar = step % 8;
    const root = spec.roots[bar]!;
    const chord = spec.intervals[bar]!;

    // 1. Warm filtered pad on bar start
    if (stepInBar === 0) {
      for (const iv of chord) {
        this.synthNote(midiToFreq(root + 12 + iv), t, dur * 7.6, spec.padWave, 0.08, spec.filterHz, true);
      }
      // Sub bass anchor
      this.synthNote(midiToFreq(root), t, dur * 7.2, 'sine', 0.18, 220, false);
    }

    // 2. Arpeggiator / Pulse
    const arpInterval = spec.arpPattern[stepInBar]!;
    if (spec.urgent || stepInBar % 2 === 0 || this.activeTrack === 'menu') {
      const vel = spec.urgent ? 0.1 : 0.065;
      this.synthNote(midiToFreq(root + 24 + arpInterval), t, dur * 0.82, spec.arpWave, vel, spec.filterHz * 1.8, true);
    }

    // 3. Map signature accents
    if (spec.sonar && step === 4) {
      // Deep-sea submarine sonar ping
      this.synthNote(midiToFreq(root + 48), t, 1.1, 'sine', 0.11, 2600, true);
    }
    if (spec.chimes && (step === 6 || step === 22)) {
      this.synthNote(midiToFreq(root + 43), t, 0.9, 'triangle', 0.07, 2400, true);
    }
    if (spec.urgent && stepInBar === 4) {
      // Sabotage klaxon undertone
      this.pitchSweep(580, 420, t, dur * 1.8, 'sawtooth', 0.06, this.musicBus);
    }
    if (this.activeTrack === 'meeting' && stepInBar % 2 === 0) {
      // Subtle clockwork tick
      this.noiseBurst(t, 0.018, 2800, 0.03, this.musicBus);
    }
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

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(peak, start + Math.min(0.06, dur * 0.25));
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
        // Sub drop + alien shriek + visor glass shatter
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
