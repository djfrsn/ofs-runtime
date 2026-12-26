/**
 * The tab Drafts: the plans that are not committed yet. Agents write them; here they are read, put
 * in order, tidied and committed. Nothing in them can start, and the page has no field for a task.
 */
import { useRef } from "react";
import { Button } from "../kit/button.tsx";
import { Command } from "../kit/command.tsx";
import { Copied, type ToCopy, useCopied } from "../kit/copied.tsx";
import { Content, Unavailable } from "../kit/data-state.tsx";
import { Icon } from "../kit/icon.tsx";
import { byKeyOf, changesIn, countOf, tasksIn } from "./draft-model.ts";
import { DraftPage } from "./draft-page.tsx";
import { Facts, When } from "./draft-words.tsx";
import { NEXT, PROMPTS } from "./prompts.ts";
import { countText, useQueueActs } from "./queue-acts.ts";
import { draftsAddress, type QueueData, useQueue } from "./queue-reads.ts";
import { TaskWindow, useOpened } from "./task-window.tsx";
import "./drafts.css";

const NewDraft = (props: {
  readonly name: string;
  readonly onCopy: (asked: ToCopy) => void;
}) => (
  <Button
    size="small"
    onClick={({ currentTarget }) =>
      props.onCopy({
        at: currentTarget,
        text: PROMPTS.newDraft({ factory: props.name }),
        next: NEXT.build,
      })
    }
  >
    <Icon name="add" size="small" />
    New draft
  </Button>
);

function List(props: {
  readonly factory: string;
  readonly queue: QueueData;
  /** The address names a draft that is not there. */
  readonly gone: boolean;
  readonly onCopy: (asked: ToCopy) => void;
}) {
  const { factory, queue, gone, onCopy } = props;
  const { drafts, now } = queue;
  const byKey = byKeyOf(queue);
  const button = <NewDraft name={queue.factory.name} onCopy={onCopy} />;
  return (
    <>
      <div className="ofs-drafts-head">
        <h2>Drafts</h2>
        {drafts.length > 0 && button}
      </div>
      {gone && (
        <p role="status" className="ofs-drafts-gone">
          This draft was committed or deleted.
        </p>
      )}
      {drafts.length === 0 ? (
        <div className="ofs-drafts-none">
          <p>No drafts</p>
          {button}
        </div>
      ) : (
        <ul className="ofs-drafts-list" aria-label="Drafts">
          {drafts.map((draft) => {
            const changes = changesIn(draft);
            return (
              <li key={draft.id}>
                <a href={draftsAddress(factory, draft.id)}>
                  <b>{draft.name}</b>
                  <span className="ofs-drafts-facts">
                    <Facts count={countOf(tasksIn(byKey, draft.tasks))} />
                  </span>
                  <span className="ofs-drafts-when">
                    <When draft={draft} now={now} />
                  </span>
                  <span className="ofs-drafts-changes">
                    {changes > 0 && (
                      <span className="ofs-drafts-news">
                        {countText(changes, "change")}
                      </span>
                    )}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function Shown(props: {
  readonly factory: string;
  readonly queue: QueueData;
  /** The draft the address names. */
  readonly named: string | undefined;
}) {
  const { factory, queue, named } = props;
  const root = useRef<HTMLDivElement>(null);
  const acts = useQueueActs(factory);
  const { came, copy, close } = useCopied();
  const of = useOpened(root);
  const draft = queue.drafts.find(({ id }) => id === named);
  return (
    <div className="ofs-drafts" ref={root}>
      {draft === undefined ? (
        <List
          factory={factory}
          queue={queue}
          gone={named !== undefined}
          onCopy={copy}
        />
      ) : (
        <DraftPage
          key={draft.id}
          factory={factory}
          queue={queue}
          draft={draft}
          acts={acts}
          root={root}
          onTask={of.open}
          onCopy={copy}
        />
      )}
      <Copied came={came} onClose={close} />
      <TaskWindow factory={factory} queue={queue} of={of} acts={acts} />
    </div>
  );
}

const BONES = ["a", "b", "c"];

const Loading = () => (
  <div className="ofs-drafts" role="status">
    <span className="kit-spoken">Loading the drafts</span>
    <div className="ofs-drafts-list" aria-hidden="true">
      {BONES.map((bone) => (
        <div key={bone} className="ofs-drafts-bone">
          <span />
        </div>
      ))}
    </div>
  </div>
);

export function Drafts(props: {
  readonly factory: string;
  readonly named: string | undefined;
}) {
  const { factory, named } = props;
  const { data, isError, dataUpdatedAt } = useQueue(factory);
  if (data === undefined)
    return isError ? (
      <Unavailable
        what="The server's answer about the drafts cannot be read."
        next="The page and the server may be of two versions. Stop the control room and start it again."
        action={<Command command="ofs ui" />}
      />
    ) : (
      <Loading />
    );
  return (
    <Content
      state={
        isError
          ? { kind: "stale", lastGood: new Date(dataUpdatedAt) }
          : { kind: "ready" }
      }
    >
      <Shown key={factory} factory={factory} queue={data} named={named} />
    </Content>
  );
}
