import { StateWord } from "./state-word.tsx";
import "./notice.css";

/** What a part that is filled with data has to show: its data, or that it has none yet. */
export type DataState =
  | { readonly kind: "ready" }
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string };

export const READY: DataState = { kind: "ready" };

/** The line in place of the data: that it is loading, what went wrong, or why there is none. */
export function Notice(props: {
  readonly state: DataState;
  readonly empty: string;
}) {
  const { state, empty } = props;
  return (
    <span className="ofs-notice">
      {state.kind === "ready" && empty}
      {state.kind === "loading" && "Loading"}
      {state.kind === "error" && (
        <>
          <StateWord tone="bad" word="Error" />
          <span>{state.message}</span>
        </>
      )}
    </span>
  );
}
