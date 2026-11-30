/**
 * Runs a save and reports whether it worked. The error itself is shown by the mutation's
 * own error state on screen, so it mustn't also escape as an unhandled rejection.
 */
export async function attempt(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch {
    return false;
  }
}
