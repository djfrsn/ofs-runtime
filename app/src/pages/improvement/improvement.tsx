/**
 * Self-improvement of one factory, as the runtime has it today: the proposals a person has started,
 * those that wait for an answer first, what repeats in the factory's log, and one proposal on a
 * page of its own (`/<factory>/improvement/<proposal>`), where a person answers it. A proposal is
 * started by a command, which the page shows. `/<factory>/improvement/new` is the form of a new loop.
 */
import type { Crumb, PageProps } from "../registry.ts";
import { AskedPage } from "./asked.tsx";
import { ListPage } from "./list.tsx";
import { NEW_LOOP } from "./loop-link.tsx";
import { NewLoop } from "./new-loop.tsx";
import { ProposalPage } from "./proposal.tsx";
import { pageAddress } from "../../shell/address.ts";

const TITLE = "Self-improvement";

/** No part after the page in the address: the page itself. */
const HERE: readonly string[] = [];

/** Where the reader is: the page, and the proposal that is open on it. */
export function crumbs({ factory, rest = HERE }: PageProps): readonly Crumb[] {
  const [proposal] = rest;
  if (proposal === undefined) return [{ label: TITLE }];
  return [
    { label: TITLE, to: pageAddress(factory, "improvement") },
    { label: proposal === NEW_LOOP ? "New loop" : proposal },
  ];
}

export function Page({ factory, rest = HERE }: PageProps) {
  const [proposal] = rest;
  if (proposal === undefined)
    return <ListPage factory={factory} title={TITLE} />;
  if (proposal === NEW_LOOP) return <NewLoop factory={factory} back={TITLE} />;
  // A proposal that is a task goes by the task's id; a record of an older version by its own.
  const One = proposal.startsWith("t-") ? AskedPage : ProposalPage;
  return <One factory={factory} id={proposal} back={TITLE} />;
}
