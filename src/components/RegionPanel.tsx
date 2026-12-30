import { useMemo, useState } from 'react';
import { Award, ChevronDown, ChevronRight, MapPin, Search, X } from 'lucide-react';
import type { LoadedMapData, TierConfig } from '../types/map';
import type { MapStats } from '../state/useMapStore';

interface RegionPanelProps {
  open: boolean;
  onClose: () => void;
  mapData: LoadedMapData;
  values: Uint8Array;
  tiers: TierConfig[];
  stats: MapStats;
  hasSanshaAchievement: boolean;
  onFocusRegion: (index: number) => void;
  onFocusProvince: (code: string) => void;
  onSetRegionLevel: (index: number, level: number) => void;
  onBatchSet: (indices: number[], level: number) => void;
}

export function RegionPanel({
  open,
  onClose,
  mapData,
  values,
  tiers,
  stats,
  hasSanshaAchievement,
  onFocusRegion,
  onFocusProvince,
  onSetRegionLevel,
  onBatchSet,
}: RegionPanelProps) {
  const [tab, setTab] = useState<'regions' | 'stats'>('regions');
  const [query, setQuery] = useState('');
  const [expandedProv, setExpandedProv] = useState<string | null>(null);
  const [expandedPref, setExpandedPref] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'score' | 'percent'>('score');

  const sortedTiers = useMemo(() => [...tiers].sort((a, b) => b.level - a.level), [tiers]);

  // Group prefectures by province & regions by prefecture
  const treeData = useMemo(() => {
    const prefsByProv = new Map<string, typeof mapData.meta.prefectures>();
    const regsByPref = new Map<string, typeof mapData.meta.regions>();
    const regsByProv = new Map<string, number[]>();

    for (const pref of mapData.meta.prefectures) {
      const list = prefsByProv.get(pref.provinceCode) ?? [];
      list.push(pref);
      prefsByProv.set(pref.provinceCode, list);
    }
    for (const r of mapData.meta.regions) {
      const list = regsByPref.get(r.c) ?? [];
      list.push(r);
      regsByPref.set(r.c, list);

      const pList = regsByProv.get(r.p) ?? [];
      pList.push(r.i);
      regsByProv.set(r.p, pList);
    }
    return { prefsByProv, regsByPref, regsByProv };
  }, [mapData]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const results: typeof mapData.meta.regions = [];
    for (const r of mapData.meta.regions) {
      const prov = mapData.provinceByCode.get(r.p);
      const pref = mapData.prefectureByCode.get(r.c);
      if (
        r.name.toLowerCase().includes(q) ||
        r.shortName.toLowerCase().includes(q) ||
        pref?.name.toLowerCase().includes(q) ||
        prov?.name.toLowerCase().includes(q) ||
        r.id.toLowerCase() === q
      ) {
        results.push(r);
        if (results.length >= 80) break;
      }
    }
    return results;
  }, [query, mapData]);

  const sortedProvStats = useMemo(() => {
    const arr = [...stats.provinceStats];
    arr.sort((a, b) => {
      if (sortBy === 'percent') {
        const pa = a.total > 0 ? a.visited / a.total : 0;
        const pb = b.total > 0 ? b.visited / b.total : 0;
        if (pb !== pa) return pb - pa;
        return b.visited - a.visited;
      }
      if (b.score !== a.score) return b.score - a.score;
      return b.visited - a.visited;
    });
    return arr;
  }, [stats.provinceStats, sortBy]);

  if (!open) return null;

  return (
    <aside className="fixed right-0 top-0 bottom-0 z-30 flex w-[min(360px,92vw)] flex-col border-l border-[var(--border)] bg-[var(--surface)] shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3.5 py-2.5">
        <div className="flex gap-1 rounded-xl bg-[var(--surface-hover)] p-1">
          <button
            type="button"
            onClick={() => setTab('regions')}
            className={`rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer ${
              tab === 'regions'
                ? 'bg-[var(--surface)] text-[var(--fg)] shadow-sm'
                : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
            }`}
          >
            行政区划
          </button>
          <button
            type="button"
            onClick={() => setTab('stats')}
            className={`rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer ${
              tab === 'stats'
                ? 'bg-[var(--surface)] text-[var(--fg)] shadow-sm'
                : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
            }`}
          >
            足迹统计
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="收起侧栏"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {tab === 'regions' ? (
        <>
          {/* Search Input */}
          <div className="border-b border-[var(--border)] p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-muted)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索省 / 市 / 县 / 区（如 连江、马祖、西湖）"
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] py-2 pl-8 pr-3 text-xs text-[var(--fg)] placeholder:text-[var(--fg-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-2 py-2">
            {query.trim() ? (
              searchResults.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--fg-muted)]">未找到匹配的行政区</div>
              ) : (
                <div className="space-y-1">
                  <div className="px-2 pb-1 text-[11px] text-[var(--fg-muted)]">
                    找到 {searchResults.length} 个结果{searchResults.length >= 80 ? '（仅显示前 80）' : ''}
                  </div>
                  {searchResults.map((r) => {
                    const prov = mapData.provinceByCode.get(r.p);
                    const pref = mapData.prefectureByCode.get(r.c);
                    const lv = values[r.i] ?? 0;
                    const tier = tiers.find((t) => t.level === lv);
                    return (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 hover:bg-[var(--surface-hover)]"
                      >
                        <button
                          type="button"
                          onClick={() => onFocusRegion(r.i)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                        >
                          <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold">{r.name}</div>
                            <div className="truncate text-[11px] text-[var(--fg-muted)]">
                              {prov?.shortName}
                              {pref && pref.name !== prov?.name ? ` · ${pref.shortName}` : ''}
                            </div>
                          </div>
                        </button>
                        <select
                          aria-label={`${r.name}等级`}
                          value={lv}
                          onChange={(e) => onSetRegionLevel(r.i, Number(e.target.value))}
                          className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 text-[11px] text-[var(--fg)]"
                          style={
                            lv > 0 && tier
                              ? { borderColor: tier.color, boxShadow: `inset 3px 0 0 ${tier.color}` }
                              : undefined
                          }
                        >
                          {sortedTiers.map((t) => (
                            <option key={t.level} value={t.level}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              <div className="space-y-0.5">
                {stats.provinceStats.map((pStat) => {
                  const isOpen = expandedProv === pStat.code;
                  const prefs = treeData.prefsByProv.get(pStat.code) ?? [];
                  const provIndices = treeData.regsByProv.get(pStat.code) ?? [];
                  return (
                    <div key={pStat.code} className="rounded-xl">
                      <div className="flex items-center gap-1 rounded-xl px-2 py-1.5 hover:bg-[var(--surface-hover)]">
                        <button
                          type="button"
                          onClick={() => setExpandedProv(isOpen ? null : pStat.code)}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                        >
                          {isOpen ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                          )}
                          <span className="truncate text-xs font-semibold">{pStat.name}</span>
                          <span className="shrink-0 text-[11px] tabular-nums text-[var(--fg-muted)]">
                            {pStat.visited}/{pStat.total}
                          </span>
                        </button>
                        <button
                          type="button"
                          title="定位到该省"
                          onClick={() => onFocusProvince(pStat.code)}
                          className="rounded-md p-1 text-[var(--fg-muted)] hover:bg-[var(--surface)] hover:text-[var(--fg)] cursor-pointer"
                        >
                          <MapPin className="h-3 w-3" />
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5">
                          {sortedTiers
                            .filter((t) => t.level > 0)
                            .map((t) => (
                              <button
                                key={t.level}
                                type="button"
                                title={`整省标记为「${t.label}」`}
                                onClick={() => onBatchSet(provIndices, t.level)}
                                className="h-3.5 w-3.5 rounded-full border border-black/10 transition-transform hover:scale-125 cursor-pointer"
                                style={{ backgroundColor: t.color }}
                              />
                            ))}
                        </div>
                      </div>

                      {isOpen && (
                        <div className="ml-4 border-l border-[var(--border)] pl-2 py-0.5 space-y-0.5">
                          {prefs.map((pref) => {
                            const regs = treeData.regsByPref.get(pref.code) ?? [];
                            const prefStat = stats.prefectureStats.get(pref.code) ?? {
                              visited: 0,
                              total: regs.length,
                            };
                            const prefOpen = expandedPref === pref.code || prefs.length === 1;
                            const prefIndices = regs.map((r) => r.i);

                            return (
                              <div key={pref.code}>
                                {prefs.length > 1 && (
                                  <div className="flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-[var(--surface-hover)]">
                                    <button
                                      type="button"
                                      onClick={() => setExpandedPref(prefOpen ? null : pref.code)}
                                      className="flex min-w-0 flex-1 items-center gap-1 text-left cursor-pointer"
                                    >
                                      {prefOpen ? (
                                        <ChevronDown className="h-3 w-3 shrink-0 text-[var(--fg-muted)]" />
                                      ) : (
                                        <ChevronRight className="h-3 w-3 shrink-0 text-[var(--fg-muted)]" />
                                      )}
                                      <span className="truncate text-xs font-medium">{pref.name}</span>
                                      <span className="shrink-0 text-[10px] tabular-nums text-[var(--fg-muted)]">
                                        {prefStat.visited}/{prefStat.total}
                                      </span>
                                    </button>
                                    <div className="flex shrink-0 items-center gap-0.5">
                                      {sortedTiers
                                        .filter((t) => t.level > 0)
                                        .map((t) => (
                                          <button
                                            key={t.level}
                                            type="button"
                                            title={`整市标记为「${t.label}」`}
                                            onClick={() => onBatchSet(prefIndices, t.level)}
                                            className="h-3 w-3 rounded-full border border-black/10 transition-transform hover:scale-125 cursor-pointer"
                                            style={{ backgroundColor: t.color }}
                                          />
                                        ))}
                                    </div>
                                  </div>
                                )}

                                {prefOpen && (
                                  <div className="ml-3 space-y-0.5 py-0.5">
                                    {regs.map((r) => {
                                      const lv = values[r.i] ?? 0;
                                      const tier = tiers.find((t) => t.level === lv);
                                      return (
                                        <div
                                          key={r.id}
                                          className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-[var(--surface-hover)]"
                                        >
                                          <button
                                            type="button"
                                            onClick={() => onFocusRegion(r.i)}
                                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs cursor-pointer"
                                          >
                                            <span
                                              className="h-2 w-2 shrink-0 rounded-full border border-black/15"
                                              style={{
                                                backgroundColor: lv > 0 && tier ? tier.color : 'transparent',
                                              }}
                                            />
                                            <span className="truncate">{r.name}</span>
                                          </button>
                                          <select
                                            aria-label={`${r.name}等级`}
                                            value={lv}
                                            onChange={(e) => onSetRegionLevel(r.i, Number(e.target.value))}
                                            className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5 text-[11px] text-[var(--fg)]"
                                          >
                                            {sortedTiers.map((t) => (
                                              <option key={t.level} value={t.level}>
                                                {t.label}
                                              </option>
                                            ))}
                                          </select>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          {/* Summary cards */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
              <div className="text-[11px] text-[var(--fg-muted)]">制霸总分</div>
              <div className="mt-0.5 text-2xl font-extrabold tabular-nums text-[var(--accent)]">
                {stats.totalScore}
              </div>
              <div className="text-[10px] text-[var(--fg-muted)]">满分 {stats.maxScore}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
              <div className="text-[11px] text-[var(--fg-muted)]">已解锁县级区划</div>
              <div className="mt-0.5 text-2xl font-extrabold tabular-nums">
                {stats.visitedRegions}
                <span className="ml-1 text-xs font-medium text-[var(--fg-muted)]">
                  /{stats.totalRegions}
                </span>
              </div>
              <div className="text-[10px] text-[var(--fg-muted)]">
                覆盖率 {((stats.visitedRegions / stats.totalRegions) * 100).toFixed(2)}%
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
              <div className="text-[11px] text-[var(--fg-muted)]">足迹省份</div>
              <div className="mt-0.5 text-lg font-bold tabular-nums">
                {stats.visitedProvinces}/{stats.totalProvinces}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
              <div className="flex items-center gap-1 text-[11px] text-[var(--fg-muted)]">
                <Award className="h-3.5 w-3.5 text-amber-500" />
                <span>100% 通关</span>
              </div>
              <div className="mt-0.5 text-sm font-bold tabular-nums">
                {stats.conqueredProvinces} 省 · {stats.conqueredPrefectures} 市
              </div>
            </div>
          </div>

          {/* Hidden Rare Achievement Card (only visible once unlocked!) */}
          {hasSanshaAchievement && (
            <div className="flex items-center gap-3 rounded-xl border border-amber-500/45 bg-amber-50/90 px-3 py-2.5 dark:bg-amber-950/35">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-lg">
                🏆
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                  隐藏稀有成就已解锁
                </div>
                <div className="text-xs font-extrabold text-[var(--fg)]">
                  你居然去过三沙市？！
                </div>
              </div>
            </div>
          )}

          {/* Tier distribution */}
          <div>
            <h2 className="mb-2 text-xs font-semibold text-[var(--fg-muted)]">等级分布</h2>
            <div className="space-y-2">
              {sortedTiers.map((t) => {
                const count = stats.tierCounts[t.level] ?? 0;
                const pct = stats.totalRegions > 0 ? (count / stats.totalRegions) * 100 : 0;
                return (
                  <div key={t.level} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 font-medium">
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-black/15"
                          style={{ backgroundColor: t.level === 0 ? 'transparent' : t.color }}
                        />
                        {t.label}
                        <span className="text-[10px] text-[var(--fg-muted)]">({t.score}分)</span>
                      </span>
                      <span className="tabular-nums text-[var(--fg-muted)]">
                        {count} ({pct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-hover)]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(count > 0 ? 1.5 : 0, pct)}%`,
                          backgroundColor: t.level === 0 ? 'var(--fg-muted)' : t.color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Province leaderboard */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[var(--fg-muted)]">省级进度榜</h2>
              <div className="flex gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSortBy('score')}
                  className={`rounded-md px-2 py-0.5 cursor-pointer ${
                    sortBy === 'score'
                      ? 'bg-[var(--surface-hover)] font-semibold text-[var(--fg)]'
                      : 'text-[var(--fg-muted)]'
                  }`}
                >
                  按得分
                </button>
                <button
                  type="button"
                  onClick={() => setSortBy('percent')}
                  className={`rounded-md px-2 py-0.5 cursor-pointer ${
                    sortBy === 'percent'
                      ? 'bg-[var(--surface-hover)] font-semibold text-[var(--fg)]'
                      : 'text-[var(--fg-muted)]'
                  }`}
                >
                  按完成率
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              {sortedProvStats.map((p) => {
                const pct = p.total > 0 ? (p.visited / p.total) * 100 : 0;
                return (
                  <button
                    key={p.code}
                    type="button"
                    onClick={() => onFocusProvince(p.code)}
                    className="block w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-left transition hover:bg-[var(--surface-hover)] cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold">
                        {p.shortName}
                        {p.visited === p.total && p.total > 0 && (
                          <span className="ml-1.5 rounded bg-amber-500/20 px-1 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                            制霸
                          </span>
                        )}
                      </span>
                      <span className="tabular-nums text-[var(--fg-muted)]">
                        {p.visited}/{p.total} · {p.score}分
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--surface-hover)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
