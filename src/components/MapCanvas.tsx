import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, forwardRef } from 'react';
import { Minus, Plus, RotateCcw, Tag } from 'lucide-react';
import type { LoadedMapData, TierConfig } from '../types/map';
import {
  buildSpatialIndex,
  computeInsetRect,
  hitTestAlbers,
  screenToAlbers,
  type InsetRect,
  type ViewportTransform,
} from '../engine/hitTest';
import {
  buildTierPaths,
  fitBoundsTransform,
  getMapPalette,
  renderBaseMap,
  renderInsetBox,
  renderOverlayScene,
} from '../engine/renderer';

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
const INSET_SHADOW_PAD = 16;
const SETTLE_DELAY_MS = 90;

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
  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const [size, setSize] = useState({ width: 1200, height: 800 });
  const [showLabels, setShowLabels] = useState(true);
  const [showInset, setShowInset] = useState(true);
  const [hoveredIndex, setHoveredIndex] = useState<number>(-1);

  const viewportRef = useRef<ViewportTransform>({ scale: 1, offsetX: 0, offsetY: 0 });
  const baseScaleRef = useRef<number>(1);
  const insetRectRef = useRef<InsetRect | null>(null);
  const hoveredIndexRef = useRef<number>(-1);
  const flashRef = useRef<{ index: number; alpha: number; rafId: number }>({
    index: -1,
    alpha: 0,
    rafId: 0,
  });

  const baseRafRef = useRef<number>(0);
  const baseModeRef = useRef<'full' | 'fast'>('full');
  const overlayRafRef = useRef<number>(0);
  const hoverRafRef = useRef<number>(0);
  const pendingHoverPtRef = useRef<{ localX: number; localY: number; clientX: number; clientY: number } | null>(null);
  const settleTimerRef = useRef<number>(0);

  // Offscreen snapshot of main map (without inset box) for 120fps pan/pinch/wheel blits
  const snapshotRef = useRef<{
    canvas: HTMLCanvasElement;
    viewport: ViewportTransform;
    width: number;
    height: number;
    dpr: number;
    valid: boolean;
  } | null>(null);

  // Offscreen cached 南海诸岛 inset box (including shadow margin)
  const insetCacheRef = useRef<{
    canvas: HTMLCanvasElement;
    width: number;
    height: number;
    dpr: number;
    valid: boolean;
  } | null>(null);

  const spatialIndex = useMemo(() => buildSpatialIndex(mapData.regions), [mapData.regions]);

  // Combine all visited regions into <= 5 Path2D objects once per data change
  const tierPaths = useMemo(
    () => buildTierPaths(mapData, values),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mapData, values, renderTick],
  );

  // Keep latest values/props in refs for smooth RAF rendering without rebinding listeners
  const stateRef = useRef({
    mapData,
    values,
    tierPaths,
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
    tierPaths,
    tiers,
    isDark,
    activeBrush,
    selectedIndex,
    showLabels,
    showInset,
    size,
  };

  const ensureCanvasSize = (canvas: HTMLCanvasElement, cssW: number, cssH: number, dpr: number) => {
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    return { targetW, targetH };
  };

  const drawOverlayNow = useCallback(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const s = stateRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ensureCanvasSize(canvas, s.size.width, s.size.height, dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    renderOverlayScene(
      ctx,
      s.size.width,
      s.size.height,
      viewportRef.current,
      insetRectRef.current,
      s.showInset,
      s.mapData,
      {
        isDark: s.isDark,
        hoveredIndex: hoveredIndexRef.current,
        selectedIndex: s.selectedIndex,
        flashIndex: flashRef.current.index,
        flashAlpha: flashRef.current.alpha,
      },
    );
  }, []);

  const scheduleOverlayDraw = useCallback(() => {
    if (overlayRafRef.current) return;
    overlayRafRef.current = window.requestAnimationFrame(() => {
      overlayRafRef.current = 0;
      drawOverlayNow();
    });
  }, [drawOverlayNow]);

  const blitInsetBox = useCallback((ctx: CanvasRenderingContext2D, dpr: number) => {
    const s = stateRef.current;
    if (!s.showInset) {
      insetRectRef.current = null;
      return;
    }
    const r = computeInsetRect(s.size.width, s.size.height, s.mapData.meta.insetBounds);
    insetRectRef.current = r;

    const cssW = r.w + INSET_SHADOW_PAD * 2;
    const cssH = r.h + INSET_SHADOW_PAD * 2;
    const pixW = Math.ceil(cssW * dpr);
    const pixH = Math.ceil(cssH * dpr);

    let cache = insetCacheRef.current;
    if (!cache || !cache.valid || cache.width !== pixW || cache.height !== pixH || cache.dpr !== dpr) {
      if (!cache) {
        cache = {
          canvas: document.createElement('canvas'),
          width: pixW,
          height: pixH,
          dpr,
          valid: false,
        };
        insetCacheRef.current = cache;
      }
      cache.canvas.width = pixW;
      cache.canvas.height = pixH;
      cache.width = pixW;
      cache.height = pixH;
      cache.dpr = dpr;

      const ictx = cache.canvas.getContext('2d');
      if (ictx) {
        ictx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ictx.clearRect(0, 0, cssW, cssH);
        const localRect: InsetRect = {
          x: INSET_SHADOW_PAD,
          y: INSET_SHADOW_PAD,
          w: r.w,
          h: r.h,
          scale: r.scale,
          offsetX: INSET_SHADOW_PAD + (r.offsetX - r.x),
          offsetY: INSET_SHADOW_PAD + (r.offsetY - r.y),
        };
        renderInsetBox(ictx, localRect, s.mapData, s.tierPaths, s.tiers, s.isDark, true, true);
      }
      cache.valid = true;
    }

    ctx.drawImage(cache.canvas, r.x - INSET_SHADOW_PAD, r.y - INSET_SHADOW_PAD, cssW, cssH);
  }, []);

  const drawFullBaseNow = useCallback(() => {
    const canvas = baseCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const s = stateRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { targetW, targetH } = ensureCanvasSize(canvas, s.size.width, s.size.height, dpr);

    insetRectRef.current = s.showInset
      ? computeInsetRect(s.size.width, s.size.height, s.mapData.meta.insetBounds)
      : null;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderBaseMap(
      ctx,
      s.size.width,
      s.size.height,
      viewportRef.current,
      s.mapData,
      s.values,
      s.tierPaths,
      s.tiers,
      {
        isDark: s.isDark,
        showLabels: s.showLabels,
        showCountyBorders: true,
        insetRectForLabelAvoidance: insetRectRef.current,
      },
    );

    // Snapshot main map BEFORE drawing inset box on top
    let snap = snapshotRef.current;
    if (!snap) {
      snap = {
        canvas: document.createElement('canvas'),
        viewport: { ...viewportRef.current },
        width: s.size.width,
        height: s.size.height,
        dpr,
        valid: false,
      };
      snapshotRef.current = snap;
    }
    if (snap.canvas.width !== targetW || snap.canvas.height !== targetH) {
      snap.canvas.width = targetW;
      snap.canvas.height = targetH;
    }
    const sctx = snap.canvas.getContext('2d');
    if (sctx) {
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clearRect(0, 0, targetW, targetH);
      sctx.drawImage(canvas, 0, 0);
      snap.viewport = { ...viewportRef.current };
      snap.width = s.size.width;
      snap.height = s.size.height;
      snap.dpr = dpr;
      snap.valid = true;
    }

    // Blit cached inset box
    blitInsetBox(ctx, dpr);
    // Sync highlight overlay to new viewport
    drawOverlayNow();
  }, [blitInsetBox, drawOverlayNow]);

  const drawFastBaseNow = useCallback(() => {
    const snap = snapshotRef.current;
    const s = stateRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (!snap || !snap.valid || snap.width !== s.size.width || snap.height !== s.size.height || snap.dpr !== dpr) {
      drawFullBaseNow();
      return;
    }

    const vp = viewportRef.current;
    const ratio = vp.scale / snap.viewport.scale;
    if (ratio > 2.4 || ratio < 0.42) {
      drawFullBaseNow();
      return;
    }

    const canvas = baseCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ensureCanvasSize(canvas, s.size.width, s.size.height, dpr);
    const palette = getMapPalette(s.isDark);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, s.size.width, s.size.height);

    const tx = vp.offsetX - snap.viewport.offsetX * ratio;
    const ty = vp.offsetY - snap.viewport.offsetY * ratio;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(ratio, ratio);
    ctx.drawImage(snap.canvas, 0, 0, snap.width, snap.height);
    ctx.restore();

    blitInsetBox(ctx, dpr);
    drawOverlayNow();
  }, [blitInsetBox, drawFullBaseNow, drawOverlayNow]);

  const scheduleFullDraw = useCallback(() => {
    if (settleTimerRef.current) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = 0;
    }
    baseModeRef.current = 'full';
    if (baseRafRef.current) return;
    baseRafRef.current = window.requestAnimationFrame(() => {
      baseRafRef.current = 0;
      baseModeRef.current = 'full';
      drawFullBaseNow();
    });
  }, [drawFullBaseNow]);

  const scheduleFastTransformDraw = useCallback(() => {
    if (settleTimerRef.current) {
      window.clearTimeout(settleTimerRef.current);
    }
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = 0;
      scheduleFullDraw();
    }, SETTLE_DELAY_MS);

    if (baseRafRef.current) return;
    baseModeRef.current = 'fast';
    baseRafRef.current = window.requestAnimationFrame(() => {
      baseRafRef.current = 0;
      if (baseModeRef.current === 'full') {
        drawFullBaseNow();
      } else {
        drawFastBaseNow();
      }
    });
  }, [drawFastBaseNow, drawFullBaseNow, scheduleFullDraw]);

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
    scheduleFullDraw();
  }, [scheduleFullDraw]);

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
        scheduleOverlayDraw();
        if (t < 1) {
          flashRef.current.rafId = requestAnimationFrame(step);
        } else {
          flashRef.current.index = -1;
          flashRef.current.alpha = 0;
          flashRef.current.rafId = 0;
          scheduleOverlayDraw();
        }
      };
      flashRef.current.rafId = requestAnimationFrame(step);
    },
    [scheduleOverlayDraw],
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
        scheduleFullDraw();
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
        scheduleFullDraw();
      },
    }),
    [animateFlash, resetView, scheduleFullDraw],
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

  // Invalidate caches & redraw when base visual inputs change
  useEffect(() => {
    if (snapshotRef.current) snapshotRef.current.valid = false;
    if (insetCacheRef.current) insetCacheRef.current.valid = false;
    if (size.width > 10 && size.height > 10 && !fittedOnceRef.current) {
      fittedOnceRef.current = true;
      resetView();
    } else {
      scheduleFullDraw();
    }
  }, [tierPaths, tiers, isDark, showLabels, showInset, size, resetView, scheduleFullDraw]);

  // Selection changes ONLY repaint the lightweight overlay canvas
  useEffect(() => {
    scheduleOverlayDraw();
  }, [selectedIndex, scheduleOverlayDraw]);

  // Cleanup pending timers/RAFs on unmount
  useEffect(() => {
    return () => {
      if (baseRafRef.current) cancelAnimationFrame(baseRafRef.current);
      if (overlayRafRef.current) cancelAnimationFrame(overlayRafRef.current);
      if (hoverRafRef.current) cancelAnimationFrame(hoverRafRef.current);
      if (flashRef.current.rafId) cancelAnimationFrame(flashRef.current.rafId);
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
    };
  }, []);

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
    (sx: number, sy: number, factor: number, fast = false) => {
      const vp = viewportRef.current;
      const minScale = baseScaleRef.current * MIN_SCALE_FACTOR;
      const nextScale = Math.max(minScale, Math.min(MAX_SCALE, vp.scale * factor));
      const ratio = nextScale / vp.scale;
      viewportRef.current = {
        scale: nextScale,
        offsetX: sx - (sx - vp.offsetX) * ratio,
        offsetY: sy - (sy - vp.offsetY) * ratio,
      };
      if (fast) scheduleFastTransformDraw();
      else scheduleFullDraw();
    },
    [scheduleFastTransformDraw, scheduleFullDraw],
  );

  // Wheel listener (non-passive so we can preventDefault)
  useEffect(() => {
    const canvas = baseCanvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const delta = -e.deltaY;
      const factor = Math.exp(delta * (e.ctrlKey ? 0.008 : 0.0018));
      zoomAt(sx, sy, factor, true);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const getLocalCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const clearHover = useCallback(() => {
    if (hoveredIndexRef.current !== -1) {
      hoveredIndexRef.current = -1;
      setHoveredIndex(-1);
      scheduleOverlayDraw();
    }
  }, [scheduleOverlayDraw]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getLocalCoords(e);
    pointersRef.current.set(e.pointerId, pt);

    if (pointersRef.current.size === 2) {
      if (dragRef.current.mode === 'brush') onEndStroke();
      dragRef.current.mode = 'pan';
      const pts = [...pointersRef.current.values()];
      dragRef.current.pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      dragRef.current.moved = true;
      clearHover();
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
      clearHover();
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
        zoomAt(midX, midY, dist / dragRef.current.pinchDist, true);
      }
      dragRef.current.pinchDist = dist;
      return;
    }

    const drag = dragRef.current;
    if (drag.active) {
      const dist = Math.hypot(pt.x - drag.startX, pt.y - drag.startY);
      if (dist > 4) {
        drag.moved = true;
        clearHover();
      }

      if (drag.mode === 'brush' && stateRef.current.activeBrush !== null) {
        const { ax, ay } = screenToAlbers(pt.x, pt.y, viewportRef.current, insetRectRef.current);
        const hit = hitTestAlbers(ax, ay, spatialIndex, stateRef.current.mapData.regions);
        if (hit >= 0 && hit !== drag.lastPainted) {
          drag.lastPainted = hit;
          onPaintRegion(hit, stateRef.current.activeBrush);
        }
      } else if (drag.moved) {
        viewportRef.current = {
          ...viewportRef.current,
          offsetX: viewportRef.current.offsetX + (pt.x - drag.lastX),
          offsetY: viewportRef.current.offsetY + (pt.y - drag.lastY),
        };
        scheduleFastTransformDraw();
      }
      drag.lastX = pt.x;
      drag.lastY = pt.y;
      return;
    }

    // Idle mouse hover: direct DOM tooltip move + RAF-throttled hit-test (zero React re-render per pixel)
    if (e.pointerType === 'mouse') {
      const tip = tooltipRef.current;
      if (tip) {
        const tx = Math.min(window.innerWidth - 220, e.clientX + 14);
        const ty = Math.max(60, e.clientY - 46);
        tip.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
      }

      pendingHoverPtRef.current = {
        localX: pt.x,
        localY: pt.y,
        clientX: e.clientX,
        clientY: e.clientY,
      };
      if (!hoverRafRef.current) {
        hoverRafRef.current = window.requestAnimationFrame(() => {
          hoverRafRef.current = 0;
          const pending = pendingHoverPtRef.current;
          pendingHoverPtRef.current = null;
          if (!pending || dragRef.current.active) return;

          const { ax, ay } = screenToAlbers(
            pending.localX,
            pending.localY,
            viewportRef.current,
            insetRectRef.current,
          );
          const hit = hitTestAlbers(ax, ay, spatialIndex, stateRef.current.mapData.regions);
          if (hit !== hoveredIndexRef.current) {
            hoveredIndexRef.current = hit;
            setHoveredIndex(hit);
            scheduleOverlayDraw();
            const el = tooltipRef.current;
            if (el) {
              const tx = Math.min(window.innerWidth - 220, pending.clientX + 14);
              const ty = Math.max(60, pending.clientY - 46);
              el.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
            }
          }
        });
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
      if (drag.moved) {
        // Snap immediately to crisp unsimplified vectors when pan ends
        scheduleFullDraw();
      } else {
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
    pendingHoverPtRef.current = null;
    clearHover();
  };

  const hoveredRegion = hoveredIndex >= 0 ? mapData.regions[hoveredIndex]?.meta : null;
  const hoveredProv = hoveredRegion ? mapData.provinceByCode.get(hoveredRegion.p) : null;
  const hoveredPref = hoveredRegion ? mapData.prefectureByCode.get(hoveredRegion.c) : null;
  const hoveredTier = hoveredRegion ? tiers.find((t) => t.level === (values[hoveredRegion.i] ?? 0)) : null;
  const showTooltip = Boolean(hoveredRegion && selectedIndex !== hoveredRegion.i);

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden touch-none select-none">
      {/* Bottom Canvas: cached unsimplified map + inset box */}
      <canvas
        ref={baseCanvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        className={`block h-full w-full ${
          activeBrush !== null ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Top Canvas: ultra-lightweight hover / selection / flash highlights */}
      <canvas
        ref={overlayCanvasRef}
        className="pointer-events-none absolute inset-0 block h-full w-full"
      />

      {/* Hover Tooltip (positioned via direct DOM transform, zero re-render per mouse pixel) */}
      <div
        ref={tooltipRef}
        style={{
          left: 0,
          top: 0,
          transform: 'translate3d(-9999px, -9999px, 0)',
          visibility: showTooltip ? 'visible' : 'hidden',
        }}
        className="pointer-events-none fixed z-30 rounded-xl glass-panel px-2.5 py-1.5 text-xs shadow-lg will-change-transform"
      >
        {hoveredRegion && (
          <>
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
          </>
        )}
      </div>

      {/* Bottom-left Map Controls */}
      <div className="fixed bottom-4 left-3 z-20 flex flex-col gap-1.5 sm:bottom-5 sm:left-5">
        <div className="flex flex-col overflow-hidden rounded-xl glass-panel shadow-md">
          <button
            type="button"
            title="放大"
            onClick={() => zoomAt(size.width / 2, size.height / 2, 1.4, false)}
            className="flex h-9 w-9 items-center justify-center text-[var(--fg)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
          </button>
          <div className="h-px bg-[var(--border)]" />
          <button
            type="button"
            title="缩小"
            onClick={() => zoomAt(size.width / 2, size.height / 2, 1 / 1.4, false)}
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
