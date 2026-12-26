/** What part of the time in `spans` is in files that `known` has no time of, in percent. */
export function unknownShare(
  spans: readonly { readonly name: string; readonly seconds: number }[],
  known: Readonly<Record<string, number>>,
): number;
