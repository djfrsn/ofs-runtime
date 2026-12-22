/**
 * Where `/` leads: to the dashboard of the first factory, or, with the hash of an old address, to
 * the address that has taken its place.
 */
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { type Named, ownerQuery } from "../data/reads.ts";
import { newAddress, pageAddress, readOldAddress } from "./address.ts";
import { useServices } from "./services.ts";

type Lead =
  /** To an address of the control room, or to the workbench, which is outside the frame. */
  | { readonly kind: "to"; readonly address: string; readonly outside: boolean }
  /** What it names is not known yet. */
  | { readonly kind: "reading" }
  | { readonly kind: "nowhere" };

const NOWHERE: Lead = { kind: "nowhere" };
const to = (address: string): Lead => ({ kind: "to", address, outside: false });

/** What an old address names, when it must be asked for to know its factory. */
function askedOf(hash: string): Named | undefined {
  const old = readOldAddress(hash);
  return old?.kind === "page" && old.factory === undefined ? old.of : undefined;
}

/** `owner` is the factory of what the hash names: undefined until it is known, null for none. */
export function leadOf(
  hash: string,
  first: string,
  owner: string | null | undefined,
): Lead {
  if (hash === "") return to(pageAddress(first, "dashboard"));
  const old = readOldAddress(hash);
  if (old === undefined) return NOWHERE;
  if (old.kind === "workbench")
    return { kind: "to", address: "/workbench", outside: true };
  if (old.factory !== undefined) return to(newAddress(old, old.factory));
  if (old.of === undefined) return to(newAddress(old, first));
  if (owner === undefined) return { kind: "reading" };
  return owner === null ? NOWHERE : to(newAddress(old, owner));
}

/**
 * Goes where the start leads, and says what to show until then. `hash` is undefined at any other
 * address, and `first` until the factories are known.
 */
export function useStart(
  hash: string | undefined,
  first: string | undefined,
): "reading" | "nowhere" | "unavailable" {
  const { ask, addresses } = useServices();
  const asked = hash === undefined ? undefined : askedOf(hash);
  const owner = useQuery({
    ...ownerQuery(ask, asked ?? { kind: "tasks", ids: [] }),
    enabled: asked !== undefined,
  });
  const lead =
    hash === undefined || first === undefined
      ? undefined
      : leadOf(hash, first, owner.data);
  const address = lead?.kind === "to" ? lead.address : undefined;
  const outside = lead?.kind === "to" && lead.outside;
  useEffect(() => {
    if (address === undefined) return;
    if (outside) addresses.leave(address);
    else addresses.replace(address);
  }, [address, outside, addresses]);
  if (lead?.kind === "nowhere") return "nowhere";
  // Asked and still not known: it failed. That holds while it is asked again, when `isError` does not.
  const failed = owner.isFetched && owner.data === undefined;
  return asked !== undefined && failed ? "unavailable" : "reading";
}
