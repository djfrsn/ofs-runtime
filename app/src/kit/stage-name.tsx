/** The name of a stage as it is drawn: the words of `stage-words.ts` with the identifier behind them. */
import { stageName } from "./stage-words.ts";

/** The name, with the identifier as its title. `plain` in a line that sets no name apart. */
export function StageName(props: {
  readonly id: string;
  readonly plain?: boolean;
  readonly className?: string;
}) {
  const Tag = props.plain === true ? "span" : "code";
  return (
    <Tag className={props.className} title={props.id}>
      {stageName(props.id)}
    </Tag>
  );
}
