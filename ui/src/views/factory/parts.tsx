/**
 * Small parts the map's panels share: a panel beside the diagram with its heading and count, a
 * sub-heading inside the stage panel, a block of text that the keyboard can reach and scroll, and
 * one task in a list (its status, its id as a link, its request and a note).
 */
import type { ReactNode } from "react";
import type { TaskStatus } from "../../../../src/ui/web/api-types.ts";
import { CountBadge, StatusBadge } from "../../kit/badge.tsx";
import { Panel, type Tone } from "../../kit/card.tsx";
import { SectionTitle } from "../../kit/text.tsx";
import { taskAddress } from "./words.ts";

export function SidePanel(props: {
  readonly id: string;
  readonly title: ReactNode;
  readonly count?: { readonly n: number; readonly what: string };
  readonly tone?: Tone;
  readonly children: ReactNode;
}) {
  return (
    <Panel labelledBy={props.id} tone={props.tone ?? "plain"}>
      <SectionTitle id={props.id}>
        {props.title}
        {props.count === undefined ? null : (
          <CountBadge count={props.count.n} what={props.count.what} />
        )}
      </SectionTitle>
      {props.children}
    </Panel>
  );
}

/** A part of the stage panel: "Transitions", "Checks (1)", "Permissions". */
export function StagePart(props: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <div data-slot="map-stage-part" className="mt-md">
      <h3
        data-slot="map-stage-sub"
        className="m-0 text-sm font-semibold tracking-wide text-muted uppercase"
      >
        {props.title}
      </h3>
      {props.children}
    </div>
  );
}

/**
 * Text kept as it was written, in a box that scrolls when it is long. The box is focusable and
 * named, so a keyboard can reach it and scroll it (the kit's TextBlock is not focusable).
 */
export function ScrollText(props: {
  readonly title: string;
  readonly text: string;
}) {
  if (props.text.trim() === "") return null;
  return (
    <StagePart title={props.title}>
      <pre
        tabIndex={0}
        role="group"
        aria-label={props.title}
        data-slot="text-block"
        className="focus-ring m-0 mt-xs max-h-(--factory-text-height) overflow-auto rounded-command frame border-line bg-command px-md py-sm font-sans text-sm leading-normal whitespace-pre-wrap break-words"
      >
        {props.text}
      </pre>
    </StagePart>
  );
}

/** One task in a list: its status, its id (a link to its page), its request, a note. */
export function TaskRow(props: {
  readonly id: string;
  readonly title: string;
  readonly status: TaskStatus;
  readonly children?: ReactNode;
}) {
  return (
    <li
      data-slot="map-task"
      className="flex min-w-0 flex-wrap items-center gap-x-xs gap-y-3xs frame-t border-line py-xs first:border-t-0"
    >
      <StatusBadge status={props.status} />
      <a
        href={taskAddress(props.id)}
        className="font-mono text-sm whitespace-nowrap"
      >
        {props.id}
      </a>
      {props.children}
      <span
        title={props.title}
        className="order-last min-w-0 basis-full truncate text-ink-2"
      >
        {props.title}
      </span>
    </li>
  );
}

/** A list of task rows. */
export function TaskList(props: { readonly children: ReactNode }) {
  return (
    <ul data-slot="map-task-list" className="m-0 mt-xs list-none p-0">
      {props.children}
    </ul>
  );
}
