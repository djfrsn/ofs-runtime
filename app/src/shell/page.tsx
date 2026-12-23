/**
 * What stands in the page area: the title, and the page that is registered for the address
 * (`pages/registry.ts`), or where to find in `ofs ui` what will be here. It names no page itself.
 */
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useLayoutEffect, useState } from "react";
import { PluginPagePlace } from "../contributions/places.tsx";
import { ButtonLink } from "../kit/button.tsx";
import { Command } from "../kit/command.tsx";
import { Empty, LoadingWord, Unavailable } from "../kit/data-state.tsx";
import { Stack } from "../kit/layout.tsx";
import { Link } from "../kit/link.tsx";
import { Heading, Text } from "../kit/text.tsx";
import { NOT_BUILT } from "../pages/not-built.ts";
import type {
  Crumb,
  PageEntry,
  PageModule,
  PageProps,
} from "../pages/registry.ts";
import { homeAddress, type PageId } from "./address.ts";
import { OWN_PAGES, type PluginPage } from "./navigation.ts";

/** What there is to show at an address. */
export type Shown =
  | (PageProps & { readonly kind: "page"; readonly page: PageId })
  | {
      readonly kind: "view";
      readonly view: PluginPage;
      readonly factory: string;
    }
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

/**
 * Further parts of an address name a place only on a page that has places of its own: on any
 * other page there is nothing at such an address.
 */
export function placed(
  shown: Shown,
  pages: readonly PageEntry[],
  home: string | undefined,
): Shown {
  if (shown.kind !== "page" || (shown.rest ?? []).length === 0) return shown;
  const takes = pages.some(({ id, places }) => id === shown.page && places);
  return takes ? shown : { kind: "not-found", home };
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

/** The code of a built page, which comes from the server when it is first opened, and is kept. */
const moduleQuery = (entry: PageEntry) => ({
  queryKey: ["page", entry.id, entry.of ?? "whole"],
  queryFn: entry.load,
});

/** No steps: the frame names the page itself. */
const NO_CRUMBS: readonly Crumb[] = [];

const NO_STEPS = () => NO_CRUMBS;

/** The page that is built for what is shown; a task has one of its own, and else its list's. */
function entryOf(shown: Shown, pages: readonly PageEntry[]) {
  if (shown.kind !== "page") return undefined;
  const at = pages.filter(({ id }) => id === shown.page);
  return (
    (shown.task !== undefined && at.find(({ of }) => of !== undefined)) ||
    at.find(({ of }) => of === undefined)
  );
}

/** What the frame takes from a page: the steps of where the reader is, at each drawing of it. */
type GiveCrumbs = (crumbs: readonly Crumb[]) => void;

const sameSteps = (a: readonly Crumb[], b: readonly Crumb[]) =>
  a.length === b.length &&
  a.every((step, at) => step.label === b[at]?.label && step.to === b[at]?.to);

/**
 * The steps the page that is drawn gives, and where it gives them. Steps that say what the last
 * ones said change nothing, so a page may make them anew at every drawing.
 */
export function useGivenCrumbs(): [readonly Crumb[], GiveCrumbs] {
  const [crumbs, setCrumbs] = useState(NO_CRUMBS);
  const give = useCallback<GiveCrumbs>(
    (next) => setCrumbs((last) => (sameSteps(last, next) ? last : next)),
    [],
  );
  return [crumbs, give];
}

/** The name of the window: the last step of a page that gives steps, and else the page's name. */
export const namedBy = (crumbs: readonly Crumb[], title: string) =>
  crumbs.at(-1)?.label ?? title;

/**
 * A page whose code is here. Its steps are asked for at every drawing and never under a condition,
 * so a page may read for them what it reads for itself; they go to the frame before anything is
 * painted. With steps of its own the page draws its own title, and the frame none.
 */
function LoadedPage(props: {
  readonly title: string;
  readonly entry: PageEntry;
  readonly module: PageModule;
  readonly at: PageProps;
  readonly give: GiveCrumbs;
}) {
  const { title, entry, module, at, give } = props;
  const steps = (module.crumbs ?? NO_STEPS)(at);
  useLayoutEffect(() => give(steps));
  useLayoutEffect(() => () => give(NO_CRUMBS), [give]);
  const page = (
    <module.Page
      factory={at.factory}
      task={at.task}
      event={at.event}
      rest={at.rest}
    />
  );
  if (module.fill === true)
    return (
      <div className="shell-fill">
        <h1 className="shell-fill-title">{title}</h1>
        {page}
      </div>
    );
  if (entry.bare || steps.length > 0) return page;
  return (
    <Titled title={title} page={module}>
      {page}
    </Titled>
  );
}

/** A page that is built: its code is fetched, and then it is drawn. */
function BuiltPage(props: {
  readonly title: string;
  readonly entry: PageEntry;
  readonly at: PageProps;
  readonly give: GiveCrumbs;
}) {
  const { title, entry, at, give } = props;
  const { data, isError } = useQuery(moduleQuery(entry));
  if (data !== undefined)
    return (
      <LoadedPage
        title={title}
        entry={entry}
        module={data}
        at={at}
        give={give}
      />
    );
  return (
    <Titled title={title}>
      {!isError && <Awaited label="Loading the page" />}
      {isError && (
        <Unavailable
          what="This page could not be loaded."
          next="Reload it in the browser. If the server has stopped, start it again first."
          action={<Command command="ofs ui --next" />}
        />
      )}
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
      return <PluginPagePlace factory={shown.factory} view={shown.view.id} />;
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
          next="Set one up here, or register its folder in your terminal. It appears here by itself."
          action={
            <>
              <ButtonLink
                look="primary"
                text="Set up a factory"
                to={{ kind: "inside", path: "/setup" }}
              />
              <Command command="ofs register path/to/factory" />
            </>
          }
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
  /** Takes the steps a built page gives for where the reader is; none when it gives none. */
  readonly onCrumbs: GiveCrumbs;
}) {
  const { shown, pages, onCrumbs } = props;
  const title = titleOf(shown);
  const entry = entryOf(shown, pages);
  if (shown.kind === "page" && entry !== undefined)
    return (
      <BuiltPage
        key={`${entry.id}/${entry.of ?? "whole"}`}
        title={title}
        entry={entry}
        at={shown}
        give={onCrumbs}
      />
    );
  return <Titled title={title}>{bodyOf(shown)}</Titled>;
}
