import type { ComponentType } from 'react';
export { App, default } from './ProductionApp';

// Tests and dev tooling render the eager legacy composition; production builds ship the split App.
const legacy = import.meta.env.DEV
  ? await import('./LegacyAppRoutes')
  : { AppRoutes: undefined as unknown as ComponentType };
export const AppRoutes = legacy.AppRoutes;
