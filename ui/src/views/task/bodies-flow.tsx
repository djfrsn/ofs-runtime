/**
 * How the work moved: edges (every option with its condition, the one chosen and why; a kickback
 * to a stage already visited is marked) and gates (evaluated, opened with what they ask and, while
 * open, the exact answer commands; answered and resumed).
 */
import { z } from "zod";
import { Badge } from "../../kit/badge.tsx";
import { CommandBox } from "../../kit/command.tsx";
import { Disclosure, Note, TextBlock } from "../../kit/text.tsx";
import { Aside, type BodyProps, Reason, Title } from "./event-parts.tsx";
import {
  count,
  lenient,
  list,
  named,
  numbered,
  strings,
  text,
  yes,
} from "./payload.ts";
import { TimelineIcon } from "./task-icons.tsx";

const option = lenient(z.object({ to: text, when: text }));
const edge = lenient(
  z.object({
    from: named,
    to: text,
    how: text,
    choice: count,
    options: list,
    kickback: yes,
    afterGates: strings,
    reason: text,
    attempt: numbered,
  }),
);
const evaluated = lenient(
  z.object({
    gate: named,
    open: yes,
    how: text,
    command: z.string().catch(""),
    exitCode: z.number().nullable().optional().catch(undefined),
    reason: text,
  }),
);
const rejected = lenient(
  z.object({ gate: named, attempt: numbered, reason: text }),
);
const opened = lenient(
  z.object({
    gateId: z.string().catch(""),
    gate: named,
    mode: text,
    prompt: z.string().catch(""),
    question: text,
    answers: strings,
    expectedOutputs: z.string().catch(""),
    presented: text,
  }),
);

