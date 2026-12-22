/**
 * What stands in the page area. The pages themselves are not built yet: each has its title, and says
 * where to find in `ofs ui` what will be here.
 */
import type { ReactNode } from "react";
import { Command } from "../kit/command.tsx";
import { Empty, LoadingWord, Unavailable } from "../kit/data-state.tsx";
import { Stack } from "../kit/layout.tsx";
import { Link } from "../kit/link.tsx";
import { Heading, Text } from "../kit/text.tsx";
import { type PageId, pageAddress } from "./address.ts";
import { OWN_PAGES, type PluginPage } from "./navigation.ts";

/** What there is to show at an address. */
export type Shown =
  | {
      readonly kind: "page";
      readonly page: PageId;
      readonly task?: string | undefined;
      readonly event?: string | undefined;
    }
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

/** Where to find today what this page will show. */
const TODAY = {
  dashboard: "The present control room has it on its first page, Overview.",
  inbox: "The present control room has it in Inbox.",
  tasks: "The present control room has it in Tasks.",
  blueprint: "The present control room has it in Map.",
  metrics: "The present control room has it in Numbers.",
  benchmarks: "The present control room has it in Measure.",
  improvement: "The present control room has it in Improve.",
  settings: "The settings of a factory are in its files.",
} satisfies Record<PageId, string>;

function bodyOf(shown: Shown): ReactNode {
  switch (shown.kind) {
    case "page":
      return (
        <>
          {shown.event !== undefined && <Text text={`Event ${shown.event}`} />}
          <Empty
            what="This page of the new control room is not built yet."
            next={TODAY[shown.page]}
            action={shown.page !== "settings" && <Command command="ofs ui" />}
          />
        </>
      );
    case "view":
      return (
        <Empty
          what="The views of plugins are not drawn here yet."
          next={`This is the place of ${shown.view.id}.`}
        />
      );
    case "loading":
      return (
        <div role="status">
          <LoadingWord label="Loading the factories" />
        </div>
      );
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
                to={{
                  kind: "inside",
                  path: pageAddress(shown.home, "dashboard"),
                }}
              />
            )
          }
        />
      );
  }
}

export const PageArea = ({ shown }: { readonly shown: Shown }) => (
  <Stack gap="large">
    <Heading level={1} look="page" text={titleOf(shown)} />
    {bodyOf(shown)}
  </Stack>
);
