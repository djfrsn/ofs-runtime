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
import type { PageEntry, PageModule, PageProps } from "../pages/registry.ts";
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

/** The title of what is shown, with what a page has beside it, over the rest. */
const Titled = (props: {
  readonly title: string;
  readonly page?: PageModule | undefined;
  readonly children: ReactNode;
}) => {
  const { title, page: { about = "", Action } = {}, children } = props;
  return (
    <Stack gap="large">
      <div className="shell-page-head">
        <div className="shell-page-head-words">
          <Heading level={1} look="page" text={title} />
          <Text look="lead" text={about} />
        </div>
        {Action !== undefined && <Action />}
      </div>
      {children}
    </Stack>
  );
};

/** The code of a page that is built: asked for once, by whichever part of the frame is first. */
export const pageCode = (entry: PageEntry) => ({
  queryKey: ["page", entry.id, entry.of ?? "list"],
  queryFn: entry.load,
});

/** The page that is built for what is shown; a task has one of its own, and else its list's. */
export function entryOf(
  shown: Shown,
  pages: readonly PageEntry[],
): PageEntry | undefined {
  if (shown.kind !== "page") return undefined;
  const at = pages.filter(({ id }) => id === shown.page);
  return (
    (shown.task !== undefined && at.find(({ of }) => of !== undefined)) ||
    at.find(({ of }) => of === undefined)
  );
}

/** A page that is built. Its code comes from the server when it is first opened, and is kept. */
function BuiltPage(props: {
  readonly title: string;
  readonly entry: PageEntry;
  readonly at: PageProps;
}) {
  const { title, entry, at } = props;
  const { data, isError } = useQuery(pageCode(entry));
  const body = (
    <>
      {data !== undefined && (
        <data.Page factory={at.factory} task={at.task} event={at.event} />
      )}
      {data === undefined && !isError && <Awaited label="Loading the page" />}
      {data === undefined && isError && (
        <Unavailable
          what="This page could not be loaded."
          next="Reload it in the browser. If the server has stopped, start it again first."
          action={<Command command="ofs ui --next" />}
        />
      )}
    </>
  );
  // The page of one task names the task itself, under the way back to the list.
  if (entry.of === "task") return body;
  return (
    <Titled title={title} page={data}>
      {body}
    </Titled>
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

/** What is shown where no page is built. */
function bodyOf(shown: Shown): ReactNode {
  switch (shown.kind) {
    case "page":
      return <NotBuilt page={shown.page} event={shown.event} />;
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

export function PageArea(props: {
  readonly shown: Shown;
  readonly pages: readonly PageEntry[];
}) {
  const { shown, pages } = props;
  const title = titleOf(shown);
  const entry = entryOf(shown, pages);
  if (shown.kind === "page" && entry !== undefined)
    return (
      <BuiltPage
        key={`${entry.id}/${entry.of ?? "list"}`}
        title={title}
        entry={entry}
        at={shown}
      />
    );
  return <Titled title={title}>{bodyOf(shown)}</Titled>;
}
