import { hueProps } from '../../../../components/kit/kit';

/** Harness hue plus the element's own class. */
export const hued = (harness: string, extra?: string) => {
  const props = hueProps(harness);
  return { ...props, className: `${props.className} ${extra ?? ''}` };
};

/** "1h 30m", "14m 20s" or "30m" in seconds. */
export const seconds = (text: string) =>
  Number(/(\d+)h/.exec(text)?.[1] ?? 0) * 3600 +
  Number(/(\d+)m/.exec(text)?.[1] ?? 0) * 60 +
  Number(/(\d+)s/.exec(text)?.[1] ?? 0);
