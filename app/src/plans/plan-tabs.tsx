/**
 * The tabs over the Tasks page: Tasks, Plans where the factory keeps any, and Drafts, each at an
 * address of its own; and under them what the address asks for. With a server that knows neither
 * there is the list of tasks and nothing else.
 */
import { type ReactNode, useSyncExternalStore } from "react";
import { numberText } from "../kit/format.ts";
import { pageAddress } from "../shell/address.ts";
import { useServices } from "../shell/services.ts";
import { changesIn } from "./draft-model.ts";
import { Drafts } from "./drafts.tsx";
import { PlanList } from "./plan-list.tsx";
import {
  asksForDrafts,
  type DraftData,
  draftIn,
  draftsAddress,
  useQueue,
} from "./queue-reads.ts";
import { asksForPlans, plansAddress, usePlans } from "./reads.ts";
import "./plans.css";

const Tab = (props: {
  readonly to: string;
  readonly shown: boolean;
  readonly children: ReactNode;
}) => (
  <a href={props.to} aria-current={props.shown ? "page" : undefined}>
    {props.children}
  </a>
);

/** How many drafts there are, and a dot while one of them has changes nobody marked as seen. */
const Count = ({ drafts }: { readonly drafts: readonly DraftData[] }) => (
  <>
    {drafts.length > 0 && (
      <span className="ofs-plans-tab-count">{numberText(drafts.length)}</span>
    )}
    {drafts.some((draft) => changesIn(draft) > 0) && (
      <span className="ofs-plans-tab-news">
        <span className="kit-spoken">, changes not seen</span>
      </span>
    )}
  </>
);

type Shown = "tasks" | "plans" | "drafts";

function Tabs(props: {
  readonly factory: string;
  readonly shown: Shown;
  /** The drafts, where the server keeps a queue; it may not have answered yet. */
  readonly drafts: readonly DraftData[] | undefined;
  readonly plans: boolean;
}) {
  const { factory, shown, drafts, plans } = props;
  return (
    <nav className="ofs-plans-tabs" aria-label="Tasks, plans and drafts">
      <Tab to={pageAddress(factory, "tasks")} shown={shown === "tasks"}>
        Tasks
      </Tab>
      {plans && (
        <Tab to={plansAddress(factory)} shown={shown === "plans"}>
          Plans
        </Tab>
      )}
      {drafts !== undefined && (
        <Tab to={draftsAddress(factory)} shown={shown === "drafts"}>
          Drafts <Count drafts={drafts} />
        </Tab>
      )}
    </nav>
  );
}

/** What the address asks for, of the tabs the factory has. */
function useShown(factory: string) {
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const { data, has } = usePlans(factory);
  const queue = useQueue(factory);
  // A queue whose last lane was deleted may hold nothing, and is still there to add one to.
  const kept = (queue.data?.version ?? 0) > 0;
  const asked =
    asksForPlans(address) && (data?.plans !== null || kept || queue.isAwaited);
  const shown: Shown = asksForDrafts(address)
    ? "drafts"
    : asked
      ? "plans"
      : "tasks";
  // Every server of today keeps a queue, so the tab has its place before the answer is here.
  const none = queue.isError && shown !== "drafts";
  const drafts = queue.data?.drafts ?? (none ? undefined : []);
  const plans = has || kept || shown === "plans";
  return { address, shown, plans, drafts };
}

export function PlanTabs(props: {
  readonly factory: string;
  /** The list of tasks. */
  readonly children: ReactNode;
}) {
  const { factory, children } = props;
  const { address, shown, plans, drafts } = useShown(factory);
  return (
    <>
      {(plans || drafts !== undefined) && (
        <Tabs factory={factory} shown={shown} drafts={drafts} plans={plans} />
      )}
      {shown === "drafts" && (
        <Drafts factory={factory} named={draftIn(address)} />
      )}
      {shown === "plans" && <PlanList factory={factory} />}
      {shown === "tasks" && children}
    </>
  );
}
