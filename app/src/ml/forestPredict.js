/**
 * Generic Random Forest inference over the compact JSON tree format
 * produced by ml/scripts/export_models_json.py. Works for any binary
 * RandomForestClassifier exported that way -- both the activity
 * sub-model and the main adherence model use this same walker.
 */

function walkTree(nodes, features) {
  let idx = 0;
  while (true) {
    const node = nodes[idx];
    if (node.leaf) return node.p1;
    idx = features[node.f] <= node.t ? node.l : node.r;
  }
}

/**
 * @param {object} forest - parsed JSON from *_model.json
 * @param {number[]} features - feature vector, same order as forest.feature_names
 * @returns {number} P(class_1) averaged across all trees
 */
function predictProba(forest, features) {
  if (features.length !== forest.feature_names.length) {
    throw new Error(
      `Expected ${forest.feature_names.length} features (${forest.feature_names.join(", ")}), got ${features.length}`
    );
  }
  let sum = 0;
  for (const tree of forest.trees) {
    sum += walkTree(tree, features);
  }
  return sum / forest.trees.length;
}

module.exports = { predictProba, walkTree };
