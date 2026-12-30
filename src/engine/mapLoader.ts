import { feature, merge, mesh } from 'topojson-client';
import type {
  BorderChunk,
  LineKind,
  LoadedMapData,
  MapMeta,
  PrefectureMeta,
  ProvinceMeta,
  RegionGeometryData,
} from '../types/map';

interface CountyProps {
  id: string;
  p: string;
  c: string;
}

interface LineProps {
  kind: LineKind;
}

interface TopoGeom<P> {
  type: string;
  properties: P;
}

interface TopoGeometryCollection<P> {
  type: 'GeometryCollection';
  geometries: Array<TopoGeom<P>>;
}

interface ChinaTopology {
  type: 'Topology';
  objects: {
    counties: TopoGeometryCollection<CountyProps>;
    lines: TopoGeometryCollection<LineProps>;
  };
  arcs: number[][][];
  transform?: { scale: [number, number]; translate: [number, number] };
}

interface GeoFeature<G, P> {
  type: 'Feature';
  properties: P;
  geometry: G;
}

interface GeoFeatureCollection<G, P> {
  type: 'FeatureCollection';
  features: Array<GeoFeature<G, P>>;
}

type PolyGeometry =
  | { type: 'Polygon'; coordinates: number[][][] }
  | { type: 'MultiPolygon'; coordinates: number[][][][] };

type LineGeometry =
  | { type: 'LineString'; coordinates: number[][] }
  | { type: 'MultiLineString'; coordinates: number[][][] };

function addMultiPolygonToPath(path: Path2D, multi: number[][][][]): void {
  for (let p = 0; p < multi.length; p++) {
    const polygon = multi[p];
    for (let r = 0; r < polygon.length; r++) {
      const ring = polygon[r];
      if (ring.length === 0) continue;
      path.moveTo(ring[0][0], ring[0][1]);
      for (let i = 1; i < ring.length; i++) {
        path.lineTo(ring[i][0], ring[i][1]);
      }
      path.closePath();
    }
  }
}

function addMultiLineToPath(path: Path2D, lines: number[][][]): void {
  for (let l = 0; l < lines.length; l++) {
    const seg = lines[l];
    if (seg.length === 0) continue;
    path.moveTo(seg[0][0], seg[0][1]);
    for (let i = 1; i < seg.length; i++) {
      path.lineTo(seg[i][0], seg[i][1]);
    }
  }
}

function buildLinePathFromMesh(multiLineCoords: number[][][]): Path2D {
  const path = new Path2D();
  addMultiLineToPath(path, multiLineCoords);
  return path;
}

function buildBorderChunks(multiLineCoords: number[][][], cols = 8, rows = 6): BorderChunk[] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let l = 0; l < multiLineCoords.length; l++) {
    const seg = multiLineCoords[l];
    for (let i = 0; i < seg.length; i++) {
      const x = seg[i][0];
      const y = seg[i][1];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  if (!Number.isFinite(minX)) return [];

  const spanX = Math.max(1e-6, maxX - minX);
  const spanY = Math.max(1e-6, maxY - minY);
  const cellCount = cols * rows;
  const cells: Array<{
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    path: Path2D;
    hasData: boolean;
  }> = Array.from({ length: cellCount }, () => ({
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    path: new Path2D(),
    hasData: false,
  }));

  for (let l = 0; l < multiLineCoords.length; l++) {
    const seg = multiLineCoords[l];
    if (seg.length === 0) continue;
    const mid = seg[seg.length >> 1];
    const col = Math.min(cols - 1, Math.max(0, Math.floor(((mid[0] - minX) / spanX) * cols)));
    const row = Math.min(rows - 1, Math.max(0, Math.floor(((mid[1] - minY) / spanY) * rows)));
    const cell = cells[row * cols + col];
    cell.hasData = true;
    cell.path.moveTo(seg[0][0], seg[0][1]);
    for (let i = 0; i < seg.length; i++) {
      const x = seg[i][0];
      const y = seg[i][1];
      if (i > 0) cell.path.lineTo(x, y);
      if (x < cell.minX) cell.minX = x;
      if (y < cell.minY) cell.minY = y;
      if (x > cell.maxX) cell.maxX = x;
      if (y > cell.maxY) cell.maxY = y;
    }
  }

  const chunks: BorderChunk[] = [];
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (!c.hasData) continue;
    chunks.push({
      bbox: [c.minX, c.minY, c.maxX, c.maxY],
      path: c.path,
    });
  }
  return chunks;
}

const MAP_DATA_VERSION = '2026.2';

