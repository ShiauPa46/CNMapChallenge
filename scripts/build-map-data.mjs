import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { geoConicEqualArea } from 'd3-geo';
import { topology } from 'topojson-server';
import { merge as topoMerge } from 'topojson-client';
import polylabelImport from 'polylabel';

const polylabel = typeof polylabelImport === 'function' ? polylabelImport : polylabelImport.default;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const SOURCE_PATH = process.argv[2] || process.env.MAP_SOURCE_PATH;
if (!SOURCE_PATH) {
  console.error('Usage: node scripts/build-map-data.mjs <path-to-中国_县.geojson>');
  process.exit(1);
}
if (!fs.existsSync(SOURCE_PATH)) {
  console.error(`Source GeoJSON not found: ${SOURCE_PATH}`);
  process.exit(1);
}

// ---------- Lookup Tables ----------

const PROVINCES = {
  '11': { name: '北京市', shortName: '北京' },
  '12': { name: '天津市', shortName: '天津' },
  '13': { name: '河北省', shortName: '河北' },
  '14': { name: '山西省', shortName: '山西' },
  '15': { name: '内蒙古自治区', shortName: '内蒙古' },
  '21': { name: '辽宁省', shortName: '辽宁' },
  '22': { name: '吉林省', shortName: '吉林' },
  '23': { name: '黑龙江省', shortName: '黑龙江' },
  '31': { name: '上海市', shortName: '上海' },
  '32': { name: '江苏省', shortName: '江苏' },
  '33': { name: '浙江省', shortName: '浙江' },
  '34': { name: '安徽省', shortName: '安徽' },
  '35': { name: '福建省', shortName: '福建' },
  '36': { name: '江西省', shortName: '江西' },
  '37': { name: '山东省', shortName: '山东' },
  '41': { name: '河南省', shortName: '河南' },
  '42': { name: '湖北省', shortName: '湖北' },
  '43': { name: '湖南省', shortName: '湖南' },
  '44': { name: '广东省', shortName: '广东' },
  '45': { name: '广西壮族自治区', shortName: '广西' },
  '46': { name: '海南省', shortName: '海南' },
  '50': { name: '重庆市', shortName: '重庆' },
  '51': { name: '四川省', shortName: '四川' },
  '52': { name: '贵州省', shortName: '贵州' },
  '53': { name: '云南省', shortName: '云南' },
  '54': { name: '西藏自治区', shortName: '西藏' },
  '61': { name: '陕西省', shortName: '陕西' },
  '62': { name: '甘肃省', shortName: '甘肃' },
  '63': { name: '青海省', shortName: '青海' },
  '64': { name: '宁夏回族自治区', shortName: '宁夏' },
  '65': { name: '新疆维吾尔自治区', shortName: '新疆' },
  '71': { name: '台湾省', shortName: '台湾' },
  '81': { name: '香港特别行政区', shortName: '香港' },
  '82': { name: '澳门特别行政区', shortName: '澳门' },
};

const MUNICIPALITIES = new Set(['11', '12', '31', '50']);

const PREFECTURE_OVERRIDES = {
  '1100': '北京市',
  '1200': '天津市',
  '3100': '上海市',
  '5000': '重庆市',
  '3501M': '马祖（福建省）',
  '4190': '济源市',
  '4290': '省直辖县级行政区',
  '4419': '东莞市',
  '4420': '中山市',
  '4603': '三沙市',
  '4604': '儋州市',
  '4690': '省直辖县级行政区',
  '6202': '嘉峪关市',
  '6290': '省直辖特殊区域',
  '6590': '自治区直辖县级行政区',
  '7100': '台湾省',
  '8100': '香港特别行政区',
  '8200': '澳门特别行政区',
};

