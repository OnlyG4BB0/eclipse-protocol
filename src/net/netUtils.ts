import type { MatchEvent, PlayerInputCmd, PublicSnapshot } from '../game/state';

/**
 * Pure networking helpers used by GameSession (kept free of PeerJS / DOM so they can be unit
 * tested): input throttling, snapshot log deltas and pending-event merging.
 */

/** True when two client input commands would have the same effect on the host. */
export function sameInputCmd(a: PlayerInputCmd | null, b: PlayerInputCmd): boolean {
  return (
    a !== null &&
    a.dx === b.dx &&
    a.dy === b.dy &&
    Boolean(a.scanningTask) === Boolean(b.scanningTask) &&
    Boolean(a.watchingSurveillance) === Boolean(b.watchingSurveillance)
  );
}

type TimerHandle = ReturnType<typeof setTimeout>;

/**
 * Client input throttle. The HUD pushes its command every rendered frame; this sends it to the host
 * only when it changed (at most once per `minIntervalMs`) plus a keep-alive every `keepAliveMs`.
 * A change that arrives inside the interval is never lost: it is flushed once the interval has
 * passed, and a short tap (press + release inside one interval) is still delivered as a press
 * followed by the release one interval later.
 */
export class InputThrottle {
  private lastSent: PlayerInputCmd | null = null;
  private lastSentAt = -Infinity;
  /** Latest command the HUD asked for (may still be waiting for the throttle). */
  private requested: PlayerInputCmd | null = null;
  /** First changed command seen since the last send (a tap released inside the window). */
  private tap: PlayerInputCmd | null = null;
  private timer: TimerHandle | null = null;

  constructor(
    private readonly send: (cmd: PlayerInputCmd) => void,
    private readonly minIntervalMs: number,
    private readonly keepAliveMs: number,
    private readonly now: () => number = () => performance.now(),
  ) {}

  push(cmd: PlayerInputCmd): void {
    // Copy: the HUD may reuse one command object between frames.
    const req: PlayerInputCmd = {
      dx: cmd.dx,
      dy: cmd.dy,
      scanningTask: Boolean(cmd.scanningTask),
      watchingSurveillance: Boolean(cmd.watchingSurveillance),
    };
    this.requested = req;
    const changed = !sameInputCmd(this.lastSent, req);
    if (changed && this.tap === null) this.tap = req;
    const since = this.now() - this.lastSentAt;
    if (changed ? since >= this.minIntervalMs : since >= this.keepAliveMs) {
      this.flush();
      return;
    }
    // Throttled: the latest state (or an already released tap) still goes out once the interval
    // has passed, even if the HUD stops pushing (meeting, scene switch).
    if (this.tap !== null) this.schedule(this.minIntervalMs - since);
  }

  /** Forgets everything (new match, disconnect) and cancels a pending flush. */
  reset(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.lastSent = null;
    this.lastSentAt = -Infinity;
    this.requested = null;
    this.tap = null;
  }

  private schedule(delayMs: number): void {
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, Math.max(0, delayMs));
  }

  private flush(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const latest = this.requested;
    if (latest === null) return;
    const tap = this.tap;
    this.tap = null;
    // A press + release that both fell inside one interval: send the press now, the release
    // (= latest) follows one interval later.
    const out = sameInputCmd(this.lastSent, latest) && tap !== null && !sameInputCmd(tap, latest) ? tap : latest;
    this.lastSent = out;
    this.lastSentAt = this.now();
    this.send(out);
    if (out !== latest) this.schedule(this.minIntervalMs);
  }
}

/** Signature of an append-only log trimmed from the front (chat, sensor log): length + both ends. */
export function logSignature(list: readonly { id: string }[]): string {
  if (list.length === 0) return '0';
  return `${list.length}|${list[0]!.id}|${list[list.length - 1]!.id}`;
}

/**
 * Client side of the chat / sensor-log delta: the host sends an empty list plus a "same" flag
 * when the log did not change, so the previous snapshot's list is reused.
 */
export function restoreOmittedLogs(
  snap: PublicSnapshot,
  prev: PublicSnapshot | null,
  sameChat: boolean | undefined,
  sameSensors: boolean | undefined,
): void {
  if (sameChat) snap.chat = prev?.chat ?? [];
  if (sameSensors) snap.sensorLogs = prev?.sensorLogs ?? [];
}

/**
 * Merges a snapshot's events into the events not rendered yet: deduplicated by id, sorted by id,
 * capped to the newest `max`. Mutates and returns `pending`.
 */
export function mergePendingEvents(pending: MatchEvent[], incoming: readonly MatchEvent[], max: number): MatchEvent[] {
  let lastId = pending.length > 0 ? pending[pending.length - 1]!.id : -Infinity;
  for (const ev of incoming) {
    if (ev.id > lastId) {
      pending.push(ev);
      lastId = ev.id;
    } else if (!pending.some((p) => p.id === ev.id)) {
      pending.push(ev);
      pending.sort((a, b) => a.id - b.id);
      lastId = pending[pending.length - 1]!.id;
    }
  }
  if (pending.length > max) pending.splice(0, pending.length - max);
  return pending;
}
