/**
 * The parts of an opened proposal under its facts: why the runtime refused it (in the runtime's
 * words, turn by turn), its changes with the events behind them, the diff, the `ofs bench`
 * commands, and the command that dismisses it. Every command is for a person to copy; the page
 * runs none of them.
 */
import type { ReactNode } from "react";
import type {
  ImproveChangeView,
  ImproveProposalResponse,
} from "../../../../src/ui/server/api-types.ts";
import { Badge } from "../../kit/badge.tsx";
import { CommandBox } from "../../kit/command.tsx";
import { DiffText } from "../../kit/diff.tsx";
import { Note, SectionTitle } from "../../kit/text.tsx";
import { eventLink } from "./words.ts";

const PERSON_DISMISSES =
  "Only a person dismisses a proposal, in their own terminal. This page cannot dismiss it.";

/** One part of the opened proposal, under its own heading. */
function Block(props: {
  readonly id: string;
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-labelledby={props.id} data-slot="proposal-block">
      <SectionTitle id={props.id} level={3} slot="proposal-block-title">
        {props.title}
      </SectionTitle>
      {props.children}
    </section>
  );
}

export function Refusals(props: { readonly data: ImproveProposalResponse }) {
  const { refusals } = props.data;
  if (refusals.length === 0) return null;
  return (
    <Block id="improve-refusals" title="Why the runtime refused it">
      <p className="m-0 text-sm text-muted">
        Nothing was kept: after every turn was refused, the runtime removed the
        branch and the worktree.
      </p>
      <ul data-slot="refusals" className="m-0 mt-xs list-none p-0">
        {refusals.map((refusal) => (
          <li
            key={`${refusal.turn}:${refusal.rule}:${refusal.message}`}
            data-slot="refusal"
            className="frame-t flex flex-wrap items-baseline gap-x-sm gap-y-3xs border-line py-xs break-words"
          >
            <span className="text-sm text-muted">turn {refusal.turn}</span>
            <Badge mono>{refusal.rule}</Badge>
            <span className="min-w-0 flex-[1_1_20rem]">{refusal.message}</span>
          </li>
        ))}
      </ul>
    </Block>
  );
}

function Events(props: { readonly data: ImproveProposalResponse }) {
  const { events } = props.data;
  return (
    <p data-slot="change-events" className="m-0 mt-3xs text-sm">
      <span className="text-muted">behind it: </span>
      {events.length === 0 ? (
        <span className="text-muted">the record names no event</span>
      ) : (
        events.map((event, index) => (
          <span key={`${event.taskId}/${event.eventId}`}>
            {index > 0 ? ", " : ""}
            {event.taskId === "" ? (
              <span className="font-mono">{event.eventId}</span>
            ) : (
              <a
                href={eventLink(event.taskId, event.eventId)}
                title={`Event ${event.eventId} in the timeline of task ${event.taskId}`}
                className="font-mono"
              >
                {event.eventId}
              </a>
            )}
          </span>
        ))
      )}
    </p>
  );
}

function Change(props: {
  readonly change: ImproveChangeView;
  readonly data: ImproveProposalResponse;
}) {
  const { change, data } = props;
  const pattern = data.proposal.pattern;
  return (
    <li
      data-slot="change"
      className="frame-t border-line py-xs break-words first:border-t-0"
    >
      <p className="m-0 mb-3xs font-mono font-semibold">{change.file}</p>
      <p className="m-0">{change.why}</p>
      <p className="m-0 mt-3xs text-sm">
        <span className="text-muted">expected to prevent: </span>
        {change.prevents}
      </p>
      <p className="m-0 mt-3xs text-sm">
        <span className="text-muted">from pattern </span>
        <span className="font-mono">{pattern.id}</span>
        <span className="text-muted"> {pattern.label}</span>
      </p>
      <Events data={data} />
    </li>
  );
}

