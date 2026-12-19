/**
 * The small pieces every event body is made of: its title line, a quieter aside, a reason, a
 * command, a person's words, a tag and who acted. All text is given as children and written as
 * text.
 */
import type { ReactNode } from "react";
import type { EventView } from "../../../../src/ui/server/api-types.ts";
import { Badge } from "../../kit/badge.tsx";
import { StateMark } from "../../kit/state-mark.tsx";
import { Verbatim } from "../../kit/text.tsx";
import type { Actor } from "../../format.ts";

/** What an event body is drawn from: the event, and what the timeline knows beside it. */
export interface BodyContext {
  readonly taskId: string;
  /** The answer commands of each gate that is open now, by gate id. */
  readonly openGates: ReadonlyMap<string, readonly string[]>;
}

export interface BodyProps {
  readonly event: EventView;
  readonly context: BodyContext;
}

export function Title(props: { readonly children: ReactNode }) {
  return (
    <div data-slot="event-title" className="font-semibold break-words text-ink">
      {props.children}
    </div>
  );
}

/** A quieter part of a title line: " · attempt 2". */
export function Aside(props: {
  readonly mono?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <span
      className={
        props.mono === true
          ? "font-mono text-sm font-normal text-muted"
          : "font-normal text-muted"
      }
    >
      {props.children}
    </span>
  );
}

export function Reason(props: { readonly children: string | undefined }) {
  if (props.children === undefined || props.children === "") return null;
  return (
    <p
      data-slot="event-reason"
      className="m-0 mt-3xs whitespace-pre-wrap break-words text-ink-2"
    >
      {props.children}
    </p>
  );
}

/** A command or a path as the log holds it. */
export function Code(props: { readonly children: string }) {
  return (
    <code
      data-slot="event-code"
      className="mt-3xs inline-block max-w-full rounded-sm frame border-line bg-surface-alt px-2xs font-mono text-sm whitespace-pre-wrap break-all"
    >
      {props.children}
    </code>
  );
}

/** A person's own words: a gate answer, a cancel reason, a retry note. */
export function Words(props: { readonly children: string }) {
  return (
    <blockquote
      data-slot="event-words"
      className="rule-l m-0 mt-2xs border-line-strong py-3xs pl-sm whitespace-pre-wrap break-words text-ink"
    >
      {props.children}
    </blockquote>
  );
}

/**
 * A short marked word after a title: "validated", "unvalidated", a reviewer's independence.
 * `verbatim` when the word is the log's own (a theme that sets badges in capitals leaves it as is).
 */
export function Tag(props: {
  readonly tone: "neutral" | "accent";
  readonly verbatim?: boolean;
  readonly children: string;
}) {
  return (
    <span data-slot="event-tag" className="ml-xs">
      <Badge tone={props.tone}>
        {props.verbatim === true ? (
          <Verbatim>{props.children}</Verbatim>
        ) : (
          props.children
        )}
      </Badge>
    </span>
  );
}

/** Whether a person acted, said by an icon and a word: never by colour alone. */
function WhoBadge(props: { readonly person: boolean }) {
  return (
    <span className="ml-xs">
      <StateMark
        frame="badge"
        slot="who-badge"
        data-person={props.person ? "true" : "false"}
        symbol={props.person ? "person" : "code"}
        tone={props.person ? "accent" : "outline"}
        word={props.person ? "person" : "not a person"}
      />
    </span>
  );
}

/** The title of a recorded human action, its words, and who acted. */
export function PersonCard(props: {
  readonly title: string;
  readonly who: Actor;
  readonly children: ReactNode;
}) {
  return (
    <>
      <Title>
        {props.title}
        <WhoBadge person={props.who.person} />
      </Title>
      {props.children}
      <p data-slot="event-who" className="m-0 mt-3xs text-sm text-muted">
        {props.who.text}
      </p>
    </>
  );
}

/** A list of paths or files, in monospace. */
export function PathList(props: { readonly children: ReactNode }) {
  return (
    <ul
      data-slot="event-paths"
      className="m-0 mt-3xs list-none p-0 font-mono text-sm break-all"
    >
      {props.children}
    </ul>
  );
}
