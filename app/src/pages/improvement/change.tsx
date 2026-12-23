/**
 * The change of a proposal as its lines, what the runtime checked of it, and how it compares on the
 * benchmark. The lines are read from the repository when the page asks; where they cannot be, the
 * command that prints them stands in their place.
 */
import { Section, Words } from "../../kit/card.tsx";
import { ChangeFiles } from "../../kit/change.tsx";
import { Command } from "../../kit/command.tsx";
import { timeText } from "../../kit/format.ts";
import { Stack } from "../../kit/layout.tsx";
import { Off } from "../../kit/off.tsx";
import { type Step, StepList } from "../../kit/steps.tsx";
import { Text } from "../../kit/text.tsx";
import type { DetailData, ProposalData } from "./reads.ts";
import { many, namesPath } from "./words.ts";

interface Part {
  readonly data: ProposalData;
  /** Undefined while it is asked for; null from a server that does not have it, or did not answer. */
  readonly detail: DetailData | null | undefined;
}

/** `2 files · 5 lines put in, 1 taken away`. */
function sumOf(files: readonly { added: number; removed: number }[]): string {
  const added = files.reduce((sum, file) => sum + file.added, 0);
  const removed = files.reduce((sum, file) => sum + file.removed, 0);
  return `${many(files.length, "file")} · ${many(added, "line")} put in, ${removed.toLocaleString("en-US")} taken away`;
}

/** The command that prints the change, where the page does not show all of it. */
function Printed({ data, why }: { data: ProposalData; why: string }) {
  const { diffCommand } = data;
  if (diffCommand === undefined || namesPath(diffCommand))
    return <Text look="note" text={why} />;
  return (
    <Stack gap="small">
      <Text
        text={`${why} The command prints it in your terminal, from any folder.`}
      />
      <Command command={diffCommand} />
    </Stack>
  );
}

export function TheChange({ data, detail }: Part) {
  const change = detail?.change;
  if (data.diff !== undefined && change?.kind !== "lines")
    return (
      <Section title="The change" look="rows">
        <Words>
          <Text kind="code" text={data.diff} />
        </Words>
      </Section>
    );
  if (change?.kind === "none") return null;
  if (change === undefined || change.kind === "gone") {
    // Nothing to say of a proposal with no way to print its change either.
    if (data.diffCommand === undefined || namesPath(data.diffCommand))
      return null;
    return (
      <Section title="The change" look="rows">
        <Words>
          <Printed
            data={data}
            why={
              detail === undefined
                ? "Reading the change."
                : detail === null
                  ? "This server did not send the lines of the change."
                  : "The change cannot be read here: its branch or its commit is not in the repository any more."
            }
          />
        </Words>
      </Section>
    );
  }
  return (
    <Section
      title="The change"
      look="rows"
      under={<Text look="note" text={sumOf(change.files)} />}
    >
      <Words>
        <Stack gap="snug">
          <ChangeFiles
            label="The files the proposal changes, line by line"
            files={change.files}
          />
          {change.cut && (
            <Printed data={data} why="Only its first lines are shown." />
          )}
        </Stack>
      </Words>
    </Section>
  );
}

/** What the runtime checked after each turn of the session, as the record says it. */
function checksOf({ refusals, proposal }: ProposalData): Step[] {
  const refused = refusals.map(
    ({ turn, rule, message }): Step => ({
      id: `refused ${turn} ${rule}`,
      icon: "close",
      tone: "fail",
      title: `Turn ${turn} was refused: ${rule}`,
      note: message,
    }),
  );
  const kept: Step[] =
    proposal.where.kind === "none"
      ? []
      : [
          {
            id: "controls",
            icon: "check",
            tone: "ok",
            title: "No control loosened",
            note: "The runtime's mechanical check passed the change that was kept: no gate, check, scorer, permission or limit is weaker.",
          },
          {
            id: "valid",
            icon: "check",
            tone: "ok",
            title: "The changed factory validates",
            note: "As ofs validate reads it.",
          },
        ];
  return [
    ...refused,
    ...kept,
    {
      id: "merges",
      icon: "check",
      title: "Merges cleanly",
      note: "The runtime does not try the merge.",
      off: true,
    },
  ];
}

export const Checks = ({ data }: { readonly data: ProposalData }) => (
  <Section title="Checks" look="rows">
    <Words>
      <StepList
        look="checks"
        label="What was checked of the change"
        steps={checksOf(data)}
      />
    </Words>
  </Section>
);

/** When each side of a suite was last compared, as the reports beside the record say. */
function comparedText(compare: DetailData["compare"]): string {
  return compare
    .map(({ suite, currentAt, proposedAt }) => {
      const sides = [
        currentAt !== undefined && `as it is on ${timeText(currentAt)}`,
        proposedAt !== undefined && `as proposed on ${timeText(proposedAt)}`,
      ].filter((side) => side !== false);
      return `Suite ${suite}: ${sides.join(", ")}.`;
    })
    .join(" ");
}

export function Compare({ data, detail }: Part) {
  const { note } = data.bench;
  // A server of an older version sends commands with folders of its machine: those are not shown.
  const commands = data.bench.commands.filter((one) => !namesPath(one));
  const compare = detail?.compare ?? [];
  if (commands.length === 0 && note === undefined && compare.length === 0)
    return null;
  return (
    <Section
      title="Compare on the benchmark"
      look="rows"
      action={
        <Off
          text="Open the comparison"
          about="of the factory as it is and as proposed, case by case"
        />
      }
    >
      <Words>
        {compare.length > 0 && (
          <Text
            text={`Compared. ${comparedText(compare)} The two reports are written beside the proposal's record; the command prints them again.`}
          />
        )}
        {commands.length > 0 && (
          <Text text="Runs the benchmark on the factory as it is and as proposed. It runs agents and spends allowance." />
        )}
        {commands.map((command) => (
          <Command key={command} command={command} />
        ))}
        {note !== undefined && <Text look="note" text={note} />}
      </Words>
    </Section>
  );
}
