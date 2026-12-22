/**
 * The theme is `data-theme` on the root: `default`, the values of the token files, or `custom`,
 * the person's own file (`ofs ui --next --theme`), which the server checks and serves at
 * `/theme.css`. A theme sets colours only (docs/design/language.md).
 */
import { z } from "zod";

/** What this page reads of `GET /api/themes` (`src/app/server/theme.ts`). */
const Themes = z.object({ default: z.enum(["default", "custom"]) });

/** Shows the theme the server names, or the page's own when it names none. */
export async function showTheme(
  root: Element,
  ask: (path: string) => Promise<Response>,
): Promise<void> {
  let theme: z.infer<typeof Themes>["default"] = "default";
  try {
    const reply = await ask("/api/themes");
    theme = Themes.parse(await reply.json()).default;
  } catch {
    // The page is whole without the person's colours.
  }
  root.setAttribute("data-theme", theme);
}
