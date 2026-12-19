/**
 * Zod compiles a fast parser with `new Function` when it may, and probes for that when a schema
 * is made. The page's policy allows no eval, so the browser reports even the caught probe as a
 * violation. This turns compiling off; `main.tsx` imports it first, before any module makes a
 * schema.
 */
import { z } from "zod";

z.config({ jitless: true });
