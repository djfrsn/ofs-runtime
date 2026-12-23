/** The fields of a published event (docs/published-events.md) that the notifier reads. */
type WaitEvent = {
  time: string;
  task: { id: string; ticket?: string; name?: string };
} & (
  | { type: "gate.opened" | "gate.answered"; gate: string; stage: string }
  | {
      type: "task.ended";
      outcome: "completed" | "failed" | "cancelled";
      resolved: boolean;
    }
);

/** The observation kept for a task. */
export interface Wait {
  record: "observation";
  id: string;
  task: string;
  time: string;
  kind: "wait.gate" | "wait.failed" | "wait.done";
  status: "pending" | "bad" | "good" | "neutral";
  text: string;
}

export declare const VIEW: {
  id: string;
  attach: "page";
  title: string;
  components: number;
};
export declare function waitOf(event: WaitEvent): Wait;
export declare function waitingView(
  records: readonly Wait[],
  now: number,
): typeof VIEW & { body: object[] };
