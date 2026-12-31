// A short code that changes whenever the app changes. It lets us say "these exact files
// passed", so an old pass can never be mistaken for a pass on newer code.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const WATCHED = ["src", "public", "scripts/check.mjs", "package.json", "package-lock.json", "next.config.ts", "tsconfig.json", "eslint.config.mjs"];

export function fingerprint(root = process.cwd()) {
  // Tracked files plus new ones git does not ignore. Ignored files (.env.local, builds) stay out.
  const list = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...WATCHED], { cwd: root, encoding: "utf8" });
  const hash = createHash("sha256");
  for (const file of [...new Set(list.split("\0"))].filter(Boolean).sort()) {
    hash.update(`${file}\0`);
    if (existsSync(`${root}/${file}`)) hash.update(readFileSync(`${root}/${file}`));
  }
  return hash.digest("hex").slice(0, 16);
}
