/**
 * How the Settings page changes a setting of the machine: whether this session may, sending the
 * change, and saying why it was not made. Only a person changes one; for a delegate and a server
 * that only reads, `off` is why, and each control that would change something is drawn with it.
 * Nothing is drawn as changed on a guess: after every change the page reads the server again.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  OPEN_CONFIG,
  PARALLEL_TASKS_PATH,
  type ParallelTasksBody,
  PLUGIN_DISABLE_PATH,
  PLUGIN_ENABLE_PATH,
  type PluginDisableBody,
  type PluginEnableBody,
  SettingChanged,
  SOURCE_PATH,
  type SourceBody,
} from "../../../../src/app/act-settings.ts";
import { QUEUE_ACT_PATH, QueueActed } from "../../../../src/app/act-queue.ts";
import { ActRefused, sendAct, sessionQuery } from "../../data/acts.ts";
import { useToast } from "../../kit/toast.tsx";
import { useServices } from "../../shell/services.ts";

export { OPEN_CONFIG };

/** One change: where it is sent, what is sent, and how the page says that it was not made. */
interface Change {
  readonly path: string;
  readonly body: unknown;
  readonly failed: string;
  /** Reads what the server says of it, where that is not `SettingChanged`. */
  readonly said?: { parse(json: unknown): SettingChanged | QueueActed };
}

export const parallelTasks = (body: ParallelTasksBody): Change => ({
  path: PARALLEL_TASKS_PATH,
  body,
  failed: "The number of parallel tasks was not changed",
});

/** The number is kept with the queue of the factory: `from` is the version of it the page read. */
export const slotsTotal = (body: {
  readonly factory: string;
  readonly from: number;
  readonly slots: number;
}): Change => ({
  path: `${QUEUE_ACT_PATH}/slots`,
  body: { ...body, what: "total" },
  failed: "The number of slots was not changed",
  said: QueueActed,
});

export const source = (body: SourceBody): Change => ({
  path: SOURCE_PATH,
  body,
  failed: "Where the factory is read from was not changed",
});

export const pluginOff = (body: PluginDisableBody): Change => ({
  path: PLUGIN_DISABLE_PATH,
  body,
  failed: "The plugin was not disabled",
});

export const pluginOn = (body: PluginEnableBody): Change => ({
  path: PLUGIN_ENABLE_PATH,
  body,
  failed: "The plugin was not enabled",
});

interface Acting {
  /** Why this session changes no setting; undefined for one that may. */
  readonly off: string | undefined;
  readonly busy: boolean;
  /** Sends the change; `done` is called once the server has made it. */
  readonly give: (change: Change, done?: () => void) => void;
}

const ended = (sentence: string) => `${sentence.replace(/\.$/, "")}.`;

export function useSettingActs(): Acting {
  const { ask, send } = useServices();
  const client = useQueryClient();
  const toast = useToast();
  const { data: session } = useQuery(sessionQuery(ask));
  const giving = useMutation({
    mutationKey: ["setting-act"],
    mutationFn: ({ path, body, said = SettingChanged }: Change) =>
      sendAct<SettingChanged | QueueActed>(
        { ask, send, client },
        { path, body, said },
      ),
    onError: (refused, { failed }) =>
      toast({
        state: "fail",
        word: "Not done",
        title: failed,
        description:
          refused instanceof ActRefused
            ? `${ended(refused.message)}${refused.command === undefined ? "" : ` In your terminal: ${refused.command}`}`
            : "The change could not be sent.",
        id: "setting-act",
        timeout: 0,
      }),
    // Made or refused, what is so now is what the server says next.
    onSettled: () => client.invalidateQueries(),
  });
  return {
    off: offOf(session?.acts),
    busy: giving.isPending,
    give: (change, done) =>
      giving.mutate(change, done === undefined ? {} : { onSuccess: done }),
  };
}

function offOf(
  acts:
    | { readonly kind: "person" | "delegate"; readonly name: string }
    | { readonly kind: "none"; readonly reason: string }
    | undefined,
): string | undefined {
  if (acts === undefined) return "Asking who this control room acts as";
  if (acts.kind === "person") return undefined;
  if (acts.kind === "none") return ended(acts.reason);
  return `This control room acts as the delegate ${acts.name}, and only a person changes a setting.`;
}
