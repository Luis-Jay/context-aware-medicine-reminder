const fs = require("fs");
const path = require("path");

const SRC_DIR = path.join(__dirname, "..", "..", "ml", "models", "exported");
const DEST_DIR = path.join(__dirname, "..", "src", "ml", "models");

const FILES = ["activity_model.json", "adherence_model.json"];

fs.mkdirSync(DEST_DIR, { recursive: true });

for (const file of FILES) {
  const src = path.join(SRC_DIR, file);
  const dest = path.join(DEST_DIR, file);
  fs.copyFileSync(src, dest);
  const { size } = fs.statSync(dest);
  console.log(`Synced ${file} (${(size / 1024).toFixed(1)} KB) -> ${dest}`);
}
