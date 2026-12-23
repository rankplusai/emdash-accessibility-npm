// The colour rules of the WordPress plugin (class-rpwa-widget.php), ported
// as they are: same constants, order of operations and comparisons.

/** Near-black ink used wherever white would be unreadable on the chosen colour. */
const DARK_INK = "#0e1a2b";
const DARK_INK_LUMINANCE = 0.01007;

/** The panel's pale surface (#f5f8fc). */
const SURFACE_LUMINANCE = 0.93576;

/** `#rgb` or `#rrggbb` as lower-case `#rrggbb`; null for anything else. */
export function normalizeHex(v: unknown): string | null {
	if (typeof v !== "string" || !/^#(?:[0-9a-f]{3}){1,2}$/i.test(v)) return null;
	const hex = v.toLowerCase();
	return hex.length === 4 ? hex.replace(/[0-9a-f]/g, "$&$&") : hex;
}

/** WCAG relative luminance, or null when the value is not a 3- or 6-digit hex. */
function relativeLuminance(value: string): number | null {
	let hex = value.replace(/^#+/, "");
	if (hex.length === 3) hex = hex.replace(/./g, "$&$&");
	if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
	const channel = (from: number) => {
		const c = parseInt(hex.slice(from, from + 2), 16) / 255;
		return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
	};
	return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

/** White or the dark ink for text drawn on the colour, whichever contrasts more. */
function onColorInk(hex: string): string {
	const lum = relativeLuminance(hex);
	if (lum === null) return "#ffffff";
	const vsWhite = 1.05 / (lum + 0.05);
	const vsDark = (lum + 0.05) / (DARK_INK_LUMINANCE + 0.05);
	return vsDark > vsWhite ? DARK_INK : "#ffffff";
}

/** True when white or the dark ink reaches 4.5:1 on the colour. */
export function legibleInk(hex: string): boolean {
	const lum = relativeLuminance(hex);
	if (lum === null) return false;
	const vsWhite = 1.05 / (lum + 0.05);
	const vsDark = (lum + 0.05) / (DARK_INK_LUMINANCE + 0.05);
	return vsWhite >= 4.5 || vsDark >= 4.5;
}

/** The colour used as text on pale surfaces, or the dark ink if it fails 4.5:1. */
function brandInk(hex: string): string {
	const lum = relativeLuminance(hex);
	if (lum === null) return DARK_INK;
	const vsWhite = 1.05 / (lum + 0.05);
	return vsWhite >= 4.5 ? hex : DARK_INK;
}

/** The focus ring needs 3:1 against the pale surface. */
function focusColor(hex: string): string {
	const lum = relativeLuminance(hex);
	if (lum === null) return DARK_INK;
	const vsSurface = (SURFACE_LUMINANCE + 0.05) / (lum + 0.05);
	return vsSurface >= 3 ? hex : DARK_INK;
}

/** The toolbar's four colours. `hex` is used as given: pass a saved setting. */
export function inks(hex: string): { color: string; onColor: string; brandInk: string; focusColor: string } {
	return { color: hex, onColor: onColorInk(hex), brandInk: brandInk(hex), focusColor: focusColor(hex) };
}
