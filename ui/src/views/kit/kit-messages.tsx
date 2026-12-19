/** Kit page: messages (empty state, error, callout, disclosure) and the views' compositions. */
import { Callout, ErrorBox } from "../../kit/alert.tsx";
import { DiffText } from "../../kit/diff.tsx";
import { EmptyState } from "../../kit/empty-state.tsx";
import { Disclosure, TextBlock } from "../../kit/text.tsx";
import { FactoryCard } from "../overview/factory-card.tsx";
import { GateCard } from "../shared/gate-card.tsx";
import { RetryCommand } from "../shared/retry-command.tsx";
import { Group } from "./kit-parts.tsx";
import {
  SAMPLE_FACTORIES,
  SAMPLE_FREE_GATE,
  SAMPLE_GATE,
  SAMPLE_NOW,
} from "./samples.ts";

/** A log long enough to scroll in a short text block: Tab reaches it, the arrow keys scroll it. */
const LOG_SAMPLE = Array.from(
  { length: 30 },
  (_, n) =>
    `2026-03-08T09:${String(n).padStart(2, "0")}:00Z check ${n + 1}: npm test -- --run src/part-${n + 1}.test.ts passed`,
).join("\n");

const DIFF_SAMPLE = [
  "diff --git a/factory.yaml b/factory.yaml",
  "--- a/factory.yaml",
  "+++ b/factory.yaml",
  "@@ -12,5 +12,5 @@ stages:",
  "   review:",
  "     checks:",
  "-      - npm test",
  "+      - npm test -- --run",
  "     gate: ship",
].join("\n");

export function Messages() {
  return (
    <Group id="kit-messages" title="Messages">
      <EmptyState
        title="Empty state"
        text="What is missing, and the command that fixes it."
        commands={["ofs register <path-to-factory>"]}
      />
      <EmptyState
        title="Empty state with children"
        text="A link or a note goes under the text."
      >
        <p className="m-0 mt-xs text-sm">
          <a href="#/kit">Back to the kit</a>
        </p>
      </EmptyState>
      <ErrorBox title="Error box" message="404 Not Found: no task t-zz" />
      <Callout>
        <p className="m-0">
          <strong>Callout:</strong> 2 queued tasks will not move until a runtime
          process runs them.
        </p>
      </Callout>
      <Callout tone="attention">
        <p className="m-0">Callout, attention tone.</p>
      </Callout>
      <Disclosure summary="Disclosure: what the stage presented">
        <TextBlock>
          {"Text kept as written.\n<script>alert(1)</script> stays text."}
        </TextBlock>
      </Disclosure>
      <TextBlock mono label="A log, monospace, short" height="short">
        {LOG_SAMPLE}
      </TextBlock>
      <DiffText label="Sample diff of a factory file" diff={DIFF_SAMPLE} />
      <Disclosure summary="Disclosure, open at first" open>
        <p className="m-0 mt-xs text-sm">What it hides shows at once.</p>
      </Disclosure>
    </Group>
  );
}

export function Compositions() {
  return (
    <Group id="kit-compositions" title="Compositions from the views">
      <GateCard gate={SAMPLE_GATE} now={SAMPLE_NOW} />
      <GateCard gate={SAMPLE_FREE_GATE} now={SAMPLE_NOW} />
      <GateCard gate={SAMPLE_GATE} now={SAMPLE_NOW} showStage level={3}>
        <p className="m-0 mt-sm frame-t border-line pt-sm text-sm text-muted">
          With the stage in its meta line, the question as a heading, and
          children under the card: what the inbox shows beside a gate.
        </p>
      </GateCard>
      <RetryCommand taskId="t-c3" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,27rem),1fr))] gap-md">
        {SAMPLE_FACTORIES.map((factory) => (
          <FactoryCard key={factory.id} factory={factory} />
        ))}
      </div>
    </Group>
  );
}