function loadPrefectureMap() {
  const map = new Map();
  const citiesPath = path.join(__dirname, 'cities.json');
  const cities = JSON.parse(fs.readFileSync(citiesPath, 'utf8'));
  if (!Array.isArray(cities)) {
    throw new Error(`Invalid cities.json at ${citiesPath}`);
  }
  for (const item of cities) {
    if (item.code && item.name) {
      map.set(String(item.code).slice(0, 4), String(item.name));
    }
  }
  for (const [code, name] of Object.entries(PREFECTURE_OVERRIDES)) {
    map.set(code, name);
  }
  return map;
}

const ETHNIC_NAMES = [
  '乌孜别克', '柯尔克孜', '哈萨克', '达斡尔', '鄂温克', '鄂伦春', '俄罗斯', '塔吉克', '塔塔尔', '维吾尔',
  '朝鲜', '蒙古', '土家', '布依', '哈尼', '景颇', '傈僳', '纳西', '高山', '东乡', '拉祜', '布朗', '撒拉',
  '毛南', '仡佬', '阿昌', '普米', '德昂', '保安', '裕固', '独龙', '赫哲', '门巴', '珞巴', '基诺', '仫佬',
  '锡伯', '壮', '回', '满', '藏', '彝', '苗', '侗', '瑶', '白', '傣', '黎', '佤', '畲', '水', '羌', '土',
  '京', '怒',
].sort((a, b) => b.length - a.length);

const ETHNIC_SUFFIX_RE = new RegExp(`(?:${ETHNIC_NAMES.join('|')})族?$`);

function stripEthnicSuffix(str) {
  let s = str;
  let changed = true;
  while (changed) {
    changed = false;
    const m = s.match(ETHNIC_SUFFIX_RE);
    if (m) {
      const next = s.slice(0, s.length - m[0].length);
      if (next.length >= 2) {
        s = next;
        changed = true;
      }
    }
  }
  return s;
}

const REGION_SHORT_OVERRIDES = {
  '连江县（马祖）': '马祖',
  '连江县（福州）': '连江',
  '澳门特别行政区': '澳门',
  '三沙市': '三沙',
  '新竹县': '竹县',
  '新竹市': '竹市',
  '嘉义县': '嘉县',
  '嘉义市': '嘉市',
  '临夏市': '临夏市',
  '临夏县': '临夏县',
  '和田市': '和田市',
  '和田县': '和田县',
  '伊宁市': '伊宁市',
  '伊宁县': '伊宁县',
  '井陉矿区': '井陉矿区',
  '井陉县': '井陉县',
  '鄂温克族自治旗': '鄂温克',
  '鄂伦春自治旗': '鄂伦春',
  '喀喇沁左翼蒙古族自治县': '喀左',
  '莫力达瓦达斡尔族自治旗': '莫力达瓦',
  '前郭尔罗斯蒙古族自治县': '前郭',
  '积石山保安族东乡族撒拉族自治县': '积石山',
  '双江拉祜族佤族布朗族傣族自治县': '双江',
  '贡山独龙族怒族自治县': '贡山',
  '镇沅彝族哈尼族拉祜族自治县': '镇沅',
  '察布查尔锡伯自治县': '察布查尔',
  '塔什库尔干塔吉克自治县': '塔县',
  '龙胜各族自治县': '龙胜',
  '隆林各族自治县': '隆林',
  '东乡族自治县': '东乡',
};

function shortenPrefecture(code, name) {
  if (code === '4190') return '济源';
  if (code === '4290') return '省直辖';
  if (code === '4690') return '省直辖';
  if (code === '6290') return '省直辖';
  if (code === '6590') return '直辖县';
  if (code === '3501M') return '马祖';
  let s = name.replace(/自治州$/, '');
  s = stripEthnicSuffix(s);
  const tail = s.replace(/(特别行政区|地区|盟|市|省)$/, '');
  if (tail.length >= 2) s = tail;
  return s || name;
}

