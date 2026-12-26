/** What waits in the Inbox, on its first tab: the released versions over the gates. */
import type { ReactNode } from "react";
import type { OpenGate } from "../../kit/open-gates.tsx";
import {
  type WaitingVersion,
  WaitingVersions,
} from "../../kit/version-check.tsx";

/** `2 gates wait on you in this factory.`, and the versions with them. */
export function waitsText(gates: number, versions: number): string {
  const parts = [
    ...(gates > 0
      ? [`${gates.toLocaleString("en-US")} ${gates === 1 ? "gate" : "gates"}`]
      : []),
    ...(versions > 0
      ? [`${versions} ${versions === 1 ? "version" : "versions"}`]
      : []),
  ];
  return `${parts.join(" and ")} ${gates + versions === 1 ? "waits" : "wait"} on you in this factory.`;
}

/** The versions over the gates; where only versions wait, no line says that nothing does. */
export function WaitingRows(props: {
  readonly rows: readonly (OpenGate | WaitingVersion)[];
  readonly now: string;
  readonly children: (gates: readonly OpenGate[]) => ReactNode;
}) {
  const { rows, now } = props;
  const versions = rows.filter((row) => "version" in row);
  const gates = rows.filter((row) => "gate" in row);
  return (
    <>
      {versions.length > 0 && (
        <WaitingVersions
          label="Versions that wait on you"
          versions={versions}
          now={now}
        />
      )}
      {(gates.length > 0 || versions.length === 0) && props.children(gates)}
    </>
  );
}
