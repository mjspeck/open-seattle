// Puts CHANGELOG.md in dist/ so the live site serves it.
import { copyFileSync, existsSync } from "node:fs";

if (!existsSync("dist")) throw new Error("dist/ is missing");
if (existsSync("CHANGELOG.md")) {
  copyFileSync("CHANGELOG.md", "dist/CHANGELOG.md");
}
