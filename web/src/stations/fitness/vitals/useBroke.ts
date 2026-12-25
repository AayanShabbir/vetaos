import { useState } from 'react';

/** True from the moment something known turned unknown until it is known again. CSS plays the 180 ms once. */
export function useBroke(known: boolean): boolean {
  const [was, setWas] = useState({ known, broke: false });
  if (was.known !== known) {
    const next = { known, broke: !known };
    setWas(next);
    return next.broke;
  }
  return was.broke;
}
