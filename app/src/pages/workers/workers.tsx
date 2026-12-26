/**
 * The workers of one factory, as its files define them: the list of them, and one worker on a
 * page of its own (`/<factory>/workers/<worker>`). It reads and changes nothing: a control of the
 * design that would change something is drawn off.
 */
import { workerName } from "../../kit/stage-words.ts";
import { pageAddress } from "../../shell/address.ts";
import type { Crumb, PageProps } from "../registry.ts";
import { DetailPage } from "./detail.tsx";
import { ListPage } from "./list.tsx";

const TITLE = "Workers";

/** No part after the page in the address: the page itself. */
const HERE: readonly string[] = [];

/** A shared worker's id has parts, which the address has one by one. */
const workerIn = (rest: readonly string[]) =>
  rest.length === 0 ? undefined : rest.join("/");

/** Where the reader is: the page, and the worker that is open on it. */
export function crumbs({ factory, rest = HERE }: PageProps): readonly Crumb[] {
  const worker = workerIn(rest);
  if (worker === undefined) return [{ label: TITLE }];
  return [
    { label: TITLE, to: pageAddress(factory, "workers") },
    { label: workerName(worker) },
  ];
}

export function Page({ factory, rest = HERE }: PageProps) {
  const worker = workerIn(rest);
  return worker === undefined ? (
    <ListPage factory={factory} title={TITLE} />
  ) : (
    <DetailPage factory={factory} id={worker} back={TITLE} />
  );
}
