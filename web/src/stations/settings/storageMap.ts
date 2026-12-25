/* What this browser keeps for VetaOS: names and sizes only. The values never leave this file. */

export interface StoredKey {
  key: string;
  /** Characters of the name and the value together. */
  size: number;
  place: 'kept' | 'this tab';
  about: string;
  /** Written by an older version. Nothing reads it now. */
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
];

function readFrom(open: () => Storage, place: StoredKey['place']): StoredKey[] {
  const store = open();
  return Array.from({ length: store.length }, (_, i) => store.key(i))
    .filter((key): key is string => key !== null && key.startsWith('vetaos.'))
    .map((key) => {
      const about = ABOUT.find(([prefix]) => (prefix.endsWith('.') ? key.startsWith(prefix) : key === prefix))?.[1];
      return {
        key,
        size: key.length + (store.getItem(key)?.length ?? 0),
        place,
        about: about ?? 'From an older version',
        old: about === undefined,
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
