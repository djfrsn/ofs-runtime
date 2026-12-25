/**
 * The label walk of one scorer, at `/<factory>/scorers/<slug>/label`, as the design's board has it:
 * one sample at a time with what the judge was shown, the labels the scorer defines, each chosen by
 * a key, and the judge's verdicts all together after the last label. Each label is sent at once, so
 * the walk goes on where it was left, here or in another window.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActRefused, sessionQuery } from "../../data/acts.ts";
import { Button } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import {
  Walk,
  WalkFoot,
  WalkLocked,
  WalkMeter,
  WalkQuestion,
  WalkSample,
  WalkSaved,
} from "../../kit/label-walk.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Notice } from "../../kit/notice.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { taskAddress } from "../../shell/address.ts";
import { placeOf } from "../../shell/places.ts";
import { useServices } from "../../shell/services.ts";
import { AllSaid, recordWords } from "./label-over.tsx";
import {
  type LabelledData,
  NoWalk,
  type SampleData,
  sendLabel,
  type WalkData,
  walkQuery,
} from "./label-reads.ts";

const ABOUT =
  "You answer first. What the judge said shows after the last task, so it can't lean on your answers. Your labels decide whether this scorer can be trusted.";

const LOCKED =
  "What the judge said shows after the last task of the walk, for all of them at once.";

/** `Press 1 to answer`, `Press 1 or 2 to answer`, `Press 1, 2 or 3 to answer`; nine keys at most. */
export function keysHint(labels: number): string {
  const keys = Array.from({ length: Math.min(labels, 9) }, (_, at) => at + 1);
  const last = keys.pop();
  if (last === undefined) return "";
  return keys.length === 0
    ? `Press ${last} to answer`
    : `Press ${keys.join(", ")} or ${last} to answer`;
}

/** The command that compares a file of labels in one go, for a page that may not label. */
const agreementCommand = (factory: string, slug: string) =>
  `ofs score agreement ${slug} --factory ${factory} --labels <a file with your labels>`;

/** The state the scorer is in while it is labelled. */
const stateOf = ({ agreement, validated }: WalkData) =>
  validated === true
    ? "validated"
    : agreement === undefined
      ? "validating"
      : "unvalidated";

const Head = (props: { readonly factory: string; readonly slug: string }) => (
  <ThingHead
    back={{ text: "Scorers", to: placeOf(props.factory, "scorers") }}
    title="Label"
    subject={props.slug}
    about={ABOUT}
  />
);

/** Nothing is left to label: why, and what the record says. */
function Done(props: {
  readonly factory: string;
  readonly walk: WalkData;
  /** Asks for a sample outside the walk; undefined where the page may not label. */
  readonly onLater: ((key: string) => void) | undefined;
}) {
  const { factory, walk, onLater } = props;
  const { scorer, samples, labelled } = walk;
  const [later] = walk.later;
  const back = (
    <Row gap="small">
      {later !== undefined && onLater !== undefined && (
        <Button onClick={() => onLater(later)}>Label one more</Button>
      )}
      <Link
        text={`Back to ${scorer.slug}`}
        to={{ kind: "inside", path: placeOf(factory, "scorers", scorer.slug) }}
      />
    </Row>
  );
  if (samples === 0)
    return (
      <Empty
        what="This scorer has no verdict under its current rubric, so there is nothing to label."
        next="Score finished tasks with it first. A changed rubric starts the labels again."
        action={
          <Command
            command={`ofs score <task> --scorer ${scorer.slug} --factory ${factory}`}
          />
        }
      />
    );
  if (labelled < scorer.minSamples)
    return (
      <Empty
        what={`Every verdict of this scorer has your label: ${labelled} of the ${scorer.minSamples} its validation needs.`}
        next="Score more finished tasks with it, and the walk goes on with them."
        action={
          <Command
            command={`ofs score <task> --scorer ${scorer.slug} --factory ${factory}`}
          />
        }
      />
    );
  return (
    <Empty
      what={
        labelled === 1
          ? "The one sample of the walk has your label."
          : `The walk is over: ${labelled} samples have your label.`
      }
      next={recordWords(walk)}
      action={back}
    />
  );
}

/** After a label that does not end the walk: also the last there is, when validation needs more. */
export const leftWords = (left: number, needs: number) =>
  left === 0
    ? `Every task it scored has your label. What the judge said shows once ${needs} have one.`
    : `${left} more to label. What the judge said shows after the last one.`;

