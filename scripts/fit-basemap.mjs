#!/usr/bin/env node
// Chỉnh bounds một basemap cho khớp model GLB. Nhận các cặp
// [điểm trên basemap, cùng điểm đó trên GLB] (lấy bằng ?calibrate, phím M),
// fit riêng lon và lat: thật = a·hiện + b (dịch + co giãn, không xoay).
// Ghi bounds mới vào public/context/basemaps.json và cộng dồn vào `fit` của
// basemap trong data/context/context.json để fetch:basemaps sau này vẫn giữ.
//
//   npm run fit:basemap -- 1942 '[[[lon,lat],[lon,lat]], ...]'
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";

const CONFIG = "data/context/context.json";
const MANIFEST = "public/context/basemaps.json";
// Các điểm trải dưới ~140 m theo một trục thì sai click vài mét đã làm tỉ lệ lệch vài %: chỉ dịch.
const MIN_SPREAD_DEG = 0.0013;
const MAX_SCALE_CHANGE = 0.05;

const [id, pairsJson] = process.argv.slice(2);
if (!id || !pairsJson) {
  console.error("Cách dùng: npm run fit:basemap -- <id> '[[[lon,lat],[lon,lat]], ...]'");
  process.exit(1);
}
const pairs = JSON.parse(pairsJson);
assert(
  Array.isArray(pairs) && pairs.length > 0 &&
    pairs.every((p) => p.length === 2 && p.flat().length === 4 && p.flat().every(Number.isFinite)),
  "Cặp điểm phải có dạng [[[lon,lat],[lon,lat]], ...]",
);

const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;

function fitAxis(i) {
  const shown = pairs.map((p) => p[0][i]);
  const truth = pairs.map((p) => p[1][i]);
  const [ms, mt] = [mean(shown), mean(truth)];
  if (Math.max(...shown) - Math.min(...shown) < MIN_SPREAD_DEG) return [1, mt - ms];
  const sxx = shown.reduce((sum, s) => sum + (s - ms) ** 2, 0);
  const a = shown.reduce((sum, s, k) => sum + (s - ms) * (truth[k] - mt), 0) / sxx;
  assert(Math.abs(a - 1) < MAX_SCALE_CHANGE, `Tỉ lệ ${a.toFixed(4)} quá lệch, kiểm tra lại cặp điểm.`);
  return [a, mt - a * ms];
}

const delta = { lon: fitAxis(0), lat: fitAxis(1) };
const apply = ([a, b], value) => a * value + b;

const config = JSON.parse(await readFile(CONFIG, "utf8"));
const manifest = JSON.parse(await readFile(MANIFEST, "utf8"));
const source = config.basemaps.find((b) => b.id === id);
const entry = manifest.basemaps.find((b) => b.id === id);
assert(source && entry, `Không có basemap "${id}" trong ${CONFIG} và ${MANIFEST}.`);

const [w, s, e, n] = entry.bounds;
entry.bounds = [
  apply(delta.lon, w),
  apply(delta.lat, s),
  apply(delta.lon, e),
  apply(delta.lat, n),
].map((v) => Number(v.toFixed(7)));

// Cặp điểm đo trên basemap đang hiển thị (đã chỉnh), nên ghép sau fit cũ.
const old = source.fit ?? { lon: [1, 0], lat: [1, 0] };
source.fit = Object.fromEntries(
  ["lon", "lat"].map((axis) => {
    const [a1, b1] = old[axis];
    const [a2, b2] = delta[axis];
    return [axis, [a2 * a1, a2 * b1 + b2]];
  }),
);

await writeFile(CONFIG, `${JSON.stringify(config, null, 2)}\n`);
await writeFile(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);

const lat0 = pairs[0][1][1];
const mPerDeg = { lon: 111320 * Math.cos((lat0 * Math.PI) / 180), lat: 110574 };
const residual = (p) =>
  Math.hypot(
    (apply(delta.lon, p[0][0]) - p[1][0]) * mPerDeg.lon,
    (apply(delta.lat, p[0][1]) - p[1][1]) * mPerDeg.lat,
  );
const shift = (p) =>
  Math.hypot((p[0][0] - p[1][0]) * mPerDeg.lon, (p[0][1] - p[1][1]) * mPerDeg.lat);
console.log(`[${id}] lon ×${delta.lon[0].toFixed(5)}, lat ×${delta.lat[0].toFixed(5)}`);
pairs.forEach((p, k) =>
  console.log(`  điểm ${k + 1}: lệch ${shift(p).toFixed(2)} m → còn ${residual(p).toFixed(2)} m`),
);
