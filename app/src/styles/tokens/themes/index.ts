/** The built-in themes other than the default, which is the token files themselves. */
import { CATPPUCCIN } from "./catppuccin.ts";
import { DRACULA } from "./dracula.ts";
import { GITHUB } from "./github.ts";
import { GRUVBOX } from "./gruvbox.ts";
import { HARBOR } from "./harbor.ts";
import { NORD } from "./nord.ts";
import { ONE } from "./one.ts";
import type { Palette } from "./roles.ts";
import { ROSE_PINE } from "./rose-pine.ts";
import { SOLARIZED } from "./solarized.ts";
import { TOKYO_NIGHT } from "./tokyo-night.ts";

export const PALETTES: readonly Palette[] = [
  HARBOR,
  SOLARIZED,
  DRACULA,
  NORD,
  CATPPUCCIN,
  TOKYO_NIGHT,
  GRUVBOX,
  ONE,
  GITHUB,
  ROSE_PINE,
];
