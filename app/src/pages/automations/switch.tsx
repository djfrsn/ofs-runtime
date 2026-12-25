/**
 * The switch of an automation: whether its file has it on. Pressing it says what is written and
 * what follows, and nothing is written before that is confirmed; where this session may not, it
 * says why instead. It shows what the file says, never what was asked for. For the page of an
 * automation, and for any list of them.
 */
import { useState } from "react";
import {
  AUTOMATION_SWITCH_PATH,
  type AutomationSwitchBody,
  AutomationSwitched,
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

export function AutomationSwitch(props: {
  readonly factory: string;
  readonly automation: Pick<
    AutomationData,
    "name" | "title" | "file" | "kind" | "enabled"
  >;
}) {
  const { factory, automation } = props;
  const { name, file, enabled } = automation;
  const title = nameOf(automation);
  const [open, setOpen] = useState(false);
  const why = useWhyOff("switches an automation");
  const toast = useToast();
  const act = useFileAct<AutomationSwitchBody, AutomationSwitched>(
    factory,
    AUTOMATION_SWITCH_PATH,
    AutomationSwitched,
  );
  const on = !enabled;
  const word = on ? "on" : "off";
  const write = () =>
    act.mutate(
      { factory, automation: name, on },
      {
        onSuccess: ({ changed }) =>
          toast({
            state: "ok",
            word: changed ? "Written" : "Nothing to write",
            title: `${title} is switched ${word}`,
            description: changed
              ? `Commit ${file} to keep it with the factory.`
              : `${file} said so already.`,
            id: `switch-${name}`,
          }),
        onError: (refused) =>
          toast({
            state: "fail",
            word: "Not written",
            title: `${title} was not switched ${word}`,
            description: refusedWords(refused),
            id: `switch-${name}`,
            timeout: 0,
          }),
        onSettled: () => setOpen(false),
      },
    );
  return (
    <>
      <Switch
        label="On"
        aria-label={`On: ${title}`}
        checked={enabled}
        onChange={() => setOpen(true)}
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
            <CodeView label={file} text={`enabled: ${on}`} kind="yaml" />
            <Text look="note" text={follows(automation, on)} />
          </Stack>
        ) : (
          <Notice text={why} />
        )}
      </Dialog>
    </>
  );
}
