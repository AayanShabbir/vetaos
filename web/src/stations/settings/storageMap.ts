/* What this browser keeps for VetaOS: names and sizes only. The values never leave this file. */

export interface StoredKey {
  key: string;
  /** Characters of the name and the value together. */
  size: number;
  place: 'kept' | 'this tab';
  about: string;
  /** Known to be written by an older version. Nothing reads it now. */
  old: boolean;
}

export const ABOUT: readonly [prefix: string, about: string][] = [
  ['vetaos.profile.name', 'Your name'],
  ['vetaos.v4.theme', 'Dark or light'],
  ['vetaos.v3.highContrast', 'More contrast'],
  ['vetaos.v3.reducedMotion', 'Motion: still'],
  ['vetaos.motion.calm', 'Motion: calm'],
  ['vetaos.effects.level', 'Effect level'],
  ['vetaos.sound.muted', 'Mute'],
  ['vetaos.sound.volume', 'Volume'],
  ['vetaos.v4.reduceTransparency', 'Reduce transparency'],
  ['vetaos.boot.lastFull', 'Day of the last full start'],
  ['vetaos.command.history', 'Command line history'],
  ['vetaos.approval.choice.', 'A choice on an approval'],
  ['vetaos.motion.assembled.', 'A screen that has opened once'],
  ['vetaos.fitness.log', 'Sets you typed in'],
  ['vetaos.fitness.unit', 'Kilograms or pounds'],
  ['vetaos.brief.lastVisit', 'Your last look at the brief'],
  ['vetaos.school.focus', 'A focus session'],
  ['vetaos.veta.lastLook.', 'What Veta saw last'],
  ['vetaos.engine.system.defaults.', 'Defaults of a new request'],
  ['veta.engine.sidebar', 'Engine tabs, wide or narrow'],
  ['veta.knowledge.map.v1.', 'Places on the knowledge map'],
];

/** Settings that are gone. A key is called old only when it is here: one this page does not know may still be read. */
export const OLD: readonly string[] = [
  'vetaos.v5.glassMode',
  'vetaos.h7.tiltMode',
  'vetaos.h8.fringeMode',
  'vetaos.h8.skyMode',
  'vetaos.v4.earthBackdrop',
  'vetaos.sharedDraft',
];

function readFrom(open: () => Storage, place: StoredKey['place']): StoredKey[] {
  const store = open();
  return Array.from({ length: store.length }, (_, i) => store.key(i))
    .filter((key): key is string => key !== null && /^veta(os)?\./.test(key))
    .map((key) => {
      const about = ABOUT.find(([prefix]) => (prefix.endsWith('.') ? key.startsWith(prefix) : key === prefix))?.[1];
      return {
        key,
        size: key.length + (store.getItem(key)?.length ?? 0),
        place,
        about: about ?? (OLD.includes(key) ? 'From an older version' : 'Not named on this page'),
        old: OLD.includes(key),
      };
    });
}

export interface StorageReading {
  /** Null when the browser refused. */
  keys: StoredKey[] | null;
  readAt: string;
}

export function readStorageMap(): StorageReading {
  const readAt = new Date().toISOString();
  try {
    const keys = [
      ...readFrom(() => window.localStorage, 'kept'),
      ...readFrom(() => window.sessionStorage, 'this tab'),
    ];
    return { keys: keys.sort((a, b) => b.size - a.size || a.key.localeCompare(b.key)), readAt };
  } catch {
    return { keys: null, readAt };
  }
}
