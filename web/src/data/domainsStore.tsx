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
  LIFE_WEEK_DAYS,
  type LifeChecklistItem,
  type LifeWeekDay,
} from './life';
import { type MoneyRange } from './money';
import { type KnowledgeFolderFilter } from './knowledge';
import {
  INITIAL_SCHOOL_DUE_ITEMS,
  KNOWN_COURSES,
  SCHOOL_BOARD_EXTRAS,
  type SchoolCourseId,
  type SchoolDueItem,
  type SchoolItemOrigin,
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

let schoolIdSeq = 0;

function newSchoolItemId(usedIds: Set<string>, prefix: string): string {
  let id: string;
  do {
    schoolIdSeq += 1;
    id = `${prefix}-${Date.now()}-${schoolIdSeq}`;
  } while (usedIds.has(id));
  return id;
}

type ImportResult = { ok: true } | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidRowId(id: string): boolean {
  return id.length > 0 && id !== 'null' && id.trim() === id && !/\p{Cc}/u.test(id);
}

function parseArray(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${field} must be an array`);
  for (let index = 0; index < value.length; index += 1) {
    if (!(index in value)) throw new Error(`${field}[${index}] is sparse`);
  }
  return value;
}

function rejectUnsupportedKeys(
  raw: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  field: string,
) {
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) throw new Error(`${field} has an unsupported field`);
  }
}

function parseDone(raw: Record<string, unknown>, field: string): boolean {
  if (raw.done === undefined) return false;
  if (typeof raw.done !== 'boolean') throw new Error(`${field} has an invalid shape`);
  return raw.done;
}

function parseChecklistItem(raw: unknown, field: string, allowed: ReadonlySet<string>) {
  if (!isRecord(raw)) throw new Error(`${field} must be an object`);
  rejectUnsupportedKeys(raw, allowed, field);
  if (
    typeof raw.id !== 'string' ||
    !isValidRowId(raw.id) ||
    typeof raw.text !== 'string' ||
    typeof raw.meta !== 'string'
  ) {
    throw new Error(`${field} has an invalid shape`);
  }
  return { id: raw.id, text: raw.text, meta: raw.meta, done: parseDone(raw, field) };
}

const LIFE_ITEM_KEYS = new Set(['id', 'text', 'meta', 'done', 'priority', 'promotedFrom']);
const PRIMAL_ITEM_KEYS = new Set(['id', 'text', 'meta', 'done']);
// Origin and prompt are untrusted. Origin is re-derived only for exact shipped fixture rows; prompt is stripped.
const SCHOOL_ITEM_KEYS = new Set([
  'id',
  'course',
  'text',
  'meta',
  'done',
  'dueOffset',
  'dueDate',
  'origin',
  'prompt',
]);

function parseLifeItems(value: unknown, field: string): LifeChecklistItem[] {
  const ids = new Set<string>();
  return parseArray(value, field).map((raw, index) => {
    const where = `${field}[${index}]`;
    const base = parseChecklistItem(raw, where, LIFE_ITEM_KEYS);
    const record = raw as Record<string, unknown>;
    if (record.priority !== undefined && record.priority !== 'normal' && record.priority !== 'high') {
      throw new Error(`${where} has an invalid shape`);
    }
    if (record.promotedFrom !== undefined && typeof record.promotedFrom !== 'string') {
      throw new Error(`${where} has an invalid shape`);
    }
    if (ids.has(base.id)) throw new Error(`${where} duplicates id`);
    ids.add(base.id);
    const item: LifeChecklistItem = { ...base };
    if (record.priority !== undefined) item.priority = record.priority as LifeChecklistItem['priority'];
    if (record.promotedFrom !== undefined) item.promotedFrom = record.promotedFrom as string;
    return item;
  });
}

function parsePrimalItems(value: unknown, field: string): PrimalChecklistItem[] {
  const ids = new Set<string>();
  return parseArray(value, field).map((raw, index) => {
    const where = `${field}[${index}]`;
    const item = parseChecklistItem(raw, where, PRIMAL_ITEM_KEYS);
    if (ids.has(item.id)) throw new Error(`${where} duplicates id`);
    ids.add(item.id);
    return item;
  });
}

function matchFixtureOrigin(
  raw: Record<string, unknown>,
  canonical: readonly SchoolDueItem[],
): SchoolItemOrigin | undefined {
  if (raw.origin !== 'fixture' || raw.prompt !== undefined || typeof raw.done !== 'boolean') {
    return undefined;
  }
  const base = canonical.find((item) => item.id === raw.id);
  if (
    !base ||
    base.course !== raw.course ||
    base.text !== raw.text ||
    base.meta !== raw.meta ||
    base.dueOffset !== raw.dueOffset ||
    base.dueDate !== raw.dueDate
  ) {
    return undefined;
  }
  return 'fixture';
}

function parseSchoolItems(
  value: unknown,
  field: string,
  canonical: readonly SchoolDueItem[],
): SchoolDueItem[] {
  return parseArray(value, field).map((raw, index) => {
    const where = `${field}[${index}]`;
    if (!isRecord(raw)) throw new Error(`${where} must be an object`);
    rejectUnsupportedKeys(raw, SCHOOL_ITEM_KEYS, where);
    if (
      (raw.id !== undefined && typeof raw.id !== 'string') ||
      (typeof raw.id === 'string' && raw.id !== '' && !isValidRowId(raw.id)) ||
      typeof raw.course !== 'string' ||
      typeof raw.text !== 'string' ||
      typeof raw.meta !== 'string'
    ) {
      throw new Error(`${where} has an invalid shape`);
    }
    if (
      raw.dueOffset !== undefined &&
      (typeof raw.dueOffset !== 'number' || !Number.isFinite(raw.dueOffset))
    ) {
      throw new Error(`${where} has an invalid shape`);
    }
    if (raw.dueDate !== undefined && typeof raw.dueDate !== 'string') {
      throw new Error(`${where} has an invalid shape`);
    }
    const item: SchoolDueItem = {
      id: raw.id ?? '',
      course: raw.course,
      text: raw.text,
      meta: raw.meta,
      done: parseDone(raw, where),
    };
    if (raw.dueOffset !== undefined) item.dueOffset = raw.dueOffset;
    if (raw.dueDate !== undefined) item.dueDate = raw.dueDate;
    const origin = matchFixtureOrigin(raw, canonical);
    if (origin) item.origin = origin;
    return item;
  });
}

function dedupeSchoolItems(items: SchoolDueItem[], usedIds: Set<string>): SchoolDueItem[] {
  return items.map((item) => {
    const copy = { ...item };
    if (!copy.id || usedIds.has(copy.id)) {
      copy.id = newSchoolItemId(usedIds, 'sch-imp');
      delete copy.origin;
    }
    usedIds.add(copy.id);
    return copy;
  });
}

const SNAPSHOT_KEYS = new Set([
  'selectedLifeDay',
  'schoolCourse',
  'schoolDueItems',
  'schoolBoardExtras',
  'lifeTasks',
  'routineAnchors',
  'primalChecklist',
]);

function parseSnapshot(snapshot: unknown): Partial<DomainsState> {
  if (!isRecord(snapshot)) throw new Error('Snapshot must be an object');
  rejectUnsupportedKeys(snapshot, SNAPSHOT_KEYS, 'Snapshot');
  const parsed: Partial<DomainsState> = {};
  if (snapshot.selectedLifeDay !== undefined && snapshot.selectedLifeDay !== null) {
    const value = snapshot.selectedLifeDay;
    if (typeof value !== 'string' || !LIFE_WEEK_DAYS.some((day) => day.id === value)) {
      throw new Error('selectedLifeDay is invalid');
    }
    parsed.selectedLifeDay = value as DomainsState['selectedLifeDay'];
  }
  if (snapshot.schoolCourse !== undefined && snapshot.schoolCourse !== null) {
    const value = snapshot.schoolCourse;
    if (typeof value !== 'string' || !KNOWN_COURSES.includes(value as SchoolCourseId)) {
      throw new Error('schoolCourse is invalid');
    }
    parsed.schoolCourse = value as SchoolCourseId;
  }
  if (snapshot.schoolDueItems !== undefined && snapshot.schoolDueItems !== null) {
    parsed.schoolDueItems = parseSchoolItems(
      snapshot.schoolDueItems,
      'schoolDueItems',
      INITIAL_SCHOOL_DUE_ITEMS,
    );
  }
  if (snapshot.schoolBoardExtras !== undefined && snapshot.schoolBoardExtras !== null) {
    parsed.schoolBoardExtras = parseSchoolItems(
      snapshot.schoolBoardExtras,
      'schoolBoardExtras',
      SCHOOL_BOARD_EXTRAS,
    );
  }
  if (snapshot.lifeTasks !== undefined && snapshot.lifeTasks !== null) {
    parsed.lifeTasks = parseLifeItems(snapshot.lifeTasks, 'lifeTasks');
  }
  if (snapshot.routineAnchors !== undefined && snapshot.routineAnchors !== null) {
    parsed.routineAnchors = parseLifeItems(snapshot.routineAnchors, 'routineAnchors');
  }
  if (snapshot.primalChecklist !== undefined && snapshot.primalChecklist !== null) {
    parsed.primalChecklist = parsePrimalItems(snapshot.primalChecklist, 'primalChecklist');
  }
  return parsed;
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
      importSnapshot: (snapshot: Partial<DomainsState>): ImportResult => {
        let parsed: Partial<DomainsState>;
        try {
          parsed = parseSnapshot(snapshot);
        } catch (error) {
          return {
            ok: false,
            error: error instanceof Error ? error.message : 'Invalid snapshot',
          };
        }
        setState((prev) => {
          const usedIds = new Set<string>();
          if (parsed.schoolDueItems === undefined) {
            for (const item of prev.schoolDueItems) {
              if (typeof item.id === 'string') usedIds.add(item.id);
            }
          }
          if (parsed.schoolBoardExtras === undefined) {
            for (const item of prev.schoolBoardExtras) {
              if (typeof item.id === 'string') usedIds.add(item.id);
            }
          }
          return {
            ...prev,
            selectedLifeDay: parsed.selectedLifeDay ?? prev.selectedLifeDay,
            schoolDueItems:
              parsed.schoolDueItems !== undefined
                ? dedupeSchoolItems(parsed.schoolDueItems, usedIds)
                : prev.schoolDueItems,
            schoolCourse: parsed.schoolCourse ?? prev.schoolCourse,
            schoolBoardExtras:
              parsed.schoolBoardExtras !== undefined
                ? dedupeSchoolItems(parsed.schoolBoardExtras, usedIds)
                : prev.schoolBoardExtras,
            lifeTasks: parsed.lifeTasks ?? prev.lifeTasks,
            routineAnchors: parsed.routineAnchors ?? prev.routineAnchors,
            primalChecklist: parsed.primalChecklist ?? prev.primalChecklist,
          };
        });
        return { ok: true };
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
