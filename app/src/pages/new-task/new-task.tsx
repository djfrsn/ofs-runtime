/**
 * New task: a person writes what a task of this factory should do and starts it. The server queues
 * the task as `ofs run --detach` would (`start.ts`) and the page goes to it; the command that does
 * the same stands under the fields, and is the only way where the page may not start one. What the
 * design has that `ofs run` has no flag for is drawn off.
 */
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Button } from "../../kit/button.tsx";
import {
  Composer,
  RequestMark,
  RequestPick,
  RequestSend,
  RequestTool,
  Stage,
  Suggestion,
  Suggestions,
} from "../../kit/composer.tsx";
import { TextArea, TextField } from "../../kit/field.tsx";
import { Grid, Stack } from "../../kit/layout.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import { attachProblem, commandOf, problemsOf } from "./command.ts";
import { repositoriesQuery } from "./reads.ts";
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

/** The path of a document, typed: a page cannot learn where a chosen file is on the disk. */
function Attach(props: {
  readonly attached: readonly string[];
  readonly onAttach: (path: string) => void;
}) {
  const [path, setPath] = useState("");
  const [error, setError] = useState<string>();
  const attach = (event: FormEvent) => {
    event.preventDefault();
    const typed = path.trim();
    const problem = attachProblem(typed, props.attached);
    setError(problem);
    if (problem !== undefined) return;
    props.onAttach(typed);
    setPath("");
  };
  return (
    <Popover
      title="Attach a file"
      trigger={<RequestTool label="Attach a file" mark="add" />}
    >
      <form onSubmit={attach}>
        <Stack gap="small">
          <TextField
            label="Path of the file"
            hint="An .html, .htm, .md or .txt file, as your terminal finds it."
            error={error}
            value={path}
            placeholder="docs/design.md"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              setPath(event.target.value);
              setError(undefined);
            }}
          />
          <div>
            <Button type="submit" size="small">
              Attach
            </Button>
          </div>
        </Stack>
      </form>
    </Popover>
  );
}

/** What stands in the command where the criteria's file is named: the page holds no file. */
export const CRITERIA_FILE = "<a file with the criteria>";

/** Why the button starts nothing, in a few words; undefined when it does. */
function whyNot(
  may: true | string | undefined,
  has: {
    readonly request: boolean;
    readonly command: boolean;
    readonly attached: boolean;
  },
): string | undefined {
  if (may === undefined) return "Asking the server";
  if (may !== true) return "This control room cannot start a task";
  if (!has.request) return "Write a request first";
  if (!has.command) return "Put right what is marked first";
  if (has.attached) return "A task with attached files starts from a terminal";
  return undefined;
}

export function Page({ factory }: PageProps) {
  const { ask } = useServices();
  const { data: repositories } = useQuery(repositoriesQuery(ask, factory));
  const [request, setRequest] = useState("");
  const [ticket, setTicket] = useState("");
  const [name, setName] = useState("");
  const [criteria, setCriteria] = useState("");
  const [attach, setAttach] = useState<readonly string[]>([]);
  // The command takes criteria as a file, and the page as text: the command says where it goes.
  const entered = {
    factory,
    request,
    ticket,
    name,
    criteria: criteria.trim() === "" ? "" : CRITERIA_FILE,
    attach,
  };
  const problems = problemsOf(entered);
  const starting = useStart();
  const command = commandOf(entered);
  const why = whyNot(starting.may, {
    request: request.trim() !== "",
    command: command !== undefined,
    attached: attach.length > 0,
  });
  const start = () =>
    starting.start({
      factory,
      request: request.trim(),
      ...(ticket.trim() !== "" && { ticket: ticket.trim() }),
      ...(name.trim() !== "" && { name: name.trim() }),
      ...(criteria.trim() !== "" && { criteria }),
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
        value={request}
        onChange={(event) => setRequest(event.target.value)}
        marks={
          attach.length > 0 &&
          attach.map((path) => (
            <RequestMark
              key={path}
              text={path}
              removeLabel={`Remove ${path}`}
              onRemove={() => setAttach(attach.filter((one) => one !== path))}
            />
          ))
        }
        tools={
          <>
            <Attach
              attached={attach}
              onAttach={(path) => setAttach([...attach, path])}
            />
            <RequestTool label="Templates" mark={{ letter: "T" }} off />
            <RequestPick
              label="Repository"
              text={repositoryWords(repositories)}
              full={repositories?.join(", ")}
              off
            />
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
              hint="Names the task and its branch."
              error={problems.ticket}
              value={ticket}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => setTicket(event.target.value)}
            />
            <TextField
              label="Name"
              hint="A label for people."
              error={problems.name}
              value={name}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
          </Grid>
          <TextArea
            label="Criteria"
            hint="What must hold for the task to be done: a numbered list, or one to a paragraph. Empty for none, or for the factory to propose them where it does."
            value={criteria}
            onChange={(event) => setCriteria(event.target.value)}
          />
          <Result
            request={request}
            command={command}
            may={starting.may}
            refused={starting.refused}
            attached={attach.length}
            criteria={criteria.trim() !== ""}
          />
        </>
      )}
    </Stage>
  );
}
