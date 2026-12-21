import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  INITIAL_PRIMAL_CHECKLIST,
  type FitnessWeightRange,
  type PrimalChecklistItem,
} from './fitness';
import {
  INITIAL_LIFE_TASKS,
  INITIAL_ROUTINE_ANCHORS,
  type LifeChecklistItem,
  type LifeWeekDay,
} from './life';
import { type MoneyRange } from './money';
import { type KnowledgeFolderFilter } from './knowledge';
import {
  INITIAL_SCHOOL_DUE_ITEMS,
  SCHOOL_BOARD_EXTRAS,
  type SchoolCourseId,
  type SchoolDueItem,
} from './school';

export interface DomainsState {
  selectedLifeDay: LifeWeekDay['id'];
  schoolDueItems: SchoolDueItem[];
  schoolCourse: SchoolCourseId;
  schoolQuery: string;
  schoolBoardExtras: SchoolDueItem[];
  lifeTasks: LifeChecklistItem[];
  routineAnchors: LifeChecklistItem[];
  primalChecklist: PrimalChecklistItem[];
  fitnessWeightRange: FitnessWeightRange;
  moneySymbol: string;
  moneyRange: MoneyRange;
  moneyQuery: string;
  knowledgeDocId: string;
  knowledgeType: KnowledgeFolderFilter;
  knowledgeTag: string | null;
  knowledgeQuery: string;
}

export interface DomainsContextValue extends DomainsState {
  toggleSchoolDueItem: (id: string) => void;
  toggleSchoolItem: (id: string) => void;
  setSchoolCourse: (id: SchoolCourseId) => void;
  setSchoolQuery: (query: string) => void;
  addSchoolItem: (text: string, course: string) => void;
  toggleLifeTask: (id: string) => void;
  toggleRoutineAnchor: (id: string) => void;
  togglePrimalItem: (id: string) => void;
  addLifeTask: (text: string, meta?: string) => void;
  selectLifeDay: (dayId: LifeWeekDay['id']) => void;
  setFitnessWeightRange: (range: FitnessWeightRange) => void;
  setMoneySymbol: (symbol: string) => void;
  setMoneyRange: (range: MoneyRange) => void;
  setMoneyQuery: (query: string) => void;
  setKnowledgeDocId: (id: string) => void;
  setKnowledgeType: (type: KnowledgeFolderFilter) => void;
  setKnowledgeTag: (tag: string | null) => void;
  setKnowledgeQuery: (query: string) => void;
  openSavantDoc: (id: string) => void;
}

const DomainsContext = createContext<DomainsContextValue | null>(null);

// Snapshot data is untrusted: strip any claimed origin so it cannot pose as a fixture.
function stripOrigin(item: SchoolDueItem): SchoolDueItem {
  const copy = { ...item };
  delete copy.origin;
  return copy;
}

let schoolIdSeq = 0;

function newSchoolItemId(usedIds: Set<string>, prefix: string): string {
  let id: string;
  do {
    schoolIdSeq += 1;
    id = `${prefix}-${Date.now()}-${schoolIdSeq}`;
  } while (usedIds.has(id));
  return id;
}

function normalizeImportedSchoolItems(value: unknown, usedIds: Set<string>): SchoolDueItem[] | null {
  if (!Array.isArray(value)) return null;
  const items: SchoolDueItem[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const item = stripOrigin(raw as SchoolDueItem);
    if (typeof item.id !== 'string' || !item.id || usedIds.has(item.id)) {
      item.id = newSchoolItemId(usedIds, 'sch-imp');
    }
    usedIds.add(item.id);
    items.push(item);
  }
  return items;
}

declare global {
  interface Window {
    __vetaDomains?: Record<string, unknown>;
  }
}

function createInitialState(): DomainsState {
  return {
    selectedLifeDay: 'Tue',
    schoolDueItems: INITIAL_SCHOOL_DUE_ITEMS.map((item) => ({ ...item })),
    schoolCourse: 'all',
    schoolQuery: '',
    schoolBoardExtras: SCHOOL_BOARD_EXTRAS.map((item) => ({ ...item })),
    lifeTasks: INITIAL_LIFE_TASKS.map((item) => ({ ...item })),
    routineAnchors: INITIAL_ROUTINE_ANCHORS.map((item) => ({ ...item })),
    primalChecklist: INITIAL_PRIMAL_CHECKLIST.map((item) => ({ ...item })),
    fitnessWeightRange: '1M',
    moneySymbol: 'NVDA',
    moneyRange: '1D',
    moneyQuery: '',
    knowledgeDocId: 'vetaos-design-system',
    knowledgeType: 'all',
    knowledgeTag: null,
    knowledgeQuery: '',
  };
}

