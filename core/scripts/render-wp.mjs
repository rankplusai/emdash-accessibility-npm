// Writes core/wp-render.json (npm run wp): runs render-wp.php, which prints it,
// on the WordPress plugin's files. The old file stays when that fails.

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { WORDPRESS_FILES } from "./wordpress-files.ts";

const rendered = execFileSync("php", [resolve(import.meta.dirname, "render-wp.php"), WORDPRESS_FILES], {
	maxBuffer: 64 * 1024 * 1024,
	stdio: ["ignore", "pipe", "inherit"],
});
writeFileSync(resolve(import.meta.dirname, "../wp-render.json"), rendered);