function shortenRegion(name) {
  if (REGION_SHORT_OVERRIDES[name]) return REGION_SHORT_OVERRIDES[name];
  let s = name;
  const adminStripped = s.replace(/(自治县|自治旗|林区|特区|矿区)$/, '');
  if (adminStripped.length >= 2) s = adminStripped;
  if (s.length > 2) {
    const typeStripped = s.replace(/[县市区旗]$/, '');
    if (typeStripped.length >= 2) s = typeStripped;
  }
  s = stripEthnicSuffix(s);
  // Final safety: if somehow ethnic strip left trailing admin word or became too short
  if (s.length < 2) return name;
  return s;
}

// ---------- Geometry Helpers ----------

function ringSignedArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return sum / 2;
}

function ringCentroidLon(ring) {
  let sumX = 0;
  const n = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring.length - 1
    : ring.length;
  for (let i = 0; i < n; i++) sumX += ring[i][0];
  return n > 0 ? sumX / n : 0;
}

function computeMultiPolygonStats(multi) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let totalArea = 0;
  let bestPoly = null;
  let bestPolyArea = -1;

  for (const poly of multi) {
    if (!poly.length || !poly[0].length) continue;
    let pArea = Math.abs(ringSignedArea(poly[0]));
    for (let h = 1; h < poly.length; h++) {
      pArea -= Math.abs(ringSignedArea(poly[h]));
    }
    pArea = Math.max(0, pArea);
    totalArea += pArea;
    if (pArea > bestPolyArea) {
      bestPolyArea = pArea;
      bestPoly = poly;
    }
    for (const ring of poly) {
      for (const pt of ring) {
        if (pt[0] < minX) minX = pt[0];
        if (pt[1] < minY) minY = pt[1];
        if (pt[0] > maxX) maxX = pt[0];
        if (pt[1] > maxY) maxY = pt[1];
      }
    }
  }

  let center = [(minX + maxX) / 2, (minY + maxY) / 2];
  if (bestPoly && bestPoly[0].length >= 4) {
    try {
      const precision = Math.max(0.1, Math.min(maxX - minX, maxY - minY) / 25);
      const pl = polylabel(bestPoly, precision);
      if (Number.isFinite(pl[0]) && Number.isFinite(pl[1])) {
        center = [pl[0], pl[1]];
      }
    } catch {
      // keep bbox center
    }
  }

  return {
    bbox: [round2(minX), round2(minY), round2(maxX), round2(maxY)],
    area: round2(totalArea),
    center: [round2(center[0]), round2(center[1])],
  };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function countGeoVerts(geom) {
  let c = 0;
  if (geom.type === 'Polygon') {
    for (const r of geom.coordinates) c += r.length;
  } else if (geom.type === 'MultiPolygon') {
    for (const p of geom.coordinates) for (const r of p) c += r.length;
  } else if (geom.type === 'LineString') {
    c += geom.coordinates.length;
  } else if (geom.type === 'MultiLineString') {
    for (const l of geom.coordinates) c += l.length;
  }
  return c;
}

function normalizeToMultiPolygon(geom) {
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  throw new Error(`Expected Polygon/MultiPolygon, got ${geom.type}`);
}

function projectCoords(coords, proj) {
  if (typeof coords[0] === 'number') {
    const p = proj([coords[0], coords[1]]);
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
      throw new Error(`Projection failed for [${coords[0]}, ${coords[1]}]`);
    }
    return [p[0], p[1]];
  }
  return coords.map((item) => projectCoords(item, proj));
}

function getLineBbox(multiLine) {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const seg of multiLine) {
    for (const [lon, lat] of seg) {
      if (lon < minLon) minLon = lon;
      if (lat < minLat) minLat = lat;
      if (lon > maxLon) maxLon = lon;
      if (lat > maxLat) maxLat = lat;
    }
  }
  return { minLon, minLat, maxLon, maxLat };
}

function assert(cond, msg) {
  if (!cond) {
    console.error(`ASSERTION FAILED: ${msg}`);
    process.exit(1);
  }
}

// ---------- Main Pipeline ----------

