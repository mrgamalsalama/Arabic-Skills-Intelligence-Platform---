import type { MasarLiveRadarEventDto, MasarLiveRadarEventType } from '../shared/masar.ts';

type Listener = (event: MasarLiveRadarEventDto) => void;

const MAX_LISTENERS_PER_SESSION = 40;

class MasarLiveBus {
  private readonly channels = new Map<number, Set<Listener>>();

  subscribe(sessionId: number, listener: Listener): () => void {
    let set = this.channels.get(sessionId);
    if (!set) {
      set = new Set<Listener>();
      this.channels.set(sessionId, set);
    }
    if (set.size >= MAX_LISTENERS_PER_SESSION) {
      const oldest = set.values().next().value;
      if (oldest) set.delete(oldest);
    }
    set.add(listener);

    return () => {
      const current = this.channels.get(sessionId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.channels.delete(sessionId);
      }
    };
  }

  emit(params: {
    sessionId: number;
    organizationId: number;
    type: MasarLiveRadarEventType;
    attemptId?: number | null;
    studentUserId?: number | null;
  }): void {
    const set = this.channels.get(params.sessionId);
    if (!set || set.size === 0) return;

    const payload: MasarLiveRadarEventDto = {
      sessionId: params.sessionId,
      organizationId: params.organizationId,
      type: params.type,
      attemptId: params.attemptId ?? null,
      studentUserId: params.studentUserId ?? null,
      timestamp: new Date().toISOString(),
    };

    for (const listener of Array.from(set)) {
      try {
        listener(payload);
      } catch {
        // Never allow one broken SSE socket listener to disrupt others
      }
    }
  }

  getSubscriberCount(sessionId: number): number {
    return this.channels.get(sessionId)?.size ?? 0;
  }

  clearAll(): void {
    this.channels.clear();
  }
}

export const masarLiveBus = new MasarLiveBus();

export function emitMasarLiveSessionEvent(params: {
  sessionId: number;
  organizationId: number;
  type: MasarLiveRadarEventType;
  attemptId?: number | null;
  studentUserId?: number | null;
}): void {
  masarLiveBus.emit(params);
}
