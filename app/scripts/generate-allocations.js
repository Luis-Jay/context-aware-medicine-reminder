#!/usr/bin/env node
/**
 * Generates the randomized group allocation list (Ch.III E): up to 48
 * participants per group (96 total), assigned in equal numbers using
 * permuted blocks of 4 (2 context-aware + 2 fixed-time per block), so the
 * groups stay balanced however many codes end up being issued.
 *
 * Usage:
 *   node scripts/generate-allocations.js [total=96] [prefix=P] > allocations.json
 *
 * Import the output into Firebase Realtime Database at the root (it contains
 * an "allocations" object). Issue codes to screened participants in order
 * (P-0001, P-0002, ...). Keep this file private to the researchers -- it is
 * the randomization key.
 */
const crypto = require("crypto");

const total = Number(process.argv[2] || 96);
const prefix = process.argv[3] || "P";
const BLOCK = ["context-aware", "context-aware", "fixed-time", "fixed-time"];

if (!Number.isInteger(total) || total <= 0 || total % BLOCK.length !== 0) {
  console.error(`total must be a positive multiple of ${BLOCK.length}`);
  process.exit(1);
}

function shuffle(array) {
  const a = array.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const allocations = {};
let n = 1;
for (let b = 0; b < total / BLOCK.length; b++) {
  for (const arm of shuffle(BLOCK)) {
    allocations[`${prefix}-${String(n).padStart(4, "0")}`] = arm;
    n++;
  }
}

const counts = Object.values(allocations).reduce((acc, arm) => ((acc[arm] = (acc[arm] || 0) + 1), acc), {});
console.error(`Generated ${total} codes: ${JSON.stringify(counts)}`);
process.stdout.write(JSON.stringify({ allocations }, null, 2) + "\n");
