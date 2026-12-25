import { useEffect, useState } from 'react';
import { Panel, type Source } from '../../../components/deck';
import { ageText } from '../../../components/deck/format';
import { useNow } from '../../../components/deck/hooks';
import { hasDesktopLocalStoreBridge, OWNER_ACCOUNT_ID, readLocalCache, readLocalDraft } from '../../../desktop/bridge';
import type { StoredKey } from '../storageMap';
import styles from './Places.module.css';

/**
 * When each part of the app file was written. Only the times are kept here, never the contents. Null: it gave none, and
 * it says the same when a part is empty, when it is too old to show, and when the file cannot be read.
 */
interface AppFile {
  workspaces: string | null;
  recording: string | null;
  readAt: string;
}

async function readAppFile(): Promise<AppFile> {
  const [cache, draft] = await Promise.all([readLocalCache(OWNER_ACCOUNT_ID), readLocalDraft(OWNER_ACCOUNT_ID)]);
  return {
    workspaces: cache.state === 'cached' ? cache.savedAt : null,
    recording: draft.state === 'present' ? draft.updatedAt : null,
    readAt: new Date().toISOString(),
  };
}

const count = (keys: readonly StoredKey[] | null, place: StoredKey['place']) => {
  if (keys === null) return 'not known';
  const found = keys.filter((key) => key.place === place).length;
  return found === 0 ? 'nothing now' : `${found} name${found === 1 ? '' : 's'}`;
};

/** Every place that holds something for VetaOS. Clearing the browser empties the first two only. */
export function Places({ keys }: { keys: readonly StoredKey[] | null }) {
  const now = useNow();
  const [desktop] = useState(hasDesktopLocalStoreBridge);
  const [file, setFile] = useState<AppFile | null>(null);

  useEffect(() => {
    if (!desktop) return;
    let left = false;
    void readAppFile().then((read) => {
      if (!left) setFile(read);
    });
    return () => {
      left = true;
    };
  }, [desktop]);

  const saved = (at: string | null | undefined) => {
    if (!desktop) return 'not seen from here';
    if (at === undefined) return 'asked';
    if (at === null) return 'not known';
    const age = ageText(at, now);
    return age ? `saved ${age} ago` : 'time not known';
  };
  const why = !desktop ? 'A browser cannot see the file of the desktop app' : file ? 'The app file gave no time' : 'The app file was asked';
  const source: Source =
    file && (file.workspaces ?? file.recording)
      ? { state: 'live', asOf: file.readAt }
      : { state: 'unknown', asOf: null, reason: why };

  const places = [
    {
      id: 'browser',
      name: 'Browser store',
      state: count(keys, 'kept'),
      holds: 'Your choices, and what you typed in.',
      until: 'Until you clear the data of this browser.',
    },
    {
      id: 'tab',
      name: 'This tab',
      state: count(keys, 'this tab'),
      holds: 'What has opened once, and a focus session.',
      until: 'Until the tab closes.',
    },
    {
      id: 'workspaces',
      name: 'App file: workspaces',
      state: saved(file?.workspaces),
      holds: 'The names and states of your workspaces.',
      until: 'Shown for 7 days. It stays in the file until a newer copy replaces it.',
    },
    {
      id: 'recording',
      name: 'App file: recording note',
      state: saved(file?.recording),
      holds: 'That you recorded, and for how long. No sound.',
      until: 'No end date. Until you discard it in the Workshop, or record again.',
    },
  ];
  return (
    <Panel title="Where it is, and until when" source={source} headingLevel={3}>
      <dl className={styles.places} data-testid="settings-privacy-places">
        {places.map((place) => (
          <div key={place.id} data-testid={`settings-privacy-place-${place.id}`}>
            <dt>{place.name}</dt>
            <dd className={styles.state}>{place.state}</dd>
            <dd>{place.holds}</dd>
            <dd>{place.until}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.note}>
        The app file belongs to the desktop app. It is the folder vetaos-store in its data folder, and clearing the
        browser does not touch it.
        {desktop ? ' Not known: that part is empty, too old to show, or cannot be read.' : null}
      </p>
    </Panel>
  );
}
