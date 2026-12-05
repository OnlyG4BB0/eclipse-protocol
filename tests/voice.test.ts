import { beforeAll, describe, expect, it, vi } from 'vitest';

type Handler = (...args: unknown[]) => void;

class FakeCall {
  closed = false;
  answered = false;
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
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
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
}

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
      getUserMedia: async () => ({
        getTracks: () => [],
        getAudioTracks: () => [],
      }),
    },
  });
});

async function freshVoice() {
  vi.resetModules();
  const mod = await import('../src/net/voice');
  return mod.ProximityVoice;
}

describe('ECLIPSE PROTOCOL — Proximity voice mesh', () => {
  it('calls every roster member exactly once (full mesh, not host-only)', async () => {
    const voice = await freshVoice();
    const peer = new FakePeer('B');
    voice.attachPeer(peer as never);
    expect(await voice.enableMic()).toBe(true);
    voice.setRoster(['A', 'B', 'C', 'D']);
    expect(peer.calls.map((c) => c.peer).sort()).toEqual(['A', 'C', 'D']);
    voice.setRoster(['A', 'B', 'C', 'D']);
    expect(peer.calls.length).toBe(3);
  });

  it('enabling voice after joining calls the existing roster', async () => {
    const voice = await freshVoice();
    const peer = new FakePeer('B');
    voice.attachPeer(peer as never);
    voice.setRoster(['A', 'C']);
    expect(peer.calls.length).toBe(0);
    await voice.enableMic();
    expect(peer.calls.map((c) => c.peer).sort()).toEqual(['A', 'C']);
  });

  it('resolves glare deterministically: the lower peer id keeps its own call', async () => {
    const voice = await freshVoice();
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
    const voice = await freshVoice();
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
});
