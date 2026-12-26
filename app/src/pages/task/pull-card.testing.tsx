/**
 * For the tests of what the forge says of a pull request: its card by itself, over the made-up
 * server of a state. The timeline shows less of it (`opened.tsx`).
 */
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { useState } from "react";
import { PullCard } from "../../kit/pull-card.tsx";
import {
  type Services,
  ServicesProvider,
  useServices,
} from "../../shell/services.ts";
import { PullLive } from "./pull-live.tsx";
import { useLivePull } from "./pull-reads.ts";
import { useShownPull } from "./pull-shown.ts";
import { type TaskData, taskQuery } from "./reads.ts";

type Delivery = NonNullable<TaskData["delivery"]>;

function Card(props: { readonly task: TaskData; readonly delivery: Delivery }) {
  const { task, delivery } = props;
  const live = useLivePull(task, delivery.url);
  const shown = useShownPull(live, delivery);
  return (
    <PullCard pull={shown} where="" url={delivery.url} view="View on GitHub">
      <PullLive live={live} pull={shown} />
    </PullCard>
  );
}

function OfTask({ id }: { readonly id: string }) {
  const { ask } = useServices();
  const task = useQuery(taskQuery(ask, "", id)).data?.task;
  return task?.delivery === undefined ? null : (
    <Card task={task} delivery={task.delivery} />
  );
}

/** As the frame has it: a read that failed is said at once. */
export function PullOfState({ services }: { readonly services: Services }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  const id = /\/tasks\/([^/?]+)/.exec(services.addresses.current())?.[1] ?? "";
  return (
    <QueryClientProvider client={client}>
      <ServicesProvider value={services}>
        <OfTask id={id} />
      </ServicesProvider>
    </QueryClientProvider>
  );
}
