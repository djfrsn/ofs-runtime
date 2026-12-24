/**
 * The first-run pages (boards Wiz1 to Wiz4): a page of their own outside the frame, at `/setup`.
 * They take a machine where nothing is registered to a first task: register a factory from a
 * folder, give its repositories their checkouts, look at its blueprint, and see what this machine
 * still lacks to run it. `docs/first-run.md` says what each step does and what is drawn off.
 */
import { CSPProvider } from "@base-ui/react/csp-provider";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { overviewQuery, queryClient } from "../data/reads.ts";
import { Command } from "../kit/command.tsx";
import { Empty, LoadingWord, Unavailable } from "../kit/data-state.tsx";
import { Link } from "../kit/link.tsx";
import { ToastProvider } from "../kit/toast.tsx";
import { WizardAlone as Alone } from "../kit/wizard.tsx";
import {
  type Services,
  ServicesProvider,
  useServices,
} from "../shell/services.ts";
import { useWindowTitle } from "../shell/window-title.ts";
import { isSetup, readSetup, SETUP, type Step } from "./address.ts";
import { Blueprint } from "./blueprint.tsx";
import { Create } from "./create.tsx";
import { factoryQuery, machineQuery } from "./reads.ts";
import { Ready } from "./ready.tsx";
import { Repositories } from "./repositories.tsx";

/** Under this width the halves stand one over the other and the left has less room at its sides. */
const NARROW = "(max-width: 700px)";

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(
    () => window.matchMedia?.(NARROW).matches ?? false,
  );
  useEffect(() => {
    const media = window.matchMedia?.(NARROW);
    if (media === undefined) return;
    const changed = () => setNarrow(media.matches);
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  }, []);
  return narrow;
}

/** A link to another of these pages moves there; any other leaves them, and loads the frame. */
function useStepLinks(): void {
  const { addresses } = useServices();
  useEffect(() => {
    const follow = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      if (!(event.target instanceof Element)) return;
      const address = event.target.closest("a")?.getAttribute("href") ?? "";
      if (!isSetup(address)) return;
      event.preventDefault();
      if (address !== addresses.current()) addresses.go(address);
    };
    document.addEventListener("click", follow);
    return () => document.removeEventListener("click", follow);
  }, [addresses]);
}

const START_AGAIN = (
  <Link text="Start again" to={{ kind: "inside", path: SETUP }} />
);

function OfFactory(props: {
  readonly id: string;
  readonly step: Step;
  readonly narrow: boolean;
}) {
  const { id, step, narrow } = props;
  const { ask } = useServices();
  const factory = useQuery(factoryQuery(ask, id));
  const machine = useQuery(machineQuery(ask));
  if (factory.data === undefined || machine.data === undefined)
    return (
      <Alone>
        {factory.isError || machine.isError ? (
          <Unavailable
            what="This factory cannot be read."
            next="It may not be registered on this machine, or the server has stopped."
            action={START_AGAIN}
          />
        ) : (
          <div role="status">
            <LoadingWord label="Loading the factory" />
          </div>
        )}
      </Alone>
    );
  if (step === "repositories")
    return <Repositories factory={factory.data} narrow={narrow} />;
  if (step === "blueprint")
    return <Blueprint factory={factory.data} narrow={narrow} />;
  return (
    <Ready factory={factory.data} machine={machine.data} narrow={narrow} />
  );
}

function Steps() {
  const { addresses, ask } = useServices();
  const address = useSyncExternalStore(addresses.follow, addresses.current);
  const place = readSetup(address);
  const narrow = useNarrow();
  useStepLinks();
  // These pages follow no stream: the overview is asked for again by time, also while the window is
  // hidden, where its title is all that is seen of it.
  const { data } = useQuery({
    ...overviewQuery(ask),
    refetchIntervalInBackground: true,
  });
  useWindowTitle(data, "Set up a factory");
  if (place.kind === "create") return <Create narrow={narrow} />;
  if (place.kind === "step")
    return (
      <OfFactory
        key={place.factory}
        id={place.factory}
        step={place.step}
        narrow={narrow}
      />
    );
  return (
    <Alone>
      <Empty
        what="There is no such step."
        next="Setting a factory up starts at its first step."
        action={<Command command="ofs register path/to/factory" />}
      />
      {START_AGAIN}
    </Alone>
  );
}

export function Setup(props: { readonly services: Services }) {
  const [client] = useState(queryClient);
  return (
    <CSPProvider disableStyleElements>
      <QueryClientProvider client={client}>
        <ServicesProvider value={props.services}>
          <ToastProvider>
            <Steps />
          </ToastProvider>
        </ServicesProvider>
      </QueryClientProvider>
    </CSPProvider>
  );
}