console.log(`Reading ${SOURCE_PATH} ...`);
const raw = JSON.parse(fs.readFileSync(SOURCE_PATH, 'utf8'));
const prefectureMap = loadPrefectureMap();

const rawPolys = raw.features.filter((f) => f.geometry.type === 'MultiPolygon' || f.geometry.type === 'Polygon');
const rawLines = raw.features.filter((f) => f.geometry.type === 'MultiLineString' || f.geometry.type === 'LineString');
console.log(`Input: ${rawPolys.length} polygons, ${rawLines.length} lines`);

// HK grouping definitions
const HK_GROUPS = [
  {
    id: 'HK-HKI',
    name: '香港岛',
    shortName: '港岛',
    gbs: new Set(['156810101', '156810102', '156810105', '156810107']),
  },
  {
    id: 'HK-KLN',
    name: '九龙',
    shortName: '九龙',
    gbs: new Set(['156810103', '156810104', '156810106', '156810108', '156810109']),
  },
  {
    id: 'HK-NT',
    name: '新界',
    shortName: '新界',
    gbs: new Set([
      '156810110', '156810111', '156810112', '156810113',
      '156810114', '156810115', '156810116', '156810117', '156810118',
    ]),
  },
];
const ALL_HK_GBS = new Set(HK_GROUPS.flatMap((g) => [...g.gbs]));

const hkFeatures = [];
const sanshaPolys = [];
const processedFeatures = [];

let inputVerts = 0;

for (const f of rawPolys) {
  const gb = String(f.properties.gb || '');
  const name = String(f.properties.name || '').trim();
  const multi = normalizeToMultiPolygon(f.geometry);
  inputVerts += countGeoVerts(f.geometry);

  if (ALL_HK_GBS.has(gb)) {
    hkFeatures.push(f);
    continue;
  }

  // Merge Xisha (156460321) + Nansha (156460322) into single Sansha City (460300)
  if (gb === '156460321' || gb === '156460322') {
    sanshaPolys.push(...multi);
    continue;
  }

  // Split Lianjiang (Fuzhou mainland vs Mazu islands)
  if (gb === '156350122') {
    const mazuPolys = [];
    const fuzhouPolys = [];
    for (const poly of multi) {
      const cLon = ringCentroidLon(poly[0]);
      if (cLon >= 119.93) mazuPolys.push(poly);
      else fuzhouPolys.push(poly);
    }
    assert(mazuPolys.length === 3, `Expected 3 Mazu polygons, got ${mazuPolys.length}`);
    assert(fuzhouPolys.length === 2, `Expected 2 Fuzhou Lianjiang polygons, got ${fuzhouPolys.length}`);

    processedFeatures.push({
      id: '350122',
      name: '连江县（福州）',
      shortName: '连江',
      p: '35',
      c: '3501',
      coordinates: fuzhouPolys,
    });
    processedFeatures.push({
      id: '350122M',
      name: '连江县（马祖）',
      shortName: '马祖',
      p: '35',
      c: '3501M',
      coordinates: mazuPolys,
    });
    continue;
  }

  // Macau
  if (gb === '156820000') {
    processedFeatures.push({
      id: 'MO',
      name: '澳门特别行政区',
      shortName: '澳门',
      p: '82',
      c: '8200',
      coordinates: multi,
    });
    continue;
  }

  const adcode = gb.slice(3);
  const p = adcode.slice(0, 2);
  let c = adcode.slice(0, 4);
  if (MUNICIPALITIES.has(p)) {
    c = `${p}00`;
  } else if (c === '6297' || c === '6298' || c === '6299') {
    c = '6290';
  }

  processedFeatures.push({
    id: adcode,
    name,
    shortName: shortenRegion(name),
    p,
    c,
    coordinates: multi,
  });
}

// Push merged Sansha City
assert(sanshaPolys.length > 0, 'Expected Sansha polygons from 156460321/156460322');
processedFeatures.push({
  id: '460300',
  name: '三沙市',
  shortName: '三沙',
  p: '46',
  c: '4603',
  coordinates: sanshaPolys,
});

