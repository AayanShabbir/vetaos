import { createContext } from 'react';

/** The title of the panel around a part. A part with the same name does not write it a second time. */
export const PanelTitle = createContext<string | null>(null);
