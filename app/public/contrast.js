// Shared by the server (src/brand.js, /api/brand.css) and the Brand page's live preview.
// Color math for text that must stay readable in any club's colors: WCAG contrast, and CSS
// `color-mix(in oklab, ...)` done here so the result can be measured before it reaches a page.

const hex2rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** WCAG 2 relative luminance of a #RRGGBB color. */
export function luminance(hex) {
  const [r, g, b] = hex2rgb(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio between two #RRGGBB colors, from 1 to 21. */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function toOklab(hex) {
  const [r, g, b] = hex2rgb(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${rgb
    .map((c) => Math.round(Math.min(1, Math.max(0, fromLinear(Math.min(1, Math.max(0, c))))) * 255))
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

/** `color-mix(in oklab, a pct%, b)`: pct of a, the rest b. */
export function mix(a, pct, b) {
  const [x, y] = [toOklab(a), toOklab(b)];
  const t = pct / 100;
  return fromOklab(x.map((v, i) => v * t + y[i] * (1 - t)));
}

// Small text needs 4.5:1 (WCAG 1.4.3). Aim a little higher so browser rounding can't tip it under.
const TARGET = 4.6;

/**
 * The text color for initials in `pigment` on their tint (14% pigment on the surface): as much of
 * the pigment as still reads at 4.5:1, the rest ink. A light club color just gets more ink; plain
 * ink is the floor. Returns the color and the share of pigment in it.
 */
export function readableInk(pigment, ink, surface) {
  const tint = mix(pigment, 14, surface);
  for (let pct = 75; pct > 0; pct -= 5) {
    const color = mix(pigment, pct, ink);
    if (contrast(color, tint) >= TARGET) return { color, pct, tint };
  }
  return { color: ink, pct: 0, tint };
}
