export type Bounds = [number, number, number, number]; // [minX, minY, maxX, maxY]

export type LineKind = 'ten_dash_scs' | 'ten_dash_tw' | 'undemarcated' | 'sar_border' | 'maritime';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface RegionMeta {
  i: number;
  id: string;
  name: string;
  shortName: string;
  p: string; // provinceCode
  c: string; // prefectureCode
  cx: number;
  cy: number;
  bbox: Bounds;
  area: number;
}

export interface ProvinceMeta {
  code: string;
  name: string;
  shortName: string;
  cx: number;
  cy: number;
  count: number;
}

export interface PrefectureMeta {
  code: string;
  name: string;
  shortName: string;
  provinceCode: string;
  cx: number;
  cy: number;
  count: number;
}

export interface MapMeta {
  version: string;
  regionCount: number;
  mainBounds: Bounds;
  insetBounds: Bounds;
  provinces: ProvinceMeta[];
  prefectures: PrefectureMeta[];
  regions: RegionMeta[];
}

export interface TierConfig {
  level: number;
  label: string;
  color: string;
  score: number;
}

export interface RegionGeometryData {
  meta: RegionMeta;
  path: Path2D;
  polygons: number[][][][]; // MultiPolygon coordinates in Albers plane
}

export interface BorderChunk {
  bbox: Bounds;
  path: Path2D;
}

export interface LoadedMapData {
  meta: MapMeta;
  regions: RegionGeometryData[];
  regionById: Map<string, RegionGeometryData>;
  provinceByCode: Map<string, ProvinceMeta>;
  prefectureByCode: Map<string, PrefectureMeta>;
  provincePaths: Map<string, Path2D>;
  sanshaIndex: number;
  chinaLandPath: Path2D;
  countyBorderPath: Path2D;
  prefectureBorderPath: Path2D;
  provinceBorderPath: Path2D;
  countyBorderChunks: BorderChunk[];
  prefectureBorderChunks: BorderChunk[];
  provinceBorderChunks: BorderChunk[];
  linePaths: Record<LineKind, Path2D>;
}

export interface ExportOptions {
  format: 'landscape' | 'portrait' | 'pure';
  theme: 'light' | 'dark';
  title: string;
  signature: string;
  showLabels: boolean;
  showCountyBorders: boolean;
  hasSanshaAchievement?: boolean;
}

export interface SavePayloadV1 {
  v: 1;
  mapVersion: string;
  title: string;
  signature: string;
  tiers: TierConfig[];
  records: Record<string, number>;
}
