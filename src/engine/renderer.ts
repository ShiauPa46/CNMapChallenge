import type { BorderChunk, Bounds, LoadedMapData, TierConfig } from '../types/map';
import type { InsetRect, ViewportTransform } from './hitTest';

export interface MapPalette {
  bg: string;
  ocean: string;
  land: string;
  countyBorder: string;
  prefectureBorder: string;
  provinceBorder: string;
  tenDash: string;
  undemarcated: string;
  sarBorder: string;
  maritime: string;
  label: string;
  labelHalo: string;
  insetBg: string;
  insetBorder: string;
  insetTitle: string;
  hoverStroke: string;
  flashFill: string;
}

export function getMapPalette(isDark: boolean): MapPalette {
  if (isDark) {
    return {
      bg: '#0f172a',
      ocean: '#111d33',
      land: '#23314a',
      countyBorder: 'rgba(148, 163, 184, 0.24)',
      prefectureBorder: 'rgba(148, 163, 184, 0.50)',
      provinceBorder: 'rgba(226, 232, 240, 0.85)',
      tenDash: '#f8fafc',
      undemarcated: 'rgba(226, 232, 240, 0.85)',
      sarBorder: 'rgba(226, 232, 240, 0.65)',
      maritime: 'rgba(148, 163, 184, 0.45)',
      label: '#e2e8f0',
      labelHalo: 'rgba(15, 23, 42, 0.88)',
      insetBg: '#0c1526',
      insetBorder: 'rgba(148, 163, 184, 0.55)',
      insetTitle: '#cbd5e1',
      hoverStroke: '#ffffff',
      flashFill: 'rgba(255, 255, 255, 0.42)',
    };
  }
  return {
    bg: '#eef2f6',
    ocean: '#e2ecf5',
    land: '#ffffff',
    countyBorder: 'rgba(100, 116, 139, 0.28)',
    prefectureBorder: 'rgba(71, 85, 105, 0.50)',
    provinceBorder: 'rgba(30, 41, 59, 0.82)',
    tenDash: '#1e293b',
    undemarcated: 'rgba(30, 41, 59, 0.82)',
    sarBorder: 'rgba(51, 65, 85, 0.65)',
    maritime: 'rgba(71, 85, 105, 0.45)',
    label: '#1e293b',
    labelHalo: 'rgba(255, 255, 255, 0.9)',
    insetBg: '#e4eef7',
    insetBorder: 'rgba(51, 65, 85, 0.5)',
    insetTitle: '#334155',
    hoverStroke: '#0f172a',
    flashFill: 'rgba(15, 23, 42, 0.20)',
  };
}

export function fitBoundsTransform(
  bounds: Bounds,
  width: number,
  height: number,
  padding: { top?: number; right?: number; bottom?: number; left?: number } = {},
): ViewportTransform {
  const padT = padding.top ?? 24;
  const padR = padding.right ?? 24;
  const padB = padding.bottom ?? 24;
  const padL = padding.left ?? 24;
  const availW = Math.max(100, width - padL - padR);
  const availH = Math.max(100, height - padT - padB);
  const bw = bounds[2] - bounds[0];
  const bh = bounds[3] - bounds[1];
  const scale = Math.min(availW / bw, availH / bh);
  return {
    scale,
    offsetX: padL + (availW - bw * scale) / 2 - bounds[0] * scale,
    offsetY: padT + (availH - bh * scale) / 2 - bounds[1] * scale,
  };
}

export function buildTierPaths(mapData: LoadedMapData, values: Uint8Array): Array<Path2D | null> {
  const paths: Array<Path2D | null> = [null, null, null, null, null, null];
  const regions = mapData.regions;
  const limit = Math.min(regions.length, values.length);
  for (let i = 0; i < limit; i++) {
    const lv = values[i];
    if (lv >= 1 && lv <= 5) {
      let target = paths[lv];
      if (!target) {
        target = new Path2D();
        paths[lv] = target;
      }
      target.addPath(regions[i].path);
    }
  }
  return paths;
}

function strokeChunks(ctx: CanvasRenderingContext2D, chunks: BorderChunk[], viewBounds: Bounds): void {
  const [vx0, vy0, vx1, vy1] = viewBounds;
  for (let i = 0; i < chunks.length; i++) {
    const ch = chunks[i];
    const bb = ch.bbox;
    if (bb[2] < vx0 || bb[0] > vx1 || bb[3] < vy0 || bb[1] > vy1) continue;
    ctx.stroke(ch.path);
  }
}

