/** The end of a label walk: what the judge said of every labelled task, and what the record says. */
import { scoreWords } from "../../kit/board-words.ts";
import { Button } from "../../kit/button.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Panel } from "../../kit/panel.tsx";
import { Rows, type RowsColumn, type RowsRow } from "../../kit/rows.tsx";
import { Text } from "../../kit/text.tsx";
import { taskAddress } from "../../shell/address.ts";
import { ofWords } from "./figures.ts";
import type { ComparedData, LabelledData } from "./label-reads.ts";
import type { AgreementData } from "./reads.ts";

interface RecordSaid {
  readonly agreement?:
    | Pick<AgreementData, "failed" | "passed" | "kappa">
    | undefined;
  readonly validated?: boolean | undefined;
  readonly reason?: string | undefined;
}

/** What the record says, once there is one on the judge as it is now, and whether it is enough. */
export function recordWords({
  agreement,
  validated,
  reason,
}: RecordSaid): string {
  const kappa =
    agreement === undefined || agreement.kappa === null
      ? ""
      : `, kappa ${agreement.kappa.toFixed(2)}`;
  const said =
    agreement === undefined
      ? ""
      : `You are on the judge's side for ${ofWords(agreement.failed)} tasks it failed and ${ofWords(agreement.passed)} it passed${kappa}. `;
  if (validated === true) return `${said}The scorer is validated.`;
  return `${said}The scorer is not validated${reason === undefined ? "" : `: ${reason}`}.`;
}

const VERDICTS: readonly RowsColumn[] = [
  { id: "task", label: "Task", share: 34 },
  { id: "yours", label: "Your label", share: 20 },
  { id: "judge", label: "The judge said", share: 20 },
  { id: "score", label: "Score", share: 10 },
  { id: "agrees", label: "Agreement" },
];

const verdictRow = (factory: string, one: ComparedData): RowsRow => ({
  id: one.key,
  cells: {
    task: { text: one.key, mono: true, strong: true },
    yours: { text: one.label },
    judge: {
      text: one.judge.label,
      under: { text: one.judge.passed ? "passed" : "failed" },
    },
    score: { text: scoreWords(one.judge.score) },
    agrees: one.agrees
      ? { text: "You agree", state: "ok", bare: true }
      : { text: "You disagree", state: "warn", bare: true },
  },
  more: (
    <Stack gap="small">
      <Text text={one.judge.reason} />
      <Link
        text="Open the task"
        to={{ kind: "inside", path: taskAddress(factory, one.taskId) }}
        small
      />
    </Stack>
  ),
});

/** After the last label: what the judge said of every labelled task, beside the person's label. */
export function AllSaid(props: {
  readonly factory: string;
  /** The server's answer to the last label. */
  readonly over: LabelledData;
  readonly onDone: () => void;
}) {
  const { factory, over } = props;
  const { verdicts = [], agreement } = over;
  const validated = agreement?.validated;
  return (
    <Panel
      title="What the judge said"
      under={recordWords({ agreement, validated, reason: agreement?.missing })}
      action={
        <Button look="primary" dense autoFocus onClick={props.onDone}>
          Done
        </Button>
      }
      foot={
        validated === true ? undefined : (
          <span>
            Until the scorer is validated its verdicts show here only, once a
            walk is over.
          </span>
        )
      }
    >
      <Rows
        label="The judge's verdicts"
        columns={VERDICTS}
        rows={verdicts.map((one) => verdictRow(factory, one))}
        firstOpen={verdicts.map(({ key }) => key)}
      />
    </Panel>
  );
}
