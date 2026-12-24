/**
 * Sample signal series for the Engine overview. Replace with a live run feed
 * later; `provenance` is the single marker the UI shows for non-live data.
 */
export type GateOutcome = 'verified' | 'unverified' | 'blocked';

export interface GateEvent {
  id: string;
  task: string;
  outcome: GateOutcome;
}

export interface EngineSignalSample {
  provenance: 'Sample';
  label: string;
  unit: string;
  labels: string[];
  values: number[];
  gates: GateEvent[];
}

export const ENGINE_SIGNAL_SAMPLE: EngineSignalSample = {
  provenance: 'Sample',
  label: 'Runs per hour',
  unit: 'runs',
  labels: ['00', '02', '04', '06', '08', '10', '12', '14', '16', '18', '20', '22'],
  values: [3, 4, 3, 5, 6, 5, 7, 8, 7, 9, 8, 6],
  gates: [
    { id: 'g01', task: 'Goal and scope', outcome: 'verified' },
    { id: 'g02', task: 'Scope draft', outcome: 'verified' },
    { id: 'g03', task: 'Manifest', outcome: 'unverified' },
    { id: 'g04', task: 'Export action', outcome: 'blocked' },
    { id: 'g05', task: 'Bundle check', outcome: 'verified' },
    { id: 'g06', task: 'Scope review', outcome: 'verified' },
    { id: 'g07', task: 'Contract', outcome: 'verified' },
    { id: 'g08', task: 'Finding link', outcome: 'unverified' },
    { id: 'g09', task: 'Verifier pass', outcome: 'verified' },
    { id: 'g10', task: 'Gate replay', outcome: 'verified' },
    { id: 'g11', task: 'Exclusions', outcome: 'blocked' },
    { id: 'g12', task: 'Final check', outcome: 'verified' },
  ],
};
