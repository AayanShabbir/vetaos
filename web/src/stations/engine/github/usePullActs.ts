import { useEffect, useMemo, useState } from 'react';
import { registerActions, type NamedAction } from '../../../actions/namedActions';
import type { GitHubBridge, Pull } from './githubContract';
import { pullKey } from './pullStatus';

export type Act = 'approve' | 'merge';

/** Why GitHub would not take it, or null when it would. */
export function refusal(act: Act, pull: Pull): string | null {
  if (pull.state !== 'open')
    return pull.state === 'draft' ? 'This pull request is still a draft.' : 'This pull request is not open.';
  if (act === 'approve') {
    if (!pull.canApprove) return pull.approveReason ?? 'GitHub would refuse this approval.';
    return pull.review === 'approved' ? 'Already approved.' : null;
  }
  if (pull.checks.some((c) => c.state === 'fail' || c.state === 'running')) return 'Checks are not green.';
  return pull.mergeable === true ? null : 'GitHub cannot merge this yet.';
}

/**
 * Approve and merge, as the named actions `github.approve` and `github.merge` with the key of the pull
 * request. The desktop app shows its own confirmation, with the repository, number and commit, before it
 * writes, whoever pressed the button.
 */
export function usePullActs(pulls: readonly Pull[], bridge: GitHubBridge | null, refresh: () => void) {
  const [notice, setNotice] = useState<{ key: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Two presses in one frame both see `busy` as false, so the second one meets this lock.
  const [lock] = useState(() => new Set<string>());
  // What GitHub already accepted, so a slow or cached re-read cannot offer it twice.
  const [done, setDone] = useState<readonly string[]>([]);

  const acts = useMemo(() => {
    const find = (key: string) => pulls.find((pull) => pullKey(pull) === key);
    const sent = (act: Act, pull: Pull) => `${act} ${pullKey(pull)} ${pull.headSha}`;
    const blocked = (act: Act, key: string) => {
      const pull = find(key);
      if (!bridge) return 'Needs the desktop app.';
      if (!pull) return 'The desktop app did not send this pull request.';
      if (busy) return 'Waiting for the last answer.';
      return done.includes(sent(act, pull)) ? 'Already sent.' : refusal(act, pull);
    };
    const run = async (act: Act, key: string) => {
      const pull = find(key);
      if (!pull || !bridge || lock.size) return;
      lock.add(key);
      const say = (text: string) => setNotice({ key, text });
      setBusy(true);
      say('Waiting for GitHub…');
      try {
        const result = await bridge[act]({ repo: pull.repo, number: pull.number, headSha: pull.headSha });
        if (result.ok) setDone((keys) => [...keys, sent(act, pull)]);
        say(result.ok ? `#${pull.number} ${act === 'merge' ? 'merged' : 'approved'}.` : result.reason);
      } catch {
        say('GitHub did not answer. Check the pull request before trying again.');
      }
      refresh();
      lock.clear();
      setBusy(false);
    };
    const action = (act: Act, word: string): NamedAction => ({
      name: `github.${act}`,
      label: (key) => `${word} ${key || 'a pull request'}. The desktop app asks first`,
      blocked: (key) => blocked(act, key),
      run: (key) => void run(act, key),
    });
    return { approve: action('approve', 'Approve'), merge: action('merge', 'Merge') };
  }, [pulls, bridge, refresh, busy, done, lock]);

  useEffect(() => registerActions(Object.values(acts)), [acts]);

  return { ...acts, bridged: bridge !== null, notice, say: setNotice };
}

export type PullActs = ReturnType<typeof usePullActs>;
