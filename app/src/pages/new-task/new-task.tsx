/**
 * New task: a person writes what a task of this factory should do and gets the command that starts
 * it. The control room starts nothing yet, so the page reads and changes nothing: the button that
 * will send the request is off, and what the design has that `ofs run` has no flag for is drawn off.
 */
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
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
import { TextField } from "../../kit/field.tsx";
import { Grid, Stack } from "../../kit/layout.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { Text } from "../../kit/text.tsx";
import { useServices } from "../../shell/services.ts";
import type { PageProps } from "../registry.ts";
import {
  attachProblem,
  commandOf,
  type Entered,
  problemsOf,
} from "./command.ts";
import { repositoriesQuery } from "./reads.ts";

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

/** The command, or what is missing for it. */
function Result({ entered }: { readonly entered: Entered }) {
  const command = commandOf(entered);
  if (command !== undefined)
    return (
      <Stack gap="small">
        <Text
          look="note"
          text="The control room cannot start a task yet. Run this in your terminal:"
        />
        <Command command={command} />
      </Stack>
    );
  return (
    <Text
      look="note"
      text={
        entered.request.trim() === ""
          ? "Write a request, and the command that starts the task stands here."
          : "Put right what is marked above, and the command that starts the task stands here."
      }
    />
  );
}

export function Page({ factory }: PageProps) {
  const { ask } = useServices();
  const { data: repositories } = useQuery(repositoriesQuery(ask, factory));
  const [request, setRequest] = useState("");
  const [ticket, setTicket] = useState("");
  const [name, setName] = useState("");
  const [criteria, setCriteria] = useState("");
  const [attach, setAttach] = useState<readonly string[]>([]);
  const entered = { factory, request, ticket, name, criteria, attach };
  const problems = problemsOf(entered);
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
        send={<RequestSend label="Start task" off />}
      />
      <Suggestions label="Templates">
        {TEMPLATES.map((text) => (
          <Suggestion key={text} text={text} off />
        ))}
      </Suggestions>
      {more && (
        <>
          <Grid columns={3}>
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
            <TextField
              label="Criteria file"
              hint="A path, as your terminal finds it."
              value={criteria}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => setCriteria(event.target.value)}
            />
          </Grid>
          <Result entered={entered} />
        </>
      )}
    </Stage>
  );
}
