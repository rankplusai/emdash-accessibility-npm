/// <reference types="node" />

// The one place that knows where the WordPress plugin's files are: in a folder
// inside this workspace, or else in one next to it.

import { existsSync } from "node:fs";
import { resolve } from "node:path";

const NAME = "website-accessibility-by-rankplus";

/** The folder, seen from the folder that holds `core/`. */
export function findWordPressFiles(workspace: string): string {
	const places = [resolve(workspace, NAME), resolve(workspace, "..", NAME)];
	const found = places.find((place) => existsSync(place));
	if (!found) throw new Error(`No ${NAME}/ in ${places.join(" or ")}`);
	return found;
}

export const WORDPRESS_FILES: string = findWordPressFiles(resolve(import.meta.dirname, "../.."));