// Merge HK 18 districts into 3 regions via unsimplified high-precision topology
assert(hkFeatures.length === 18, `Expected 18 HK districts, got ${hkFeatures.length}`);
const hkTopo = topology({ hk: { type: 'FeatureCollection', features: hkFeatures } }, 1e6);
for (const group of HK_GROUPS) {
  const geoms = hkTopo.objects.hk.geometries.filter((g) => group.gbs.has(String(g.properties.gb)));
  assert(geoms.length === group.gbs.size, `HK group ${group.id}: expected ${group.gbs.size}, got ${geoms.length}`);
  const merged = topoMerge(hkTopo, geoms);
  assert(merged && merged.coordinates && merged.coordinates.length > 0, `HK merge empty for ${group.id}`);
  processedFeatures.push({
    id: group.id,
    name: group.name,
    shortName: group.shortName,
    p: '81',
    c: '8100',
    coordinates: merged.coordinates,
  });
}

assert(processedFeatures.length === 2875, `Expected 2875 final regions, got ${processedFeatures.length}`);

// Classify 7 boundary lines (split ten-dash into SCS 9-seg + TW 1-seg)
const classifiedLines = [];
let tenDashScsCount = 0;
let tenDashTwCount = 0;

for (const f of rawLines) {
  const segs = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const { minLon, minLat, maxLon, maxLat } = getLineBbox(segs);
  let kind = null;

  if (minLat < 22 && maxLat < 22 && minLon > 107) {
    kind = 'ten_dash_scs';
    tenDashScsCount += segs.length;
  } else if (minLon > 122 && maxLon < 123.5 && minLat > 23 && maxLat < 25) {
    kind = 'ten_dash_tw';
    tenDashTwCount += segs.length;
  } else if (maxLon < 76 && minLat > 36) {
    kind = 'undemarcated';
  } else if (
    (minLon > 113.7 && maxLon < 114.6 && minLat > 22.1 && maxLat < 22.7) ||
    (minLon > 113.4 && maxLon < 113.7 && minLat > 22.0 && maxLat < 22.3)
  ) {
    kind = 'sar_border';
  } else if (minLon > 120.5 && maxLon < 123.5 && minLat > 30.2 && maxLat < 32.2) {
    kind = 'maritime';
  }

  assert(kind !== null, `Unclassified line with bbox [${minLon}, ${minLat}, ${maxLon}, ${maxLat}]`);
  classifiedLines.push({ kind, coordinates: segs });
  inputVerts += countGeoVerts(f.geometry);
}

assert(tenDashScsCount === 9 && tenDashTwCount === 1, `Expected 9 SCS + 1 TW ten-dash segments, got ${tenDashScsCount} + ${tenDashTwCount}`);

// Verify hierarchy labels exist for all 2,876 regions
for (const r of processedFeatures) {
  assert(Boolean(PROVINCES[r.p]), `Missing province metadata for code ${r.p} (${r.id} ${r.name})`);
  assert(prefectureMap.has(r.c), `Missing prefecture metadata for code ${r.c} (${r.id} ${r.name})`);
}

// Sort regions canonically: province code -> prefecture code -> id
processedFeatures.sort((a, b) => {
  if (a.p !== b.p) return a.p.localeCompare(b.p);
  if (a.c !== b.c) return a.c.localeCompare(b.c);
  return a.id.localeCompare(b.id);
});

// Pre-project to China Albers Equal-Area Conic
const baseProj = geoConicEqualArea().center([0, 35]).rotate([-105, 0]).parallels([25, 47]);
const mainGeoBox = {
  type: 'Feature',
  geometry: {
    type: 'MultiPoint',
    coordinates: [
      [73.4, 53.6],
      [135.2, 53.6],
      [73.4, 18.0],
      [135.2, 18.0],
      [105.0, 53.6],
      [105.0, 18.0],
    ],
  },
  properties: {},
};
baseProj.fitExtent([[0, 0], [1600, 1280]], mainGeoBox);

