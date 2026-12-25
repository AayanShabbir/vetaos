import { useEffect, useState } from 'react';

const LOOK_MS = 1000;

/** True while a camera runs on the screen below. Asked of the tracks themselves, which is what the lens follows. */
function isCameraOn(): boolean {
  return [...document.querySelectorAll('video')].some(
    ({ srcObject }) =>
      srcObject !== null &&
      'getVideoTracks' in srcObject &&
      srcObject.getVideoTracks().some((track) => track.readyState === 'live'),
  );
}

/** A camera may stay on under Veta, but never without a word about it. */
export function useCameraBelow(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const look = () => setOn(isCameraOn());
    look();
    const timer = window.setInterval(look, LOOK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return on;
}
