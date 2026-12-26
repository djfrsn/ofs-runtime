/**
 * The tabs over the Tasks page of a factory that keeps plans, Tasks and Plans, each at an address of
 * its own; and under them what the address asks for. Without a branch of plans there is the list of
 * tasks and nothing else.
 */
import { type ReactNode, useSyncExternalStore } from "react";
import { pageAddress } from "../shell/address.ts";
import { useServices } from "../shell/services.ts";
import { PlanList } from "./plan-list.tsx";
import { asksForPlans, plansAddress, usePlans } from "./reads.ts";
import "./plans.css";

const Tab = (props: {
  readonly label: string;
  readonly to: string;
  readonly shown: boolean;
}) => (
  <a href={props.to} aria-current={props.shown ? "page" : undefined}>
    {props.label}
  </a>
);

export function PlanTabs(props: {
  readonly factory: string;
  /** The list of tasks. */
  readonly children: ReactNode;
}) {
  const { factory, children } = props;
  const { addresses } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const { data, has } = usePlans(factory);
  const plans = asksForPlans(address) && data?.plans !== null;
  return (
    <>
      {(has || plans) && (
        <nav className="ofs-plans-tabs" aria-label="Tasks and plans">
          <Tab
            label="Tasks"
            to={pageAddress(factory, "tasks")}
            shown={!plans}
          />
          <Tab label="Plans" to={plansAddress(factory)} shown={plans} />
        </nav>
      )}
      {plans ? <PlanList factory={factory} /> : children}
    </>
  );
}