// Project counties & compute metadata
const regionMetas = [];
const projectedCounties = [];

let mainMinX = Infinity;
let mainMinY = Infinity;
let mainMaxX = -Infinity;
let mainMaxY = -Infinity;

const provAccum = new Map();
const prefAccum = new Map();

processedFeatures.forEach((r, idx) => {
  const projCoords = projectCoords(r.coordinates, baseProj);
  const { bbox, area, center } = computeMultiPolygonStats(projCoords);

  regionMetas.push({
    i: idx,
    id: r.id,
    name: r.name,
    shortName: r.shortName,
    p: r.p,
    c: r.c,
    cx: center[0],
    cy: center[1],
    bbox,
    area,
  });

  projectedCounties.push({
    type: 'Feature',
    properties: { id: r.id, p: r.p, c: r.c },
    geometry: {
      type: 'MultiPolygon',
      coordinates: projCoords,
    },
  });

  // Main viewport excludes Sansha (460321/460322) so China mainland + Taiwan + Hainan fill tightly
  if (r.c !== '4603') {
    if (bbox[0] < mainMinX) mainMinX = bbox[0];
    if (bbox[1] < mainMinY) mainMinY = bbox[1];
    if (bbox[2] > mainMaxX) mainMaxX = bbox[2];
    if (bbox[3] > mainMaxY) mainMaxY = bbox[3];
  }

  // Accumulate weighted centroid for province/prefecture labels
  const pa = provAccum.get(r.p) ?? { wx: 0, wy: 0, w: 0, count: 0 };
  const weight = Math.max(1, area);
  pa.wx += center[0] * weight;
  pa.wy += center[1] * weight;
  pa.w += weight;
  pa.count += 1;
  provAccum.set(r.p, pa);

  const ca = prefAccum.get(r.c) ?? { wx: 0, wy: 0, w: 0, count: 0, p: r.p };
  ca.wx += center[0] * weight;
  ca.wy += center[1] * weight;
  ca.w += weight;
  ca.count += 1;
  prefAccum.set(r.c, ca);
});

const projectedLines = classifiedLines.map((l) => ({
  type: 'Feature',
  properties: { kind: l.kind },
  geometry: {
    type: 'MultiLineString',
    coordinates: projectCoords(l.coordinates, baseProj),
  },
}));

// Compute tightened insetBounds covering South China Sea (lon 107.2..122.8, lat 3.3..23.5)
const insetSamplePts = [
  [107.2, 23.5], [122.8, 23.5],
  [107.2, 3.3], [122.8, 3.3],
  [115.0, 23.5], [115.0, 3.3],
].map((pt) => baseProj(pt));
let ix0 = Infinity, iy0 = Infinity, ix1 = -Infinity, iy1 = -Infinity;
for (const [x, y] of insetSamplePts) {
  if (x < ix0) ix0 = x;
  if (y < iy0) iy0 = y;
  if (x > ix1) ix1 = x;
  if (y > iy1) iy1 = y;
}

const mainBounds = [round2(mainMinX), round2(mainMinY), round2(mainMaxX), round2(mainMaxY)];
const insetBounds = [round2(ix0), round2(iy0), round2(ix1), round2(iy1)];

// Manual tweaks for label legibility on tiny/concave provinces (optional light offset if needed)
const provinces = Object.keys(PROVINCES)
  .sort()
  .map((code) => {
    const acc = provAccum.get(code);
    assert(acc, `No regions found for province ${code}`);
    return {
      code,
      name: PROVINCES[code].name,
      shortName: PROVINCES[code].shortName,
      cx: round2(acc.wx / acc.w),
      cy: round2(acc.wy / acc.w),
      count: acc.count,
    };
  });

