/**
 * One released version of the Inbox (`/<factory>/inbox/<version>`): a person tries its tasks, says of
 * each what is wrong, and finishes the whole with one press, which the server records whole or not
 * at all. A version leaves when the server's list no longer has it, and by nothing here.
 */
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import {
  VERSION_PATH,
  VersionActed,
  type VersionBody,
} from "../../../../src/app/act-version.ts";
import { ActRefused, sendAct, sessionQuery } from "../../data/acts.ts";
import { overviewQuery } from "../../data/reads.ts";
import { titledOf } from "../../data/title.ts";
import { Button, ButtonLink } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Content, Empty, Unavailable } from "../../kit/data-state.tsx";
import { clearDraft, hasDraft } from "../../kit/draft.ts";
import {
  ActRefused as Refused,
  LockedNote,
  OffButton,
} from "../../kit/gate-card.tsx";
import { PageHead } from "../../kit/page-head.tsx";
import { useToast } from "../../kit/toast.tsx";
import { type CheckedTask, VersionCheck } from "../../kit/version-check.tsx";
import { pageAddress, taskAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import { shellWord, START_COMMAND } from "../task/commands.ts";
import { NO_FILTERS } from "./filters.ts";
import { type InboxData, inboxQuery, type VersionData } from "./reads.ts";
import { versionName } from "./rows.ts";

/** The draft of what is wrong with a task. */
const noteDraft = (factory: string, task: string) =>
  ["version", factory, task, "wrong"].join(":");

/** What is said of one task on this page. */
interface Remark {
  readonly wrong: boolean;
  readonly note: string;
}

const NO_REMARK: Remark = { wrong: false, note: "" };

/** What the button does: `Mark 1.4.0 done`, `Mark 3 done, reopen 1`, `Reopen 4`. */
function buttonText(version: string, all: number, wrong: number): string {
  if (wrong === 0) return `Mark ${version} done`;
  if (wrong === all) return `Reopen ${all}`;
  return `Mark ${all - wrong} done, reopen ${wrong}`;
}

/** `ofs done`: what does the same from a terminal. */
const commandOf = ({ factory, version, wrong }: VersionBody) =>
  [
    "ofs",
    "done",
    shellWord(version),
    "--factory",
    shellWord(factory),
    ...wrong.flatMap(({ task, note }) => [
      "--wrong",
      shellWord(`${task}=${note === "" ? "…" : note}`),
    ]),
  ].join(" ");

function useVersionAct(factory: string) {
  const { ask, send, addresses } = useServices();
  const client = useQueryClient();
  const toast = useToast();
  const readAgain = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["inbox"] }),
      client.invalidateQueries({ queryKey: ["overview"] }),
    ]);
  return useMutation({
    mutationFn: (body: VersionBody) =>
      sendAct(
        { ask, send, client },
        { path: VERSION_PATH, body, said: VersionActed },
      ),
    onSuccess: ({ reopened, runnerAlive }, { version, done, wrong }) => {
      for (const task of [...done, ...wrong.map((one) => one.task)])
        clearDraft(noteDraft(factory, task));
      if (reopened > 0 && !runnerAlive)
        toast({
          state: "warn",
          word: "Reopened",
          title: "No runner is alive",
          description: `What was reopened goes on when one starts: ${START_COMMAND}.`,
          id: `version-${version}`,
        });
      addresses.go(pageAddress(factory, "inbox"));
      return readAgain();
    },
    onError: (refused) =>
      refused instanceof ActRefused && refused.gone ? readAgain() : undefined,
  });
}

type VersionAct = ReturnType<typeof useVersionAct>;

/** What the server said of a press it did not take. */
function RefusedPress({ error }: Pick<VersionAct, "error">) {
  if (error === null) return null;
  const refused =
    error instanceof ActRefused
      ? error
      : new ActRefused("The answer could not be sent.");
  return (
    <Refused
      label="The answer to the version was not recorded"
      title="Nothing was recorded"
      reason={refused.message}
      command={refused.command}
    />
  );
}

