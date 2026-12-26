/**
 * What stands in the page area: the title, and the page that is registered for the address
 * (`pages/registry.ts`), or where else to find what will be here. It names no page itself.
 */
import { useQuery } from "@tanstack/react-query";
import {
  type ComponentType,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useState,
} from "react";
import { PluginPagePlace } from "../contributions/places.tsx";
import { ButtonLink } from "../kit/button.tsx";
import { Command } from "../kit/command.tsx";
import { Empty } from "../kit/data-state.tsx";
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
import { switchAddress } from "./experimental.ts";
import { nameOfPage, type PluginPage } from "./navigation.ts";
import {
  Awaited,
  CannotLoad,
  PageMissing,
  useForgetTry,
} from "./page-missing.tsx";

/** What there is to show at an address. */
export type Shown =
  | (PageProps & { readonly kind: "page"; readonly page: PageId })
  | {
      readonly kind: "view";
      readonly view: PluginPage;
      readonly factory: string;
    }
  /** The page of an experimental feature, while those are switched off (`experimental.ts`). */
  | {
      readonly kind: "switched-off";
      readonly page: PageId;
      readonly factory: string;
    }
  | { readonly kind: "loading" }
  /** The server has not answered since the page was opened. */
  | { readonly kind: "unavailable" }
  | { readonly kind: "no-factory" }
  /** `home` is a factory the reader can go to. */
  | { readonly kind: "not-found"; readonly home: string | undefined };

/**
 * The name of what is shown: the page's heading, the end of the top bar, the window's title. A task
 * goes by the name a list gave it, where `named` knows one.
 */
export function titleOf(
  shown: Shown,
  named: (task: string) => string | undefined,
): string {
  switch (shown.kind) {
    case "page":
      if (shown.task !== undefined)
        return named(shown.task) ?? `Task ${shown.task}`;
      return nameOfPage(shown.page);
    case "switched-off":
      return nameOfPage(shown.page);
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

/** The title of what is shown, with what a page has beside it, over the rest. */
const Titled = (props: {
  readonly title: string;
  readonly page?: PageModule | undefined;
  readonly children: ReactNode;
}) => {
  const { title, page: { about = "", About, Action } = {}, children } = props;
  return (
    <Stack gap="large">
      <div className="shell-page-head">
        <div className="shell-page-head-words">
          <Heading level={1} look="page" text={title} />
          {About === undefined ? <Text look="lead" text={about} /> : <About />}
        </div>
        {Action !== undefined && <Action />}
      </div>
      {children}
    </Stack>
  );
};

/** A built page among the others: that of one task has the id of the list, and another name. */
const nameOf = (entry: PageEntry) => `${entry.id}/${entry.of ?? "whole"}`;

/**
 * The code of a built page, which comes from the server when it is first opened, and is kept. While
 * the page is shown it is asked for once: a file of a build that is gone never comes, and
 * `PageMissing` finds out what to do.
 */
const moduleQuery = (entry: PageEntry) => ({
  queryKey: ["page", nameOf(entry)],
  queryFn: entry.load,
  retry: false,
  refetchOnWindowFocus: false,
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

/** What a page has in the top bar; undefined for a page that has nothing there. */
type GiveTop = (top: ComponentType | undefined) => void;

/** What the page that is drawn has in the top bar, and where it gives it. */
export function useGivenTop(): [ReactNode, GiveTop] {
  const [Top, setTop] = useState<ComponentType>();
  // A component is a function, which React would else call as the way to the next state.
  const give = useCallback<GiveTop>((next) => setTop(() => next), []);
  const own = Top !== undefined && <Top />;
  return [own, give];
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
  readonly giveTop: GiveTop;
}) {
  const { title, entry, module, at, give, giveTop } = props;
  const steps = (module.crumbs ?? NO_STEPS)(at);
  useLayoutEffect(() => give(steps));
  useLayoutEffect(() => () => give(NO_CRUMBS), [give]);
  const { Top } = module;
  useLayoutEffect(() => {
    giveTop(Top);
    return () => giveTop(undefined);
  }, [giveTop, Top]);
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
  readonly giveTop: GiveTop;
}) {
  const { title, entry, at, give, giveTop } = props;
  const { data, isError } = useQuery(moduleQuery(entry));
  useForgetTry(nameOf(entry), data !== undefined);
  if (data !== undefined)
    return (
      <LoadedPage
        title={title}
        entry={entry}
        module={data}
        at={at}
        give={give}
        giveTop={giveTop}
      />
    );
  return (
    <Titled title={title}>
      {isError ? (
        <PageMissing page={nameOf(entry)} />
      ) : (
        <Awaited label="Loading the page" />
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
        what="This page of the control room is not built yet."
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
    case "switched-off":
      return (
        <Empty
          what="Experimental, switched off"
          action={
            <Link
              text="Experimental settings"
              to={{
                kind: "inside",
                path: switchAddress(shown.factory),
              }}
            />
          }
        />
      );
    case "loading":
      return <Awaited label="Loading the factories" />;
    case "unavailable":
      return (
        <CannotLoad why="The control room's server does not answer, and this page opens by itself as soon as it does." />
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
  /** The name of what is shown (`titleOf`). */
  readonly title: string;
  readonly pages: readonly PageEntry[];
  /** Takes the steps a built page gives for where the reader is; none when it gives none. */
  readonly onCrumbs: GiveCrumbs;
  /** Takes what a built page has in the top bar. */
  readonly onTop: GiveTop;
}) {
  const { shown, title, pages, onCrumbs, onTop } = props;
  const entry = entryOf(shown, pages);
  if (shown.kind === "page" && entry !== undefined)
    return (
      <BuiltPage
        key={nameOf(entry)}
        title={title}
        entry={entry}
        at={shown}
        give={onCrumbs}
        giveTop={onTop}
      />
    );
  return <Titled title={title}>{bodyOf(shown)}</Titled>;
}
