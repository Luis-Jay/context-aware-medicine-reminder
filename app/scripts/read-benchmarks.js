#!/usr/bin/env node
/**
 * Prints on-device latency results uploaded by the in-app Speed test
 * (benchmarks/ node) in the form used by Table 7, plus a Wilcoxon signed-rank
 * test on the 30 paired batches (Random Forest vs rule), as for the laptop run.
 * Usage (from app/): node scripts/read-benchmarks.js [--project context-aware-med-sg]
 */
const { execSync } = require("child_process");
const project = process.argv.includes("--project") ? process.argv[process.argv.indexOf("--project") + 1] : "context-aware-med-sg";
const raw = execSync(`npx -y firebase-tools database:get /benchmarks --project ${project}`, { encoding: "utf8" });
const all = JSON.parse(raw || "null") || {};
const ms = (v) => (v < 0.001 ? `${(v * 1000).toFixed(4)} µs` : `${v.toFixed(4)} ms`);
function wilcoxon(a, b) {
  const d = a.map((x, i) => x - b[i]).filter((x) => x !== 0);
  const ranked = d.map((v) => ({ v, abs: Math.abs(v) })).sort((x, y) => x.abs - y.abs);
  ranked.forEach((r, i) => (r.rank = i + 1));
  const wPlus = ranked.filter((r) => r.v > 0).reduce((s, r) => s + r.rank, 0);
  const wMinus = ranked.filter((r) => r.v < 0).reduce((s, r) => s + r.rank, 0);
  const n = ranked.length, W = Math.min(wPlus, wMinus);
  const mu = (n * (n + 1)) / 4, sigma = Math.sqrt((n * (n + 1) * (2 * n + 1)) / 24);
  const z = (W - mu) / sigma;
  const p = 2 * (1 - 0.5 * (1 + erf(Math.abs(z) / Math.SQRT2)));
  return { W, n, z, p };
}
function erf(x) { const t = 1 / (1 + 0.3275911 * x); return 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); }
for (const [id, r] of Object.entries(all)) {
  const w = wilcoxon(r.randomForest.batchesMs, r.rule.batchesMs);
  const emu = /sdk_gphone|emulator|generic/i.test(r.device.model);
  console.log(`\n${id}  ${new Date(r.startedAt).toISOString()}${emu ? "  [EMULATOR - not a physical phone]" : ""}${r.source ? "  source=" + r.source : ""}`);
  console.log(`  Device: ${r.device.manufacturer} ${r.device.model} (${r.device.brand}), Android ${r.device.androidRelease} (API ${r.device.sdk}), ${r.engine}`);
  console.log(`  Random Forest: ${ms(r.randomForest.meanMs)} (SD ${ms(r.randomForest.sdMs)}) per evaluation, ${r.batches} batches of ${r.randomForest.batchSize}`);
  console.log(`  Rule-based:    ${ms(r.rule.meanMs)} (SD ${ms(r.rule.sdMs)}) per evaluation, ${r.batches} batches of ${r.rule.batchSize}`);
  console.log(`  Activity model: ${ms(r.activityModel.meanMs)} (SD ${ms(r.activityModel.sdMs)}) per window`);
  console.log(`  Wilcoxon signed-rank (RF vs rule, paired batches): W = ${w.W}, n = ${w.n}, p ${w.p < 0.001 ? "< .001" : "= " + w.p.toFixed(3)}`);
  console.log(`  Timer resolution ${r.timerResolutionMs} ms; total ${(r.durationMs / 1000).toFixed(1)} s`);
}
