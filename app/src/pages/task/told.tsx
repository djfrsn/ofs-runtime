/**
 * The last card of a completed task's timeline, where its window opens: the summary the last stage that wrote one ended with, and
 * what slowed its agents down, each with the time it cost. A task without either has no such card.
 */
import { AgentText } from "../../kit/agent-text.tsx";
import { FoldEnd, LineFold } from "../../kit/line-fold.tsx";
import { SideCard } from "../../kit/record.tsx";
import { StageCard } from "../../kit/stage-list.tsx";
import { StageName } from "../../kit/stage-name.tsx";
import { Text } from "../../kit/text.tsx";
import { timeText } from "../../kit/format.ts";
import { Markdown } from "../../markdown.tsx";
import type { TaskData } from "./reads.ts";
import { ago } from "./words.ts";

function Summary(props: {
  readonly summary: NonNullable<TaskData["summary"]>;
  readonly now: string;
}) {
  const { stage, at, text } = props.summary;
  return (
    <SideCard
      title="Summary"
      beside={
        <>
          <StageName plain id={stage} /> ·{" "}
          <span title={timeText(at)}>{ago(at, props.now)}</span>
        </>
      }
    >
      <AgentText>
        <Markdown text={text} inCard />
      </AgentText>
    </SideCard>
  );
}

export function Told(props: { readonly task: TaskData; readonly now: string }) {
  const { status, summary, complaints = [] } = props.task;
  if (status !== "completed") return null;
  if (summary === undefined && complaints.length === 0) return null;
  return (
    <StageCard>
      {summary !== undefined && <Summary summary={summary} now={props.now} />}
      {complaints.length > 0 && (
        <SideCard title="Complaints">
          {complaints.map(({ id, what, how, cost }) => (
            <LineFold
              key={id}
              look="line"
              title={what}
              says={<FoldEnd>{cost}</FoldEnd>}
            >
              <Text look="note" text={how} />
            </LineFold>
          ))}
        </SideCard>
      )}
    </StageCard>
  );
}