export async function loadMapData(onProgress?: (label: string) => void): Promise<LoadedMapData> {
  onProgress?.('正在加载中国县级行政区数据…');

  const [metaRes, topoRes] = await Promise.all([
    fetch(`/map/meta.json?v=${MAP_DATA_VERSION}`),
    fetch(`/map/china-counties.topo.json?v=${MAP_DATA_VERSION}`),
  ]);

  if (!metaRes.ok || !topoRes.ok) {
    throw new Error(`地图数据加载失败（meta: ${metaRes.status}, topo: ${topoRes.status}）`);
  }

  const [meta, topo] = (await Promise.all([metaRes.json(), topoRes.json()])) as [MapMeta, ChinaTopology];

  onProgress?.('正在构建矢量地图…');

  const countyFC = feature(
    topo as unknown as Parameters<typeof feature>[0],
    topo.objects.counties as unknown as Parameters<typeof feature>[1],
  ) as unknown as GeoFeatureCollection<PolyGeometry, CountyProps>;
  const featureById = new Map<string, number[][][][]>();
  for (const f of countyFC.features) {
    const id = f.properties.id;
    const geom = f.geometry;
    if (geom.type === 'Polygon') {
      featureById.set(id, [geom.coordinates]);
    } else if (geom.type === 'MultiPolygon') {
      featureById.set(id, geom.coordinates);
    }
  }

  const regions: RegionGeometryData[] = [];
  const regionById = new Map<string, RegionGeometryData>();

  for (const rMeta of meta.regions) {
    const polygons = featureById.get(rMeta.id) ?? [];
    const path = new Path2D();
    addMultiPolygonToPath(path, polygons);
    const data: RegionGeometryData = { meta: rMeta, path, polygons };
    regions.push(data);
    regionById.set(rMeta.id, data);
  }

  // Build crisp shared boundary meshes (no double-drawn edges)
  const topoArg = topo as unknown as Parameters<typeof mesh>[0];
  const countiesArg = topo.objects.counties as unknown as Parameters<typeof mesh>[1];
  const propsOf = (obj: unknown): CountyProps | undefined =>
    (obj as { properties?: CountyProps } | undefined)?.properties;

  const countyMesh = mesh(topoArg, countiesArg, (a, b) => {
    const pa = propsOf(a);
    const pb = propsOf(b);
    return a !== b && Boolean(pa && pb && pa.p === pb.p && pa.c === pb.c);
  });
  const prefectureMesh = mesh(topoArg, countiesArg, (a, b) => {
    const pa = propsOf(a);
    const pb = propsOf(b);
    return a !== b && Boolean(pa && pb && pa.p === pb.p && pa.c !== pb.c);
  });
  const provinceMesh = mesh(topoArg, countiesArg, (a, b) => {
    const pa = propsOf(a);
    const pb = propsOf(b);
    return a === b || !pa || !pb || pa.p !== pb.p;
  });

  // Build merged per-province silhouettes (34 Path2Ds for crisp National View hover & spotlight)
  const geomsByProv = new Map<string, Array<TopoGeom<CountyProps>>>();
  for (const g of topo.objects.counties.geometries) {
    const p = g.properties.p;
    let list = geomsByProv.get(p);
    if (!list) {
      list = [];
      geomsByProv.set(p, list);
    }
    list.push(g);
  }
  const provincePaths = new Map<string, Path2D>();
  for (const [pCode, list] of geomsByProv.entries()) {
    const pMerged = merge(
      topoArg,
      list as unknown as Parameters<typeof merge>[1],
    ) as unknown as { type: 'MultiPolygon'; coordinates: number[][][][] };
    const pPath = new Path2D();
    addMultiPolygonToPath(pPath, pMerged.coordinates);
    provincePaths.set(pCode, pPath);
  }

  const sanshaIndex = regions.findIndex((r) => r.meta.id === '460300');

  // Build merged unsimplified outer China land silhouette (1 fill call instead of 2,875!)
  const landMulti = merge(
    topoArg,
    topo.objects.counties.geometries as unknown as Parameters<typeof merge>[1],
  ) as unknown as { type: 'MultiPolygon'; coordinates: number[][][][] };
  const chinaLandPath = new Path2D();
  addMultiPolygonToPath(chinaLandPath, landMulti.coordinates);

  const countyBorderPath = buildLinePathFromMesh(countyMesh.coordinates);
  const prefectureBorderPath = buildLinePathFromMesh(prefectureMesh.coordinates);
  const provinceBorderPath = buildLinePathFromMesh(provinceMesh.coordinates);
  const countyBorderChunks = buildBorderChunks(countyMesh.coordinates, 8, 6);
  const prefectureBorderChunks = buildBorderChunks(prefectureMesh.coordinates, 8, 6);
  const provinceBorderChunks = buildBorderChunks(provinceMesh.coordinates, 8, 6);

  const linePaths: Record<LineKind, Path2D> = {
    ten_dash_scs: new Path2D(),
    ten_dash_tw: new Path2D(),
    undemarcated: new Path2D(),
    sar_border: new Path2D(),
    maritime: new Path2D(),
  };

  const linesFC = feature(
    topo as unknown as Parameters<typeof feature>[0],
    topo.objects.lines as unknown as Parameters<typeof feature>[1],
  ) as unknown as GeoFeatureCollection<LineGeometry, LineProps>;
  for (const f of linesFC.features) {
    const kind = f.properties.kind;
    const target = linePaths[kind];
    if (!target) continue;
    if (f.geometry.type === 'LineString') {
      addMultiLineToPath(target, [f.geometry.coordinates]);
    } else if (f.geometry.type === 'MultiLineString') {
      addMultiLineToPath(target, f.geometry.coordinates);
    }
  }

  const provinceByCode = new Map<string, ProvinceMeta>();
  for (const p of meta.provinces) provinceByCode.set(p.code, p);

  const prefectureByCode = new Map<string, PrefectureMeta>();
  for (const pref of meta.prefectures) prefectureByCode.set(pref.code, pref);

  return {
    meta,
    regions,
    regionById,
    provinceByCode,
    prefectureByCode,
    provincePaths,
    sanshaIndex,
    chinaLandPath,
    countyBorderPath,
    prefectureBorderPath,
    provinceBorderPath,
    countyBorderChunks,
    prefectureBorderChunks,
    provinceBorderChunks,
    linePaths,
  };
}
