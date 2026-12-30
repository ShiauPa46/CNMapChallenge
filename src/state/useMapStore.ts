import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MapMeta, SavePayloadV1, ThemeMode, TierConfig } from '../types/map';
import { decodeValuesFromHash, encodeValuesToHash } from './urlShare';

const STORAGE_KEY = 'cn-map-challenge:v1';
const THEME_KEY = 'cn-map-challenge:theme';
const INSET_KEY = 'cn-map-challenge:show-inset';
const MAX_HISTORY = 50;

export const DEFAULT_TIERS: TierConfig[] = [
  { level: 5, label: '居住', color: '#ef4444', score: 5 },
  { level: 4, label: '短居', color: '#f97316', score: 4 },
  { level: 3, label: '游玩', color: '#eab308', score: 3 },
  { level: 2, label: '出差', color: '#22c55e', score: 2 },
  { level: 1, label: '路过', color: '#3b82f6', score: 1 },
  { level: 0, label: '没去过', color: '#cbd5e1', score: 0 },
];

export const DEFAULT_TITLE = '中国县级制霸地图';

interface StoredLocalState {
  v: 1;
  title: string;
  signature: string;
  tiers: TierConfig[];
  records: Record<string, number>;
}

function loadLocalState(): StoredLocalState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredLocalState>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      v: 1,
      title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : DEFAULT_TITLE,
      signature: typeof parsed.signature === 'string' ? parsed.signature : '',
      tiers: validateTiers(parsed.tiers),
      records: parsed.records && typeof parsed.records === 'object' ? parsed.records : {},
    };
  } catch {
    return null;
  }
}

function validateTiers(input: unknown): TierConfig[] {
  if (!Array.isArray(input) || input.length !== 6) {
    return DEFAULT_TIERS.map((t) => ({ ...t }));
  }
  const byLevel = new Map<number, TierConfig>();
  for (const item of input) {
    if (
      item &&
      typeof item === 'object' &&
      typeof (item as TierConfig).level === 'number' &&
      typeof (item as TierConfig).label === 'string' &&
      typeof (item as TierConfig).color === 'string' &&
      typeof (item as TierConfig).score === 'number'
    ) {
      const lv = (item as TierConfig).level;
      if (lv >= 0 && lv <= 5) {
        byLevel.set(lv, {
          level: lv,
          label: (item as TierConfig).label.slice(0, 8) || DEFAULT_TIERS.find((d) => d.level === lv)!.label,
          color: /^#[0-9a-fA-F]{6}$/.test((item as TierConfig).color)
            ? (item as TierConfig).color
            : DEFAULT_TIERS.find((d) => d.level === lv)!.color,
          score: Number.isFinite((item as TierConfig).score) ? Math.max(0, Math.min(999, Math.round((item as TierConfig).score))) : 0,
        });
      }
    }
  }
  return [5, 4, 3, 2, 1, 0].map(
    (lv) => byLevel.get(lv) ?? { ...DEFAULT_TIERS.find((d) => d.level === lv)! },
  );
}

function recordsToValues(records: Record<string, number>, meta: MapMeta): Uint8Array {
  const values = new Uint8Array(meta.regionCount);
  const idToIndex = new Map<string, number>();
  for (const r of meta.regions) {
    idToIndex.set(r.id, r.i);
  }
  for (const [id, lv] of Object.entries(records)) {
    const idx = idToIndex.get(id);
    if (idx !== undefined && typeof lv === 'number' && lv >= 1 && lv <= 5) {
      values[idx] = Math.round(lv);
    }
  }
  return values;
}

function valuesToRecords(values: Uint8Array, meta: MapMeta): Record<string, number> {
  const records: Record<string, number> = {};
  for (let i = 0; i < values.length && i < meta.regions.length; i++) {
    if (values[i] > 0) {
      records[meta.regions[i].id] = values[i];
    }
  }
  return records;
}

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // ignore
  }
  return 'system';
}

