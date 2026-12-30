import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  List,
  MousePointerClick,
  Redo2,
  Settings,
  Share2,
  Undo2,
} from 'lucide-react';
import type { LoadedMapData } from './types/map';
import { loadMapData } from './engine/mapLoader';
import { useMapStore } from './state/useMapStore';
import { MapCanvas, type MapCanvasHandle } from './components/MapCanvas';
import { LevelPopover } from './components/LevelPopover';
import { RegionPanel } from './components/RegionPanel';
import { ExportModal } from './components/ExportModal';
import { SettingsModal } from './components/SettingsModal';

function useIsDark(theme: 'system' | 'light' | 'dark'): boolean {
  const [sysDark, setSysDark] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return sysDark;
}

export function App() {
  const [mapData, setMapData] = useState<LoadedMapData | null>(null);
  const [loadLabel, setLoadLabel] = useState('正在初始化…');
  const [loadError, setLoadError] = useState<string | null>(null);

  const [panelOpen, setPanelOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [selection, setSelection] = useState<{ index: number; x: number; y: number } | null>(null);

  const mapRef = useRef<MapCanvasHandle>(null);

  useEffect(() => {
    let cancelled = false;
    loadMapData((label) => {
      if (!cancelled) setLoadLabel(label);
    })
      .then((data) => {
        if (!cancelled) setMapData(data);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : '加载地图失败');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const store = useMapStore(mapData?.meta ?? null);
  const isDark = useIsDark(store.theme);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  // Keyboard shortcuts: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        store.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store]);

  const handleShare = async () => {
    try {
      const url = await store.createShareUrl();
      window.history.replaceState(null, '', url.slice(window.location.origin.length));
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        showToast('分享链接已复制（包含全部县级足迹）');
      } else {
        showToast('已更新地址栏链接，请复制分享');
      }
    } catch {
      showToast('生成分享链接失败');
    }
  };

  const selectedMeta = selection && mapData ? mapData.regions[selection.index]?.meta : null;
  const selectedProv = selectedMeta && mapData ? mapData.provinceByCode.get(selectedMeta.p) : null;
  const selectedPref = selectedMeta && mapData ? mapData.prefectureByCode.get(selectedMeta.c) : null;
  const selectedPrefIndices = useMemo(() => {
    if (!selectedMeta || !mapData) return [];
    return mapData.regions.filter((r) => r.meta.c === selectedMeta.c).map((r) => r.meta.i);
  }, [selectedMeta, mapData]);

  const sortedTiers = useMemo(() => [...store.tiers].sort((a, b) => b.level - a.level), [store.tiers]);

  if (loadError) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center">
        <div className="max-w-sm rounded-2xl glass-panel p-6 shadow-xl">
          <h1 className="text-base font-bold text-red-500">地图加载失败</h1>
          <p className="mt-2 text-xs text-[var(--fg-muted)]">{loadError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            刷新重试
          </button>
        </div>
      </div>
    );
  }

  if (!mapData || !store.stats) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 rounded-2xl glass-panel px-8 py-6 shadow-lg">
          <div className="h-8 w-8 animate-spin rounded-full border-3 border-[var(--border)] border-t-[var(--accent)]" />
          <div className="text-sm font-medium text-[var(--fg)]">{loadLabel}</div>
          <div className="text-xs text-[var(--fg-muted)]">2,876 个未简化县级行政区矢量轮廓</div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden">
      {/* Main Full-Bleed Canvas */}
      <MapCanvas
        ref={mapRef}
        mapData={mapData}
        values={store.values}
        renderTick={store.renderTick}
        tiers={store.tiers}
        isDark={isDark}
        activeBrush={store.activeBrush}
        selectedIndex={selection?.index ?? -1}
        onSelectRegion={(index, x, y) => setSelection({ index, x, y })}
        onClearSelection={() => setSelection(null)}
        onBeginStroke={store.beginStroke}
        onPaintRegion={store.paintRegionInStroke}
        onEndStroke={store.endStroke}
      />

      {/* Shared Link Banner */}
      {store.isViewingShared && (
        <div className="fixed left-1/2 top-28 z-30 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full glass-panel px-3.5 py-1.5 text-xs shadow-lg xl:top-20">
          <span className="font-medium">正在查看分享地图</span>
          <button
            type="button"
            onClick={() => {
              store.saveSharedAsOwn();
              showToast('已保存到本地记录');
            }}
            className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[11px] font-semibold text-white cursor-pointer"
          >
            覆盖保存为我的
          </button>
          <button
            type="button"
            onClick={() => {
              store.exitSharedView();
              showToast('已返回本地记录');
            }}
            className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-[11px] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            返回我的
          </button>
        </div>
      )}

      {/* Top Floating Toolbar */}
      <header
        className={`pointer-events-none fixed left-0 top-0 z-20 flex flex-col gap-2 p-2.5 transition-[right] duration-200 sm:p-3.5 ${
          panelOpen
            ? 'right-0 sm:right-[360px] 2xl:flex-row 2xl:items-center 2xl:justify-between'
            : 'right-0 xl:flex-row xl:items-center xl:justify-between'
        }`}
      >
        {/* Left: Brand & Live Score */}
        <div
          className={`pointer-events-auto flex items-center justify-between gap-2 ${
            panelOpen ? '2xl:justify-start' : 'xl:justify-start'
          }`}
        >
          <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-2xl glass-panel px-3 py-1.5 shadow-md">
            <div className="flex items-baseline gap-1.5">
              <span className="text-sm font-extrabold tracking-tight text-[var(--fg)]">中国县级制霸</span>
              <span className="hidden text-[10px] font-medium text-[var(--fg-muted)] 2xl:inline">未简化版</span>
            </div>
            <div className="h-4 w-px bg-[var(--border)]" />
            <div className="flex items-baseline gap-1 tabular-nums">
              <span className="text-base font-black text-[var(--accent)]">{store.stats.totalScore}</span>
              <span className="text-[11px] text-[var(--fg-muted)]">分</span>
            </div>
            <div className="hidden items-baseline gap-1 text-[11px] tabular-nums text-[var(--fg-muted)] md:flex">
              <span>{store.stats.visitedRegions}/{store.stats.totalRegions} 县</span>
              <span>·</span>
              <span>{store.stats.visitedProvinces}/{store.stats.totalProvinces} 省</span>
            </div>
          </div>

          {/* Compact action buttons (shown when toolbar stacks vertically) */}
          <div className={`flex shrink-0 items-center gap-1 ${panelOpen ? '2xl:hidden' : 'xl:hidden'}`}>
            <button
              type="button"
              title="撤销 (Ctrl+Z)"
              disabled={!store.canUndo}
              onClick={store.undo}
              className="hidden h-9 w-9 items-center justify-center rounded-xl glass-panel shadow-md hover:bg-[var(--surface-hover)] disabled:opacity-35 sm:flex cursor-pointer disabled:cursor-default"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="重做 (Ctrl+Y)"
              disabled={!store.canRedo}
              onClick={store.redo}
              className="hidden h-9 w-9 items-center justify-center rounded-xl glass-panel shadow-md hover:bg-[var(--surface-hover)] disabled:opacity-35 sm:flex cursor-pointer disabled:cursor-default"
            >
              <Redo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="打开区划与统计"
              onClick={() => setPanelOpen((v) => !v)}
              className="inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl glass-panel px-2.5 text-xs font-semibold shadow-md hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <List className="h-4 w-4" />
              <span className="hidden sm:inline">区划/统计</span>
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              title="复制压缩分享链接"
              className="hidden h-9 w-9 items-center justify-center rounded-xl glass-panel shadow-md hover:bg-[var(--surface-hover)] sm:flex cursor-pointer"
            >
              <Share2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="设置"
              onClick={() => setSettingsOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-xl glass-panel shadow-md hover:bg-[var(--surface-hover)] cursor-pointer"
            >
              <Settings className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="导出海报"
              onClick={() => setExportOpen(true)}
              className="inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-[var(--accent)] px-3 text-xs font-semibold text-white shadow-md cursor-pointer"
            >
              <ImageIcon className="h-4 w-4" />
              <span className="hidden sm:inline">导出海报</span>
            </button>
          </div>
        </div>

        {/* Center: Brush / Mode Selector */}
        <div
          className={`pointer-events-auto flex w-fit max-w-full items-center gap-1 overflow-x-auto no-scrollbar rounded-2xl glass-panel p-1 shadow-md ${
            panelOpen ? '2xl:mx-auto' : 'xl:mx-auto'
          }`}
        >
          <button
            type="button"
            title="点击县区弹出等级选择（默认，拖拽移动地图）"
            onClick={() => store.setActiveBrush(null)}
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
              store.activeBrush === null
                ? 'bg-[var(--fg)] text-[var(--surface)]'
                : 'text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg)]'
            }`}
          >
            <MousePointerClick className="h-3.5 w-3.5" />
            <span>点选</span>
          </button>
          <div className="h-4 w-px shrink-0 bg-[var(--border)]" />
          {sortedTiers.map((t) => {
            const active = store.activeBrush === t.level;
            return (
              <button
                key={t.level}
                type="button"
                title={t.level === 0 ? '擦除模式：按住拖过设为未到访' : `画刷模式：按住拖过涂成「${t.label}」`}
                onClick={() => store.setActiveBrush(active ? null : t.level)}
                className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--fg)] ring-2 ring-[var(--fg)]'
                    : 'text-[var(--fg)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full border border-black/15"
                  style={{ backgroundColor: t.level === 0 ? 'transparent' : t.color }}
                />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Right: Actions (Desktop single-row) */}
        <div
          className={`pointer-events-auto hidden shrink-0 items-center gap-1.5 whitespace-nowrap ${
            panelOpen ? '2xl:flex' : 'xl:flex'
          }`}
        >
          <div className="flex items-center overflow-hidden rounded-2xl glass-panel shadow-md">
            <button
              type="button"
              title="撤销 (Ctrl+Z)"
              disabled={!store.canUndo}
              onClick={store.undo}
              className="flex h-9 w-9 items-center justify-center hover:bg-[var(--surface-hover)] disabled:opacity-35 cursor-pointer disabled:cursor-default"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <div className="h-4 w-px bg-[var(--border)]" />
            <button
              type="button"
              title="重做 (Ctrl+Y)"
              disabled={!store.canRedo}
              onClick={store.redo}
              className="flex h-9 w-9 items-center justify-center hover:bg-[var(--surface-hover)] disabled:opacity-35 cursor-pointer disabled:cursor-default"
            >
              <Redo2 className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl glass-panel px-3 text-xs font-semibold shadow-md hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <List className="h-3.5 w-3.5" />
            <span>区划 / 统计</span>
          </button>

          <button
            type="button"
            onClick={() => void handleShare()}
            title="复制压缩分享链接"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl glass-panel shadow-md hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <Share2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="设置与导入导出"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl glass-panel shadow-md hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-white shadow-md transition hover:opacity-90 cursor-pointer"
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>导出海报</span>
          </button>
        </div>
      </header>

      {/* Brush hint */}
      {store.activeBrush !== null && (
        <div className="pointer-events-none fixed bottom-4 left-1/2 z-20 -translate-x-1/2 rounded-full glass-panel px-3 py-1 text-[11px] font-medium text-[var(--fg-muted)] shadow">
          画刷模式中：拖动涂色 · 按住 Shift 可拖动地图 · 点「点选」退出
        </div>
      )}

      {/* Attribution pill (desktop bottom-center) */}
      {store.activeBrush === null && (
        <div className="pointer-events-none fixed bottom-2.5 left-1/2 z-10 hidden -translate-x-1/2 text-[10px] text-[var(--fg-muted)]/75 md:block">
          底图：天地图标准行政区划（未简化 · 台澎金马22县市，金马归福建 · 香港3区 · 澳门1块 · 含南海十段线）
        </div>
      )}

      {/* Level Picker Popover */}
      {selection && selectedMeta && (
        <LevelPopover
          x={selection.x}
          y={selection.y}
          regionName={selectedMeta.name}
          provinceName={selectedProv?.name ?? ''}
          prefectureName={selectedPref?.name ?? ''}
          currentLevel={store.values[selectedMeta.i] ?? 0}
          tiers={store.tiers}
          prefectureCount={selectedPrefIndices.length}
          onSelect={(level) => {
            store.setRegionLevel(selectedMeta.i, level);
            setSelection(null);
          }}
          onBatchPrefecture={(level) => {
            store.setRegionsLevelBatch(selectedPrefIndices, level);
            setSelection(null);
            showToast(`已将 ${selectedPref?.name ?? ''}（${selectedPrefIndices.length}区县）批量标记`);
          }}
          onClose={() => setSelection(null)}
        />
      )}

      {/* Side Drawer */}
      <RegionPanel
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        mapData={mapData}
        values={store.values}
        tiers={store.tiers}
        stats={store.stats}
        onFocusRegion={(index) => {
          mapRef.current?.focusRegion(index);
          if (window.innerWidth < 768) setPanelOpen(false);
        }}
        onFocusProvince={(code) => {
          mapRef.current?.focusProvince(code);
          if (window.innerWidth < 768) setPanelOpen(false);
        }}
        onSetRegionLevel={store.setRegionLevel}
        onBatchSet={(indices, level) => {
          store.setRegionsLevelBatch(indices, level);
          const tier = store.tierByLevel.get(level);
          showToast(`已批量标记 ${indices.length} 个区县为「${tier?.label ?? ''}」`);
        }}
      />

      {/* Export Modal */}
      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        mapData={mapData}
        values={store.values}
        tiers={store.tiers}
        stats={store.stats}
        title={store.title}
        onTitleChange={store.setTitle}
        signature={store.signature}
        onSignatureChange={store.setSignature}
        defaultDark={isDark}
      />

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        tiers={store.tiers}
        onTiersChange={store.setTiers}
        onResetTiers={store.resetTiers}
        theme={store.theme}
        onThemeChange={store.setTheme}
        onExportJson={store.exportJsonPayload}
        onImportJson={store.importJsonPayload}
        onClearAll={store.clearAll}
      />

      {/* Toast */}
      {toast && (
        <div className="pointer-events-none fixed bottom-16 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[var(--fg)] px-4 py-2 text-xs font-medium text-[var(--surface)] shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
