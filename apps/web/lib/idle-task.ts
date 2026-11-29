/**
 * Schedules non-critical background client work during browser idle periods
 * (with a bounded timer fallback) so critical initial paint and LCP are unblocked.
 */
export function scheduleIdleTask(task: () => void, fallbackTimeoutMs = 200): () => void {
  if (typeof window === 'undefined') return () => {};
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof win.requestIdleCallback === 'function') {
    const idleId = win.requestIdleCallback(task, { timeout: fallbackTimeoutMs });
    return () => {
      if (typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
    };
  }
  const timerId = window.setTimeout(task, fallbackTimeoutMs);
  return () => window.clearTimeout(timerId);
}
