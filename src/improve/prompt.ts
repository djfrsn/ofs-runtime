/** How the signals of a group are shown to an agent: which of them, and each in one line. */
import type { Pattern } from "./patterns.js";
import type { Signal } from "./signals.js";

/** Signals shown of one group. */
const MAX_SIGNALS = 30;

/**
 * The signals an agent is shown: the most recent first; for a roll-up, taken in turn from each
 * member (by worker and detail), so every member is shown.
 */
export function promptSignals(p: Pattern): Signal[] {
  const recent = [...p.signals].toSorted((a, b) => b.seq - a.seq);
  if (!p.rollup) return recent.slice(0, MAX_SIGNALS);
  const lanes = new Map<string, Signal[]>();
  for (const s of recent) {
    const k = `${s.worker ?? ""}|${s.detail ?? ""}`;
    lanes.set(k, [...(lanes.get(k) ?? []), s]);
  }
  const out: Signal[] = [];
  const queues = [...lanes.values()];
  while (out.length < MAX_SIGNALS && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      const s = q.shift();
      if (s !== undefined && out.length < MAX_SIGNALS) out.push(s);
    }
  }
  return out;
}

/** One signal in the runtime's words: its event, where it is from and what it is. */
export function signalLine(s: Signal): string {
  const where = [
    `task ${s.taskId}`,
    s.stage !== undefined ? `stage ${s.stage}` : undefined,
    s.worker !== undefined ? `worker ${s.worker}` : undefined,
  ]
    .filter(Boolean)
    .join(", ");
  // A grade is found again by this form (`src/exec/given-grades.ts`).
  return `- ${s.eventId} (${where}, ${s.time}): ${s.kind}${s.detail !== undefined ? ` ${s.detail}` : ""}`;
}
