/** Milliseconds. The same values as the `--move-*` variables in motion.css. */
export const MOVE = {
  /** Answer to a press or a hover. */
  snap: 80,
  /** A line or a panel edge draws. */
  draw: 240,
  /** A screen's panels open, `step` apart, once a session for each screen. */
  assemble: 420,
  step: 30,
  /** A gauge or a number moves to its new value. */
  settle: 400,
  /** Glitch, once, when a value breaks. */
  cut: 180,
} as const;
