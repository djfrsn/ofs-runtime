/**
 * The label walk of one scorer, at `/<factory>/scorers/<slug>/label`, as the design's board has it:
 * one sample at a time with what the judge was shown, the labels the scorer defines, each chosen by
 * a key, and the judge's verdict only after the person's own. Each label is sent at once, so the
 * walk goes on where it was left, here or in another window.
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
  WalkSaid,
  WalkSample,
} from "../../kit/label-walk.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Notice } from "../../kit/notice.tsx";
import { ThingHead } from "../../kit/thing-head.tsx";
import { percentWords, scoreWords } from "../../kit/board-words.ts";
import { taskAddress } from "../../shell/address.ts";
import { placeOf } from "../../shell/places.ts";
import { useServices } from "../../shell/services.ts";
import {
  type LabelledData,
  NoWalk,
  type SampleData,
  sendLabel,
  type WalkData,
  walkQuery,
} from "./label-reads.ts";

const ABOUT =
  "You answer first. The judge's verdict shows after, so it can't lean on your answer. Your labels decide whether this scorer can be trusted.";

const LOCKED =
  "The judge's verdict and the link to this task show after you answer.";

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
const stateOf = ({ agreement }: WalkData) =>
  agreement === undefined
    ? "validating"
    : agreement.validated
      ? "validated"
      : "unvalidated";

const Head = (props: { readonly factory: string; readonly slug: string }) => (
  <ThingHead
    back={{ text: "Scorers", to: placeOf(props.factory, "scorers") }}
    title="Label"
    subject={props.slug}
    about={ABOUT}
  />
);

/** What the record says, once there is one for the scorer's rubric. */
function recordWords(walk: WalkData): string {
  const { agreement, scorer } = walk;
  if (agreement === undefined) return "";
  const share =
    agreement.agreement === null ? "no" : percentWords(agreement.agreement);
  const kappa =
    agreement.kappa === null ? "" : `, kappa ${agreement.kappa.toFixed(2)}`;
  return `The judge agrees with you on ${share} of ${agreement.n} labelled${kappa}. It is ${agreement.validated ? "validated" : "not validated"}: that takes ${scorer.minSamples} labels and ${percentWords(scorer.minAgreement)} agreement.`;
}

/** Nothing is left to label: why, and what the record says. */
function Done(props: { readonly factory: string; readonly walk: WalkData }) {
  const { factory, walk } = props;
  const { scorer, samples, labelled } = walk;
  const back = (
    <Link
      text={`Back to ${scorer.slug}`}
      to={{ kind: "inside", path: placeOf(factory, "scorers", scorer.slug) }}
    />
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
          : `All ${labelled} samples of the walk have your label.`
      }
      next={recordWords(walk)}
      action={back}
    />
  );
}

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
}) {
  const { factory, walk, sample, refused, onSkip } = props;
  const { ask, send } = useServices();
  const client = useQueryClient();
  const [chosen, setChosen] = useState<string | null>(null);
  const labelling = useMutation({
    mutationFn: (label: string) =>
      sendLabel(
        { ask, send, client },
        { factory, scorer: walk.scorer.slug, key: sample.key, label },
      ),
    onError: () => setChosen(null),
  });
  const said: LabelledData | undefined = labelling.data;
  const may = refused === undefined && chosen === null;
  const { labels } = walk.scorer;
  const choose = (label: string) => {
    setChosen(label);
    labelling.mutate(label);
  };
  const failure =
    labelling.error === null
      ? undefined
      : labelling.error instanceof ActRefused
        ? labelling.error
        : new ActRefused("The label could not be sent.");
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
            <>
              <WalkLocked text={LOCKED} />
              {refused !== undefined && (
                <Stack gap="small">
                  <Notice text={refused} />
                  <Command
                    look="quiet"
                    command={agreementCommand(factory, walk.scorer.slug)}
                  />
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
                    disabled={onSkip === undefined || chosen !== null}
                    onClick={onSkip}
                  >
                    Skip
                  </Button>
                }
                hint={refused === undefined ? keysHint(labels.length) : ""}
              />
            </>
          ) : (
            <WalkSaid
              label={said.judge.label}
              score={`score ${scoreWords(said.judge.score)}`}
              agrees={said.agrees}
              reason={said.judge.reason}
              saved={`Saved as your label: ${props.name} · in this app.`}
            >
              <Button look="primary" dense autoFocus onClick={props.onNext}>
                {walk.todo.length > 1 ? "Next task" : "Done"}
              </Button>
              <Link
                text="Open the task"
                to={{
                  kind: "inside",
                  path: taskAddress(factory, said.taskId),
                }}
                small
              />
            </WalkSaid>
          )}
        </WalkQuestion>
      }
    >
      <WalkSample
        title={`Task ${Math.min(walk.labelled + 1, walk.of)} of ${walk.of}`}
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
  readonly onSkip: (key: string) => void;
  readonly onNext: () => void;
}) {
  const { factory, walk } = props;
  const { sample } = walk;
  return (
    <Stack gap="large">
      <Stack>
        <Head factory={factory} slug={walk.scorer.slug} />
        <WalkMeter
          done={walk.labelled}
          total={Math.max(walk.scorer.minSamples, walk.labelled)}
          state={stateOf(walk)}
        >
          {`Of those, the judge failed ${walk.judgeFailed} and passed ${walk.judgePassed}`}
        </WalkMeter>
      </Stack>
      {sample === undefined ? (
        <Done factory={factory} walk={walk} />
      ) : (
        <Asked
          key={sample.key}
          factory={factory}
          walk={walk}
          sample={sample}
          refused={props.refused}
          name={props.name}
          onSkip={
            walk.todo.length > 1 ? () => props.onSkip(sample.key) : undefined
          }
          onNext={props.onNext}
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
  judgeFailed: 0,
  judgePassed: 0,
  of: 20,
  todo: ["sample"],
  sample: {
    key: "sample",
    target: "task",
    title: "",
    evidence: "",
    checks: [],
  },
};

export function LabelWalk(props: {
  readonly factory: string;
  readonly slug: string;
}) {
  const { factory, slug } = props;
  const { ask } = useServices();
  const client = useQueryClient();
  // The sample that is asked for; undefined asks for the first that waits.
  const [key, setKey] = useState<string | undefined>(undefined);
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
            action={<Command command="ofs ui --next" />}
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
          onSkip={() => {}}
          onNext={() => {}}
        />
      </Content>
    );
  /** The sample after `from` among those that wait, around to the first. */
  const after = (from: string) => {
    const other = (one: string) => one !== from;
    const at = walk.todo.indexOf(from);
    return walk.todo.slice(at + 1).find(other) ?? walk.todo.find(other);
  };
  return (
    <Shown
      factory={factory}
      walk={walk}
      refused={refused}
      name={acts?.kind === "person" ? acts.name : ""}
      onSkip={(from) => setKey(after(from))}
      onNext={() => {
        // The label changed what waits and what the scorer's page says of its record.
        void client.invalidateQueries({ queryKey: ["label-walk", factory] });
        void client.invalidateQueries({ queryKey: ["measure", factory] });
        setKey(undefined);
      }}
    />
  );
}
