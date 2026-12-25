import { HARNESS_SPECS } from '../../../data/harnesses';

/** The name of a tool by its harness id. */
export const toolName = (id: string) => HARNESS_SPECS.find((spec) => spec.id === id)?.name ?? id;
