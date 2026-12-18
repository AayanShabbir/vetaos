import { createPlanetSelection } from '../../shell/planetSelection';
import { knowledgeAnchorForId } from './knowledgeAnchor';

const knowledge = createPlanetSelection(null, knowledgeAnchorForId);

export const useKnowledgeSelection = knowledge.useSelection;
export const selectKnowledge = knowledge.select;
export const focusKnowledgeAnchor = knowledge.focusAnchor;
export const clearKnowledgeAnchor = knowledge.clearAnchor;
