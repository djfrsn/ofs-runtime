/**
 * The delivery events the timeline knows by type. For now the target sync (`deliver.synced`,
 * docs/delivery.md): what the runtime did to bring the task's branch up to date with the branch
 * its pull request targets, and the files a person at the gate should read when git merged files
 * both sides changed.
 */
import { z } from "zod";
import { plural, shortSha } from "../../format.ts";
import {
  Aside,
  type BodyProps,
  PathList,
  Reason,
  Title,
} from "./event-parts.tsx";
import { count, lenient, named, strings, text, yes } from "./payload.ts";

const synced = lenient(
  z.object({
    outcome: named,
    base: text,
    head: text,
    target: text,
    merged: text,
    overlap: strings,
    overlapCount: count,
    overlapUnread: yes,
    conflicts: strings,
    conflictCount: count,
    reason: text,
    fetchMs: count,
    recheck: yes,
  }),
);

type Synced = z.infer<typeof synced>;

/** The title line of a sync, by what came of it. */
function title(p: Synced): string {
  const target = `${p.base ?? "the target branch"} (${shortSha(p.target)})`;
  switch (p.outcome) {
    case "current":
      return `Up to date with ${target}: nothing merged`;
    case "merged":
      return `Merge made: ${target} and ${shortSha(p.head)} as ${shortSha(p.merged)}, which the branch moves to before the checks`;
    case "conflict":
      return `Merging ${target} conflicts: sent back through rework`;
    case "refused":
      return `Merging ${target} refused: sent back through rework`;
    case "blocked":
      return `Merging ${target} could not be done: nothing is pushed`;
    default:
      return "Target branch not synced: the delivery goes on without it";
  }
}

/** The files a person should read, with what the log left out. */
function Files(props: {
  readonly label: string;
  readonly names: readonly string[];
  readonly total: number | undefined;
}) {
  const { names, label } = props;
  if (names.length === 0) return null;
  const total = props.total ?? names.length;
  return (
    <>
      <p className="m-0 mt-3xs text-sm text-ink-2">
        {plural(total, "file")} {label}
      </p>
      <PathList>
        {names.map((path) => (
          <li key={path}>{path}</li>
        ))}
        {total > names.length ? (
          <li data-slot="cut-mark" className="text-muted">
            {total - names.length} more not listed in the log
          </li>
        ) : null}
      </PathList>
    </>
  );
}

function DeliverSynced(props: BodyProps) {
  const p = synced.parse(props.event.payload);
  const fetch = p.fetchMs === undefined ? "" : ` · fetch ${p.fetchMs} ms`;
  const when = p.recheck ? " · the last look before the push" : "";
  return (
    <>
      <Title>
        {title(p)}
        <Aside>{`${fetch}${when}`}</Aside>
      </Title>
      {p.outcome === "merged" && p.overlapUnread ? (
        <Reason>
          git could not list the files both sides changed: read the merge.
        </Reason>
      ) : null}
      {p.outcome === "merged" && !p.overlapUnread && p.overlap.length === 0 ? (
        <Reason>The merge brought in no file the task changed.</Reason>
      ) : null}
      <Files
        label="both sides changed, merged by git without a conflict: read them in the merge"
        names={p.overlap}
        total={p.overlapCount}
      />
      <Files
        label="git could not merge"
        names={p.conflicts}
        total={p.conflictCount}
      />
      <Reason>{p.reason}</Reason>
    </>
  );
}

export const DELIVER_BODIES = [["deliver.synced", DeliverSynced]] as const;
