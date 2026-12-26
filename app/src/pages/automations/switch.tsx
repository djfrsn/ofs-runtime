/**
 * The switch of an automation: whether its file has it on. Pressing it says what is written and
 * what follows, and nothing is written before that is confirmed; where this session may not, it
 * says why instead. It shows what the file says, never what was asked for. For the page of an
 * automation, and for any list of them. The switch of the agents' complaints, which stands among
 * the loops, does the same with the factory's own file.
 */
import { useState } from "react";
import {
  AUTOMATION_SWITCH_PATH,
  type AutomationSwitchBody,
  AutomationSwitched,
  COMPLAINTS_SWITCH_PATH,
  type ComplaintsSwitchBody,
} from "../../../../src/app/act-automation-file.ts";
import { Button } from "../../kit/button.tsx";
import { Switch } from "../../kit/choice.tsx";
import { CodeView } from "../../kit/file-view.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Notice } from "../../kit/notice.tsx";
import { Dialog, DialogClose } from "../../kit/overlay.tsx";
import { Text } from "../../kit/text.tsx";
import { useToast } from "../../kit/toast.tsx";
import { refusedWords, useFileAct, useWhyOff } from "./file-acts.ts";
import type { AutomationData } from "./reads.ts";
import { nameOf } from "./words.ts";

/** What follows, by what fires it; `true` is on. */
const follows = (
  { kind }: Pick<AutomationData, "kind">,
  on: boolean,
): string => {
  if (!on)
    return "It does not run by itself from its next time on. A person can still run it, and the tasks it has started go on.";
  return kind === "poll" || kind === "schedule"
    ? "The runner runs it at its next time. No time that passed while it was off is made up."
    : "Nothing fires it by itself: it runs when somebody asks.";
};

/** One word of a file, switched in place; `Body` is what the server is asked with. */
function FileSwitch<Body>(props: {
  readonly factory: string;
  readonly title: string;
  readonly enabled: boolean;
  /** The file, by its name in the factory. */
  readonly file: string;
  /** Its lines as they will be. */
  readonly lines: string;
  readonly follows: string;
  /** What only a person does: `switches an automation`. */
  readonly only: string;
  readonly path: string;
  readonly body: Body;
  /** In a row of a list, which says itself what is switched. */
  readonly bare?: boolean;
}) {
  const { factory, title, enabled, file, lines, path, body, bare } = props;
  const [open, setOpen] = useState(false);
  const why = useWhyOff(props.only);
  const toast = useToast();
  const act = useFileAct<Body, AutomationSwitched>(
    factory,
    path,
    AutomationSwitched,
  );
  const state = enabled ? "On" : "Off";
  const word = enabled ? "off" : "on";
  const id = `switch-${file}`;
  const write = () =>
    act.mutate(body, {
      onSuccess: ({ changed }) =>
        toast({
          state: "ok",
          word: changed ? "Written" : "Nothing to write",
          title: `${title} is switched ${word}`,
          description: changed
            ? `Commit ${file} to keep it with the factory.`
            : `${file} said so already.`,
          id,
        }),
      onError: (refused) =>
        toast({
          state: "fail",
          word: "Not written",
          title: `${title} was not switched ${word}`,
          description: refusedWords(refused),
          id,
          timeout: 0,
        }),
      onSettled: () => setOpen(false),
    });
  return (
    <>
      <Switch
        label={state}
        aria-label={`${state}: ${title}`}
        checked={enabled}
        onChange={() => setOpen(true)}
        {...(bare === true && { bare })}
      />
      <Dialog
        shown={{ open, onChange: setOpen }}
        title={`Switch ${title} ${word}?`}
        actions={
          <>
            <DialogClose>
              <Button>Cancel</Button>
            </DialogClose>
            {why === undefined && (
              <Button
                look="primary"
                loading={act.isPending}
                loadingLabel="Writing"
                onClick={write}
              >
                Switch {word}
              </Button>
            )}
          </>
        }
      >
        {why === undefined ? (
          <Stack gap="snug">
            <Text
              text={`This is written in ${file}, and nothing else in it changes:`}
            />
            <CodeView label={file} text={lines} kind="yaml" />
            <Text look="note" text={props.follows} />
          </Stack>
        ) : (
          <Notice text={why} />
        )}
      </Dialog>
    </>
  );
}

export function AutomationSwitch(props: {
  readonly factory: string;
  readonly automation: Pick<
    AutomationData,
    "name" | "title" | "file" | "kind" | "enabled"
  >;
  readonly bare?: boolean;
}) {
  const { factory, automation, bare = false } = props;
  const { name, file, enabled } = automation;
  const on = !enabled;
  return (
    <FileSwitch<AutomationSwitchBody>
      factory={factory}
      title={nameOf(automation)}
      enabled={enabled}
      file={file}
      lines={`enabled: ${on}`}
      follows={follows(automation, on)}
      only="switches an automation"
      path={AUTOMATION_SWITCH_PATH}
      body={{ factory, automation: name, on }}
      bare={bare}
    />
  );
}

/** What follows for the tasks there are: they run under the files they began with. */
const HELD =
  "It is a setting of the whole factory, so tasks that have begun wait until you accept the changed factory (ofs accept).";

/** The switch of the agents' complaints: whether each is asked what slowed it down. */
export const ComplaintsSwitch = (props: {
  readonly factory: string;
  readonly title: string;
  readonly enabled: boolean;
}) => {
  const { factory, title, enabled } = props;
  const on = !enabled;
  return (
    <FileSwitch<ComplaintsSwitchBody>
      factory={factory}
      title={title}
      enabled={enabled}
      file="factory.yaml"
      lines={`x-ofs:\n  complaints: ${on}`}
      follows={`${on ? "New tasks ask their agents what slowed them down." : "New tasks ask for no complaints. Those there are stay."} ${HELD}`}
      only="switches the complaints"
      path={COMPLAINTS_SWITCH_PATH}
      body={{ factory, on }}
      bare
    />
  );
};
