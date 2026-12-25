/**
 * Validating and publishing a drafted scorer, beside its form: what the runtime said of the
 * factory with the file, the two buttons, and what publishing did.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ActRefused, sessionQuery } from "../../data/acts.ts";
import { Button } from "../../kit/button.tsx";
import { Section } from "../../kit/card.tsx";
import { Command } from "../../kit/command.tsx";
import { FileChecks, FileFindings } from "../../kit/file-view.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { Link } from "../../kit/link.tsx";
import { Notice } from "../../kit/notice.tsx";
import { PullMark } from "../../kit/pull-mark.tsx";
import { Text } from "../../kit/text.tsx";
import { useServices } from "../../shell/services.ts";
import {
  type CheckedData,
  draftOf,
  type FormData,
  type PublishedData,
  sendCheck,
  sendPublish,
} from "./draft.ts";

const VALIDATE = "ofs validate <the factory's folder>";

const refusalOf = (error: Error | null) =>
  error === null
    ? undefined
    : error instanceof ActRefused
      ? error
      : new ActRefused("The control room's server could not be asked.");

function Refusal({ error }: { readonly error: Error | null }) {
  const refused = refusalOf(error);
  if (refused === undefined) return null;
  return (
    <Stack gap="small">
      <Notice text={refused.message} />
      {refused.command !== undefined && (
        <Command look="quiet" command={refused.command} />
      )}
    </Stack>
  );
}

/** What the runtime said of the factory with the file. */
function Checked({ checked }: { readonly checked: CheckedData }) {
  const own = checked.diagnostics.filter((d) => !d.before);
  const before = checked.diagnostics.filter(
    (d) => d.before && d.severity === "error",
  );
  return (
    <Stack gap="small">
      {checked.valid && (
        <FileChecks checks={["The factory validates with this file."]} />
      )}
      {checked.exists && (
        <Notice
          text={`The factory already has ${checked.path}. A draft adds a file and never writes over one: choose another name, or change that file in the repository.`}
        />
      )}
      {own.length > 0 && (
        <FileFindings
          findings={own.map((d, at) => ({
            id: `${at}-${d.code}`,
            grave: d.severity === "error",
            where: [d.file, d.pointer].filter(Boolean).join(" "),
            message: d.message,
            code: d.code,
          }))}
        />
      )}
      {before.length > 0 && (
        <Notice
          text={`The factory does not validate without this file either: ${before.length === 1 ? "1 error" : `${before.length} errors`} of its own, which the Blueprint lists. Nothing is published until they are gone.`}
        />
      )}
    </Stack>
  );
}

/** The pull request that was just opened, by its mark where its address says its number. */
function Opened({ url }: { readonly url: string }) {
  const number = /\/pull\/(\d+)$/.exec(url)?.[1];
  return number === undefined ? (
    <Link text="Open the pull request" to={{ kind: "outside", url }} />
  ) : (
    <Row>
      <PullMark pull={{ number: Number(number), state: "open", url }} />
    </Row>
  );
}

function Published({ published }: { readonly published: PublishedData }) {
  return (
    <Stack gap="small">
      <FileChecks
        checks={[
          `Committed ${published.path} on the branch ${published.branch}, from ${published.base}.`,
          ...(published.pushed ? ["The branch is pushed."] : []),
          ...(published.pullRequest === undefined
            ? []
            : ["A pull request is open. The runtime does not merge it."]),
        ]}
      />
      {published.pullRequest !== undefined && (
        <Opened url={published.pullRequest} />
      )}
      {published.note !== undefined && <Notice text={published.note} />}
    </Stack>
  );
}

/** Who the page acts as, as far as a draft goes. */
function useRights() {
  const { ask } = useServices();
  const acts = useQuery(sessionQuery(ask)).data?.acts;
  if (acts === undefined || acts.kind === "person") return {};
  if (acts.kind === "delegate")
    return {
      publish: `Only a person publishes a factory file, and this control room acts as the delegate ${acts.name}.`,
    };
  return { check: acts.reason, publish: acts.reason };
}

/**
 * The sentence under the two buttons: what this control room can do with the draft. One that
 * cannot publish is never told what publishing does.
 */
function underWords(
  rights: { readonly check?: string; readonly publish?: string },
  slug: string | undefined,
) {
  if (rights.check !== undefined)
    return "This control room shows the draft and changes nothing. The command above validates the factory's folder from a terminal.";
  if (rights.publish !== undefined)
    return "This control room can validate the draft. It cannot publish it.";
  if (slug === undefined) return "Fill in the form to validate it.";
  return `Publishing commits this one file on a branch of the runtime's own, ofs/draft-scorer-${slug}, from the repository's target branch, pushes it and opens a pull request. It never merges, and your working copy is not touched.`;
}

/** Validating and publishing, and what came of each. */
export function Publish(props: {
  readonly factory: string;
  readonly form: FormData;
  /** Counts the changes of the form: what was said of an earlier draft is not said of this one. */
  readonly version: number;
  readonly onPublished: () => void;
}) {
  const { factory, form, version } = props;
  const { ask, send } = useServices();
  const client = useQueryClient();
  const rights = useRights();
  const draft = draftOf(form);
  const acting = { ask, send, client };
  const check = useMutation({
    mutationKey: ["draft-check", factory, version],
    mutationFn: () => {
      if (draft === undefined)
        throw new ActRefused("The form is not filled in.");
      return sendCheck(acting, factory, draft);
    },
  });
  const publish = useMutation({
    mutationKey: ["draft-publish", factory, version],
    mutationFn: () => {
      if (draft === undefined)
        throw new ActRefused("The form is not filled in.");
      return sendPublish(acting, factory, draft);
    },
    onSuccess: props.onPublished,
  });
  const checked = check.data;
  const published = publish.data;
  const busy = check.isPending || publish.isPending;
  return (
    <Section title="Validate and publish" level={2} look="thing">
      <Stack>
        {published === undefined ? (
          <>
            {checked !== undefined && <Checked checked={checked} />}
            <Refusal error={check.error} />
            <Refusal error={publish.error} />
            {rights.check !== undefined && (
              <Stack gap="small">
                <Notice text={rights.check} />
                <Command look="quiet" command={VALIDATE} />
              </Stack>
            )}
            {rights.check === undefined && rights.publish !== undefined && (
              <Notice text={rights.publish} />
            )}
            <Row gap="small">
              <Button
                disabled={
                  draft === undefined || busy || rights.check !== undefined
                }
                loading={check.isPending}
                loadingLabel="Validating"
                onClick={() => check.mutate()}
              >
                Validate
              </Button>
              <Button
                look="primary"
                disabled={
                  checked?.valid !== true ||
                  busy ||
                  rights.publish !== undefined
                }
                loading={publish.isPending}
                loadingLabel="Publishing"
                onClick={() => publish.mutate()}
              >
                Publish as a pull request
              </Button>
            </Row>
            <Text look="note" text={underWords(rights, draft?.slug)} />
          </>
        ) : (
          <Published published={published} />
        )}
      </Stack>
    </Section>
  );
}