export function Changes(props: { readonly data: ImproveProposalResponse }) {
  const { data } = props;
  return (
    <Block id="improve-changes" title={`Changes (${data.changes.length})`}>
      {data.changes.length > 0 ? (
        <ul data-slot="changes" className="m-0 list-none p-0">
          {data.changes.map((change) => (
            <Change
              key={`${change.file}:${change.why}`}
              change={change}
              data={data}
            />
          ))}
        </ul>
      ) : (
        <p className="m-0 text-muted">
          The record names no change: nothing was accepted.
        </p>
      )}
      {data.files.length > 0 ? (
        <p className="m-0 mt-xs text-sm break-words text-muted">
          Changed files: {data.files.join(", ")}
        </p>
      ) : null}
    </Block>
  );
}

function DiffCommand(props: {
  readonly data: ImproveProposalResponse;
  readonly command: string;
}) {
  const { data, command } = props;
  return (
    <>
      <p className="m-0 text-sm text-muted">
        The record holds no diff, so read it with git yourself. This page never
        runs git.
      </p>
      <CommandBox
        command={command}
        label={`${command} (the diff of proposal ${data.proposal.id})`}
      />
      {data.diffIn === undefined ? null : (
        <p className="m-0 mt-3xs text-sm break-all text-muted">
          {data.diffIn === "repository" ? (
            "in the repository's folder"
          ) : (
            <RecordFolder folder={data.recordFolder} />
          )}
        </p>
      )}
    </>
  );
}

export function Diff(props: { readonly data: ImproveProposalResponse }) {
  const { data } = props;
  let body: ReactNode;
  if (data.diff !== undefined) {
    body = (
      <DiffText
        diff={data.diff}
        label={`The diff of proposal ${data.proposal.id}`}
      />
    );
  } else if (data.diffCommand === undefined) {
    body = (
      <p className="m-0 text-muted">
        There is no diff to read: this proposal kept no commit and no patch
        file.
      </p>
    );
  } else {
    body = <DiffCommand data={data} command={data.diffCommand} />;
  }
  return (
    <Block id="improve-diff" title="The diff">
      {body}
    </Block>
  );
}

/** Where the files of a proposal's record are: the page names no folder of the machine. */
function RecordFolder(props: { readonly folder: string }) {
  return (
    <>
      in the folder of the proposal&apos;s record,{" "}
      <span className="font-mono">{props.folder}</span> under the runtime&apos;s
      home
    </>
  );
}

export function Bench(props: { readonly data: ImproveProposalResponse }) {
  const { data } = props;
  const { commands, note } = data.bench;
  return (
    <Block id="improve-bench" title="Test it with ofs bench">
      {commands.length === 0 ? (
        <p className="m-0 text-muted">
          {note ?? "The record names no benchmark command."}
        </p>
      ) : (
        <>
          <p className="m-0 text-sm">
            These commands compare the current factory with the proposed one.
            Each run spends model credit, so you start them,{" "}
            <RecordFolder folder={data.recordFolder} />:
          </p>
          {commands.map((command) => (
            <CommandBox
              key={command}
              command={command}
              label={`${command} (benchmark of proposal ${data.proposal.id})`}
            />
          ))}
          {note === undefined ? null : (
            <p className="m-0 mt-xs text-sm text-muted">{note}</p>
          )}
        </>
      )}
    </Block>
  );
}

export function Dismiss(props: { readonly data: ImproveProposalResponse }) {
  const { data } = props;
  if (data.dismissCommand === undefined) return null;
  return (
    <Block id="improve-dismiss" title="Dismiss it">
      <p className="m-0 text-sm">
        Dismissing marks the record and leaves the branch: its signals are not
        counted again.
      </p>
      <CommandBox
        command={data.dismissCommand}
        label={`${data.dismissCommand} (proposal ${data.proposal.id})`}
      />
      <Note icon="person">{PERSON_DISMISSES}</Note>
    </Block>
  );
}
