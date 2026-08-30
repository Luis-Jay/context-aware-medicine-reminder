const fs = require("fs");
const path = require("path");
const { predictProba } = require("../src/ml/forestPredict.js");

const EXPORT_DIR = path.join(__dirname, "..", "..", "ml", "models", "exported");
const TOLERANCE = 1e-6;

function verify(name) {
  const forest = JSON.parse(fs.readFileSync(path.join(EXPORT_DIR, `${name}_model.json`)));
  const cases = JSON.parse(fs.readFileSync(path.join(EXPORT_DIR, `${name}_test_vectors.json`)));

  let maxAbsErr = 0;
  let worstCase = null;

  for (const { input, expected_p1 } of cases) {
    const actual = predictProba(forest, input);
    const err = Math.abs(actual - expected_p1);
    if (err > maxAbsErr) {
      maxAbsErr = err;
      worstCase = { input, expected_p1, actual };
    }
  }

  console.log(`\n=== ${name} model: ${cases.length} test vectors ===`);
  console.log(`max abs error: ${maxAbsErr.toExponential(4)}`);
  if (maxAbsErr > TOLERANCE) {
    console.log("WORST CASE:", JSON.stringify(worstCase));
    console.log("STATUS: FAIL");
    return false;
  }
  console.log("STATUS: PASS");
  return true;
}

const results = ["activity", "adherence"].map(verify);
process.exit(results.every(Boolean) ? 0 : 1);
