/** Things a person does that count as "still using the app". */
export const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;

/** How long until an idle session is signed out, in ms (never below zero). */
export function msUntilIdleSignOut(lastActivityMs: number, nowMs: number, minutes: number): number {
  return Math.max(0, lastActivityMs + minutes * 60_000 - nowMs);
}

/** Clamp the practice setting to a sensible range; 15 minutes when it's missing. */
export function idleMinutes(setting: number | null | undefined): number {
  if (!setting || !Number.isFinite(setting)) return 15;
  return Math.min(240, Math.max(5, Math.round(setting)));
}