function readInitialShowInset(): boolean {
  try {
    const saved = localStorage.getItem(INSET_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    // ignore
  }
  return typeof window !== 'undefined' ? window.innerWidth >= 640 : true;
}

export interface MapStats {
  totalRegions: number;
  visitedRegions: number;
  visitedProvinces: number;
  totalProvinces: number;
  visitedPrefectures: number;
  totalPrefectures: number;
  totalScore: number;
  maxScore: number;
  tierCounts: number[]; // indexed by level 0..5
  provinceStats: Array<{
    code: string;
    name: string;
    shortName: string;
    visited: number;
    total: number;
    score: number;
  }>;
  prefectureStats: Map<string, { visited: number; total: number }>;
  conqueredProvinces: number;
  conqueredPrefectures: number;
}

export function useMapStore(meta: MapMeta | null) {
  const [values, setValues] = useState<Uint8Array>(() => new Uint8Array(0));
  const [renderTick, setRenderTick] = useState(0);
  const [tiers, setTiers] = useState<TierConfig[]>(() => loadLocalState()?.tiers ?? DEFAULT_TIERS.map((t) => ({ ...t })));
  const [title, setTitle] = useState<string>(() => loadLocalState()?.title ?? DEFAULT_TITLE);
  const [signature, setSignature] = useState<string>(() => loadLocalState()?.signature ?? '');
  const [activeBrush, setActiveBrush] = useState<number | null>(null);
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);
  const [showInset, setShowInsetState] = useState<boolean>(readInitialShowInset);
  const [isViewingShared, setIsViewingShared] = useState(false);
  const [sanshaUnlockNonce, setSanshaUnlockNonce] = useState(0);

  const ownSavedValuesRef = useRef<Uint8Array | null>(null);
  const undoStackRef = useRef<Uint8Array[]>([]);
  const redoStackRef = useRef<Uint8Array[]>([]);
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });
  const initializedRef = useRef(false);

  const sanshaIndex = useMemo(
    () => (meta ? meta.regions.findIndex((r) => r.id === '460300') : -1),
    [meta],
  );
  const hasSanshaAchievement = sanshaIndex >= 0 && (values[sanshaIndex] ?? 0) > 0;

  const setShowInset = useCallback((next: boolean) => {
    setShowInsetState(next);
    try {
      localStorage.setItem(INSET_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
  }, []);

  // Sync theme to documentElement
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', theme);
    }
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Initialize from localStorage and check URL hash
  useEffect(() => {
    if (!meta || initializedRef.current) return;
    initializedRef.current = true;

    const stored = loadLocalState();
    const localValues = stored ? recordsToValues(stored.records, meta) : new Uint8Array(meta.regionCount);
    ownSavedValuesRef.current = localValues;

    const hash = window.location.hash;
    if (hash.startsWith('#v1=')) {
      void decodeValuesFromHash(hash, meta.regionCount).then((shared) => {
        if (shared) {
          setValues(shared);
          setIsViewingShared(true);
        } else {
          setValues(new Uint8Array(localValues));
        }
        setRenderTick((t) => t + 1);
      });
    } else {
      setValues(new Uint8Array(localValues));
      setRenderTick((t) => t + 1);
    }
  }, [meta]);

  // Auto-save to localStorage (only when not viewing someone else's shared link)
  useEffect(() => {
    if (!meta || !initializedRef.current || isViewingShared || values.length !== meta.regionCount) return;
    const timer = window.setTimeout(() => {
      try {
        const payload: StoredLocalState = {
          v: 1,
          title,
          signature,
          tiers,
          records: valuesToRecords(values, meta),
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        ownSavedValuesRef.current = new Uint8Array(values);
      } catch {
        // storage quota full or disabled
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [values, renderTick, title, signature, tiers, meta, isViewingShared]);

  const syncHistoryMeta = useCallback(() => {
    setHistoryMeta({
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    });
  }, []);

  const pushUndoSnapshot = useCallback(
    (snapshot: Uint8Array) => {
      undoStackRef.current.push(snapshot);
      if (undoStackRef.current.length > MAX_HISTORY) {
        undoStackRef.current.shift();
      }
      redoStackRef.current = [];
      syncHistoryMeta();
    },
    [syncHistoryMeta],
  );

  const setRegionLevel = useCallback(
    (index: number, level: number) => {
      setValues((prev) => {
        if (index < 0 || index >= prev.length || prev[index] === level) return prev;
        if (index === sanshaIndex && prev[index] === 0 && level > 0) {
          setSanshaUnlockNonce((n) => n + 1);
        }
        pushUndoSnapshot(new Uint8Array(prev));
        const next = new Uint8Array(prev);
        next[index] = level;
        return next;
      });
      setRenderTick((t) => t + 1);
    },
    [pushUndoSnapshot, sanshaIndex],
  );

  const setRegionsLevelBatch = useCallback(
    (indices: number[], level: number) => {
      setValues((prev) => {
        let changed = false;
        let unlockedSansha = false;
        for (const idx of indices) {
          if (idx >= 0 && idx < prev.length && prev[idx] !== level) {
            changed = true;
            if (idx === sanshaIndex && prev[idx] === 0 && level > 0) {
              unlockedSansha = true;
            }
          }
        }
        if (!changed) return prev;
        if (unlockedSansha) setSanshaUnlockNonce((n) => n + 1);
        pushUndoSnapshot(new Uint8Array(prev));
        const next = new Uint8Array(prev);
        for (const idx of indices) {
          if (idx >= 0 && idx < next.length) {
            next[idx] = level;
          }
        }
        return next;
      });
      setRenderTick((t) => t + 1);
    },
    [pushUndoSnapshot, sanshaIndex],
  );

  // Brush stroke helpers (snapshot taken once at pointer down)
  const strokeSnapshotRef = useRef<Uint8Array | null>(null);
  const strokeChangedRef = useRef(false);

  const beginStroke = useCallback(() => {
    strokeSnapshotRef.current = new Uint8Array(values);
    strokeChangedRef.current = false;
  }, [values]);

  const paintRegionInStroke = useCallback(
    (index: number, level: number) => {
      setValues((prev) => {
        if (index < 0 || index >= prev.length || prev[index] === level) return prev;
        if (index === sanshaIndex && prev[index] === 0 && level > 0) {
          setSanshaUnlockNonce((n) => n + 1);
        }
        strokeChangedRef.current = true;
        const next = new Uint8Array(prev);
        next[index] = level;
        return next;
      });
      setRenderTick((t) => t + 1);
    },
    [sanshaIndex],
  );

  const endStroke = useCallback(() => {
    if (strokeChangedRef.current && strokeSnapshotRef.current) {
      pushUndoSnapshot(strokeSnapshotRef.current);
    }
    strokeSnapshotRef.current = null;
    strokeChangedRef.current = false;
  }, [pushUndoSnapshot]);

  const undo = useCallback(() => {
    const snap = undoStackRef.current.pop();
    if (!snap) return;
    setValues((prev) => {
      redoStackRef.current.push(new Uint8Array(prev));
      return snap;
    });
    syncHistoryMeta();
    setRenderTick((t) => t + 1);
  }, [syncHistoryMeta]);

  const redo = useCallback(() => {
    const snap = redoStackRef.current.pop();
    if (!snap) return;
    setValues((prev) => {
      undoStackRef.current.push(new Uint8Array(prev));
      return snap;
    });
    syncHistoryMeta();
    setRenderTick((t) => t + 1);
  }, [syncHistoryMeta]);

  const clearAll = useCallback(() => {
    setValues((prev) => {
      if (prev.every((v) => v === 0)) return prev;
      pushUndoSnapshot(new Uint8Array(prev));
      return new Uint8Array(prev.length);
    });
    setRenderTick((t) => t + 1);
  }, [pushUndoSnapshot]);

  const saveSharedAsOwn = useCallback(() => {
    setIsViewingShared(false);
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    setRenderTick((t) => t + 1);
  }, []);

  const exitSharedView = useCallback(() => {
    setIsViewingShared(false);
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (ownSavedValuesRef.current) {
      setValues(new Uint8Array(ownSavedValuesRef.current));
    }
    undoStackRef.current = [];
    redoStackRef.current = [];
    syncHistoryMeta();
    setRenderTick((t) => t + 1);
  }, [syncHistoryMeta]);

  const exportJsonPayload = useCallback((): SavePayloadV1 | null => {
    if (!meta) return null;
    return {
      v: 1,
      mapVersion: meta.version,
      title,
      signature,
      tiers,
      records: valuesToRecords(values, meta),
    };
  }, [meta, title, signature, tiers, values]);

  const importJsonPayload = useCallback(
    (payload: unknown): { ok: boolean; error?: string; count?: number } => {
      if (!meta) return { ok: false, error: '地图数据尚未加载完成' };
      if (!payload || typeof payload !== 'object') {
        return { ok: false, error: 'JSON 格式不正确' };
      }
      const p = payload as Partial<SavePayloadV1>;
      if (!p.records || typeof p.records !== 'object') {
        return { ok: false, error: '缺少 records 记录字段' };
      }
      const nextValues = recordsToValues(p.records, meta);
      let count = 0;
      for (let i = 0; i < nextValues.length; i++) if (nextValues[i] > 0) count++;

      pushUndoSnapshot(new Uint8Array(values));
      setValues(nextValues);
      if (typeof p.title === 'string' && p.title.trim()) setTitle(p.title.trim());
      if (typeof p.signature === 'string') setSignature(p.signature);
      if (Array.isArray(p.tiers)) setTiers(validateTiers(p.tiers));
      if (isViewingShared) {
        setIsViewingShared(false);
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      setRenderTick((t) => t + 1);
      return { ok: true, count };
    },
    [meta, pushUndoSnapshot, values, isViewingShared],
  );

  const createShareUrl = useCallback(async (): Promise<string> => {
    const hash = await encodeValuesToHash(values);
    return `${window.location.origin}${window.location.pathname}${hash}`;
  }, [values]);

  const stats: MapStats | null = useMemo(() => {
    if (!meta || values.length !== meta.regionCount) return null;

    const scoreMap = new Int32Array(6);
    let maxTierScore = 0;
    for (const t of tiers) {
      scoreMap[t.level] = t.score;
      if (t.score > maxTierScore) maxTierScore = t.score;
    }

    const tierCounts = [0, 0, 0, 0, 0, 0];
    const provVisited = new Map<string, number>();
    const provScore = new Map<string, number>();
    const prefVisited = new Map<string, number>();
    let visitedRegions = 0;
    let totalScore = 0;

    for (let i = 0; i < meta.regions.length; i++) {
      const lv = values[i];
      tierCounts[lv]++;
      if (lv > 0) {
        visitedRegions++;
        const r = meta.regions[i];
        const s = scoreMap[lv];
        totalScore += s;
        provVisited.set(r.p, (provVisited.get(r.p) ?? 0) + 1);
        provScore.set(r.p, (provScore.get(r.p) ?? 0) + s);
        prefVisited.set(r.c, (prefVisited.get(r.c) ?? 0) + 1);
      }
    }

    let conqueredProvinces = 0;
    const provinceStats = meta.provinces.map((p) => {
      const visited = provVisited.get(p.code) ?? 0;
      if (visited === p.count && p.count > 0) conqueredProvinces++;
      return {
        code: p.code,
        name: p.name,
        shortName: p.shortName,
        visited,
        total: p.count,
        score: provScore.get(p.code) ?? 0,
      };
    });

    const prefectureStats = new Map<string, { visited: number; total: number }>();
    let visitedPrefectures = 0;
    let conqueredPrefectures = 0;
    for (const pref of meta.prefectures) {
      const visited = prefVisited.get(pref.code) ?? 0;
      if (visited > 0) visitedPrefectures++;
      if (visited === pref.count && pref.count > 0) conqueredPrefectures++;
      prefectureStats.set(pref.code, { visited, total: pref.count });
    }

    return {
      totalRegions: meta.regionCount,
      visitedRegions,
      visitedProvinces: provVisited.size,
      totalProvinces: meta.provinces.length,
      visitedPrefectures,
      totalPrefectures: meta.prefectures.length,
      totalScore,
      maxScore: meta.regionCount * maxTierScore,
      tierCounts,
      provinceStats,
      prefectureStats,
      conqueredProvinces,
      conqueredPrefectures,
    };
  }, [meta, values, tiers]);

  const tierByLevel = useMemo(() => {
    const map = new Map<number, TierConfig>();
    for (const t of tiers) map.set(t.level, t);
    return map;
  }, [tiers]);

  const resetTiers = useCallback(() => {
    setTiers(DEFAULT_TIERS.map((t) => ({ ...t })));
  }, []);

  return {
    values,
    renderTick,
    tiers,
    tierByLevel,
    setTiers,
    resetTiers,
    title,
    setTitle,
    signature,
    setSignature,
    activeBrush,
    setActiveBrush,
    theme,
    setTheme: setThemeState,
    showInset,
    setShowInset,
    hasSanshaAchievement,
    sanshaUnlockNonce,
    isViewingShared,
    saveSharedAsOwn,
    exitSharedView,
    stats,
    canUndo: historyMeta.canUndo,
    canRedo: historyMeta.canRedo,
    setRegionLevel,
    setRegionsLevelBatch,
    beginStroke,
    paintRegionInStroke,
    endStroke,
    undo,
    redo,
    clearAll,
    exportJsonPayload,
    importJsonPayload,
    createShareUrl,
  };
}
