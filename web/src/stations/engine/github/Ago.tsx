import { ageText } from '../../../components/deck/format';
import { useNow } from '../../../components/deck/hooks';

/** How long ago. A sample is counted from its own time, everything else from now. */
export function Ago({ at, from, before }: { at: string | null; from?: string | null; before?: string }) {
  const now = useNow();
  const age = ageText(at, from ? Date.parse(from) : now);
  return <>{age ? `${before ? `${before} ` : ''}${age} ago` : 'time not known'}</>;
}
