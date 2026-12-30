import RBush from 'rbush';
import type { Bounds, RegionGeometryData } from '../types/map';

export interface SpatialItem {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  index: number;
}

export interface ViewportTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface InsetRect {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

export function buildSpatialIndex(regions: RegionGeometryData[]): RBush<SpatialItem> {
  const tree = new RBush<SpatialItem>();
  const items: SpatialItem[] = regions.map((r) => ({
    minX: r.meta.bbox[0],
    minY: r.meta.bbox[1],
    maxX: r.meta.bbox[2],
    maxY: r.meta.bbox[3],
    index: r.meta.i,
  }));
  tree.load(items);
  return tree;
}

function pointInRing(x: number, y: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInPolygon(x: number, y: number, polygon: number[][][]): boolean {
  if (polygon.length === 0) return false;
  if (!pointInRing(x, y, polygon[0])) return false;
  for (let h = 1; h < polygon.length; h++) {
    if (pointInRing(x, y, polygon[h])) return false;
  }
  return true;
}

function pointInMultiPolygon(x: number, y: number, multi: number[][][][]): boolean {
  for (let p = 0; p < multi.length; p++) {
    if (pointInPolygon(x, y, multi[p])) return true;
  }
  return false;
}

export function hitTestAlbers(
  ax: number,
  ay: number,
  tree: RBush<SpatialItem>,
  regions: RegionGeometryData[],
): number {
  const candidates = tree.search({ minX: ax, minY: ay, maxX: ax, maxY: ay });
  if (candidates.length === 0) return -1;

  let bestIndex = -1;
  let bestArea = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const r = regions[candidates[i].index];
    if (pointInMultiPolygon(ax, ay, r.polygons)) {
      if (r.meta.area < bestArea) {
        bestArea = r.meta.area;
        bestIndex = r.meta.i;
      }
    }
  }
  return bestIndex;
}

export function computeInsetRect(
  canvasWidth: number,
  canvasHeight: number,
  insetBounds: Bounds,
  options?: { marginRight?: number; marginBottom?: number; maxHeightRatio?: number; minWidth?: number },
): InsetRect {
  const [ix0, iy0, ix1, iy1] = insetBounds;
  const iw = ix1 - ix0;
  const ih = iy1 - iy0;
  const aspect = iw / ih;

  const isCompact = canvasWidth < 640;
  const maxH = canvasHeight * (options?.maxHeightRatio ?? (isCompact ? 0.19 : 0.21));
  const minW = options?.minWidth ?? (isCompact ? 80 : 92);
  let h = Math.max(minW / aspect, Math.min(maxH, canvasWidth * 0.17));
  let w = h * aspect;
  if (w > canvasWidth * 0.22 && !options?.maxHeightRatio) {
    w = canvasWidth * 0.22;
    h = w / aspect;
  } else if (w > canvasWidth * 0.30) {
    w = canvasWidth * 0.30;
    h = w / aspect;
  }

  const pad = 4;
  const scale = Math.min((w - pad * 2) / iw, (h - pad * 2) / ih);
  const drawW = iw * scale;
  const drawH = ih * scale;

  const x = canvasWidth - w - (options?.marginRight ?? (isCompact ? 12 : 20));
  const y = canvasHeight - h - (options?.marginBottom ?? (isCompact ? 14 : 20));

  return {
    x,
    y,
    w,
    h,
    scale,
    offsetX: x + (w - drawW) / 2 - ix0 * scale,
    offsetY: y + (h - drawH) / 2 - iy0 * scale,
  };
}

export function screenToAlbers(
  sx: number,
  sy: number,
  viewport: ViewportTransform,
  insetRect: InsetRect | null,
): { ax: number; ay: number; inInset: boolean } {
  if (
    insetRect &&
    sx >= insetRect.x &&
    sx <= insetRect.x + insetRect.w &&
    sy >= insetRect.y &&
    sy <= insetRect.y + insetRect.h
  ) {
    return {
      ax: (sx - insetRect.offsetX) / insetRect.scale,
      ay: (sy - insetRect.offsetY) / insetRect.scale,
      inInset: true,
    };
  }
  return {
    ax: (sx - viewport.offsetX) / viewport.scale,
    ay: (sy - viewport.offsetY) / viewport.scale,
    inInset: false,
  };
}
