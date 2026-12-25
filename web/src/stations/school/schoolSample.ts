import type { SchoolSample } from './model';

/**
 * Made-up numbers for the graphics that no store of the app feeds yet: due times, weights, hours of
 * work, exam topics and course plans. They belong to the example rows and are always shown as SAMPLE.
 */
export const SCHOOL_SAMPLE: SchoolSample = {
  facts: {
    'sch-1': { time: '17:00', weight: 3, hours: 1.5 },
    'sch-2': { time: '18:00', weight: 12, hours: 7 },
    'sch-3': { time: '12:00', weight: 5, hours: 1.5 },
    'sch-4': { time: '23:00', weight: 2, hours: 1 },
    'sch-5': { time: '23:00', weight: 10, hours: 7 },
    'sch-6': { time: '14:00', weight: 25, hours: 15, exam: true },
    'sch-7': { time: '23:59', weight: 4, hours: 2 },
  },
  exams: [
    {
      taskId: 'sch-6',
      topics: [
        { name: 'Kraken sightings', covered: true },
        { name: 'Sirens and songs', covered: true },
        { name: 'Sea serpents on maps', covered: true },
        { name: 'Selkie tales', covered: true },
        { name: 'Ghost ships', covered: false },
        { name: 'Whirlpools with names', covered: false },
        { name: 'Harbour spirits', covered: false },
        { name: 'How a monster is born', covered: false },
      ],
    },
  ],
  courses: [
    {
      id: 'TIDE-101',
      name: 'Tides for beginners',
      pieces: [
        { title: 'Harbour log 1', weight: 3, offset: -58, done: true },
        { title: 'Tide clock model', weight: 12, offset: -44, done: true },
        { title: 'Harbour log 2', weight: 3, offset: -30, done: true },
        { title: 'Exam 1', weight: 22, offset: -17, done: true },
        { title: 'Buoy sketches', weight: 5, offset: -2, done: false, taskId: 'sch-3' },
        { title: 'Harbour log 3', weight: 3, offset: -1, done: false, taskId: 'sch-1' },
        { title: 'Rock pool project', weight: 22, offset: 19, done: false, hours: 9 },
        { title: 'Final exam', weight: 30, offset: 33, done: false },
      ],
    },
    {
      id: 'KITE-120',
      name: 'Kite building',
      pieces: [
        { title: 'Paper kite', weight: 8, offset: -52, done: true },
        { title: 'Wind diary 1', weight: 2, offset: -36, done: true },
        { title: 'Delta kite', weight: 16, offset: -22, done: true },
        { title: 'Wind diary check', weight: 2, offset: 0, done: false, taskId: 'sch-4' },
        { title: 'Box kite build report', weight: 12, offset: 5, done: false, taskId: 'sch-2' },
        { title: 'Kite train', weight: 25, offset: 23, done: false, hours: 7 },
        { title: 'Flying day', weight: 35, offset: 36, done: false },
      ],
    },
    {
      id: 'MAPS-210',
      name: 'Maps of places that do not exist',
      pieces: [
        { title: 'Map 1', weight: 10, offset: -55, done: true },
        { title: 'Map 2', weight: 10, offset: -41, done: true },
        { title: 'Map 3', weight: 10, offset: -27, done: true },
        { title: 'Map 4', weight: 10, offset: -12, done: true },
        { title: 'Map 5: Isle of Nowhere', weight: 10, offset: 6, done: false, taskId: 'sch-5' },
        { title: 'Map 6', weight: 10, offset: 15, done: false, hours: 5 },
        { title: 'Atlas', weight: 40, offset: 31, done: false },
      ],
    },
    {
      id: 'MYTH-130',
      name: 'Monsters and how to read them',
      pieces: [
        { title: 'Giant essay', weight: 15, offset: -48, done: true },
        { title: 'Riddle test', weight: 6, offset: -20, done: true },
        { title: 'Exam 1: sea monsters', weight: 25, offset: 8, done: false, taskId: 'sch-6' },
        { title: 'Bestiary page', weight: 14, offset: 21, done: false, hours: 5 },
        { title: 'Final exam', weight: 36, offset: 34, done: false },
      ],
    },
  ],
  rules: {
    from: 9 * 60,
    to: 21 * 60 + 30,
    dayCap: 3.5,
    practiceHours: 0.5,
    busy: [
      { name: 'Lunch', start: 12 * 60, end: 13 * 60 },
      { name: 'Dinner', start: 18 * 60, end: 19 * 60 },
    ],
  },
};
