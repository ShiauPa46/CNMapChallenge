import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, forwardRef } from 'react';
import { Minus, Plus, RotateCcw, Tag } from 'lucide-react';
import type { LoadedMapData, TierConfig } from '../types/map';
import { buildSpatialIndex, computeInsetRect, hitTestAlbers, screenToAlbers, type InsetRect, type ViewportTransform } from '../engine/hitTest';
import { fitBoundsTransform, renderMapScene } from '../engine/renderer';

export interface MapCanvasHandle {
  focusRegion: (index: number) => void;
  focusProvince: (code: string) => void;
  resetView: () => void;
}

interface MapCanvasProps {
  mapData: LoadedMapData;
  values: Uint8Array;
  renderTick: number;
  tiers: TierConfig[];
  isDark: boolean;
  activeBrush: number | null;
  selectedIndex: number;
  onSelectRegion: (index: number, screenX: number, screenY: number) => void;
  onClearSelection: () => void;
  onBeginStroke: () => void;
  onPaintRegion: (index: number, level: number) => void;
  onEndStroke: () => void;
}

const MIN_SCALE_FACTOR = 0.75;
const MAX_SCALE = 36;

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(
  {
    mapData,
    values,
    renderTick,
    tiers,
    isDark,
    activeBrush,
    selectedIndex,
    onSelectRegion,
    onClearSelection,
    onBeginStroke,
    onPaintRegion,
    onEndStroke,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 1200, height: 800 });
  const [showLabels, setShowLabels] = useState(true);
  const [showInset, setShowInset] = useState(true);
  const [hoverInfo, setHoverInfo] = useState<{
    index: number;
    x: number;
    y: number;
  } | null>(null);

  const viewportRef = useRef<ViewportTransform>({ scale: 1, offsetX: 0, offsetY: 0 });
  const baseScaleRef = useRef<number>(1);
  const insetRectRef = useRef<InsetRect | null>(null);
  const hoveredIndexRef = useRef<number>(-1);
  const flashRef = useRef<{ index: number; alpha: number; rafId: number }>({
    index: -1,
    alpha: 0,
    rafId: 0,
  });
  const rafDrawRef = useRef<number>(0);

  const spatialIndex = useMemo(() => buildSpatialIndex(mapData.regions), [mapData.regions]);

  // Keep latest values/props in refs for smooth RAF rendering without rebinding listeners
  const stateRef = useRef({
    mapData,
    values,
    tiers,
    isDark,
    activeBrush,
    selectedIndex,
    showLabels,
    showInset,
    size,
  });
  stateRef.current = {
    mapData,
    values,
    tiers,
    isDark,
    activeBrush,
    selectedIndex,
    showLabels,
    showInset,
    size,
  };

  const scheduleDraw = useCallback(() => {
    if (rafDrawRef.current) return;
    rafDrawRef.current = window.requestAnimationFrame(() => {
      rafDrawRef.current = 0;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const s = stateRef.current;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(s.size.width * dpr);
      const targetH = Math.round(s.size.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      insetRectRef.current = s.showInset
        ? computeInsetRect(s.size.width, s.size.height, s.mapData.meta.insetBounds)
        : null;

      renderMapScene(ctx, s.size.width, s.size.height, viewportRef.current, s.mapData, s.values, s.tiers, {
        isDark: s.isDark,
        showInset: s.showInset,
        showLabels: s.showLabels,
        showCountyBorders: true,
        insetRect: insetRectRef.current,
        hoveredIndex: hoveredIndexRef.current,
        selectedIndex: s.selectedIndex,
        flashIndex: flashRef.current.index,
        flashAlpha: flashRef.current.alpha,
      });
    });
  }, []);

  const resetView = useCallback(() => {
    const { width, height } = stateRef.current.size;
    const isMobile = width < 640;
    const fit = fitBoundsTransform(stateRef.current.mapData.meta.mainBounds, width, height, {
      top: isMobile ? 116 : 82,
      right: 24,
      bottom: isMobile ? 84 : 28,
      left: 24,
    });
    viewportRef.current = fit;
    baseScaleRef.current = fit.scale;
    scheduleDraw();
  }, [scheduleDraw]);

  const animateFlash = useCallback(
    (index: number) => {
      if (flashRef.current.rafId) {
        cancelAnimationFrame(flashRef.current.rafId);
      }
      const start = performance.now();
      const duration = 1100;
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        flashRef.current.index = index;
        flashRef.current.alpha = Math.sin(t * Math.PI * 3) * (1 - t) * 0.9;
        scheduleDraw();
        if (t < 1) {
          flashRef.current.rafId = requestAnimationFrame(step);
        } else {
          flashRef.current.index = -1;
          flashRef.current.alpha = 0;
          flashRef.current.rafId = 0;
          scheduleDraw();
        }
      };
      flashRef.current.rafId = requestAnimationFrame(step);
    },
    [scheduleDraw],
  );

  useImperativeHandle(
    ref,
    () => ({
      resetView,
      focusRegion(index: number) {
        const r = stateRef.current.mapData.regions[index];
        if (!r) return;
        const { width, height } = stateRef.current.size;
        const bb = r.meta.bbox;
        const pad = Math.max(bb[2] - bb[0], bb[3] - bb[1]) * 1.4;
        const targetBounds: [number, number, number, number] = [
          bb[0] - pad,
          bb[1] - pad,
          bb[2] + pad,
          bb[3] + pad,
        ];
        const fit = fitBoundsTransform(targetBounds, width, height, {
          top: 90,
          right: 60,
          bottom: 60,
          left: 60,
        });
        fit.scale = Math.min(MAX_SCALE, Math.max(baseScaleRef.current * 2.2, fit.scale));
        const cx = (bb[0] + bb[2]) / 2;
        const cy = (bb[1] + bb[3]) / 2;
        fit.offsetX = width / 2 - cx * fit.scale;
        fit.offsetY = height / 2 - cy * fit.scale;
        viewportRef.current = fit;
        animateFlash(index);
      },
      focusProvince(code: string) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const r of stateRef.current.mapData.regions) {
          if (r.meta.p !== code) continue;
          const bb = r.meta.bbox;
          if (bb[0] < minX) minX = bb[0];
          if (bb[1] < minY) minY = bb[1];
          if (bb[2] > maxX) maxX = bb[2];
          if (bb[3] > maxY) maxY = bb[3];
        }
        if (!Number.isFinite(minX)) return;
        const { width, height } = stateRef.current.size;
        viewportRef.current = fitBoundsTransform([minX, minY, maxX, maxY], width, height, {
          top: 96,
          right: 48,
          bottom: 56,
          left: 48,
        });
        scheduleDraw();
      },
    }),
    [animateFlash, resetView, scheduleDraw],
  );

  // Observe container resize
  const fittedOnceRef = useRef(false);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 10 || rect.height < 10) return;
      setSize({ width: rect.width, height: rect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (size.width > 10 && size.height > 10 && !fittedOnceRef.current) {
      fittedOnceRef.current = true;
      resetView();
    } else {
      scheduleDraw();
    }
  }, [size, resetView, scheduleDraw]);

  // Redraw whenever data/theme/selection changes
  useEffect(() => {
    scheduleDraw();
  }, [renderTick, tiers, isDark, selectedIndex, showLabels, showInset, scheduleDraw]);

  // Pointer & Wheel gestures
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragRef = useRef<{
    active: boolean;
    mode: 'pan' | 'brush';
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    pinchDist: number;
    lastPainted: number;
  }>({
    active: false,
    mode: 'pan',
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    moved: false,
    pinchDist: 0,
    lastPainted: -1,
  });

  const zoomAt = useCallback(
    (sx: number, sy: number, factor: number) => {
      const vp = viewportRef.current;
      const minScale = baseScaleRef.current * MIN_SCALE_FACTOR;
      const nextScale = Math.max(minScale, Math.min(MAX_SCALE, vp.scale * factor));
      const ratio = nextScale / vp.scale;
      viewportRef.current = {
        scale: nextScale,
        offsetX: sx - (sx - vp.offsetX) * ratio,
        offsetY: sy - (sy - vp.offsetY) * ratio,
      };
      scheduleDraw();
    },
    [scheduleDraw],
  );

  // Wheel listener (non-passive so we can preventDefault)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const delta = -e.deltaY;
      const factor = Math.exp(delta * (e.ctrlKey ? 0.008 : 0.0018));
      zoomAt(sx, sy, factor);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const getLocalCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getLocalCoords(e);
    pointersRef.current.set(e.pointerId, pt);

    if (pointersRef.current.size === 2) {
      // Switch to pinch zoom
      if (dragRef.current.mode === 'brush') onEndStroke();
      dragRef.current.mode = 'pan';
      const pts = [...pointersRef.current.values()];
      dragRef.current.pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      dragRef.current.moved = true;
      return;
    }

    const brush = stateRef.current.activeBrush;
    const useBrush = brush !== null && !e.shiftKey;
    dragRef.current = {
      active: true,
      mode: useBrush ? 'brush' : 'pan',
      startX: pt.x,
      startY: pt.y,
      lastX: pt.x,
      lastY: pt.y,
      moved: false,
      pinchDist: 0,
      lastPainted: -1,
    };

    if (useBrush && brush !== null) {
      onBeginStroke();
      onClearSelection();
      const { ax, ay } = screenToAlbers(pt.x, pt.y, viewportRef.current, insetRectRef.current);
      const hit = hitTestAlbers(ax, ay, spatialIndex, stateRef.current.mapData.regions);
      if (hit >= 0) {
        dragRef.current.lastPainted = hit;
        onPaintRegion(hit, brush);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getLocalCoords(e);
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, pt);
    }

    if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      if (dragRef.current.pinchDist > 10) {
        zoomAt(midX, midY, dist / dragRef.current.pinchDist);
      }
      dragRef.current.pinchDist = dist;
      return;
    }

    const drag = dragRef.current;
    if (drag.active) {
      const dist = Math.hypot(pt.x - drag.startX, pt.y - drag.startY);
      if (dist > 4) drag.moved = true;

      if (drag.mode === 'brush' && stateRef.current.activeBrush !== null) {
        const { ax, ay } = screenToAlbers(pt.x, pt.y, viewportRef.current, insetRectRef.current);
        const hit = hitTestAlbers(ax, ay, spatialIndex, stateRef.current.mapData.regions);
        if (hit >= 0 && hit !== drag.lastPainted) {
          drag.lastPainted = hit;
          onPaintRegion(hit, stateRef.current.activeBrush);
        }
      } else {
        viewportRef.current = {
          ...viewportRef.current,
          offsetX: viewportRef.current.offsetX + (pt.x - drag.lastX),
          offsetY: viewportRef.current.offsetY + (pt.y - drag.lastY),
        };
        scheduleDraw();
      }
      drag.lastX = pt.x;
      drag.lastY = pt.y;
    }

    // Hover highlight (mouse)
    if (e.pointerType === 'mouse') {
      const { ax, ay } = screenToAlbers(pt.x, pt.y, viewportRef.current, insetRectRef.current);
      const hit = hitTestAlbers(ax, ay, spatialIndex, stateRef.current.mapData.regions);
      if (hit !== hoveredIndexRef.current) {
        hoveredIndexRef.current = hit;
        scheduleDraw();
      }
      if (hit >= 0) {
        setHoverInfo({ index: hit, x: e.clientX, y: e.clientY });
      } else {
        setHoverInfo(null);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getLocalCoords(e);
    pointersRef.current.delete(e.pointerId);
    const drag = dragRef.current;

    if (drag.active && drag.mode === 'brush') {
      onEndStroke();
      drag.active = false;
      return;
    }

    if (drag.active && pointersRef.current.size === 0) {
      drag.active = false;
      if (!drag.moved) {
        const { ax, ay } = screenToAlbers(pt.x, pt.y, viewportRef.current, insetRectRef.current);
        const hit = hitTestAlbers(ax, ay, spatialIndex, stateRef.current.mapData.regions);
        if (hit >= 0) {
          onSelectRegion(hit, e.clientX, e.clientY);
        } else {
          onClearSelection();
        }
      }
    }
  };

  const handlePointerLeave = () => {
    hoveredIndexRef.current = -1;
    setHoverInfo(null);
    scheduleDraw();
  };

  const hoveredRegion = hoverInfo ? mapData.regions[hoverInfo.index]?.meta : null;
  const hoveredProv = hoveredRegion ? mapData.provinceByCode.get(hoveredRegion.p) : null;
  const hoveredPref = hoveredRegion ? mapData.prefectureByCode.get(hoveredRegion.c) : null;
  const hoveredTier = hoveredRegion ? tiers.find((t) => t.level === (values[hoveredRegion.i] ?? 0)) : null;

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden touch-none select-none">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        className={`block h-full w-full ${
          activeBrush !== null ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Hover Tooltip */}
      {hoverInfo && hoveredRegion && selectedIndex !== hoveredRegion.i && (
        <div
          style={{
            left: Math.min(window.innerWidth - 220, hoverInfo.x + 14),
            top: Math.max(60, hoverInfo.y - 46),
          }}
          className="pointer-events-none fixed z-30 rounded-xl glass-panel px-2.5 py-1.5 text-xs shadow-lg"
        >
          <div className="flex items-center gap-1.5 font-semibold text-[var(--fg)]">
            <span
              className="h-2.5 w-2.5 rounded-full border border-black/15"
              style={{
                backgroundColor: hoveredTier && hoveredTier.level > 0 ? hoveredTier.color : 'transparent',
              }}
            />
            <span>{hoveredRegion.name}</span>
            <span className="font-normal text-[var(--fg-muted)]">· {hoveredTier?.label}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--fg-muted)]">
            {hoveredProv?.name}
            {hoveredPref && hoveredPref.name !== hoveredProv?.name ? ` · ${hoveredPref.name}` : ''}
          </div>
        </div>
      )}

      {/* Bottom-left Map Controls */}
      <div className="fixed bottom-4 left-3 z-20 flex flex-col gap-1.5 sm:bottom-5 sm:left-5">
        <div className="flex flex-col overflow-hidden rounded-xl glass-panel shadow-md">
          <button
            type="button"
            title="放大"
            onClick={() => zoomAt(size.width / 2, size.height / 2, 1.4)}
            className="flex h-9 w-9 items-center justify-center text-[var(--fg)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
          </button>
          <div className="h-px bg-[var(--border)]" />
          <button
            type="button"
            title="缩小"
            onClick={() => zoomAt(size.width / 2, size.height / 2, 1 / 1.4)}
            className="flex h-9 w-9 items-center justify-center text-[var(--fg)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <Minus className="h-4 w-4" />
          </button>
          <div className="h-px bg-[var(--border)]" />
          <button
            type="button"
            title="重置视野"
            onClick={resetView}
            className="flex h-9 w-9 items-center justify-center text-[var(--fg)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          title={showLabels ? '隐藏地名标签' : '显示地名标签'}
          onClick={() => setShowLabels((v) => !v)}
          className={`flex h-9 w-9 items-center justify-center rounded-xl glass-panel shadow-md cursor-pointer ${
            showLabels ? 'text-[var(--accent)]' : 'text-[var(--fg-muted)]'
          }`}
        >
          <Tag className="h-4 w-4" />
        </button>
        <button
          type="button"
          title={showInset ? '隐藏南海插图框' : '显示南海插图框'}
          onClick={() => setShowInset((v) => !v)}
          className={`hidden h-9 w-9 items-center justify-center rounded-xl glass-panel text-[11px] font-bold shadow-md sm:flex cursor-pointer ${
            showInset ? 'text-[var(--accent)]' : 'text-[var(--fg-muted)]'
          }`}
        >
          南海
        </button>
      </div>
    </div>
  );
});
