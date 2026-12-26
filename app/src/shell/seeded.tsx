/** One state of the shell over the made-up server (`seed.ts`), with buttons that make things happen. */
import { useState } from "react";
import { Button } from "../kit/button.tsx";
import { Link } from "../kit/link.tsx";
import { seededServer } from "./seed.ts";
import "./seeded.css";
import { Shell } from "./shell.tsx";

const ALL_STATES = (
  <Link
    text="All states"
    to={{ kind: "inside", path: "/workbench?section=shell" }}
  />
);

export function SeededShell({ state }: { readonly state: string }) {
  const [server] = useState(() => seededServer(state));
  if (server === undefined)
    return (
      <main className="seeded-bar">
        <h1 className="seeded-name">There is no state “{state}”</h1>
        {ALL_STATES}
      </main>
    );
  const { services, openGates, closeGate, breakStream, returnStream } = server;
  return (
    <div className="seeded">
      <div className="seeded-window">
        <Shell services={services} />
      </div>
      <aside aria-label="Workbench" className="seeded-bar">
        <p className="seeded-name">{server.name}</p>
        <Button dense onClick={() => openGates(1)}>
          A gate opens
        </Button>
        <Button dense onClick={() => openGates(3)}>
          Three gates open
        </Button>
        <Button dense onClick={() => closeGate()}>
          The gate is answered
        </Button>
        <Button dense onClick={breakStream}>
          The stream breaks
        </Button>
        <Button dense onClick={returnStream}>
          The stream returns
        </Button>
        {ALL_STATES}
      </aside>
    </div>
  );
}
