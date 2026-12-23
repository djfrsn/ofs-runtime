/** One state of the first-run pages over the made-up server (`seed.ts`), for the workbench and the tests. */
import { useState } from "react";
import { Link } from "../kit/link.tsx";
import { WizardAlone } from "../kit/wizard.tsx";
import { STATES, seededSetup } from "./seed.ts";
import { Setup } from "./setup.tsx";

export function SeededSetup({ state }: { readonly state: string }) {
  const [server] = useState(() => seededSetup(state));
  if (server !== undefined) return <Setup services={server.services} />;
  return (
    <WizardAlone>
      <h1>There is no state “{state}”</h1>
      <ul>
        {[...STATES].map(([id, { name }]) => (
          <li key={id}>
            <Link
              text={name}
              to={{ kind: "inside", path: `/workbench/setup?state=${id}` }}
            />
          </li>
        ))}
      </ul>
    </WizardAlone>
  );
}