function boundsIntersect(a: Bounds, b: Bounds): boolean {
  return a[2] >= b[0] && a[0] <= b[2] && a[3] >= b[1] && a[1] <= b[3];
}

function drawVectorScene(
  ctx: CanvasRenderingContext2D,
  mapData: LoadedMapData,
  tierPaths: Array<Path2D | null>,
  colorByLevel: string[],
  palette: MapPalette,
  invScale: number,
  viewBounds: Bounds,
  options: {
    showCountyBorders: boolean;
    isInset: boolean;
    insetWidth?: number;
  },
): void {
  // 1 call for entire China unsimplified land silhouette
  ctx.fillStyle = palette.land;
  ctx.fill(mapData.chinaLandPath);

  // <= 5 calls for all colored regions combined
  for (let lv = 1; lv <= 5; lv++) {
    const p = tierPaths[lv];
    if (!p) continue;
    ctx.fillStyle = colorByLevel[lv];
    ctx.fill(p);
  }

  // Borders — spatially culled & crisp screen-space widths
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const pxScale = 1 / invScale;
  const insetW = options.insetWidth ?? 0;

  if (options.showCountyBorders) {
    if (options.isInset) {
      if (insetW >= 190) {
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = palette.countyBorder;
        ctx.lineWidth = 0.45 * invScale;
        strokeChunks(ctx, mapData.countyBorderChunks, viewBounds);
        ctx.restore();
      }
    } else if (pxScale >= 0.45) {
      const alphaBoost = Math.min(1, (pxScale - 0.3) / 1.4);
      ctx.save();
      ctx.globalAlpha = alphaBoost;
      ctx.strokeStyle = palette.countyBorder;
      ctx.lineWidth = 0.65 * invScale;
      strokeChunks(ctx, mapData.countyBorderChunks, viewBounds);
      ctx.restore();
    }
  }

  if (!options.isInset || insetW >= 190) {
    ctx.strokeStyle = palette.prefectureBorder;
    ctx.lineWidth = (options.isInset ? 0.5 : 0.8) * invScale;
    strokeChunks(ctx, mapData.prefectureBorderChunks, viewBounds);
  }

  ctx.strokeStyle = palette.provinceBorder;
  ctx.lineWidth = (options.isInset ? 0.8 : 1.3) * invScale;
  strokeChunks(ctx, mapData.provinceBorderChunks, viewBounds);

  // SAR borders
  ctx.strokeStyle = palette.sarBorder;
  ctx.lineWidth = 0.8 * invScale;
  ctx.stroke(mapData.linePaths.sar_border);

  // Maritime estuary line
  if (!options.isInset) {
    ctx.strokeStyle = palette.maritime;
    ctx.lineWidth = 0.7 * invScale;
    ctx.stroke(mapData.linePaths.maritime);

    // Undemarcated border (dashed)
    ctx.save();
    ctx.setLineDash([4 * invScale, 3 * invScale]);
    ctx.strokeStyle = palette.undemarcated;
    ctx.lineWidth = 1.2 * invScale;
    ctx.stroke(mapData.linePaths.undemarcated);
    ctx.restore();
  }

  // Ten-dash line (南海断续线 + 台湾以东第10段)
  ctx.strokeStyle = palette.tenDash;
  ctx.lineWidth = (options.isInset ? 1.85 : 2.1) * invScale;
  ctx.stroke(mapData.linePaths.ten_dash);
}

interface LabelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

