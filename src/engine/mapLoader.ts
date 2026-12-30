import { feature, mesh } from 'topojson-client';
import type { LineKind, LoadedMapData, MapMeta, PrefectureMeta, ProvinceMeta, RegionGeometryData } from '../types/map';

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

export async function loadMapData(onProgress?: (label: string) => void): Promise<LoadedMapData> {
  onProgress?.('正在加载中国县级行政区数据…');

  const [metaRes, topoRes] = await Promise.all([
    fetch('/map/meta.json'),
    fetch('/map/china-counties.topo.json'),
  ]);

  if (!metaRes.ok || !topoRes.ok) {
    throw new Error(`地图数据加载失败（meta: ${metaRes.status}, topo: ${topoRes.status}）`);
  }

  const [meta, topo] = (await Promise.all([metaRes.json(), topoRes.json()])) as [MapMeta, ChinaTopology];

  onProgress?.('正在构建未简化矢量路径…');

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

  const countyBorderPath = buildLinePathFromMesh(countyMesh.coordinates);
  const prefectureBorderPath = buildLinePathFromMesh(prefectureMesh.coordinates);
  const provinceBorderPath = buildLinePathFromMesh(provinceMesh.coordinates);

  const linePaths: Record<LineKind, Path2D> = {
    ten_dash: new Path2D(),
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
    countyBorderPath,
    prefectureBorderPath,
    provinceBorderPath,
    linePaths,
  };
}
