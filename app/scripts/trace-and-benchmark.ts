/**
 * Chapter IV support: (1) traces reminder events through the real Context
 * Evaluation logic, (2) measures inference latency of the Random Forest and
 * the rule-based expert system on the machine it runs on.
 * Usage (from app/): npx ts-node --project tsconfig.node.json scripts/trace-and-benchmark.ts
 */
import * as fs from "fs";
import * as path from "path";
import { evaluateContext } from "../src/notifications/contextEvaluationModule";
import { predictAdherence, predictActivity } from "../src/ml/models";
import { evaluateRule, ReminderContext } from "../src/rules/adherenceRules";

const windows: { input: number[] }[] = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "ml", "models", "exported", "activity_test_vectors.json"), "utf8"));
const still = windows.find((w) => predictActivity(w.input) < 0.05)!;
const walk = windows.find((w) => predictActivity(w.input) > 0.95)!;
const show = (label: string, ctx: ReminderContext) => {
  const ev = evaluateContext(ctx);
  console.log(JSON.stringify({ label, ...ctx, rfProbability: Number(ev.classifierProbability.toFixed(4)), ruleFavorable: ev.ruleFavorable, decision: ev.favorable ? "deliver" : "delay" }));
};
console.log("activity p(walking) stationary window:", predictActivity(still.input).toFixed(4), " walking window:", predictActivity(walk.input).toFixed(4));
// Wednesday = 3
show("trace1 08:00 home stationary", { locationHome: true, activity: "stationary", hour: 8, dayOfWeek: 3, recentAdherenceRate: 2 / 3 });
show("trace2 08:00 away walking", { locationHome: false, activity: "walking", hour: 8, dayOfWeek: 3, recentAdherenceRate: 2 / 3 });
show("trace2 08:05 home stationary", { locationHome: true, activity: "stationary", hour: 8 + 5 / 60, dayOfWeek: 3, recentAdherenceRate: 2 / 3 });
for (const m of [0, 5, 10, 15, 20, 25]) show(`trace3 08:${String(m).padStart(2, "0")} away walking`, { locationHome: false, activity: "walking", hour: 8 + m / 60, dayOfWeek: 3, recentAdherenceRate: 2 / 3 });

// latency
const ctxs: ReminderContext[] = Array.from({ length: 1000 }, (_, i) => ({ locationHome: i % 2 === 0, activity: (["stationary", "walking"] as const)[i % 3 === 0 ? 1 : 0], hour: (i * 7) % 24, dayOfWeek: i % 7, recentAdherenceRate: (i % 10) / 10 }));
const bench = (fn: (c: ReminderContext) => unknown) => {
  for (let i = 0; i < 20000; i++) fn(ctxs[i % 1000]); // warm-up
  const per: number[] = [];
  for (let b = 0; b < 30; b++) {
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < 10000; i++) fn(ctxs[i % 1000]);
    per.push(Number(process.hrtime.bigint() - t0) / 1e6 / 10000);
  }
  const mean = per.reduce((a, c) => a + c, 0) / per.length;
  const sd = Math.sqrt(per.reduce((a, c) => a + (c - mean) ** 2, 0) / (per.length - 1));
  return { meanMs: mean, sdMs: sd, batches: per };
};
const rf = bench((c) => predictAdherence(c));
const rule = bench((c) => evaluateRule(c));
console.log(JSON.stringify({ rfMeanMs: rf.meanMs, rfSdMs: rf.sdMs, ruleMeanMs: rule.meanMs, ruleSdMs: rule.sdMs, node: process.version, cpu: require("os").cpus()[0].model }));
fs.writeFileSync(process.argv[2] || "/dev/null", JSON.stringify({ rf: rf.batches, rule: rule.batches }));
