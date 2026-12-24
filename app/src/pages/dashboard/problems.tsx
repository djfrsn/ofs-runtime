/** The one row for the factories that cannot be shown, which opens to say why for each. */
import { Disclosure } from "../../kit/disclosure.tsx";
import { Text } from "../../kit/text.tsx";
import type { DashboardData } from "./reads.ts";

export function Problems(props: {
  readonly problems: DashboardData["problems"];
  readonly titleOf: (problem: { id: string; name: string }) => string;
}) {
  const { problems, titleOf } = props;
  const names = problems.map(titleOf);
  const many =
    problems.length === 1 ? "1 factory" : `${problems.length} factories`;
  return (
    <Disclosure title={`${many} can't be shown`} beside={names.join(", ")}>
      {problems.map(({ id, message }, at) => (
        <Text key={id} text={`${names[at]}: ${message}`} />
      ))}
    </Disclosure>
  );
}