function Checking(props: {
  readonly version: VersionData;
  /** What the server calls it: its name, or its commit where two that wait share one. */
  readonly named: string;
  readonly act: VersionAct;
}) {
  const { version, named, act } = props;
  const { factory, tasks } = version;
  const { ask } = useServices();
  const { data: session } = useQuery(sessionQuery(ask));
  const [remarks, setRemarks] = useState<ReadonlyMap<string, Remark>>(
    () =>
      // What was written before a reload is still wrong: the field reads its words itself.
      new Map(
        tasks
          .filter(({ id }) => hasDraft(noteDraft(factory.id, id)))
          .map(({ id }) => [id, { wrong: true, note: "" }]),
      ),
  );
  const [pressed, setPressed] = useState(false);
  const [focus, setFocus] = useState({ task: "", times: 0 });
  const remarkOf = (id: string) => remarks.get(id) ?? NO_REMARK;
  const remark = (id: string, change: Partial<Remark>) =>
    setRemarks((before) =>
      new Map(before).set(id, { ...(before.get(id) ?? NO_REMARK), ...change }),
    );
  const focusOn = (task: string) =>
    setFocus(({ times }) => ({ task, times: times + 1 }));

  const wrong = tasks.filter(({ id }) => remarkOf(id).wrong);
  const isEmpty = (id: string) => remarkOf(id).note.trim() === "";
  const text = buttonText(version.version, tasks.length, wrong.length);
  const body: VersionBody = {
    factory: factory.id,
    version: named,
    done: tasks.filter(({ id }) => !remarkOf(id).wrong).map(({ id }) => id),
    wrong: wrong.map(({ id }) => ({
      task: id,
      note: remarkOf(id).note.trim(),
    })),
  };
  const press = () => {
    const unsaid = wrong.find(({ id }) => isEmpty(id));
    setPressed(unsaid !== undefined);
    if (unsaid === undefined) act.mutate(body);
    else focusOn(unsaid.id);
  };
  const acts = session?.acts;
  return (
    <VersionCheck
      version={version.version}
      state={version.state ?? "Released"}
      tasks={tasks.map((task): CheckedTask => {
        const { wrong: isWrong, note } = remarkOf(task.id);
        return {
          ...titledOf(task),
          id: task.id,
          to: { kind: "inside", path: taskAddress(factory.id, task.id) },
          try: task.try,
          wrong: isWrong,
          note,
          keep: noteDraft(factory.id, task.id),
          error:
            pressed && isWrong && isEmpty(task.id)
              ? "Say what is wrong. The worker reads it."
              : undefined,
          focus: focus.task === task.id ? focus.times : undefined,
        };
      })}
      onWrong={(id, isWrong) => {
        remark(id, { wrong: isWrong });
        if (isWrong) focusOn(id);
        else clearDraft(noteDraft(factory.id, id));
      }}
      onNote={(id, note) => remark(id, { note })}
    >
      {acts === undefined || acts.kind === "none" ? (
        <OffButton
          look="primary"
          text={text}
          why={
            acts === undefined
              ? ""
              : "This control room cannot answer this version"
          }
        />
      ) : (
        <Button
          look="primary"
          loading={act.isPending || act.isSuccess}
          loadingLabel="Recording"
          onClick={press}
        >
          {text}
        </Button>
      )}
      {acts?.kind === "none" && (
        <>
          <Command look="quiet" command={commandOf(body)} />
          <LockedNote text={acts.reason} />
        </>
      )}
      <RefusedPress error={act.error} />
    </VersionCheck>
  );
}

/** A version that waits for nobody: it was answered, a newer one took its place, or there is none. */
function NotWaiting(props: {
  readonly factory: string;
  readonly version: string;
  readonly waiting: readonly VersionData[];
  readonly children: ReactNode;
}) {
  const { factory, version, waiting } = props;
  const newer = waiting.at(-1);
  const to = (...rest: string[]) =>
    ({ kind: "inside", path: pageAddress(factory, "inbox", ...rest) }) as const;
  return (
    <>
      <PageHead title={version} />
      {props.children}
      <Empty
        what={`${version} does not wait on you.`}
        next="A version waits until each of its tasks is marked done or reopened, or a newer version takes them over."
        action={
          newer === undefined ? (
            <ButtonLink to={to()} text="Inbox" />
          ) : (
            <ButtonLink
              to={to(versionName(newer, waiting))}
              text={`Open ${newer.version}`}
            />
          )
        }
      />
    </>
  );
}

function Shown(props: {
  readonly factory: string;
  readonly named: string;
  readonly first: InboxData;
}) {
  const { factory, named, first } = props;
  const { versions = [] } = first;
  const act = useVersionAct(factory);
  const version = versions.find((one) => versionName(one, versions) === named);
  if (version === undefined)
    return (
      <NotWaiting factory={factory} version={named} waiting={versions}>
        <RefusedPress error={act.error} />
      </NotWaiting>
    );
  return <Checking version={version} named={named} act={act} />;
}

export function VersionPage(props: {
  readonly factory: string;
  readonly named: string;
}) {
  const { factory, named } = props;
  const { ask } = useServices();
  // An address that names no factory of the server asks it nothing, as in the list.
  const { data: overview } = useQuery(overviewQuery(ask));
  const registered =
    overview !== undefined &&
    [...overview.factories, ...overview.problems].some(
      ({ id }) => id === factory,
    );
  const { data, isError, dataUpdatedAt } = useInfiniteQuery({
    ...inboxQuery(ask, factory, NO_FILTERS),
    enabled: registered,
  });
  const first = data?.pages[0];
  if (first === undefined)
    return (
      <>
        <PageHead title={named} />
        {isError ? (
          <Unavailable
            what="The server's answer about the version cannot be read."
            next="The page and the server may be of two versions. Stop the control room and start it again."
            action={<Command command="ofs ui" />}
          />
        ) : (
          <Content state={{ kind: "loading", label: "Loading the version" }}>
            {null}
          </Content>
        )}
      </>
    );
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      {/* What became of a press is said at its own version alone. */}
      <Shown key={named} factory={factory} named={named} first={first} />
    </Content>
  );
}
