import * as fs from "fs";
import * as path from "path";
import { evaluateRule, isRoutinePeriod, combineDecision, ReminderContext } from "./adherenceRules";

let failures = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    failures++;
    console.error(`FAIL: ${message}`);
  }
}

// --- Hand-crafted cases, documenting the rule's intended behavior ---

const home: ReminderContext = {
  locationHome: true,
  activity: "stationary",
  hour: 8,
  dayOfWeek: 1,
  recentAdherenceRate: 0.8,
};

assert(evaluateRule(home).favorable === true, "home + stationary + peak hour(8) should be favorable");

assert(
  evaluateRule({ ...home, locationHome: false }).favorable === false,
  "away from home should never be favorable, even at a routine hour"
);

assert(
  evaluateRule({ ...home, activity: "walking" }).favorable === false,
  "walking should never be favorable under the strict rule"
);

assert(
  evaluateRule({ ...home, hour: 15 }).favorable === false,
  "3pm is not within tolerance of any routine peak (8,12,18,20) -> unfavorable"
);

assert(isRoutinePeriod(8) === true, "hour 8 is an exact routine peak");
assert(isRoutinePeriod(8.9) === true, "hour 8.9 is within 1hr tolerance of peak 8");
assert(isRoutinePeriod(10) === false, "hour 10 is 2hrs from nearest peak (8 or 12) -> not routine");
assert(isRoutinePeriod(23.5) === false, "hour 23.5 is not near any peak, including wraparound to 0");
assert(isRoutinePeriod(0.5) === false, "hour 0.5 is not near any peak (nearest is 8, distance 7.5)");

const combined = combineDecision({ ...home, activity: "walking" }, 0.85);
assert(
  combined.sendReminder === true,
  "OR logic: rule fails (walking) but classifier score 0.85 >= 0.70 threshold -> still sends"
);
assert(
  combineDecision({ ...home, activity: "walking" }, 0.5).sendReminder === false,
  "both rule and classifier fail -> no reminder"
);

// --- Cross-validation against the exact rule_based_label values used to
// compute the F1=0.455 rule-based benchmark reported in the ML pipeline ---

const vectorsPath = path.join(
  __dirname, "..", "..", "..", "ml", "models", "exported", "rule_test_vectors.json"
);
const cases: Array<{
  context: ReminderContext;
  expected_favorable: boolean;
  expected_is_routine_period: boolean;
}> = JSON.parse(fs.readFileSync(vectorsPath, "utf-8"));

let mismatches = 0;
for (const c of cases) {
  const result = evaluateRule(c.context);
  if (result.favorable !== c.expected_favorable || result.isRoutinePeriod !== c.expected_is_routine_period) {
    mismatches++;
    if (mismatches <= 5) {
      console.error("MISMATCH", JSON.stringify(c), "got", result);
    }
  }
}

console.log(`\nCross-validation against Python rule_based_label: ${cases.length - mismatches}/${cases.length} match`);
assert(mismatches === 0, `${mismatches} mismatches vs. Python-generated rule labels`);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed.`);
  process.exit(1);
} else {
  console.log("\nAll adherenceRules tests passed.");
}
