/**
 * What the runtime itself makes of a task, among its artifacts: the page of its reviews
 * (`/api/task/<id>/review`), its evidence sheet (`/api/task/<id>/sheet`), and the pictures its
 * proofs kept. The two pages are written by the server from the task's log when they are asked
 * for; the page here never builds them, it frames each from its own address the way it frames a
 * document. Whether a task has one is read from what the page has already asked for: the course of
 * its visits says whether a review was made, and its evidence says whether it has a sheet and
 * which files its proofs kept. No address serves a picture by itself: each is in the sheet.
 */
import { useQuery } from "@tanstack/react-query";
import {
  ArtifactShots,
  ArtifactsHead,
  DocumentEntry,
  ShotEntry,
} from "../../kit/artifacts.tsx";
import {
  DocumentFrame,
  DocumentSaid,
  DocumentShown,
  DocumentWay,
  OpenDocument,
} from "../../kit/documents.tsx";
import { useServices } from "../../shell/services.ts";
import { type CourseData, courseQuery, under } from "./depth-reads.ts";
import { plural } from "./event-parts.ts";
import { type EvidenceData, evidenceQuery } from "./evidence-reads.ts";
import {
  type TaskPlace,
  taskPlaceAddress,
  usualSide,
  useTaskPlace,
} from "./place.ts";
import type { TaskData } from "./reads.ts";
import { stageName } from "../../kit/stage-words.ts";

/** One of the two pages: what the list says of it, and what stands over it when it is open. */
interface MadePage {
  /** In the list, under its name. */
  readonly text: string;
  /** The same with the identifier of its stage, for the title of that line. */
  readonly detail?: string;
  /** Over the page when it is open. */
  readonly facts: string;
  /** Changes when the page would read differently, so the frame asks for it again. */
  readonly state: string;
}

/** A picture a proof kept. */
interface Shot {
  readonly key: string;
  readonly label: string;
  readonly about: string;
}

/** What the runtime made of the task; a page it has not is not there. */
interface Made {
  /** Not everything it is read from has answered yet. */
  readonly loading: boolean;
  readonly review: MadePage | undefined;
  readonly sheet: MadePage | undefined;
  readonly shots: readonly Shot[];
}

const VERDICTS = {
  approved: "approved",
  changes_requested: "changes requested",
} as const;

/**
 * The page of the reviews, for a task with a review that was made: a skipped one is no round of
 * the page, and one that has no accepted result yet is not on it.
 */
function reviewPage(course: CourseData): MadePage | undefined {
  const rounds = course.visits.flatMap(({ stage, review }) =>
    review?.verdict === undefined || review.skipped !== undefined
      ? []
      : [{ stage, verdict: review.verdict, findings: review.findings }],
  );
  const last = rounds.at(-1);
  if (last === undefined) return undefined;
  // A finding that blocks nothing is a note, and the row of the timeline calls it one.
  const word = last.findings.every((one) => one.blocks === "none")
    ? "note"
    : "finding";
  const found =
    last.findings.length === 0 ? "" : `, ${plural(last.findings.length, word)}`;
  const said = `${VERDICTS[last.verdict]}${found}`;
  const several = rounds.length > 1 ? [plural(rounds.length, "round")] : [];
  const line = (stage: string) =>
    ["HTML", `from ${stage}`, said, ...several].join(" · ");
  return {
    text: line(stageName(last.stage)),
    detail: line(last.stage),
    facts: [
      "HTML page",
      "written from the task's log",
      plural(rounds.length, "round"),
    ].join(" · "),
    state: `${rounds.length} ${said}`,
  };
}

const PHONE_UNDER = 600;
const TABLET_UNDER = 1024;

/** `Phone`, `Tablet` or `Desktop`, by the width of the screen a picture was taken at. */
const screenWord = (width: number) =>
  width < PHONE_UNDER ? "Phone" : width < TABLET_UNDER ? "Tablet" : "Desktop";

/** The pictures the proofs kept, in the order of the criteria. */
const shotsOf = (evidence: EvidenceData): Shot[] =>
  evidence.criteria.flatMap(({ id, proof }) =>
    (proof?.files ?? [])
      .filter((file) => file.mediaType.startsWith("image/"))
      .map(({ path, viewport }) => ({
        key: `${id} ${path}`,
        label:
          viewport === undefined
            ? (path.split("/").at(-1) ?? path)
            : screenWord(viewport.width),
        about:
          viewport === undefined
            ? path
            : `${path}, ${viewport.width}×${viewport.height}`,
      })),
  );

