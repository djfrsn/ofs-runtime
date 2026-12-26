/**
 * What stands in the page area while the code of a page cannot be fetched. Mostly the server was
 * restarted on a newer build under an open tab, or is away for a moment, so this asks the server
 * until it answers and then loads the tab again, at the address the person asked for. A tab that
 * was loaded again for a page and still cannot have it stays, and says so.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Ask } from "../data/reads.ts";
import { Button } from "../kit/button.tsx";
import { LoadingWord } from "../kit/data-state.tsx";
import { Stack } from "../kit/layout.tsx";
import { Text } from "../kit/text.tsx";
import type { OpenStorage } from "../theme/mode.ts";
import { useServices } from "./services.ts";

/** Until the server is asked again. A tab that is seen again asks at once. */
const ASK_MS = 3000;

/** That something of the frame is on its way. */
export const Awaited = (props: { readonly label: string }) => (
  <div role="status">
    <LoadingWord label={props.label} />
  </div>
);

/** What a person reads where a page cannot be loaded: one sentence, and one button. */
export const CannotLoad = (props: { readonly why: string }) => (
  <Stack>
    <div role="alert">
      <Text text={props.why} />
    </div>
    <div>
      <Button look="primary" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </div>
  </Stack>
);

/** The script the page starts with: its name is made from everything that is built. */
const BUILD = /\/assets\/app-[a-z0-9]+\.js/;

/**
 * Which build the server has now, by the page it would give a new tab.
 * An answer is good for the moment only, so none is kept for the next time.
 */
const buildQuery = (ask: Ask, page: string) =>
  queryOptions({
    queryKey: ["build", page],
    queryFn: async () => {
      const reply = await ask("/");
      if (!reply.ok) throw new Error(`the page answered ${reply.status}`);
      return BUILD.exec(await reply.text())?.[0] ?? "without a name";
    },
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: ASK_MS,
    // Not so by itself for reads that are made without a network too.
    refetchOnReconnect: true,
  });

const keyOf = (page: string) => `ofs-app-reloaded:${page}`;

const NONE = "";

function keepTried(open: OpenStorage, page: string, build: string): boolean {
  try {
    open().setItem(keyOf(page), build);
    return true;
  } catch {
    return false;
  }
}

/**
 * The build this tab was last loaded again for, to have the page, or `NONE`. Undefined where the
 * browser does not keep it, which must not be taken for none: the tab would never stop.
 */
function triedBuild(open: OpenStorage, page: string): string | undefined {
  try {
    const tried = open().getItem(keyOf(page)) ?? NONE;
    // A browser may let a page read and not write.
    return keepTried(open, page, tried) ? tried : undefined;
  } catch {
    return undefined;
  }
}

/** A page whose code came has no try behind it: the next time it cannot be loaded is a new one. */
export function useForgetTry(page: string, loaded: boolean): void {
  const { openSession } = useServices();
  useEffect(() => {
    if (loaded) keepTried(openSession, page, NONE);
  }, [openSession, page, loaded]);
}

/** `page` names the page whose code could not be fetched. */
export function PageMissing({ page }: { readonly page: string }) {
  const { ask, openSession } = useServices();
  const [tried] = useState(() => triedBuild(openSession, page));
  const {
    data: build,
    isSuccess,
    errorUpdateCount,
  } = useQuery(buildQuery(ask, page));
  // Whether it did not answer since the page was missed. Coming back is a reason of its own.
  const away = errorUpdateCount > 0;
  const again = isSuccess && (away || (tried !== undefined && tried !== build));
  useEffect(() => {
    if (!again) return;
    keepTried(openSession, page, build);
    window.location.reload();
  }, [again, openSession, page, build]);
  if (again || (!isSuccess && !away))
    return <Awaited label="Loading the page" />;
  // Where the browser keeps nothing for the tab, it was not loaded again.
  const failed =
    tried === undefined
      ? "This page could not be loaded."
      : "This page could not be loaded, and loading it again did not help.";
  return (
    <CannotLoad
      why={
        isSuccess
          ? failed
          : "The control room does not answer right now, and this page opens by itself as soon as it does."
      }
    />
  );
}