const prefectures = [...prefAccum.entries()]
  .sort((a, b) => a[0].localeCompare(b[0]))
  .map(([code, acc]) => {
    const name = prefectureMap.get(code);
    return {
      code,
      name,
      shortName: shortenPrefecture(code, name),
      provinceCode: acc.p,
      cx: round2(acc.wx / acc.w),
      cy: round2(acc.wy / acc.w),
      count: acc.count,
    };
  });

// Build ZERO-SIMPLIFICATION TopoJSON (1e6 quantization => ~0.0016 px precision in Albers space)
console.log('Building unsimplified TopoJSON (quantization=1e6, no simplification)...');
const topo = topology(
  {
    counties: { type: 'FeatureCollection', features: projectedCounties },
    lines: { type: 'FeatureCollection', features: projectedLines },
  },
  1e6,
);

const outDir = path.join(ROOT, 'public', 'map');
fs.mkdirSync(outDir, { recursive: true });

const topoPath = path.join(outDir, 'china-counties.topo.json');
const metaPath = path.join(outDir, 'meta.json');

const topoJsonStr = JSON.stringify(topo);
const metaObj = {
  version: '2026.1',
  regionCount: regionMetas.length,
  mainBounds,
  insetBounds,
  provinces,
  prefectures,
  regions: regionMetas,
};
const metaJsonStr = JSON.stringify(metaObj);

fs.writeFileSync(topoPath, topoJsonStr, 'utf8');
fs.writeFileSync(metaPath, metaJsonStr, 'utf8');

const arcVerts = topo.arcs.reduce((s, a) => s + a.length, 0);
const twCount = regionMetas.filter((r) => r.p === '71').length;
const fjCount = regionMetas.filter((r) => r.p === '35').length;
const hkCount = regionMetas.filter((r) => r.p === '81').length;
const moCount = regionMetas.filter((r) => r.p === '82').length;

const oneChar = regionMetas.filter((r) => r.shortName.length < 2);
const leftoverZu = regionMetas.filter((r) => r.shortName.includes('族'));
const autoPrefs = prefectures.filter((p) => p.name.includes('自治州'));

assert(oneChar.length === 0, `Found 1-char region shortNames: ${JSON.stringify(oneChar.slice(0, 10))}`);

console.log('=== ETL VERIFICATION SUMMARY ===');
console.log(`Regions: ${regionMetas.length} (TW=${twCount}, FJ=${fjCount}, HK=${hkCount}, MO=${moCount})`);
console.log(`Provinces: ${provinces.length}, Prefectures: ${prefectures.length}`);
console.log(`Ten-dash segments: ${tenDashScsCount} (SCS) + ${tenDashTwCount} (TW) = ${tenDashScsCount + tenDashTwCount}`);
console.log(`1-char region shortNames: ${oneChar.length}`);
console.log(`Leftover '族' in region shortNames: ${leftoverZu.length}`, leftoverZu.map((r) => `${r.name}->${r.shortName}`));
console.log(`Sample checks:`, ['都安瑶族自治县', '曹县', '新竹县', '新竹市', '嘉义县', '嘉义市', '三沙市'].map((n) => {
  const f = regionMetas.find((r) => r.name === n);
  return f ? `${f.name}->${f.shortName}` : `${n}:MISSING`;
}));
console.log(`Pref 4190: ${JSON.stringify(prefectures.find((p) => p.code === '4190'))}`);
console.log(`Autonomous prefectures (${autoPrefs.length}):`, autoPrefs.map((p) => p.shortName).join(', '));
console.log(`Input vertices (incl. shared): ${inputVerts}`);
console.log(`Deduplicated TopoJSON arcs: ${topo.arcs.length}, arc vertices: ${arcVerts}`);
console.log(`mainBounds: ${JSON.stringify(mainBounds)}`);
console.log(`insetBounds: ${JSON.stringify(insetBounds)}`);
console.log(`china-counties.topo.json: ${(Buffer.byteLength(topoJsonStr) / 1024 / 1024).toFixed(2)} MB`);
console.log(`meta.json: ${(Buffer.byteLength(metaJsonStr) / 1024).toFixed(1)} KB`);
