/**
 * What stands in the page area: the title, and the page that is registered for the address
 * (`pages/registry.ts`), or where to find in `ofs ui` what will be here. It names no page itself.
 */
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Command } from "../kit/command.tsx";
import { Empty, LoadingWord, Unavailable } from "../kit/data-state.tsx";
import { Stack } from "../kit/layout.tsx";
import { Link } from "../kit/link.tsx";
import { Heading, Text } from "../kit/text.tsx";
import { NOT_BUILT } from "../pages/not-built.ts";
import type { PageEntry, PageProps } from "../pages/registry.ts";
import { homeAddress, type PageId } from "./address.ts";
import { OWN_PAGES, type PluginPage } from "./navigation.ts";

/** What there is to show at an address. */
export type Shown =
  | (PageProps & { readonly kind: "page"; readonly page: PageId })
  | { readonly kind: "view"; readonly view: PluginPage }
  | { readonly kind: "loading" }
  /** The server has not answered since the page was opened. */
  | { readonly kind: "unavailable" }
  | { readonly kind: "no-factory" }
  /** `home` is a factory the reader can go to. */
  | { readonly kind: "not-found"; readonly home: string | undefined };

/** The name of what is shown: the page's heading, the end of the top bar, the window's title. */
export function titleOf(shown: Shown): string {
  switch (shown.kind) {
    case "page":
      if (shown.task !== undefined) return `Task ${shown.task}`;
      return OWN_PAGES.find(({ id }) => id === shown.page)?.label ?? shown.page;
    case "view":
      return shown.view.title;
    case "loading":
      return "Loading";
    case "unavailable":
      return "Unavailable";
    case "no-factory":
      return "No factory";
    case "not-found":
      return "Not found";
  }
}

const Awaited = (props: { readonly label: string }) => (
  <div role="status">
    <LoadingWord label={props.label} />
  </div>
);

/** A page that is built. Its code comes from the server when it is first opened, and is kept. */
function BuiltPage(props: {
  readonly entry: PageEntry;
  readonly at: PageProps;
}) {
  const { entry, at } = props;
  const { data, isError } = useQuery({
    queryKey: ["page", entry.id],
    queryFn: entry.load,
  });
  if (data !== undefined)
    return <data.Page factory={at.factory} task={at.task} event={at.event} />;
  if (!isError) return <Awaited label="Loading the page" />;
  return (
    <Unavailable
      what="This page could not be loaded."
      next="Reload it in the browser. If the server has stopped, start it again first."
      action={<Command command="ofs ui --next" />}
    />
  );
}

function NotBuilt(props: {
  readonly page: PageId;
  readonly event: string | undefined;
}) {
  const { next, command } = NOT_BUILT[props.page];
  return (
    <>
      {props.event !== undefined && <Text text={`Event ${props.event}`} />}
      <Empty
        what="This page of the new control room is not built yet."
        next={next}
        action={command !== undefined && <Command command={command} />}
      />
    </>
  );
}

function bodyOf(shown: Shown, pages: readonly PageEntry[]): ReactNode {
  switch (shown.kind) {
    case "page": {
      const entry = pages.find(({ id }) => id === shown.page);
      return entry === undefined ? (
        <NotBuilt page={shown.page} event={shown.event} />
      ) : (
        <BuiltPage key={entry.id} entry={entry} at={shown} />
      );
    }
    case "view":
      return (
        <Empty
          what="The views of plugins are not drawn here yet."
          next={`This is the place of ${shown.view.id}.`}
        />
      );
    case "loading":
      return <Awaited label="Loading the factories" />;
    case "unavailable":
      return (
        <Unavailable
          what="The control room's server does not answer."
          next="The page asks again by itself. If the server has stopped, start it again."
          action={<Command command="ofs ui --next" />}
        />
      );
    case "no-factory":
      return (
        <Empty
          what="No factory is registered on this machine."
          next="Register one in your terminal. It appears here by itself."
          action={<Command command="ofs register path/to/factory" />}
        />
      );
    case "not-found":
      return (
        <Empty
          what="There is no page at this address."
          next="Its factory may no longer be registered, or the address has a mistake in it."
          action={
            shown.home !== undefined && (
              <Link
                text="Open the dashboard"
                to={{ kind: "inside", path: homeAddress(shown.home) }}
              />
            )
          }
        />
      );
  }
}

export const PageArea = (props: {
  readonly shown: Shown;
  readonly pages: readonly PageEntry[];
}) => (
  <Stack gap="large">
    <Heading level={1} look="page" text={titleOf(props.shown)} />
    {bodyOf(props.shown, props.pages)}
  </Stack>
);