/** The evidence sheet, for a task whose proof plan a person approved: the server has none before. */
function sheetPage(
  evidence: EvidenceData,
  shots: readonly Shot[],
): MadePage | undefined {
  if (!evidence.sheet) return undefined;
  const proofs = evidence.criteria.flatMap(({ proof }) =>
    proof === undefined ? [] : [proof.status],
  );
  const passed = proofs.filter((status) => status === "passed").length;
  const said = [
    ...(proofs.length === 0
      ? []
      : [
          passed === proofs.length
            ? `${plural(passed, "proof")} passed`
            : `${passed} of ${plural(proofs.length, "proof")} passed`,
        ]),
    ...(shots.length === 0 ? [] : [plural(shots.length, "screenshot")]),
  ];
  return {
    text: ["HTML", ...said].join(" · "),
    facts: ["HTML page", "written from the task's log", ...said].join(" · "),
    state: proofs.join(" "),
  };
}

/** What the runtime made of this task, from the course and the evidence the page reads anyway. */
export function useMade(task: TaskData): Made {
  const { ask } = useServices();
  const course = useQuery(courseQuery(ask, task.factory.id, task.id));
  const evidence = useQuery(evidenceQuery(ask, task.factory.id, task.id));
  const shots = evidence.data == null ? [] : shotsOf(evidence.data);
  return {
    loading: course.isPending || evidence.isPending,
    review: course.data === undefined ? undefined : reviewPage(course.data),
    sheet: evidence.data == null ? undefined : sheetPage(evidence.data, shots),
    shots,
  };
}

/** How many entries the two pages are, among the documents. */
export const madeCount = ({ review, sheet }: Made) =>
  (review === undefined ? 0 : 1) + (sheet === undefined ? 0 : 1);

/** The two pages among the documents of the list, each where the task has it. */
export function MadeEntries(props: {
  readonly task: TaskData;
  readonly made: Made;
  readonly place: TaskPlace;
}) {
  const { task, made, place } = props;
  const to = (view: "review" | "sheet") =>
    taskPlaceAddress(task.factory.id, task.id, { view });
  return (
    <>
      {made.review !== undefined && (
        <DocumentEntry
          title="Review"
          text={made.review.text}
          detail={made.review.detail}
          look="review"
          open={place.view === "review"}
          to={to("review")}
        />
      )}
      {made.sheet !== undefined && (
        <DocumentEntry
          title="Evidence sheet"
          text={made.sheet.text}
          look="sheet"
          open={place.view === "sheet"}
          to={to("sheet")}
        />
      )}
    </>
  );
}

/**
 * The pictures the proofs kept, under their name; nothing for a task without one. Each leads to
 * the evidence sheet, which holds it; a task that has no sheet has them switched off.
 */
export function Screenshots(props: {
  readonly task: TaskData;
  readonly made: Made;
  readonly place: TaskPlace;
}) {
  const { task, made, place } = props;
  if (made.shots.length === 0) return null;
  const sheet =
    made.sheet === undefined
      ? undefined
      : taskPlaceAddress(task.factory.id, task.id, { view: "sheet" });
  return (
    <>
      <ArtifactsHead text="Screenshots" count={made.shots.length} />
      <ArtifactShots>
        {made.shots.map((shot) => (
          <ShotEntry
            key={shot.key}
            label={shot.label}
            about={shot.about}
            open={place.view === "sheet"}
            to={sheet}
          />
        ))}
      </ArtifactShots>
    </>
  );
}

const NAMES = { review: "Review", sheet: "Evidence sheet" } as const;

const NONE = {
  review: "This task has no review.",
  sheet:
    "This task has no evidence sheet: it has no proof plan that a person approved.",
} as const;

/** The page of the reviews or the evidence sheet, in the place of the timeline. */
export function MadeView(props: {
  readonly task: TaskData;
  readonly view: "review" | "sheet";
}) {
  const { task, view } = props;
  const [, go] = useTaskPlace(task.factory.id, task.id, usualSide(task));
  const made = useMade(task);
  const page = made[view];
  const address = under(task.id, view);
  return (
    <OpenDocument
      label={NAMES[view]}
      key={view}
      onBack={() => go({ view: "timeline" })}
    >
      {page !== undefined ? (
        <DocumentShown
          name={NAMES[view]}
          safe="Sandboxed · can't reach this page"
          facts={page.facts}
          actions={
            <DocumentWay
              href={address}
              text="Open in new tab"
              about={NAMES[view]}
            />
          }
        >
          <DocumentFrame
            key={page.state}
            title={`${NAMES[view]} of task ${task.id}`}
            src={address}
          />
        </DocumentShown>
      ) : (
        <DocumentSaid text={made.loading ? "Loading…" : NONE[view]} />
      )}
    </OpenDocument>
  );
}
