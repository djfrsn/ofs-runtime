/**
 * What a factory lacks to run on this machine, one row each, with what the page can do about it
 * (board DashboardFix). A repository without a checkout takes its folder here: the act of
 * `ofs checkout`, a person's alone. An agent is chosen in the machine's config, which the page
 * does not write: that button is drawn, off.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Button, NotBuiltYet } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { TextField } from "../../kit/field.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { Setting } from "../../kit/settings.tsx";
import { Hint } from "../../kit/text.tsx";
import { shell, useCheckout, usePerson } from "../../setup/acts.ts";
import { factoryQuery, SETUP_KEY } from "../../setup/reads.ts";
import { useServices } from "../../shell/services.ts";

const WHY = {
  unmapped:
    "Tasks work in a checkout of each repository. Give the folder of its clone on this machine.",
  gone: "The folder of its checkout is gone. Give the folder of its clone on this machine.",
} as const;

function Checkout(props: {
  readonly repository: string;
  readonly reason: string;
}) {
  const { repository, reason } = props;
  const person = usePerson();
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState("");
  const id = useId();
  const typed = path.trim();
  const { sending, refused, send } = useCheckout(() => setOpen(false));
  const may = person === true && typed !== "" && !sending;
  const command = shell([
    "ofs",
    "checkout",
    repository,
    typed === "" ? "<folder>" : typed,
  ]);
  return (
    <>
      <Setting
        label={`No checkout of ${repository}`}
        under={WHY[reason as keyof typeof WHY] ?? reason}
      >
        <Button
          size="small"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          <Icon name="folder" />
          Choose folder…
        </Button>
      </Setting>
      {open && (
        <div id={id}>
          <Stack gap="small">
            <TextField
              label={`The folder of ${repository}`}
              value={path}
              placeholder="~/code/my-app"
              hint="Written whole: from / or from ~. The control room cannot look into this machine's folders."
              error={refused?.message}
              onChange={(event) => setPath(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && may)
                  send({ repository, path: typed });
              }}
            />
            {typeof person === "string" && (
              <Hint text={`${person} In your terminal:`} />
            )}
            {(typeof person === "string" || refused !== undefined) && (
              <Command command={refused?.command ?? command} />
            )}
            <Row>
              <Button
                size="small"
                look="primary"
                aria-disabled={!may || undefined}
                loading={sending}
                loadingLabel="Checking"
                onClick={() => {
                  if (may) send({ repository, path: typed });
                }}
              >
                Use folder
              </Button>
            </Row>
          </Stack>
        </div>
      )}
    </>
  );
}

export function Fixes(props: { readonly factory: string }) {
  const { ask } = useServices();
  const client = useQueryClient();
  const { data, isFetching } = useQuery(factoryQuery(ask, props.factory));
  if (data === undefined) return null;
  const { unmappedRoles, missingAdapters, missingCheckouts, renamed, other } =
    data.readiness;
  return (
    <Stack gap="small">
      {unmappedRoles.map(({ role, workers }) => (
        <Setting
          key={role}
          label={`Role ${role} isn't mapped to an agent on this machine`}
          under={`${workers.join(", ")} cannot start until an agent is chosen for it, in the machine's config.`}
        >
          <NotBuiltYet text="Choose agent" about={`for the role ${role}`} />
        </Setting>
      ))}
      {missingAdapters.map(({ adapter, workers }) => (
        <Setting
          key={adapter}
          label={`The agent ${adapter} is not on this machine`}
          under={`${workers.join(", ")} names it. ofs doctor says what it lacks.`}
        >
          <NotBuiltYet text="Choose agent" about={`in place of ${adapter}`} />
        </Setting>
      ))}
      {missingCheckouts.map(({ repository, reason }) => (
        <Checkout key={repository} repository={repository} reason={reason} />
      ))}
      {renamed !== undefined && (
        <Setting
          label="The factory was renamed in its files"
          under={`It is registered as ${renamed.registeredAs} and is now named ${renamed.nowNamed}. Register its folder again.`}
        />
      )}
      {other.map((message) => (
        <Setting key={message} label="The machine's config" under={message} />
      ))}
      <Row>
        <Button
          size="small"
          look="ghost"
          aria-busy={isFetching || undefined}
          onClick={() =>
            void Promise.all([
              client.invalidateQueries({ queryKey: [SETUP_KEY] }),
              client.invalidateQueries({ queryKey: ["overview"] }),
            ])
          }
        >
          Check again
        </Button>
      </Row>
    </Stack>
  );
}
