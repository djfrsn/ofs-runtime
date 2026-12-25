/** What the control room's server is given, and what it gives back (`src/app/server/server.ts`). */
import type { AddressInfo } from "node:net";
import type { ReadHome } from "../../runtime/read.js";

export interface UiServerOptions {
  home: ReadHome;
  /** Default `DEFAULT_UI_PORT` (`port.ts`); 0 picks a free port. */
  port?: number;
  /** Folder of the built page (`index.html`, scripts, styles). Default: the one built from `app/`. */
  webRoot?: string;
  /**
   * The person's own theme (`ofs ui --theme`), served at `/theme.css` and read on every request.
   * Without one, `/theme.css` is an empty stylesheet.
   */
  themeFile?: string;
  /** Clock in ms. Default: the home's clock. */
  now?: () => number;
  /** Minutes east of UTC for "today". Default: this machine's zone. */
  offsetMinutes?: () => number;
  /** How often the live stream checks the logs. Default 500 ms. */
  pollMs?: number;
  /**
   * Hands an address to the program this machine has for it, and says whether that worked. Default:
   * the system's own opener (`src/proof/open.ts`); a test gives one that opens nothing.
   */
  openAddress?: (address: string) => Promise<boolean>;
}

export interface UiServer {
  port: number;
  /** The page's address: `http://127.0.0.1:<port>/` on loopback. */
  url: string;
  /** Every address listened on. */
  addresses(): AddressInfo[];
  close(): Promise<void>;
}
