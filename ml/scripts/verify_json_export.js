const fs = require("fs");
const path = require("path");
const { predictProba } = require("../../app/src/ml/forestPredict.js");

const EXPORT_DIR = path.join(__dirname, "..", "models", "exported");

function verify(name) {
  const forest = JSON.parse(fs.readFileSync(path.join(EXPORT_DIR, `${name}_model.json`)));
  const cases = JSON.parse(fs.readFileSync(path.join(EXPORT_DIR, `${name}_test_vectors.json`)));

  let maxAbsErr = 0;
  let maxErrCase = null;
  const errors = [];

  for (const { input, expected_p1 } of cases) {
    const actual = predictProba(forest, input);
    const err = Math.abs(actual - expected_p1);
    errors.push(err);
    if (err > maxAbsErr) {
      maxAbsErr = err;
      maxErrCase = { input, expected_p1, actual };
    }
  }

  const meanErr = errors.reduce((a, b) => a + b, 0) / errors.length;
  console.log(`\n=== ${name} model: ${cases.length} test vectors ===`);
  console.log(`mean abs error: ${meanErr.toExponential(4)}`);
  console.log(`max abs error:  ${maxAbsErr.toExponential(4)}`);
  if (maxAbsErr > 1e-4) {
    console.log("WORST CASE:", JSON.stringify(maxErrCase));
    console.log("STATUS: MISMATCH -- export is NOT faithful to the original model");
    return false;
  }
  console.log("STATUS: PASS -- JS tree-walker matches scikit-learn predict_proba");
  return true;
}

const results = ["activity", "adherence"].map(verify);
process.exit(results.every(Boolean) ? 0 : 1);