function Options(props: { readonly payload: z.infer<typeof edge> }) {
  const { choice, to, options } = props.payload;
  const read = options.map((raw, index) => {
    const o = option.parse(raw);
    const chosen = choice === undefined ? o.to === to : choice === index + 1;
    return { key: `${index + 1}`, to: o.to ?? "?", when: o.when, chosen };
  });
  return (
    <ol data-slot="edge-options" className="m-0 mt-3xs pl-lg text-sm">
      {read.map((o) => (
        <li
          key={o.key}
          data-chosen={o.chosen ? "true" : undefined}
          className={o.chosen ? "font-semibold" : "text-ink-2"}
        >
          <span className="font-mono">→ {o.to}</span>
          {o.when === undefined ? null : (
            <span className="text-muted"> when: {o.when}</span>
          )}
          {o.chosen ? (
            <span className="ml-xs">
              <Badge tone="outline">chosen</Badge>
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function EdgeChosen(props: BodyProps) {
  const p = edge.parse(props.event.payload);
  const how =
    p.how === "code"
      ? "by code (the only edge)"
      : `by ${props.event.worker ?? "the scope worker"}: option ${p.choice ?? "?"} of ${p.options.length}`;
  const gates = p.afterGates.length > 0 ? ` (${p.afterGates.join(", ")})` : "";
  return (
    <>
      <Title>
        Edge {p.from} → {p.to ?? "?"}
        <Aside> · {how}</Aside>
      </Title>
      {p.kickback ? (
        <p
          data-slot="kickback"
          className="m-0 mt-3xs flex items-center gap-2xs text-accent-ink"
        >
          <TimelineIcon name="kickback" />
          <strong>Kickback:</strong>{" "}
          {`a person's answer${gates} sent the work back to a stage already visited`}
        </p>
      ) : null}
      <Reason>{p.reason}</Reason>
      {p.options.length > 1 ? <Options payload={p} /> : null}
    </>
  );
}

function EdgeRejected(props: BodyProps) {
  const p = edge.parse(props.event.payload);
  return (
    <>
      <Title>
        Edge answer rejected<Aside> · attempt {p.attempt}</Aside>
      </Title>
      <Reason>{p.reason}</Reason>
      <Options payload={p} />
    </>
  );
}

function evaluatedHow(
  p: z.infer<typeof evaluated>,
  worker: string | undefined,
) {
  if (p.how === "openIf") {
    const exit = p.exitCode === null ? "without a code" : String(p.exitCode);
    return `openIf ${p.command} exited ${exit}`;
  }
  if (p.how === "model") return `decided by ${worker ?? "the worker"}`;
  return "unconditional";
}

function GateEvaluated(props: BodyProps) {
  const p = evaluated.parse(props.event.payload);
  return (
    <>
      <Title>
        Gate {p.gate} {p.open ? "opens" : "stays closed"}
        <Aside> · {evaluatedHow(p, props.event.worker)}</Aside>
      </Title>
      <Reason>{p.reason}</Reason>
    </>
  );
}

function GateRejected(props: BodyProps) {
  const p = rejected.parse(props.event.payload);
  return (
    <>
      <Title>
        Gate decision rejected
        <Aside>
          {" "}
          · {p.gate} · attempt {p.attempt}
        </Aside>
      </Title>
      <Reason>{p.reason}</Reason>
    </>
  );
}

/** The question's first line as the question; any further lines (a proof plan) quieter below. */
function Question(props: { readonly prompt: string }) {
  const trimmed = props.prompt.trim();
  const cut = trimmed.indexOf("\n");
  const first = cut < 0 ? trimmed : trimmed.slice(0, cut).trim();
  const rest = cut < 0 ? "" : trimmed.slice(cut + 1).trim();
  return (
    <>
      <p
        data-slot="gate-question"
        className="m-0 mt-2xs font-semibold whitespace-pre-wrap break-words"
      >
        {first}
      </p>
      {rest === "" ? null : <TextBlock>{rest}</TextBlock>}
    </>
  );
}

function Permitted(props: { readonly p: z.infer<typeof opened> }) {
  const { answers, expectedOutputs } = props.p;
  return (
    <p className="m-0 mt-2xs flex flex-wrap items-center gap-xs text-sm">
      <span className="text-muted">
        {answers.length > 0 ? "Permitted answers" : "Free-text answer:"}
      </span>
      {answers.length > 0
        ? answers.map((answer) => (
            <Badge key={answer} tone="outline" mono>
              {answer}
            </Badge>
          ))
        : expectedOutputs}
    </p>
  );
}

function GateOpened(props: BodyProps) {
  const p = opened.parse(props.event.payload);
  const commands = props.context.openGates.get(p.gateId);
  const where =
    p.mode === "requested"
      ? "asked for by the stage"
      : "at the end of the stage";
  return (
    <>
      <Title>
        Gate {p.gate} opened<Aside> · {where} · </Aside>
        <Aside mono>{p.gateId}</Aside>
      </Title>
      <Question prompt={p.prompt} />
      {p.question === undefined || p.question === "" ? null : (
        <p className="m-0 mt-2xs whitespace-pre-wrap break-words">
          <span className="text-muted">The worker asks: </span>
          {p.question}
        </p>
      )}
      <Permitted p={p} />
      {p.presented === undefined || p.presented === "" ? null : (
        <Disclosure summary="What was presented">
          <TextBlock>{p.presented}</TextBlock>
        </Disclosure>
      )}
      {commands === undefined ? null : (
        <div data-slot="gate-commands" className="mt-xs max-w-180">
          <p className="m-0 text-sm font-semibold">
            Open now. Only a person answers, in their own terminal:
          </p>
          {commands.map((command) => (
            <CommandBox key={command} command={command} />
          ))}
          <Note icon="person">This page cannot answer.</Note>
        </div>
      )}
    </>
  );
}

function GateResumed(props: BodyProps) {
  const p = rejected.parse(props.event.payload);
  return <Title>Gate {p.gate} answered; the task continues</Title>;
}

export const FLOW_BODIES = [
  ["edge.chosen", EdgeChosen],
  ["edge.rejected", EdgeRejected],
  ["gate.evaluated", GateEvaluated],
  ["gate.rejected", GateRejected],
  ["gate.opened", GateOpened],
  ["gate.resumed", GateResumed],
] as const;
