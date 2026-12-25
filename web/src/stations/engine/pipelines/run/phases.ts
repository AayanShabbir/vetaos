import type { DeckTone } from '../../../../components/deck';
import type { EventTone, Phase } from './runModel';

/** One word and one tone for each state. Red is for a failure only: a blocked task is steel. */
export const PHASE: Record<Phase, { word: string; tone: DeckTone }> = {
  waiting: { word: 'Not started', tone: 'idle' },
  queued: { word: 'Can start', tone: 'idle' },
  running: { word: 'Running', tone: 'run' },
  approval: { word: 'Waits for you', tone: 'wait' },
  ready: { word: 'Ready', tone: 'idle' },
  done: { word: 'Done', tone: 'ok' },
  blocked: { word: 'Blocked', tone: 'idle' },
  failed: { word: 'Failed', tone: 'fail' },
  unknown: { word: 'Not known', tone: 'idle' },
};

/** The mark before a line of the log. Only a failure is red; a warning is steel with its own shape. */
export const EVENT_MARK: Record<EventTone, string> = {
  step: '',
  done: '',
  approval: '◆ ',
  warn: '△ ',
  fail: '▲ ',
};
