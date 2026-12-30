/* The time of what moves by itself on the table. Every wait of a turn that plays alone is
 * asked for here, so the whole of it has one speed, can be hurried by a touch, and can be
 * stopped and walked through a frame at a time:
 *
 *   PlayFilm.hold()          stops the clock and every movement where it is
 *   await PlayFilm.step(16)  goes 16 ms on, doing what falls due on the way
 *   PlayFilm.roll()          lets it run again
 *
 * Movements are transitions and animations of the browser, which are functions of their own
 * time; held, that time is set by hand. */
window.PlayFilm = (() => {
  const root = document.getElementById("play-mat"),
    calm = matchMedia("(prefers-reduced-motion: reduce)");
  const waits = new Set();
  let speed = 1,
    held = false;

  // Those that end. What drifts for ever is not part of a step.
  const moving = () =>
    root.getAnimations({ subtree: true }).filter((one) => {
      const { iterations } = one.effect?.getComputedTiming() || {};
      return iterations !== Infinity;
    });

  function wait(ms) {
    return new Promise((resolve) => {
      const one = { left: ms / speed, resolve, timer: 0 };
      one.done = () => {
        clearTimeout(one.timer);
        if (waits.delete(one)) resolve();
      };
      waits.add(one);
      if (!held) one.timer = setTimeout(one.done, one.left);
    });
  }
  // The step that is on its way is over at once.
  function hurry() {
    for (const one of moving()) {
      try {
        one.finish();
      } catch {}
    }
    for (const one of [...waits]) one.done();
  }
  function hold() {
    held = true;
    for (const one of waits) clearTimeout(one.timer);
    for (const one of moving()) one.pause();
  }
  function roll() {
    held = false;
    for (const one of moving()) one.play();
    for (const one of waits) one.timer = setTimeout(one.done, one.left);
  }
  const breath = () => new Promise((resolve) => setTimeout(resolve));
  async function step(ms) {
    if (!held) hold();
    let left = ms;
    while (left > 0) {
      const next = Math.min(left, ...[...waits].map((one) => Math.max(0, one.left)));
      for (const one of moving()) {
        one.pause();
        one.currentTime = Number(one.currentTime || 0) + next;
      }
      for (const one of waits) one.left -= next;
      left -= next;
      const due = [...waits].filter((one) => one.left <= 0);
      for (const one of due) one.done();
      // What they started is there after a breath, and waits at its first frame.
      await breath();
      await breath();
      for (const one of moving()) if (one.playState === "running") one.pause();
      if (!due.length && !next) break;
    }
  }
  return {
    wait,
    hurry,
    hold,
    roll,
    step,
    moving,
    isCalm: () => calm.matches,
    get speed() {
      return speed;
    },
    set speed(to) {
      speed = to;
    },
    // How long a movement takes at the speed of now.
    ms: (time) => Math.round(time / speed),
  };
})();
