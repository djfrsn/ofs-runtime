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
import {
  readAgain,
  useFolderOf,
  usePerson,
  whyNoCheckout,
} from "../../setup/acts.ts";
import { factoryQuery } from "../../setup/reads.ts";
import { useServices } from "../../shell/services.ts";

const WHY = {
  unmapped:
    "Tasks work in a checkout of each repository. Give the folder of its clone on this machine.",
  gone: "The folder of its checkout is gone. Give the folder of its clone on this machine.",
};

function Folder(props: {
  readonly repository: string;
  readonly onDone: () => void;
}) {
  const { repository } = props;
  const folder = useFolderOf(repository, props.onDone);
  return (
    <Stack gap="small">
      <TextField
        label={`The folder of ${repository}`}
        value={folder.path}
        placeholder="~/code/my-app"
        hint="Written whole: from / or from ~. The control room cannot look into this machine's folders."
        error={folder.refused?.message}
        onChange={(event) => folder.setPath(event.target.value)}
        onKeyDown={folder.onKeyDown}
      />
      {folder.cannot !== undefined && (
        <Hint text={`${folder.cannot} In your terminal:`} />
      )}
      {folder.command !== undefined && <Command command={folder.command} />}
      <Row>
        <Button
          size="small"
          look="primary"
          aria-disabled={!folder.may || undefined}
          loading={folder.sending}
          loadingLabel="Checking"
          onClick={folder.submit}
        >
          Use folder
        </Button>
      </Row>
    </Stack>
  );
}

function Checkout(props: {
  readonly repository: string;
  readonly reason: string;
}) {
  const { repository, reason } = props;
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <Setting
        label={`No checkout of ${repository}`}
        under={whyNoCheckout(reason, WHY)}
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
          <Folder repository={repository} onDone={() => setOpen(false)} />
        </div>
      )}
    </>
  );
}

export function Fixes(props: { readonly factory: string }) {
  const { ask } = useServices();
  const client = useQueryClient();
  // Asked with the rows, so that a folder can be sent as soon as its field is open.
  usePerson();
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
          onClick={() => void readAgain(client)}
        >
          Check again
        </Button>
      </Row>
    </Stack>
  );
}
