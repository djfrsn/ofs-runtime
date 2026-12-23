/** A plugin, or a command about one, that the host refuses. Its message says why and what to do. */
export class PluginError extends Error {}

/**
 * Text from a plugin as a terminal may show it: every control, format and line-separator
 * character is replaced, so it can start no line and send no escape sequence.
 */
export function plain(text: string): string {
  return text.replaceAll(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "�");
}

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
