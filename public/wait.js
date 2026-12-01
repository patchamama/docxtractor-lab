// A waiting indicator: a spinner and the time that has passed, so a slow step never looks frozen.
export function formatElapsed(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// h is the element helper of the page. The counter stops by itself once the element leaves the page.
export function waiting(h, text, { since = Date.now() } = {}) {
  const label = h('span', {}, text);
  const clock = h('span', { class: 'clock' }, formatElapsed(Date.now() - since));
  const element = h('p', { class: 'waiting', role: 'status' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), ' ', label, ' · ', clock);
  const created = Date.now();
  let attached = false;
  const timer = setInterval(() => {
    // The caller may insert the element late (after a slow request): only an element that was on the page and
    // left it stops the counter; one that never appears is dropped after five minutes.
    if (element.isConnected) attached = true;
    else if (attached || Date.now() - created > 5 * 60_000) return clearInterval(timer);
    clock.textContent = formatElapsed(Date.now() - since);
  }, 1000);
  element.setText = (value) => { label.textContent = value; };
  element.stop = () => { clearInterval(timer); element.classList.add('done'); };
  return element;
}

// Wraps a refresh so that a new call is ignored while the previous one is still running. A slow machine
// would otherwise get a queue of requests that keeps everything else waiting.
export function guardedRefresh(task) {
  let running = false;
  return async (...args) => {
    if (running) return undefined;
    running = true;
    try {
      return await task(...args);
    } finally {
      running = false;
    }
  };
}
