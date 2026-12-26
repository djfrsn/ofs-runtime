/** What is said of a gate that opens while the page is open: a toast, and where it is on a notice. */
import { useEffect, useRef } from "react";
import type { OpenGate } from "../data/reads.ts";
import { besideTitle, titledOf } from "../data/title.ts";
import { type ToastMessage, useCloseToast, useToast } from "../kit/toast.tsx";
import { pageAddress, taskAddress } from "./address.ts";
import { type Notice, noticesKept } from "./notices.ts";
import { useServices } from "./services.ts";

/** The one toast of gates: a newer one takes the older one's place. */
const TOAST = "gate-news";
/** How long a person can see it before it goes; the sidebar's count is what stays. */
const IN_SIGHT_MS = 6000;

const titled = (gate: OpenGate) =>
  titledOf({ ...gate, id: gate.taskId, title: gate.taskTitle });

/**
 * One toast for the gates that opened together: it names the task of one, and counts several. Theirs
 * is the Inbox of `here` when one of them is there, else of the first.
 */
export function gateNews(
  gates: readonly OpenGate[],
  here: string | undefined,
): ToastMessage | undefined {
  const [first] = gates;
  if (first === undefined) return undefined;
  if (gates.length === 1)
    return {
      state: "warn",
      title: `A gate is open: ${titled(first).text}`,
      description: besideTitle(titled(first)),
      link: {
        text: "Open the task",
        to: {
          kind: "inside",
          path: taskAddress(first.factory.id, first.taskId),
        },
      },
    };
  const at = gates.find(({ factory }) => factory.id === here) ?? first;
  const names = new Map(gates.map(({ factory: { id, name } }) => [id, name]));
  return {
    state: "warn",
    title: `${gates.length} gates opened`,
    // The Inbox is of one factory: said where it does not hold all of them.
    description: names.size > 1 ? `In ${[...names.values()].join(", ")}` : "",
    link: {
      text: "Open the Inbox",
      to: { kind: "inside", path: pageAddress(at.factory.id, "inbox") },
    },
  };
}

/** The same as the system says it: the gates name it, so a second tab of the page says nothing more. */
function noticeOf(
  news: ToastMessage,
  gates: readonly OpenGate[],
  go: (address: string) => void,
): Notice {
  const to = news.link?.to;
  const [first, ...others] = gates;
  // Of several the description says where; of one it is what stands beside its task's title.
  const where =
    others.length > 0 && news.description
      ? ""
      : `In ${first?.factory.name ?? ""}`;
  return {
    title: news.title,
    body: [news.description, where].filter((words) => words).join(" · "),
    tag: `ofs-gates ${gates.map(({ id }) => id).join(" ")}`,
    open: () => {
      if (to?.kind === "inside") go(to.path);
    },
  };
}

/**
 * Shows it, and takes it away when none of its gates is open any more, whoever answered them or
 * ended their tasks. The gates that were open when the page was opened are no news. The sidebar
 * counts the same `gates`, so its count has a gate before the toast says it.
 */
export function useGateNews(
  gates: readonly OpenGate[] | undefined,
  here: string | undefined,
): void {
  const show = useToast();
  const close = useCloseToast();
  const { notices, openStorage, addresses } = useServices();
  const known = useRef<ReadonlySet<string> | null>(null);
  /** The gates the last toast is of, until it is taken away. */
  const said = useRef<readonly string[]>([]);
  useEffect(() => {
    if (gates === undefined) return;
    const before = known.current;
    const open = new Set(gates.map(({ id }) => id));
    known.current = open;
    if (before === null) return;
    const opened = gates.filter(({ id }) => !before.has(id));
    const news = gateNews(opened, here);
    if (news === undefined) {
      if (said.current.length === 0 || said.current.some((id) => open.has(id)))
        return;
      said.current = [];
      close(TOAST);
      return;
    }
    said.current = opened.map(({ id }) => id);
    show({ ...news, id: TOAST, inSight: IN_SIGHT_MS });
    if (noticesKept(openStorage) && notices.allowed() === "granted")
      notices.show(noticeOf(news, opened, addresses.go));
  }, [gates, here, show, close, notices, openStorage, addresses]);
}
