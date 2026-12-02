#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { audit } from "./audit.js";

const args = process.argv.slice(2);
if (args.includes("-h") || args.includes("--help")) {
  console.log(`purchase-audit - find duplicate and wrong purchase events in a dataLayer export

Usage:
  purchase-audit events.json [--json] [--tolerance 0.05]
  cat events.json | purchase-audit - [--json]

The file is a JSON array of dataLayer pushes (or gtag calls). Exit code is 1 if any error is found.`);
  process.exit(0);
}

const json = args.includes("--json");
const ti = args.indexOf("--tolerance");
const tolerance = ti >= 0 ? Number(args[ti + 1]) : undefined;
const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--tolerance");

if (!file) {
  console.error("Missing input. Run with --help.");
  process.exit(2);
}

let data;
try {
  const text = file === "-" ? readFileSync(0, "utf8") : readFileSync(file, "utf8");
  data = JSON.parse(text);
} catch (e) {
  console.error(`Could not read JSON: ${e.message}`);
  process.exit(2);
}
if (!Array.isArray(data)) {
  console.error("Expected a JSON array of events.");
  process.exit(2);
}

const result = audit(data, { tolerance });
if (json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`${result.purchases} purchase event(s) checked.`);
  if (result.findings.length === 0) console.log("No problems found.");
  for (const f of result.findings) console.log(`${f.level === "error" ? "ERROR" : "warn "}  #${f.index}  ${f.id}: ${f.message}`);
}
process.exit(result.ok ? 0 : 1);
