/** Watches a controller button while the drive is paused; the drive's own input is not polled then. */
export interface PauseButtonWatch {
  /** Starts or stops the watch. Each start needs the button released before a press counts. */
  setActive(active: boolean): void;
}

/** `pressed` returns null when the button cannot be read, which also calls for a fresh release. */
export function createPauseButtonWatch(
  pressed: () => boolean | null, onPress: () => void,
): PauseButtonWatch {
  let frame: number | null = null;
  let armed = false;
  function tick() {
    frame = requestAnimationFrame(tick);
    const down = pressed();
    const fire = down === true && armed;
    armed = down === false;
    if (fire) onPress();
  }
  return {
    setActive(active) {
      if (active === (frame !== null)) return;
      armed = false;
      if (active) frame = requestAnimationFrame(tick);
      else {
        cancelAnimationFrame(frame!);
        frame = null;
      }
    },
  };
}
