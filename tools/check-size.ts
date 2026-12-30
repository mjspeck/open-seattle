// Fails when the built page is too big for GitHub Pages, which allows 1 GB.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const LIMIT_MB = 950;

const bytes = readdirSync("dist", { recursive: true, encoding: "utf8" })
  .map((name) => statSync(join("dist", name)))
  .reduce((total, file) => total + (file.isFile() ? file.size : 0), 0);
const megabytes = bytes / 1e6;
console.log(`dist/ is ${megabytes.toFixed(1)} MB (limit ${LIMIT_MB} MB)`);
if (megabytes >= LIMIT_MB) process.exit(1);