/** Under the question while no label is recorded: what stays hidden, why a label cannot be given or was not taken, and the way past the sample. */
function Waiting(props: {
  readonly command: string;
  readonly refused: string | undefined;
  readonly failure: ActRefused | undefined;
  readonly labels: number;
  readonly onSkip: (() => void) | undefined;
}) {
  const { command, refused, failure, onSkip } = props;
  return (
    <>
      <WalkLocked text={LOCKED} />
      {refused !== undefined && (
        <Stack gap="small">
          <Notice text={refused} />
          <Command look="quiet" command={command} />
        </Stack>
      )}
      {failure !== undefined && (
        <Stack gap="small">
          <Notice text={failure.message} />
          {failure.command !== undefined && (
            <Command look="quiet" command={failure.command} />
          )}
        </Stack>
      )}
      <WalkFoot
        action={
          <Button
            look="ghost"
            dense
            disabled={onSkip === undefined}
            onClick={onSkip}
          >
            Skip
          </Button>
        }
        hint={refused === undefined ? keysHint(props.labels) : ""}
      />
    </>
  );
}

/** What the page says of a label the server did not take. */
const failureOf = (error: Error | null): ActRefused | undefined =>
  error === null || error instanceof ActRefused
    ? (error ?? undefined)
    : new ActRefused("The label could not be sent.");

/** One sample and its question. Remounted for each sample, so its answer is its own. */
function Asked(props: {
  readonly factory: string;
  readonly walk: WalkData;
  readonly sample: SampleData;
  /** Why the page may not label, when it may not. */
  readonly refused: string | undefined;
  readonly name: string;
  readonly onSkip: (() => void) | undefined;
  readonly onNext: () => void;
  /** The last label is in, and its answer says what the judge said of every one. */
  readonly onOver: (over: LabelledData) => void;
}) {
  const { factory, walk, sample, refused, onSkip, onOver } = props;
  const { ask, send } = useServices();
  const client = useQueryClient();
  const [chosen, setChosen] = useState<string | null>(null);
  const labelling = useMutation({
    mutationFn: (label: string) =>
      sendLabel(
        { ask, send, client },
        { factory, scorer: walk.scorer.slug, key: sample.key, label },
      ),
    onSuccess: (answer) => {
      if (answer.left === 0 && answer.verdicts !== undefined) onOver(answer);
    },
    onError: () => setChosen(null),
  });
  const said: LabelledData | undefined = labelling.data;
  const saved = `Saved as your label: ${props.name} · in this app.`;
  const may = refused === undefined && chosen === null;
  const { labels } = walk.scorer;
  const choose = (label: string) => {
    setChosen(label);
    labelling.mutate(label);
  };
  const onward = said !== undefined && (
    <>
      <Button look="primary" dense autoFocus onClick={props.onNext}>
        {said.left > 0 ? "Next task" : "Done"}
      </Button>
      <Link
        text="Open the task"
        to={{ kind: "inside", path: taskAddress(factory, said.taskId) }}
        small
      />
    </>
  );
  return (
    <Walk
      side={
        <WalkQuestion
          question={walk.scorer.description ?? "Which label fits this task?"}
          options={labels.map(({ value, description }) => ({
            value,
            label: value,
            detail: description,
          }))}
          chosen={chosen}
          onChoose={may ? choose : undefined}
        >
          {said === undefined ? (
            <Waiting
              command={agreementCommand(factory, walk.scorer.slug)}
              refused={refused}
              failure={failureOf(labelling.error)}
              labels={labels.length}
              onSkip={chosen === null ? onSkip : undefined}
            />
          ) : (
            <WalkSaved
              text={leftWords(said.left, walk.scorer.minSamples)}
              saved={saved}
            >
              {onward}
            </WalkSaved>
          )}
        </WalkQuestion>
      }
    >
      <WalkSample
        title={
          walk.todo.length === 0
            ? "One more task"
            : `Task ${walk.of - walk.todo.length + 1} of ${walk.of}`
        }
        request={sample.title}
        checks={sample.checks}
        evidence={sample.evidence}
      />
    </Walk>
  );
}