export function DomainsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DomainsState>(() => createInitialState());
  const stateRef = useRef(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const toggleSchoolDueItem = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      schoolDueItems: prev.schoolDueItems.map((item) =>
        item.id === id ? { ...item, done: !item.done } : item,
      ),
    }));
  }, []);

  const toggleSchoolItem = useCallback((id: string) => {
    setState((prev) => {
      const flip = (item: SchoolDueItem) =>
        item.id === id ? { ...item, done: !item.done } : item;
      return {
        ...prev,
        schoolDueItems: prev.schoolDueItems.map(flip),
        schoolBoardExtras: prev.schoolBoardExtras.map(flip),
      };
    });
  }, []);

  const setSchoolCourse = useCallback((id: SchoolCourseId) => {
    setState((prev) => ({ ...prev, schoolCourse: id }));
  }, []);

  const setSchoolQuery = useCallback((query: string) => {
    setState((prev) => ({ ...prev, schoolQuery: query }));
  }, []);

  const addSchoolItem = useCallback((text: string, course: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setState((prev) => {
      const usedIds = new Set<string>();
      for (const item of [...prev.schoolDueItems, ...prev.schoolBoardExtras]) {
        if (typeof item.id === 'string') usedIds.add(item.id);
      }
      return {
        ...prev,
        schoolDueItems: [
          {
            id: newSchoolItemId(usedIds, 'sch-add'),
            course,
            text: trimmed,
            meta: course,
            done: false,
            dueOffset: 1,
            origin: 'local',
          },
          ...prev.schoolDueItems,
        ],
      };
    });
  }, []);

  const toggleLifeTask = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      lifeTasks: prev.lifeTasks.map((item) =>
        item.id === id ? { ...item, done: !item.done } : item,
      ),
    }));
  }, []);

  const toggleRoutineAnchor = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      routineAnchors: prev.routineAnchors.map((item) =>
        item.id === id ? { ...item, done: !item.done } : item,
      ),
    }));
  }, []);

  const togglePrimalItem = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      primalChecklist: prev.primalChecklist.map((item) =>
        item.id === id ? { ...item, done: !item.done } : item,
      ),
    }));
  }, []);

  const addLifeTask = useCallback((text: string, meta = 'Life · Added') => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setState((prev) => ({
      ...prev,
      lifeTasks: [
        {
          id: `life-${Date.now()}-${prev.lifeTasks.length + 1}`,
          text: trimmed,
          meta,
          done: false,
        },
        ...prev.lifeTasks,
      ],
    }));
  }, []);

  const selectLifeDay = useCallback((dayId: LifeWeekDay['id']) => {
    setState((prev) => ({ ...prev, selectedLifeDay: dayId }));
  }, []);

  const setFitnessWeightRange = useCallback((range: FitnessWeightRange) => {
    setState((prev) => ({ ...prev, fitnessWeightRange: range }));
  }, []);

  const setMoneySymbol = useCallback((symbol: string) => {
    setState((prev) => ({ ...prev, moneySymbol: symbol }));
  }, []);

  const setMoneyRange = useCallback((range: MoneyRange) => {
    setState((prev) => ({ ...prev, moneyRange: range }));
  }, []);

  const setMoneyQuery = useCallback((query: string) => {
    setState((prev) => ({ ...prev, moneyQuery: query }));
  }, []);

  const setKnowledgeDocId = useCallback((id: string) => {
    setState((prev) => ({ ...prev, knowledgeDocId: id }));
  }, []);

  const setKnowledgeType = useCallback((type: KnowledgeFolderFilter) => {
    setState((prev) => ({ ...prev, knowledgeType: type }));
  }, []);

  const setKnowledgeTag = useCallback((tag: string | null) => {
    setState((prev) => ({ ...prev, knowledgeTag: tag }));
  }, []);

  const setKnowledgeQuery = useCallback((query: string) => {
    setState((prev) => ({ ...prev, knowledgeQuery: query }));
  }, []);

  const openSavantDoc = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      knowledgeType: 'all',
      knowledgeTag: null,
      knowledgeQuery: '',
      knowledgeDocId: id,
    }));
  }, []);

  useEffect(() => {
    window.__vetaDomains = {
      addLifeTask,
      selectLifeDay,
      getState: () => stateRef.current,
      // schoolQuery, fitnessWeightRange, money, and knowledge UI state are not part of the legacy snapshot (spec 2B).
      exportSnapshot: () => {
        const snapshot: Partial<DomainsState> = { ...stateRef.current };
        delete snapshot.schoolQuery;
        delete snapshot.fitnessWeightRange;
        delete snapshot.moneySymbol;
        delete snapshot.moneyRange;
        delete snapshot.moneyQuery;
        delete snapshot.knowledgeDocId;
        delete snapshot.knowledgeType;
        delete snapshot.knowledgeTag;
        delete snapshot.knowledgeQuery;
        return JSON.parse(JSON.stringify(snapshot)) as Partial<DomainsState>;
      },
      importSnapshot: (snapshot: Partial<DomainsState>) => {
        setState((prev) => {
          if (!snapshot || typeof snapshot !== 'object') return prev;
          const dueValid = Array.isArray(snapshot.schoolDueItems);
          const extrasValid = Array.isArray(snapshot.schoolBoardExtras);
          const usedIds = new Set<string>();
          if (!dueValid) {
            for (const item of prev.schoolDueItems) {
              if (typeof item.id === 'string') usedIds.add(item.id);
            }
          }
          if (!extrasValid) {
            for (const item of prev.schoolBoardExtras) {
              if (typeof item.id === 'string') usedIds.add(item.id);
            }
          }
          return {
            selectedLifeDay: snapshot.selectedLifeDay ?? prev.selectedLifeDay,
            schoolDueItems:
              normalizeImportedSchoolItems(snapshot.schoolDueItems, usedIds) ?? prev.schoolDueItems,
            schoolCourse: snapshot.schoolCourse ?? prev.schoolCourse,
            schoolQuery: prev.schoolQuery,
            schoolBoardExtras:
              normalizeImportedSchoolItems(snapshot.schoolBoardExtras, usedIds) ??
              prev.schoolBoardExtras,
            lifeTasks: snapshot.lifeTasks ?? prev.lifeTasks,
            routineAnchors: snapshot.routineAnchors ?? prev.routineAnchors,
            primalChecklist: snapshot.primalChecklist ?? prev.primalChecklist,
            fitnessWeightRange: prev.fitnessWeightRange,
            moneySymbol: prev.moneySymbol,
            moneyRange: prev.moneyRange,
            moneyQuery: prev.moneyQuery,
            knowledgeDocId: prev.knowledgeDocId,
            knowledgeType: prev.knowledgeType,
            knowledgeTag: prev.knowledgeTag,
            knowledgeQuery: prev.knowledgeQuery,
          };
        });
      },
      runPillarMacro: (macro: string) => {
        if (macro === 'triage-all') {
          setState((prev) => ({
            ...prev,
            lifeTasks: prev.lifeTasks.map((t, i) => (i === 0 ? { ...t, priority: 'high' } : t)),
          }));
        } else if (macro === 'organize-life') {
          setState((prev) => ({
            ...prev,
            routineAnchors: prev.routineAnchors.map((r) =>
              r.id === 'routine-1' ? { ...r, done: true } : r,
            ),
          }));
        }
      },
    };
    return () => {
      delete window.__vetaDomains;
    };
  }, [addLifeTask, selectLifeDay]);

  const value = useMemo<DomainsContextValue>(
    () => ({
      ...state,
      toggleSchoolDueItem,
      toggleSchoolItem,
      setSchoolCourse,
      setSchoolQuery,
      addSchoolItem,
      toggleLifeTask,
      toggleRoutineAnchor,
      togglePrimalItem,
      addLifeTask,
      selectLifeDay,
      setFitnessWeightRange,
      setMoneySymbol,
      setMoneyRange,
      setMoneyQuery,
      setKnowledgeDocId,
      setKnowledgeType,
      setKnowledgeTag,
      setKnowledgeQuery,
      openSavantDoc,
    }),
    [
      state,
      toggleSchoolDueItem,
      toggleSchoolItem,
      setSchoolCourse,
      setSchoolQuery,
      addSchoolItem,
      toggleLifeTask,
      toggleRoutineAnchor,
      togglePrimalItem,
      addLifeTask,
      selectLifeDay,
      setFitnessWeightRange,
      setMoneySymbol,
      setMoneyRange,
      setMoneyQuery,
      setKnowledgeDocId,
      setKnowledgeType,
      setKnowledgeTag,
      setKnowledgeQuery,
      openSavantDoc,
    ],
  );

  return <DomainsContext.Provider value={value}>{children}</DomainsContext.Provider>;
}

export function useDomains(): DomainsContextValue {
  const ctx = useContext(DomainsContext);
  if (!ctx) {
    throw new Error('useDomains must be used inside <DomainsProvider>');
  }
  return ctx;
}

/** Null instead of throwing, for shell surfaces rendered without a DomainsProvider in tests. */
export function useOptionalDomains(): DomainsContextValue | null {
  return useContext(DomainsContext);
}
