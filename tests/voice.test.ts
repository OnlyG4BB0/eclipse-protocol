import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

type Handler = (...args: unknown[]) => void;

/**
 * Mirrors PeerJS 1.5.x MediaConnection: close() only emits 'close' once the call is open
 * (answered locally, or answered by the remote for an outgoing call). Closing an unanswered call
 * is silent on both sides — the caller never learns that the call was refused.
 */
class FakeCall {
  closed = false;
  answered = false;
  open = false;
  private handlers = new Map<string, Handler[]>();
  constructor(public peer: string) {}
  on(ev: string, fn: Handler): this {
    const list = this.handlers.get(ev) ?? [];
    list.push(fn);
    this.handlers.set(ev, list);
    return this;
  }
  emit(ev: string, ...args: unknown[]): void {
    for (const fn of this.handlers.get(ev) ?? []) fn(...args);
  }
  answer(): void {
    this.answered = true;
    this.open = true;
  }
  /** The remote answered our outgoing call. */
  remoteAnswer(): void {
    this.open = true;
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (!this.open) return;
    this.open = false;
    this.emit('close');
  }
}

class FakePeer {
  destroyed = false;
  calls: FakeCall[] = [];
  private onCall: Handler | null = null;
  constructor(public id: string) {}
  on(ev: string, fn: Handler): void {
    if (ev === 'call') this.onCall = fn;
  }
  call(remote: string): FakeCall {
    const c = new FakeCall(remote);
    this.calls.push(c);
    return c;
  }
  incoming(from: string): FakeCall {
    const c = new FakeCall(from);
    this.onCall?.(c);
    return c;
  }
  callsTo(remote: string): FakeCall[] {
    return this.calls.filter((c) => c.peer === remote);
  }
}

let resolveMic: (() => void) | null = null;
let deferMic = false;

const fakeStream = { getTracks: () => [], getAudioTracks: () => [] };

beforeAll(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: () =>
        deferMic
          ? new Promise((res) => {
              resolveMic = () => res(fakeStream);
            })
          : Promise.resolve(fakeStream),
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  deferMic = false;
  resolveMic = null;
});

async function freshVoice() {
  vi.resetModules();
  const mod = await import('../src/net/voice');
  return mod;
}

