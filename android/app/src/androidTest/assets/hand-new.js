(() => {
  // ../soltar-wt/android/web/native.js
  var waiting = /* @__PURE__ */ new Map();
  var listeners = /* @__PURE__ */ new Set();
  var last = 0;
  function tell(order, how) {
    const id = ++last;
    return new Promise((done, failed) => {
      waiting.set(id, { done, failed });
      android.postMessage(JSON.stringify({ ...how, id, do: order }));
    });
  }
  var listen = (listener) => void listeners.add(listener);
  android.onmessage = ({ data }) => {
    const said = JSON.parse(data);
    if ("event" in said) return listeners.forEach((listener) => listener(said));
    const { done, failed } = waiting.get(said.id) ?? {};
    waiting.delete(said.id);
    if ("error" in said) failed == null ? void 0 : failed(new Error(said.error));
    else done == null ? void 0 : done(said.ok);
  };

  // ../soltar-wt/android/web/scratch.js
  var FRESH = 100;
  function createScratch(playing, at) {
    let held = false;
    let disc = null;
    let session = 0;
    let last2 = 0;
    let asking = 0;
    const over = () => {
      if (held) session++;
      held = false;
      disc = null;
    };
    listen((told) => {
      if (told.event !== "scratch" || !disc) return;
      if (told.on) disc = { at: told.at, rate: told.rate, since: performance.now(), tape: told.tape ?? NaN };
      else if (!asking) over();
    });
    return {
      /** The case is open and the disc in it plays, or no longer: a grab after it is heard at once. @param {boolean} on */
      ready: (on) => void tell("ready", { on }).catch(() => {
      }),
      grab() {
        if (held || !playing()) return false;
        held = true;
        disc ?? (disc = { at: at(), rate: 0, since: performance.now(), tape: NaN });
        const mine = asking = ++last2;
        const answered = () => {
          if (asking !== mine) return false;
          asking = 0;
          return true;
        };
        tell("grab").then(answered, () => {
          if (answered()) over();
        });
        return true;
      },
      /** @param {number} deltaSeconds @param {number} atMilliseconds */
      turn(deltaSeconds, atMilliseconds) {
        if (held && Number.isFinite(deltaSeconds) && Number.isFinite(atMilliseconds)) tell("turn", { by: deltaSeconds, at: atMilliseconds }).catch(() => {
        });
      },
      /** @param {boolean} [still] it is not thrown */
      release(still = false) {
        if (held) tell("release", { still }).catch(over);
        held = false;
      },
      /** Where the disc is, as it is heard, while it is not simply playing. */
      place() {
        if (!disc) return { session };
        const since = disc.rate * Math.min(FRESH, performance.now() - disc.since) / 1e3;
        return { at: Math.max(0, disc.at + since), tapeAt: disc.tape + since, rate: disc.rate, scratching: true, session };
      }
    };
  }

  // <stdin>
  var hand = createScratch(() => true, () => 1);
  window.hand = hand;
  addEventListener("blur", () => hand.release());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hand.release();
  });
  window.onerror = (e) => {
    window.failed = String(e);
  };
})();
