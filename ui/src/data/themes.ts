/**
 * The themes the server offers (`GET /api/themes`): the built-in ones, and the person's own
 * (`ofs ui --theme`) as the default when one was given. Read once, when the page starts.
 */
import { z } from "zod";
import type { ThemesResponse } from "../../../src/ui/server/api-types.ts";
import { BUILT_IN_LIST, type ThemeList } from "../theme/themes.ts";
import { type Fetcher, getParsed } from "./api.ts";

const themeIdSchema = z.enum(["default", "terminal", "soft", "custom"]);

const themesSchema: z.ZodType<ThemesResponse> = z.object({
  themes: z.array(z.object({ id: themeIdSchema, label: z.string() })),
  default: themeIdSchema,
});

/** The server's list of themes, or the built-in list when the request fails. */
export async function loadThemes(fetcher: Fetcher): Promise<ThemeList> {
  try {
    return await getParsed(fetcher, "/api/themes", themesSchema);
  } catch {
    return BUILT_IN_LIST;
  }
}