describe('ECLIPSE PROTOCOL — Proximity voice mesh', () => {
  it('calls every roster member exactly once (full mesh, not host-only)', async () => {
    const { ProximityVoice: voice } = await freshVoice();
    const peer = new FakePeer('B');
    voice.attachPeer(peer as never);
    expect(await voice.enableMic()).toBe(true);
    voice.setRoster(['A', 'B', 'C', 'D']);
    expect(peer.calls.map((c) => c.peer).sort()).toEqual(['A', 'C', 'D']);
    voice.setRoster(['A', 'B', 'C', 'D']);
    expect(peer.calls.length).toBe(3);
  });

  it('enabling voice after joining calls the existing roster', async () => {
    const { ProximityVoice: voice } = await freshVoice();
    const peer = new FakePeer('B');
    voice.attachPeer(peer as never);
    voice.setRoster(['A', 'C']);
    expect(peer.calls.length).toBe(0);
    await voice.enableMic();
    expect(peer.calls.map((c) => c.peer).sort()).toEqual(['A', 'C']);
  });

  it('resolves glare deterministically: the lower peer id keeps its own call', async () => {
    const { ProximityVoice: voice } = await freshVoice();
    const peer = new FakePeer('B');
    voice.attachPeer(peer as never);
    await voice.enableMic();
    voice.setRoster(['A', 'C']);
    const outA = peer.calls.find((c) => c.peer === 'A')!;
    const outC = peer.calls.find((c) => c.peer === 'C')!;

    // 'A' < 'B': A keeps its call, so B accepts A's incoming call and drops its own.
    const inA = peer.incoming('A');
    expect(inA.answered).toBe(true);
    expect(outA.closed).toBe(true);

    // 'B' < 'C': B keeps its call and rejects C's incoming one.
    const inC = peer.incoming('C');
    expect(inC.answered).toBe(false);
    expect(inC.closed).toBe(true);
    expect(outC.closed).toBe(false);
  });

  it('drops links to members who left and rejects calls while disabled', async () => {
    const { ProximityVoice: voice } = await freshVoice();
    const peer = new FakePeer('B');
    voice.attachPeer(peer as never);
    await voice.enableMic();
    voice.setRoster(['A', 'C']);
    const outC = peer.calls.find((c) => c.peer === 'C')!;
    voice.setRoster(['A']);
    expect(outC.closed).toBe(true);

    voice.disable();
    const late = peer.incoming('D');
    expect(late.closed).toBe(true);
    expect(late.answered).toBe(false);
  });

  it('parks calls that arrive while the mic prompt is open and answers them once granted', async () => {
    const { ProximityVoice: voice } = await freshVoice();
    deferMic = true;
    const peer = new FakePeer('a1b2-client');
    voice.attachPeer(peer as never);
    voice.setRoster(['ECLIPSE-PROTO-V1-HOST']);
    const pending = voice.enableMic();
    // The host calls the new client before the permission prompt is answered.
    const fromHost = peer.incoming('ECLIPSE-PROTO-V1-HOST');
    expect(fromHost.closed).toBe(false);
    resolveMic!();
    expect(await pending).toBe(true);
    expect(fromHost.answered).toBe(true);
    // No crossing call is placed back: the parked call already links the pair.
    expect(peer.callsTo('ECLIPSE-PROTO-V1-HOST').length).toBe(0);
  });

  it('a stale unanswered own call never blocks the remote side (refused calls are silent in PeerJS)', async () => {
    vi.useFakeTimers();
    const { ProximityVoice: voice, VOICE_GLARE_WINDOW_MS } = await freshVoice();
    const peer = new FakePeer('B');
    voice.attachPeer(peer as never);
    await voice.enableMic();
    voice.setRoster(['C']);
    const outC = peer.callsTo('C')[0]!;
    // C had voice off and silently refused. Later C enables voice and calls back.
    vi.advanceTimersByTime(VOICE_GLARE_WINDOW_MS + 100);
    const inC = peer.incoming('C');
    expect(inC.answered).toBe(true);
    expect(outC.closed).toBe(true);
  });

  it('a call without remote audio times out and is placed again', async () => {
    vi.useFakeTimers();
    const { ProximityVoice: voice, VOICE_CALL_TIMEOUT_MS } = await freshVoice();
    const peer = new FakePeer('B');
    voice.attachPeer(peer as never);
    await voice.enableMic();
    voice.setRoster(['C']);
    const first = peer.callsTo('C')[0]!;
    vi.advanceTimersByTime(VOICE_CALL_TIMEOUT_MS + 10);
    expect(first.closed).toBe(true);
    // Back-off, then a fresh attempt.
    vi.advanceTimersByTime(5000);
    expect(peer.callsTo('C').length).toBe(2);
    expect(peer.callsTo('C')[1]!.closed).toBe(false);
  });

  it('a live call is kept (no timeout) and counted as connected', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { createElement: () => ({ play: () => Promise.resolve(), remove: () => undefined }) });
    const { ProximityVoice: voice, VOICE_CALL_TIMEOUT_MS } = await freshVoice();
    const peer = new FakePeer('B');
    voice.attachPeer(peer as never);
    await voice.enableMic();
    voice.setRoster(['C']);
    const out = peer.callsTo('C')[0]!;
    out.remoteAnswer();
    out.emit('stream', {});
    vi.advanceTimersByTime(VOICE_CALL_TIMEOUT_MS * 2);
    expect(out.closed).toBe(false);
    expect(voice.connectedCount()).toBe(1);
    expect(peer.callsTo('C').length).toBe(1);
  });
});
