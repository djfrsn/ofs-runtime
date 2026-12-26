/**
 * New task: a person writes what a task of this factory should do and starts it. The server queues
 * the task as `ofs run --detach` would (`start.ts`) and the page goes to it; where the page may not
 * start one it says why. What the design has that `ofs run` has no flag for is drawn off.
 */
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  Composer,
  RequestFiles,
  RequestMark,
  RequestPick,
  RequestProblem,
  RequestSend,
  RequestTool,
  Stage,
  Suggestion,
  Suggestions,
} from "../../kit/composer.tsx";
import { TextArea, TextField } from "../../kit/field.tsx";
import { Grid } from "../../kit/layout.tsx";
import { useToast } from "../../kit/toast.tsx";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import {
  type Attached,
  type Chosen,
  DOCUMENT_ENDINGS,
  withFiles,
} from "./attach.ts";
import { useBranch } from "./branch.tsx";
import { draftOf } from "./drafts.ts";
import { problemsOf } from "./problems.ts";
import { criteriaRequiredQuery, repositoriesQuery } from "./reads.ts";
import { Result } from "./result.tsx";
import { useStart } from "./start.ts";

/** The design's examples of a template. A factory has no templates, so each is drawn off. */
const TEMPLATES = ["Fix a bug", "Add a setting", "Write docs"];

/** A repository as the design names it: the last part of `org/name`. */
const short = (repository: string) =>
  repository.slice(repository.lastIndexOf("/") + 1) || repository;

/** What the chip of the repository says: the first, by its short name, and how many more there are. */
export function repositoryWords(
  repositories: readonly string[] | undefined,
): string | undefined {
  if (repositories === undefined) return "loading";
  const [first, ...more] = repositories;
  if (first === undefined) return undefined;
  return more.length === 0 ? short(first) : `${short(first)} +${more.length}`;
}

/** Why the button starts nothing, in a few words; undefined when it does. */
function whyNot(
  may: true | string | undefined,
  has: {
    readonly request: boolean;
    readonly repository: boolean;
    readonly branch: boolean;
    readonly problem: boolean;
  },
): string | undefined {
  if (may === undefined) return "Asking the server";
  if (may !== true) return "This control room cannot start a task";
  if (!has.repository) return "The repository is not known yet";
  if (!has.branch) return "Choose another branch first";
  if (!has.request) return "Write a request first";
  if (has.problem) return "Put right what is marked first";
  return undefined;
}

/** The files that were chosen, and the way to add more: what cannot be added is said in a toast. */
function useAttached() {
  const toast = useToast();
  const [attached, setAttached] = useState<readonly Attached[]>([]);
  // Files are read in turn, so a second choice never loses what the first one added.
  const latest = useRef<Promise<readonly Attached[]>>(Promise.resolve([]));
  const change = (
    to: (have: readonly Attached[]) => Promise<readonly Attached[]>,
  ) => {
    latest.current = latest.current.then(to);
    latest.current.then(setAttached, () => undefined);
  };
  return {
    attached,
    add: (files: readonly Chosen[]) =>
      change(async (have) => {
        const read = await withFiles(have, files);
        for (const { file, reason } of read.refused)
          toast({
            state: "warn",
            word: "Not attached",
            title: file,
            description: reason,
            id: `attach-${file}`,
          });
        return read.attached;
      }),
    remove: (name: string) =>
      change((have) =>
        Promise.resolve(have.filter((one) => one.name !== name)),
      ),
  };
}

/** Another factory has a form of its own: nothing that is typed in one is in the other. */
export const Page = ({ factory }: PageProps) => (
  <Form key={factory} factory={factory} />
);

function Form({ factory }: { readonly factory: string }) {
  const { ask } = useServices();
  const { data: repositories } = useQuery(repositoriesQuery(ask, factory));
  const [request, setRequest] = useState("");
  const [ticket, setTicket] = useState("");
  const [name, setName] = useState("");
  const [criteria, setCriteria] = useState("");
  const { attached, add, remove } = useAttached();
  const branch = useBranch(factory, repositories);
  const required = useQuery(criteriaRequiredQuery(ask, factory));
  const problems = problemsOf({ ticket, name });
  const starting = useStart(factory);
  const why = whyNot(starting.may, {
    request: request.trim() !== "",
    repository: !branch.unsure,
    branch: branch.gone === undefined,
    problem: problems.ticket !== undefined || problems.name !== undefined,
  });
  const start = () =>
    starting.start({
      factory,
      request: request.trim(),
      ...(ticket.trim() !== "" && { ticket: ticket.trim() }),
      ...(name.trim() !== "" && { name: name.trim() }),
      ...(criteria.trim() !== "" && { criteria }),
      ...(attached.length > 0 && { documents: [...attached] }),
      ...branch.body,
    });
  // At rest the page is the design's alone. What the design has no place for comes with the first
  // word of a request, and goes with the last when nothing was entered in it.
  const more = [request, ticket, name, criteria].some(
    (value) => value.trim() !== "",
  );
  return (
    <Stage title="Start a new factory task">
      <Composer
        label="Request"
        placeholder="Describe your idea"
        autoFocus
        keep={draftOf(factory, "request")}
        value={request}
        onChange={(event) => setRequest(event.target.value)}
        marks={
          attached.length > 0 &&
          attached.map((one) => (
            <RequestMark
              key={one.name}
              text={one.name}
              removeLabel={`Remove ${one.name}`}
              onRemove={() => remove(one.name)}
            />
          ))
        }
        tools={
          <>
            <RequestFiles
              label="Attach files"
              endings={DOCUMENT_ENDINGS}
              onChoose={add}
            />
            <RequestTool label="Templates" mark={{ letter: "T" }} off />
            {repositories?.length !== 0 && (
              <RequestPick
                label="Repository"
                text={repositoryWords(repositories)}
                full={repositories?.join(", ")}
                off
              />
            )}
            {branch.pick}
          </>
        }
        send={
          <RequestSend
            label="Start task"
            off={why !== undefined}
            why={why}
            busy={starting.sending}
            onClick={start}
          />
        }
      />
      {branch.gone !== undefined && (
        <RequestProblem text={`${branch.gone} no longer exists`} />
      )}
      <Suggestions label="Templates">
        {TEMPLATES.map((text) => (
          <Suggestion key={text} text={text} off />
        ))}
      </Suggestions>
      {more && (
        <>
          <Grid columns={2}>
            <TextField
              label="Ticket"
              optional
              hint="Names the task and its branch."
              error={problems.ticket}
              keep={draftOf(factory, "ticket")}
              value={ticket}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => setTicket(event.target.value)}
            />
            <TextField
              label="Name"
              optional
              hint="A label for people."
              error={problems.name}
              keep={draftOf(factory, "name")}
              value={name}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
          </Grid>
          <TextArea
            label="Criteria"
            // Not said until it is known, and optional where the factory's file cannot be read.
            optional={required.isPending ? false : required.data !== true}
            keep={draftOf(factory, "criteria")}
            value={criteria}
            onChange={(event) => setCriteria(event.target.value)}
          />
          <Result may={starting.may} refused={starting.refused} />
        </>
      )}
    </Stage>
  );
}