function drawLabels(
  ctx: CanvasRenderingContext2D,
  mapData: LoadedMapData,
  viewport: ViewportTransform,
  width: number,
  height: number,
  palette: MapPalette,
  insetRect: InsetRect | null,
  values: Uint8Array,
): void {
  const placed: LabelBox[] = [];
  if (insetRect) {
    placed.push({
      x0: insetRect.x - 4,
      y0: insetRect.y - 4,
      x1: insetRect.x + insetRect.w + 4,
      y1: insetRect.y + insetRect.h + 4,
    });
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';

  const scale = viewport.scale;
  const tryPlace = (text: string, ax: number, ay: number, fontSize: number, bold: boolean) => {
    const sx = ax * scale + viewport.offsetX;
    const sy = ay * scale + viewport.offsetY;
    if (sx < -20 || sx > width + 20 || sy < -10 || sy > height + 10) return;

    const estW = text.length * fontSize * 1.02 + 6;
    const estH = fontSize + 4;
    const box: LabelBox = {
      x0: sx - estW / 2,
      y0: sy - estH / 2,
      x1: sx + estW / 2,
      y1: sy + estH / 2,
    };
    for (let i = 0; i < placed.length; i++) {
      if (boxesOverlap(box, placed[i])) return;
    }
    placed.push(box);

    ctx.font = `${bold ? '600' : '500'} ${fontSize}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = palette.labelHalo;
    ctx.strokeText(text, sx, sy);
    ctx.fillStyle = palette.label;
    ctx.fillText(text, sx, sy);
  };

  if (scale < 1.9) {
    const fontSize = Math.max(10, Math.min(13, 11 * Math.pow(scale, 0.25)));
    for (const p of mapData.meta.provinces) {
      tryPlace(p.shortName, p.cx, p.cy, fontSize, true);
    }
  } else if (scale < 5.0) {
    for (const pref of mapData.meta.prefectures) {
      tryPlace(pref.shortName, pref.cx, pref.cy, 11, true);
    }
  } else {
    const visitedFirst: number[] = [];
    const rest: number[] = [];
    for (let i = 0; i < mapData.regions.length; i++) {
      const r = mapData.regions[i].meta;
      const sx = r.cx * scale + viewport.offsetX;
      const sy = r.cy * scale + viewport.offsetY;
      if (sx < -40 || sx > width + 40 || sy < -20 || sy > height + 20) continue;
      if (values[i] > 0) visitedFirst.push(i);
      else rest.push(i);
    }
    for (const idx of visitedFirst) {
      const r = mapData.regions[idx].meta;
      tryPlace(r.shortName, r.cx, r.cy, 11.5, true);
    }
    for (const idx of rest) {
      const r = mapData.regions[idx].meta;
      tryPlace(r.shortName, r.cx, r.cy, 11, false);
    }
  }
}

export interface BaseMapOptions {
  isDark: boolean;
  showLabels: boolean;
  showCountyBorders: boolean;
  insetRectForLabelAvoidance: InsetRect | null;
  backgroundOverride?: string;
}

export function renderBaseMap(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  viewport: ViewportTransform,
  mapData: LoadedMapData,
  values: Uint8Array,
  tierPaths: Array<Path2D | null>,
  tiers: TierConfig[],
  options: BaseMapOptions,
): void {
  const palette = getMapPalette(options.isDark);
  const colorByLevel: string[] = Array(6).fill(palette.land);
  for (const t of tiers) {
    colorByLevel[t.level] = t.color;
  }

  ctx.fillStyle = options.backgroundOverride ?? palette.bg;
  ctx.fillRect(0, 0, width, height);

  const viewBounds: Bounds = [
    -viewport.offsetX / viewport.scale - 2,
    -viewport.offsetY / viewport.scale - 2,
    (width - viewport.offsetX) / viewport.scale + 2,
    (height - viewport.offsetY) / viewport.scale + 2,
  ];

  ctx.save();
  ctx.translate(viewport.offsetX, viewport.offsetY);
  ctx.scale(viewport.scale, viewport.scale);
  drawVectorScene(ctx, mapData, tierPaths, colorByLevel, palette, 1 / viewport.scale, viewBounds, {
    showCountyBorders: options.showCountyBorders,
    isInset: false,
  });
  ctx.restore();

  if (options.showLabels) {
    drawLabels(
      ctx,
      mapData,
      viewport,
      width,
      height,
      palette,
      options.insetRectForLabelAvoidance,
      values,
    );
  }
}

export function renderInsetBox(
  ctx: CanvasRenderingContext2D,
  r: InsetRect,
  mapData: LoadedMapData,
  tierPaths: Array<Path2D | null>,
  tiers: TierConfig[],
  isDark: boolean,
  showCountyBorders = true,
  withShadow = true,
): void {
  const palette = getMapPalette(isDark);
  const colorByLevel: string[] = Array(6).fill(palette.land);
  for (const t of tiers) {
    colorByLevel[t.level] = t.color;
  }

  if (withShadow) {
    ctx.save();
    ctx.shadowColor = isDark ? 'rgba(0,0,0,0.45)' : 'rgba(15,23,42,0.12)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = palette.insetBg;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.restore();
  } else {
    ctx.fillStyle = palette.insetBg;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();

  ctx.translate(r.offsetX, r.offsetY);
  ctx.scale(r.scale, r.scale);
  drawVectorScene(ctx, mapData, tierPaths, colorByLevel, palette, 1 / r.scale, mapData.meta.insetBounds, {
    showCountyBorders,
    isInset: true,
    insetWidth: r.w,
  });
  ctx.restore();

  ctx.strokeStyle = palette.insetBorder;
  ctx.lineWidth = 1.25;
  ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);

  const capSize = Math.max(9, Math.min(12, Math.round(r.w * 0.088)));
  ctx.save();
  ctx.font = `600 ${capSize}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = palette.insetTitle;
  ctx.fillText('南海诸岛', r.x + r.w / 2, r.y + r.h - 5);
  ctx.restore();
}

export interface OverlayOptions {
  isDark: boolean;
  hoveredIndex: number;
  selectedIndex: number;
  flashIndex: number;
  flashAlpha: number;
}

export function renderOverlayScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  viewport: ViewportTransform,
  insetRect: InsetRect | null,
  showInset: boolean,
  mapData: LoadedMapData,
  options: OverlayOptions,
): void {
  ctx.clearRect(0, 0, width, height);

  const hasFlash = options.flashIndex >= 0 && options.flashAlpha > 0;
  const hasSelected = options.selectedIndex >= 0;
  const hasHovered = options.hoveredIndex >= 0 && options.hoveredIndex !== options.selectedIndex;
  if (!hasFlash && !hasSelected && !hasHovered) return;

  const palette = getMapPalette(options.isDark);
  const regions = mapData.regions;

  const drawHighlights = (invScale: number) => {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (hasFlash) {
      const target = regions[options.flashIndex];
      if (target) {
        ctx.save();
        ctx.globalAlpha = options.flashAlpha;
        ctx.fillStyle = palette.flashFill;
        ctx.fill(target.path);
        ctx.restore();
      }
    }
    if (hasSelected) {
      const target = regions[options.selectedIndex];
      if (target) {
        ctx.strokeStyle = palette.hoverStroke;
        ctx.lineWidth = 2.4 * invScale;
        ctx.stroke(target.path);
      }
    }
    if (hasHovered) {
      const target = regions[options.hoveredIndex];
      if (target) {
        ctx.strokeStyle = palette.hoverStroke;
        ctx.lineWidth = 1.8 * invScale;
        ctx.stroke(target.path);
      }
    }
  };

  // Main map highlights
  ctx.save();
  ctx.translate(viewport.offsetX, viewport.offsetY);
  ctx.scale(viewport.scale, viewport.scale);
  drawHighlights(1 / viewport.scale);
  ctx.restore();

  // Clip highlights into South China Sea inset box if relevant
  if (showInset && insetRect) {
    const ib = mapData.meta.insetBounds;
    const anyInInset =
      (hasFlash && regions[options.flashIndex] && boundsIntersect(regions[options.flashIndex].meta.bbox, ib)) ||
      (hasSelected && regions[options.selectedIndex] && boundsIntersect(regions[options.selectedIndex].meta.bbox, ib)) ||
      (hasHovered && regions[options.hoveredIndex] && boundsIntersect(regions[options.hoveredIndex].meta.bbox, ib));

    if (anyInInset) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(insetRect.x, insetRect.y, insetRect.w, insetRect.h);
      ctx.clip();
      ctx.translate(insetRect.offsetX, insetRect.offsetY);
      ctx.scale(insetRect.scale, insetRect.scale);
      drawHighlights(1 / insetRect.scale);
      ctx.restore();
    }
  }
}

export interface RenderOptions {
  isDark: boolean;
  showInset: boolean;
  showLabels: boolean;
  showCountyBorders: boolean;
  insetRect: InsetRect | null;
  hoveredIndex: number;
  selectedIndex: number;
  flashIndex: number;
  flashAlpha: number;
  backgroundOverride?: string;
}

export function renderMapScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  viewport: ViewportTransform,
  mapData: LoadedMapData,
  values: Uint8Array,
  tiers: TierConfig[],
  options: RenderOptions,
): void {
  const tierPaths = buildTierPaths(mapData, values);
  renderBaseMap(ctx, width, height, viewport, mapData, values, tierPaths, tiers, {
    isDark: options.isDark,
    showLabels: options.showLabels,
    showCountyBorders: options.showCountyBorders,
    insetRectForLabelAvoidance: options.showInset ? options.insetRect : null,
    backgroundOverride: options.backgroundOverride,
  });

  if (options.showInset && options.insetRect) {
    renderInsetBox(
      ctx,
      options.insetRect,
      mapData,
      tierPaths,
      tiers,
      options.isDark,
      options.showCountyBorders,
      true,
    );
  }
}
