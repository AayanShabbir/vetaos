import { saveReducedMotion, systemPrefersReducedMotion } from '../hooks/useOptics';
import { readMotionLevel, setCalmMotion, type MotionLevel } from '../motion';
import { readSound, toggleMute } from '../sound';
import { registerActions, type NamedAction } from './namedActions';

const LEVELS: readonly string[] = ['full', 'calm', 'still'] satisfies MotionLevel[];

const mute: NamedAction = {
  name: 'sound.mute',
  label: () => (readSound().muted ? 'Turn the sound on' : 'Turn the sound off'),
  outside: false,
  run: () => void toggleMute(),
};

const motion: NamedAction = {
  name: 'motion.set',
  label: (level) => (level ? `Set motion to ${level}` : 'Set how much moves'),
  outside: false,
  blocked: (level) => {
    if (!LEVELS.includes(level)) return 'Say how much moves: full, calm or still.';
    if (level !== 'still' && systemPrefersReducedMotion()) {
      return 'Your computer asks for less motion, so this stays still. Change it in the system settings.';
    }
    return level === readMotionLevel() ? `Motion is already ${level}.` : null;
  },
  run: (level) => {
    // Still is the "Reduce motion" setting. The calm choice under it is kept for when it is turned off again.
    if (level !== 'still') setCalmMotion(level === 'calm');
    saveReducedMotion(level === 'still');
  },
};

/** Sound and motion belong to the whole app, not to a screen, so main.tsx registers them once. */
export const registerDeviceActions = () => registerActions([mute, motion]);
