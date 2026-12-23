/**
 * Self-improvement of one factory, as the runtime has it today: the proposals a person has started,
 * those that wait for an answer first, what repeats in the factory's log, and one proposal on a
 * page of its own (`/<factory>/improvement/<proposal>`). It reads and changes nothing. Where a
 * person would act it shows the command, or a control that is off until the control room can do it.
 */
import type { Crumb, PageProps } from "../registry.ts";
import { ListPage } from "./list.tsx";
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
    { label: proposal },
  ];
}

export function Page({ factory, rest = HERE }: PageProps) {
  const [proposal] = rest;
  return proposal === undefined ? (
    <ListPage factory={factory} title={TITLE} />
  ) : (
    <ProposalPage factory={factory} id={proposal} back={TITLE} />
  );
}
