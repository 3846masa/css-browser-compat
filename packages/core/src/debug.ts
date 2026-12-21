/**
 * Minimal debug logger. Enable it with `DEBUG=css-browser-compat` (or a
 * pattern containing that name, e.g. `DEBUG=css-browser-compat:*`).
 *
 * It intentionally does not depend on the `debug` package: the core is also
 * bundled for linters, and a few lines are enough for the "we skipped
 * something we could not parse" messages.
 */
function isEnabled(): boolean {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return /(?:^|[\s,])css-browser-compat(?::[^\s,]*)?(?:[\s,]|$)/.test(env?.['DEBUG'] ?? '');
}

export function debug(message: string, ...details: unknown[]): void {
  if (!isEnabled()) {
    return;
  }
  console.debug(`[css-browser-compat] ${message}`, ...details);
}
