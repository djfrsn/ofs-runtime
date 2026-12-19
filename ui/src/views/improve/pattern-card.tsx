/**
 * One pattern of the report: its id, whether it is a candidate (and why), its label, how many
 * signals from how many tasks (a link to exactly those tasks), when its last signal was, the
 * members of a roll-up, the open proposals on it, and — for a candidate nobody has a proposal
 * open on — the exact command that starts one, with the note that only a person runs it.
 */
import type { ImprovePatternView } from "../../../../src/ui/server/api-types.ts";
import { plural, stamp } from "../../format.ts";
import { Badge } from "../../kit/badge.tsx";
import { Button } from "../../kit/button.tsx";
import { Card } from "../../kit/card.tsx";
import { CommandBox } from "../../kit/command.tsx";
import { Note, Verbatim } from "../../kit/text.tsx";
import { tasksLink } from "./words.ts";

const PERSON_STARTS =
  "Only a person starts a proposal, in their own terminal, and it runs one agent session. This page cannot start it.";

function Head(props: { readonly pattern: ImprovePatternView }) {
  const p = props.pattern;
  return (
    <div
      data-slot="pattern-head"
      className="flex flex-wrap items-center gap-xs"
    >
      <span className="font-mono font-semibold">{p.id}</span>
      {p.candidate ? (
        <Badge tone="outline">
          {p.why === "rollup" ? "candidate · roll-up" : "candidate"}
        </Badge>
      ) : (
        <Badge>under the thresholds</Badge>
      )}
      {p.rollup === undefined ? null : (
        <Badge>{`roll-up of ${plural(p.rollup.members, "pattern")}`}</Badge>
      )}
      {p.openProposals.length > 0 ? (
        <Badge tone="accent">
          <Verbatim>{`open proposal ${p.openProposals.join(", ")}`}</Verbatim>
        </Badge>
      ) : null}
    </div>
  );
}

function Counts(props: { readonly pattern: ImprovePatternView }) {
  const p = props.pattern;
  return (
    <p
      data-slot="pattern-counts"
      className="m-0 flex flex-wrap items-center gap-xs text-sm text-ink-2"
    >
      <span className="font-semibold">{plural(p.signals, "signal")}</span>
      <span aria-hidden="true" className="text-faint">
        ·
      </span>
      <span>{plural(p.tasks, "task")}</span>
      <span aria-hidden="true" className="text-faint">
        ·
      </span>
      {p.taskIds.length > 0 ? (
        <a
          href={tasksLink(p.taskIds)}
          aria-label={`show the tasks behind pattern ${p.id}: ${plural(p.tasks, "task")}`}
        >
          show the tasks
        </a>
      ) : (
        <span className="text-muted">no task</span>
      )}
    </p>
  );
}

function Members(props: {
  readonly top: NonNullable<ImprovePatternView["rollup"]>["top"];
}) {
  return (
    <ul
      data-slot="pattern-members"
      className="m-0 mt-xs list-disc pl-lg text-sm text-ink-2"
    >
      {props.top.map((member) => (
        <li key={member.id} className="my-3xs break-words">
          <span className="font-mono">{member.id}</span> {member.label}{" "}
          <strong className="font-semibold">
            ({plural(member.count, "signal")})
          </strong>
        </li>
      ))}
    </ul>
  );
}

function Propose(props: {
  readonly pattern: ImprovePatternView;
  readonly command: string;
}) {
  return (
    <div data-slot="pattern-propose" className="mt-sm">
      <p className="m-0 text-sm font-semibold">
        Propose a change for it, in your own terminal:
      </p>
      <CommandBox
        command={props.command}
        label={`${props.command} (pattern ${props.pattern.id})`}
      />
      <Note icon="person">{PERSON_STARTS}</Note>
    </div>
  );
}

export function PatternCard(props: {
  readonly pattern: ImprovePatternView;
  readonly onProposal: (id: string) => void;
}) {
  const p = props.pattern;
  const titleId = `ip-${p.id}`;
  return (
    <div
      data-slot="pattern"
      data-pattern={p.id}
      data-candidate={p.candidate ? "true" : "false"}
      className="min-w-0"
    >
      <Card labelledBy={titleId}>
        <Head pattern={p} />
        <p
          id={titleId}
          data-slot="pattern-label"
          className="m-0 mt-xs mb-3xs font-semibold break-words"
        >
          {p.label}
        </p>
        <Counts pattern={p} />
        <p
          data-slot="pattern-when"
          title={`first ${stamp(p.firstAt)}`}
          className="m-0 mt-3xs text-sm text-muted"
        >
          last signal {stamp(p.lastAt)}
        </p>
        {p.rollup === undefined ? null : <Members top={p.rollup.top} />}
        {p.openProposals.map((id) => (
          <p key={id} className="m-0 mt-xs">
            <Button variant="quiet" onPress={() => props.onProposal(id)}>
              Read proposal {id}
            </Button>
          </p>
        ))}
        {p.proposeCommand === undefined ? null : (
          <Propose pattern={p} command={p.proposeCommand} />
        )}
      </Card>
    </div>
  );
}
