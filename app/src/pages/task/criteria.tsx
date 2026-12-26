/**
 * The acceptance criteria of a task on its page: the card of the Evidence view, and the lines of
 * what happened that open to the same card in place (where the task began with criteria, where a
 * stage proposed them, and at each gate whose answer approved or changed them).
 */
import { useQuery } from "@tanstack/react-query";
import {
  CriteriaCard,
  CriteriaOpener,
  CriterionRow,
} from "../../kit/criteria.tsx";
import { Link } from "../../kit/link.tsx";
import { Markdown, MarkdownLine } from "../../markdown.tsx";
import {
  criteriaMoments,
  criteriaView,
  firstLine,
  isAllInLine,
} from "./criteria-view.ts";
import { TaskFile } from "./editor.tsx";
import { useServices } from "../../shell/services.ts";
import { type EvidenceData, evidenceQuery } from "./evidence-reads.ts";
import { sideOf, taskPlaceAddress, usualSide, useTaskPlace } from "./place.ts";
import type { TaskData } from "./reads.ts";
import type { Entry, Source } from "./rows.ts";

/** The way to the Evidence view, which keeps the tab that is shown beside the timeline. */
function EvidenceLink({ task }: { readonly task: TaskData }) {
  const { factory, id } = task;
  const usual = usualSide(task);
  const [place] = useTaskPlace(factory.id, id, usual);
  const side = sideOf(place, usual);
  const path = taskPlaceAddress(
    factory.id,
    id,
    { view: "evidence", side },
    usual,
  );
  return <Link text="Evidence" small to={{ kind: "inside", path }} />;
}

/** The card. In what happened its head also says where the list is from, and leads to the Evidence view. */
export function Criteria(props: {
  readonly task: TaskData;
  readonly evidence: EvidenceData;
  readonly now: string;
  readonly inTimeline?: boolean;
  readonly level?: 2 | 3 | 4 | undefined;
}) {
  const { evidence, now, task, inTimeline = false } = props;
  const view = criteriaView(evidence, now);
  return (
    <CriteriaCard
      tally={view.tally}
      tone={view.tone}
      source={inTimeline ? view.source : undefined}
      end={inTimeline && <EvidenceLink task={task} />}
      none={view.none}
      level={props.level}
    >
      {view.rows.map((row) => (
        <CriterionRow
          key={`${row.id}/${row.mark}/${row.text}`}
          id={row.id}
          line={<MarkdownLine text={firstLine(row.text)} />}
          text={<Markdown text={row.text} inCard />}
          whole={isAllInLine(row.text)}
          mark={row.mark}
          under={row.under.length === 0 ? undefined : row.under.join(" · ")}
          found={row.found ? <Markdown text={row.found} inCard /> : undefined}
          places={row.places?.map(({ file, line }) => (
            <TaskFile
              key={`${file}:${line}`}
              task={task}
              file={file}
              line={line}
              short
            />
          ))}
          flag={row.flag}
        />
      ))}
    </CriteriaCard>
  );
}

/** One line for each moment the criteria came or changed, at that moment's time. */
export const criteriaRows =
  (evidence: EvidenceData | null): Source =>
  (task) =>
    evidence === null
      ? []
      : criteriaMoments(evidence, task.createdAt).map((moment) => ({
          at: moment.at,
          entries: [
            {
              kind: "criteria",
              id: `criteria/${moment.id}`,
              text: moment.text,
            } as const,
          ],
        }));

/** The line of what happened, and under it the card once it is opened. */
export function CriteriaEntry(props: {
  readonly entry: Extract<Entry, { kind: "criteria" }>;
  readonly open: boolean;
  readonly task: TaskData;
  readonly now: string;
}) {
  const { ask } = useServices();
  const { factory, id } = props.task;
  // Read before the page was drawn, and kept: the line is there because this was answered.
  const { data: evidence } = useQuery(evidenceQuery(ask, factory.id, id));
  if (evidence === null || evidence === undefined) return null;
  return (
    <CriteriaOpener text={props.entry.text} open={props.open}>
      <Criteria
        evidence={evidence}
        now={props.now}
        task={props.task}
        inTimeline
        level={2}
      />
    </CriteriaOpener>
  );
}