function Shown(props: {
  readonly factory: string;
  readonly walk: WalkData;
  readonly refused: string | undefined;
  readonly name: string;
  readonly onAsk: (key: string) => void;
  readonly onSkip: (key: string) => void;
  readonly onNext: () => void;
  /** The answer to the last label, until the person is done with it. */
  readonly over: LabelledData | undefined;
  readonly onOver: (over: LabelledData | undefined) => void;
}) {
  const { factory, walk, over, onOver, refused } = props;
  const { sample, agreement } = walk;
  return (
    <Stack gap="large">
      <Stack>
        <Head factory={factory} slug={walk.scorer.slug} />
        <WalkMeter
          done={walk.labelled}
          total={Math.max(walk.scorer.minSamples, walk.of, walk.labelled)}
          state={stateOf(walk)}
        >
          {agreement === undefined
            ? undefined
            : `Tasks the judge failed: ${agreement.failed.n} · passed: ${agreement.passed.n}`}
        </WalkMeter>
      </Stack>
      {over !== undefined ? (
        <AllSaid
          factory={factory}
          over={over}
          onDone={() => onOver(undefined)}
        />
      ) : sample === undefined ? (
        <Done
          factory={factory}
          walk={walk}
          onLater={refused === undefined ? props.onAsk : undefined}
        />
      ) : (
        <Asked
          key={sample.key}
          factory={factory}
          walk={walk}
          sample={sample}
          refused={refused}
          name={props.name}
          onSkip={
            walk.todo.length > 1 ? () => props.onSkip(sample.key) : undefined
          }
          onNext={props.onNext}
          onOver={onOver}
        />
      )}
    </Stack>
  );
}

/** Laid out and not shown while the walk loads, so that each part holds a place. */
const PLACEHOLDER: WalkData = {
  scorer: {
    slug: "scorer",
    name: "scorer",
    labels: [{ value: "first" }, { value: "second" }],
    minSamples: 20,
    minAgreement: 0.8,
  },
  samples: 1,
  labelled: 0,
  of: 20,
  todo: ["sample"],
  later: [],
  sample: {
    key: "sample",
    target: "task",
    title: "",
    evidence: "",
    checks: [],
  },
};

const nothing = () => {};

export function LabelWalk(props: {
  readonly factory: string;
  readonly slug: string;
}) {
  const { factory, slug } = props;
  const { ask } = useServices();
  const client = useQueryClient();
  // The sample that is asked for; undefined asks for the first that waits.
  const [key, setKey] = useState<string | undefined>(undefined);
  const [over, setOver] = useState<LabelledData | undefined>(undefined);
  const session = useQuery(sessionQuery(ask));
  const query = useQuery(walkQuery(ask, factory, slug, key));
  const { data: walk, error } = query;
  const acts = session.data?.acts;
  const refused =
    acts === undefined
      ? undefined
      : acts.kind === "person"
        ? undefined
        : acts.kind === "delegate"
          ? `Only a person labels a scorer's samples, and this control room acts as the delegate ${acts.name}.`
          : acts.reason;
  if (walk === undefined && error !== null)
    return (
      <Stack gap="large">
        <Head factory={factory} slug={slug} />
        {error instanceof NoWalk ? (
          <Empty
            what={`This factory has no scorer ${slug} to label: ${error.message}.`}
            next="It may have been renamed, or the factory's files do not load. The Blueprint says what is wrong with them."
          />
        ) : (
          <Unavailable
            what="The server's answer about the label walk cannot be read."
            next="The page and the server may be of two versions. Stop the control room and start it again."
            action={<Command command="ofs ui" />}
          />
        )}
      </Stack>
    );
  if (walk === undefined)
    return (
      <Content state={{ kind: "loading", label: "Loading the label walk" }}>
        <Shown
          factory={factory}
          walk={{ ...PLACEHOLDER, scorer: { ...PLACEHOLDER.scorer, slug } }}
          refused={undefined}
          name=""
          onAsk={nothing}
          onSkip={nothing}
          onNext={nothing}
          over={undefined}
          onOver={nothing}
        />
      </Content>
    );
  /** The sample after `from` among those that wait, around to the first. */
  const after = (from: string) => {
    const other = (one: string) => one !== from;
    const at = walk.todo.indexOf(from);
    return walk.todo.slice(at + 1).find(other) ?? walk.todo.find(other);
  };
  /** The label changed what waits and what the scorer's page says of its record. */
  const goOn = () => {
    void client.invalidateQueries({ queryKey: ["label-walk", factory] });
    void client.invalidateQueries({ queryKey: ["measure", factory] });
    setKey(undefined);
  };
  return (
    <Shown
      factory={factory}
      walk={walk}
      refused={refused}
      name={acts?.kind === "person" ? acts.name : ""}
      onAsk={setKey}
      onSkip={(from) => setKey(after(from))}
      onNext={goOn}
      over={over}
      onOver={(answer) => {
        setOver(answer);
        goOn();
      }}
    />
  );
}
