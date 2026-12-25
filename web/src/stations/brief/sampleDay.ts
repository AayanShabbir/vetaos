import type { Source } from '../../components/deck';
import { schoolPlace, type Place } from '../inbox/asks';
import type { DayItem } from './day';

/**
 * SAMPLE. No store records when a thing was planned and when it was really done, so this day is
 * made up to show the graphic. It is always shown through Truth as a sample.
 */
export const SAMPLE_DAY_SOURCE: Source = {
  state: 'sample',
  asOf: null,
  reason: 'An example day. No store records start and end times yet.',
};

const LIFE: Place = { path: '/life' };
const SCHOOL = schoolPlace();
const FITNESS: Place = { path: '/fitness' };
const ENGINE: Place = { path: '/engine/pipelines' };

export const SAMPLE_DAY: readonly DayItem[] = [
  {
    id: 'you-1',
    side: 'you',
    title: 'Mail',
    plan: [7, 7.75],
    real: [7.05, 7.65],
    place: LIFE,
  },
  { id: 'you-2', side: 'you', title: 'TIDE-101', plan: [8.5, 9.5], real: [8.5, 9.5], place: SCHOOL },
  {
    id: 'you-3',
    side: 'you',
    title: 'MAPS-210',
    plan: [9.75, 11.25],
    real: [9.8, 11.25],
    place: SCHOOL,
  },
  {
    id: 'you-4',
    side: 'you',
    title: 'Lab',
    plan: [12.25, 13.25],
    real: [12.25, 13.3],
    place: SCHOOL,
  },
  {
    id: 'you-5',
    side: 'you',
    title: 'Fix rig',
    plan: null,
    real: [13.5, 14.5],
    place: LIFE,
  },
  {
    id: 'you-6',
    side: 'you',
    title: 'KITE-120',
    plan: [14.75, 15.75],
    real: [14.75, 15.75],
    place: SCHOOL,
  },
  {
    id: 'you-7',
    side: 'you',
    title: 'Study sheet',
    plan: [16, 17.5],
    real: [16.8, 18.6],
    place: SCHOOL,
  },
  { id: 'you-8', side: 'you', title: 'Gym', plan: [17.75, 19], real: [19, 19.6], place: FITNESS },
  { id: 'you-9', side: 'you', title: 'Lab report', plan: [19.5, 21], real: null, place: SCHOOL },
  {
    id: 'you-10',
    side: 'you',
    title: 'Wrap',
    plan: [22, 22.75],
    real: [22, 22.75],
    place: LIFE,
  },
  {
    id: 'run-1',
    side: 'agents',
    title: 'Goal',
    plan: [7.5, 8.25],
    real: [7.5, 8.2],
    place: ENGINE,
  },
  {
    id: 'run-2',
    side: 'agents',
    title: 'Compare libraries',
    plan: [8.5, 10.5],
    real: [8.5, 11.4],
    place: ENGINE,
  },
  {
    id: 'run-3',
    side: 'agents',
    title: 'Build the worker',
    plan: [10.75, 14],
    real: [11.6, 15.2],
    place: ENGINE,
  },
  {
    id: 'run-4',
    side: 'agents',
    title: 'Check it',
    plan: [14.25, 15.75],
    real: null,
    place: ENGINE,
  },
  {
    id: 'run-5',
    side: 'agents',
    title: 'Fix lint',
    plan: null,
    real: [16.2, 17.3],
    place: ENGINE,
  },
  {
    id: 'run-6',
    side: 'agents',
    title: 'Shell polish',
    plan: [17, 19],
    real: [17.5, 19.6],
    place: ENGINE,
  },
  {
    id: 'run-7',
    side: 'agents',
    title: 'Nightly index',
    plan: [20.5, 23.5],
    real: [20.5, 23.4],
    place: ENGINE,
  },
];

/** SAMPLE. Planned hours that were really done, in percent, for the two weeks before. Null was not recorded. */
export const SAMPLE_WEEKS = {
  you: [82, 74, 91, 66, 58, 100, 88, 79, null, 71, 85, 93, 64, 77],
  agents: [70, 88, 62, 95, 90, null, null, 81, 76, 59, 92, 84, 97, 73],
} as const satisfies Record<'you' | 'agents', readonly (number | null)[]>;
