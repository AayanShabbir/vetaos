import { useEffect, useState } from 'react';
import type { MachineStatus } from '../../../data/machine';
import { readDesktopMachine } from '../../../desktop/bridge';

const describe = ({ host, os, cpu, ramTotalGB, uptimeSeconds, checkedAt }: MachineStatus) => {
  const days = Math.floor(uptimeSeconds / 86_400);
  const hours = Math.floor((uptimeSeconds % 86_400) / 3600);
  const read = new Date(checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return [
    host,
    `${os.name} ${os.release}`,
    cpu ?? 'processor not read',
    `${Math.round(ramTotalGB)} GB memory`,
    `up ${days}d ${hours}h`,
    `read ${read}`,
  ].join(' · ');
};

/** This Mac's own facts, read once. Null outside the desktop app or when the read fails. */
export function useMacStatus(wanted = true): string | null {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let open = true;
    void readDesktopMachine().then((result) => {
      if (open && result.state === 'live') setText(describe(result.machine));
    });
    return () => {
      open = false;
    };
  }, [wanted]);
  return text;
}
