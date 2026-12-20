/**
 * The default port of `ofs ui`. It is a module of its own so that the command can name it in its
 * help text without loading the server: registering a command imports nothing of its
 * implementation (decision D-start-1).
 */
export const DEFAULT_UI_PORT = 7419;
