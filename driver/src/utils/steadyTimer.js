/**
 * setInterval for a page that may be hidden behind another tab.
 *
 * Browsers slow down the timers of a hidden tab to one tick per minute. Then the
 * ambulance stops and the backend thinks that the GPS is lost. Timers inside a
 * Web Worker are not slowed down, so the worker counts and this page does the work.
 *
 * Returns a function that stops the timer.
 */
export function steadyInterval(callback, milliseconds) {
  try {
    const code = `setInterval(() => postMessage(0), ${Number(milliseconds)})`;
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    const worker = new Worker(url);
    worker.onmessage = () => callback();
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    // Very old browser: use the normal timer
    const id = setInterval(callback, milliseconds);
    return () => clearInterval(id);
  }
}
