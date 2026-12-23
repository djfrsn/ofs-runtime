/**
 * Whether the task's tables are what its log says: asked when the Evidence view opens, and again
 * when a person asks. The card is drawn before the answer is there, so the answer moves nothing.
 */
import { useQuery } from "@tanstack/react-query";
import { Button } from "../../kit/button.tsx";
import {
  IntegrityCard,
  IntegrityDifference,
  IntegrityFoot,
} from "../../kit/integrity.tsx";
import { useServices } from "../../shell/services.ts";
import { verifyQuery } from "./evidence-reads.ts";
import { integrityWords } from "./evidence-words.ts";
import type { TaskData } from "./reads.ts";

export function Integrity(props: {
  readonly task: TaskData;
  readonly now: string;
}) {
  const { ask } = useServices();
  const read = useQuery(verifyQuery(ask, props.task.id));
  const failed = read.isError && read.data === undefined;
  const words = integrityWords(failed ? null : read.data, props.now);
  const differences = read.data?.differences ?? [];
  return (
    <IntegrityCard
      tone={words.tone}
      title={failed ? "The comparison could not be read" : words.title}
      pill={words.pill}
      text={words.text}
      action={
        <Button
          size="small"
          loading={read.isFetching}
          loadingLabel="Verifying"
          onClick={() => void read.refetch()}
        >
          Verify again
        </Button>
      }
    >
      <IntegrityFoot
        label="Last check:"
        count={words.count}
        command="ofs verify"
      >
        {differences.length === 0 ? (
          "Nothing differs between the state rebuilt from the log and the tables the runtime reads."
        ) : (
          <ul>
            {differences.map((one) => (
              <IntegrityDifference
                key={`${one.kind}/${one.message}`}
                kind={one.kind}
                text={one.message}
              />
            ))}
          </ul>
        )}
      </IntegrityFoot>
    </IntegrityCard>
  );
}
