/**
 * The body of one event, by its type. An event of a type this page does not know, or of a newer
 * `schemaVersion`, is shown as a plain row with the event as stored: never dropped.
 */
import type { ReactNode } from "react";
import { FLOW_BODIES } from "./bodies-flow.tsx";
import { LIFECYCLE_BODIES } from "./bodies-lifecycle.tsx";
import { PERSON_BODIES } from "./bodies-person.tsx";
import { PROOF_BODIES } from "./bodies-proof.tsx";
import { WORK_BODIES } from "./bodies-work.tsx";
import { Aside, type BodyProps, Title } from "./event-parts.tsx";
import { isUnknown, KNOWN_SCHEMA, schemaReading } from "./kinds.ts";
import { pretty } from "./payload.ts";

type Body = (props: BodyProps) => ReactNode;

const BODIES = new Map<string, Body>([
  ...LIFECYCLE_BODIES,
  ...PERSON_BODIES,
  ...WORK_BODIES,
  ...FLOW_BODIES,
  ...PROOF_BODIES,
]);

function StoredBody(props: BodyProps) {
  const { event } = props;
  const newer = schemaReading(event) === "newer";
  return (
    <>
      <Title>
        {newer
          ? `Event ${event.type} of schema version ${String(event.schemaVersion)}`
          : `Unknown event type ${event.type}`}
        <Aside>
          {newer
            ? ` · this page reads version ${KNOWN_SCHEMA}; shown as stored`
            : " · this page does not know it; shown as stored"}
        </Aside>
      </Title>
      <pre
        data-slot="text-block"
        className="m-0 mt-2xs max-h-80 overflow-auto rounded-command frame border-line bg-command px-md py-sm font-mono text-sm whitespace-pre-wrap break-words"
      >
        {pretty(event)}
      </pre>
    </>
  );
}

export function EventBody(props: BodyProps) {
  const Known = isUnknown(props.event)
    ? undefined
    : BODIES.get(props.event.type);
  const Shown = Known ?? StoredBody;
  return <Shown event={props.event} context={props.context} />;
}
