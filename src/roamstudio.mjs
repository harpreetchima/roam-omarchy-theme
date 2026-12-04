/**
 * Roam Studio palette transfer (runtime, DOM-free).
 *
 * Roam Studio (rcvd/RoamStudio) injects ONE theme stylesheet (`#roamstudio-theme`)
 * plus the user's token customizations (`#roamstudio-settings`). Its themes are
 * compiled SCSS: ~90% of color declarations are literals (often inside
 * `light-dark()`), not root tokens, so overriding `--rs-*` tokens alone cannot
 * recolor them. Instead, while following Omarchy, the extension renders Roam
 * Studio's own live stylesheet text with ONLY color values transferred onto the
 * Omarchy palette. Selectors, declaration order, `!important`, and every non-color
 * value (fonts, sizes, spacing, widths, radii, underline styles, weights, filters)
 * are copied byte-for-byte, so the selected theme's layout and all customizations
 * are preserved exactly.
 *
 * Color transfer is relative to the Roam Studio theme's own anchors, resolved from
 * its root tokens under the current `<html>` option classes (contrast levels,
 * Minimal schemes): page background `--rs-main-background`, body text, and
 * `--rs-accent`. Neutrals keep their tonal position between background and text;
 * chromatic colors take the Omarchy color of the same hue family (or the Omarchy
 * accent), keeping their tone relative to the theme accent and their relative
 * saturation. Text is then guarded so it never ends up below the smaller of WCAG
 * AA (4.5:1), the source theme's own contrast, and Omarchy's fg/bg contrast, both
 * against the page and against the fill of its own rule (resolved through root
 * tokens across the theme and settings stylesheets).
 *
 * Everything here is pure: no DOM, no network. The build inlines this module into
 * extension.js as a private namespace (scripts/render.mjs); tests import it directly.
 */

export const RS_THEME_ID = "roamstudio-theme";
export const RS_SETTINGS_ID = "roamstudio-settings";

const MIN_CONTRAST = 4.5;
const NEUTRAL_CHROMA = 0.035;
const DEFAULT_REF_CHROMA = 0.12;
const MAX_NESTING = 32;
const DEFAULT_ANCHORS = Object.freeze({
  light: { bg: "#ffffff", fg: "#1f2328", accent: null },
  dark: { bg: "#1e1e1e", fg: "#e6e6e6", accent: null },
});
// Always-true/always-false media features replacing `(prefers-color-scheme: …)`
// inside compound media queries, so the mirror follows Omarchy, not the OS.
const MEDIA_TRUE = "(min-width: 0px)";
const MEDIA_FALSE = "(max-width: -1px)";

/* ------------------------------------------------------------------ colors */

const NAMED_SOURCE =
  "aliceblue:f0f8ff,antiquewhite:faebd7,aqua:00ffff,aquamarine:7fffd4,azure:f0ffff,beige:f5f5dc,bisque:ffe4c4,black:000000," +
  "blanchedalmond:ffebcd,blue:0000ff,blueviolet:8a2be2,brown:a52a2a,burlywood:deb887,cadetblue:5f9ea0,chartreuse:7fff00," +
  "chocolate:d2691e,coral:ff7f50,cornflowerblue:6495ed,cornsilk:fff8dc,crimson:dc143c,cyan:00ffff,darkblue:00008b," +
  "darkcyan:008b8b,darkgoldenrod:b8860b,darkgray:a9a9a9,darkgreen:006400,darkgrey:a9a9a9,darkkhaki:bdb76b,darkmagenta:8b008b," +
  "darkolivegreen:556b2f,darkorange:ff8c00,darkorchid:9932cc,darkred:8b0000,darksalmon:e9967a,darkseagreen:8fbc8f," +
  "darkslateblue:483d8b,darkslategray:2f4f4f,darkslategrey:2f4f4f,darkturquoise:00ced1,darkviolet:9400d3,deeppink:ff1493," +
  "deepskyblue:00bfff,dimgray:696969,dimgrey:696969,dodgerblue:1e90ff,firebrick:b22222,floralwhite:fffaf0,forestgreen:228b22," +
  "fuchsia:ff00ff,gainsboro:dcdcdc,ghostwhite:f8f8ff,gold:ffd700,goldenrod:daa520,gray:808080,green:008000,greenyellow:adff2f," +
  "grey:808080,honeydew:f0fff0,hotpink:ff69b4,indianred:cd5c5c,indigo:4b0082,ivory:fffff0,khaki:f0e68c,lavender:e6e6fa," +
  "lavenderblush:fff0f5,lawngreen:7cfc00,lemonchiffon:fffacd,lightblue:add8e6,lightcoral:f08080,lightcyan:e0ffff," +
  "lightgoldenrodyellow:fafad2,lightgray:d3d3d3,lightgreen:90ee90,lightgrey:d3d3d3,lightpink:ffb6c1,lightsalmon:ffa07a," +
  "lightseagreen:20b2aa,lightskyblue:87cefa,lightslategray:778899,lightslategrey:778899,lightsteelblue:b0c4de," +
  "lightyellow:ffffe0,lime:00ff00,limegreen:32cd32,linen:faf0e6,magenta:ff00ff,maroon:800000,mediumaquamarine:66cdaa," +
  "mediumblue:0000cd,mediumorchid:ba55d3,mediumpurple:9370db,mediumseagreen:3cb371,mediumslateblue:7b68ee," +
  "mediumspringgreen:00fa9a,mediumturquoise:48d1cc,mediumvioletred:c71585,midnightblue:191970,mintcream:f5fffa," +
  "mistyrose:ffe4e1,moccasin:ffe4b5,navajowhite:ffdead,navy:000080,oldlace:fdf5e6,olive:808000,olivedrab:6b8e23," +
  "orange:ffa500,orangered:ff4500,orchid:da70d6,palegoldenrod:eee8aa,palegreen:98fb98,paleturquoise:afeeee," +
  "palevioletred:db7093,papayawhip:ffefd5,peachpuff:ffdab9,peru:cd853f,pink:ffc0cb,plum:dda0dd,powderblue:b0e0e6," +
  "purple:800080,rebeccapurple:663399,red:ff0000,rosybrown:bc8f8f,royalblue:4169e1,saddlebrown:8b4513,salmon:fa8072," +
  "sandybrown:f4a460,seagreen:2e8b57,seashell:fff5ee,sienna:a0522d,silver:c0c0c0,skyblue:87ceeb,slateblue:6a5acd," +
  "slategray:708090,slategrey:708090,snow:fffafa,springgreen:00ff7f,steelblue:4682b4,tan:d2b48c,teal:008080,thistle:d8bfd8," +
  "tomato:ff6347,turquoise:40e0d0,violet:ee82ee,wheat:f5deb3,white:ffffff,whitesmoke:f5f5f5,yellow:ffff00,yellowgreen:9acd32";
let namedColors = null;
function named(name) {
  if (!namedColors) {
    namedColors = new Map(NAMED_SOURCE.split(",").map((pair) => pair.split(":")));
  }
  const hex = namedColors.get(name.toLowerCase());
  return hex ? parseHex(`#${hex}`) : null;
}

function parseHex(text) {
  const hex = text.slice(1);
  if (!/^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(hex)) return null;
  const full = hex.length <= 4 ? [...hex].map((c) => c + c).join("") : hex;
  const n = (i) => Number.parseInt(full.slice(i, i + 2), 16) / 255;
  return { r: n(0), g: n(2), b: n(4), a: full.length === 8 ? n(6) : 1 };
}

function channel(token, scale) {
  if (token === "none") return 0;
  if (token.endsWith("%")) return (Number.parseFloat(token) / 100) * scale;
  return Number.parseFloat(token);
}

function alphaOf(token) {
  if (token === undefined) return 1;
  if (token === "none") return 0;
  return token.endsWith("%") ? Number.parseFloat(token) / 100 : Number.parseFloat(token);
}

/** A CSS <angle> or unitless hue in degrees. `grad` is tested before `rad`. */
function hue(token) {
  const value = Number.parseFloat(token);
  if (/turn$/i.test(token)) return value * 360;
  if (/grad$/i.test(token)) return value * 0.9;
  if (/rad$/i.test(token)) return (value * 180) / Math.PI;
  return value;
}

function hslToRgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: f(0), g: f(8), b: f(4) };
}

function stripComments(text) {
  return String(text).replace(/\/\*[\s\S]*?\*\//g, " ");
}

const NUMBER_TOKEN = /^(?:[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:%|deg|grad|rad|turn)?|none)$/i;

/** Parses a literal CSS color (hex, rgb/hsl/oklab/oklch functions, named). Comments are ignored. */
export function parseColor(text) {
  const value = stripComments(text).trim().toLowerCase();
  if (value.startsWith("#")) return parseHex(value);
  const fn = value.match(/^(rgba?|hsla?|oklab|oklch)\(([^()]*)\)$/);
  if (!fn) return named(value);
  const parts = fn[2].replace(/\s*\/\s*/, " / ").split(/[\s,]+/).filter(Boolean);
  const slash = parts.indexOf("/");
  const alphaToken = slash >= 0 ? parts[slash + 1] : parts[3];
  const nums = slash >= 0 ? parts.slice(0, slash) : parts.slice(0, 3);
  if (nums.length !== 3 || nums.some((t) => !NUMBER_TOKEN.test(t))) return null;
  if (alphaToken !== undefined && !NUMBER_TOKEN.test(alphaToken)) return null;
  const a = Math.max(0, Math.min(1, alphaOf(alphaToken)));
  let rgb;
  if (fn[1].startsWith("rgb")) {
    rgb = { r: channel(nums[0], 255) / 255, g: channel(nums[1], 255) / 255, b: channel(nums[2], 255) / 255 };
  } else if (fn[1].startsWith("hsl")) {
    const h = ((hue(nums[0]) % 360) + 360) % 360;
    rgb = hslToRgb(h, channel(nums[1], 100) / 100, channel(nums[2], 100) / 100);
  } else if (fn[1] === "oklab") {
    rgb = labToRgb({ L: channel(nums[0], 1), a: channel(nums[1], 0.4), b: channel(nums[2], 0.4) });
  } else {
    const h = (hue(nums[2]) * Math.PI) / 180;
    const C = channel(nums[1], 0.4);
    rgb = labToRgb({ L: channel(nums[0], 1), a: C * Math.cos(h), b: C * Math.sin(h) });
  }
  if ([rgb.r, rgb.g, rgb.b, a].some((v) => !Number.isFinite(v))) return null;
  return { r: clamp01(rgb.r), g: clamp01(rgb.g), b: clamp01(rgb.b), a };
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** sRGB (0–1) → OKLab. */
export function rgbToLab({ r, g, b }) {
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

function labToLinear({ L, a, b }) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  };
}

const inGamut = ({ r, g, b }) => [r, g, b].every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** OKLab → sRGB (0–1), reducing chroma (hue and lightness kept) into gamut. */
export function labToRgb(lab) {
  let linear = labToLinear(lab);
  if (!inGamut(linear)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(labToLinear({ L: lab.L, a: lab.a * mid, b: lab.b * mid }))) lo = mid;
      else hi = mid;
    }
    linear = labToLinear({ L: lab.L, a: lab.a * lo, b: lab.b * lo });
  }
  return { r: clamp01(toGamma(clamp01(linear.r))), g: clamp01(toGamma(clamp01(linear.g))), b: clamp01(toGamma(clamp01(linear.b))) };
}

/** WCAG relative luminance of an opaque sRGB color. */
export function luminance({ r, g, b }) {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/** WCAG contrast ratio of two opaque sRGB colors. */
export function contrast(x, y) {
  const a = luminance(x);
  const b = luminance(y);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function over(top, bottom) {
  const a = top.a ?? 1;
  return { r: top.r * a + bottom.r * (1 - a), g: top.g * a + bottom.g * (1 - a), b: top.b * a + bottom.b * (1 - a), a: 1 };
}

const mixLab = (x, y, k) => ({ L: x.L + (y.L - x.L) * k, a: x.a + (y.a - x.a) * k, b: x.b + (y.b - x.b) * k });
const chroma = (lab) => Math.hypot(lab.a, lab.b);

function hex2(v) {
  return Math.round(clamp01(v) * 255).toString(16).padStart(2, "0");
}

/** Serializes sRGB (+alpha) as #rrggbb or rgba(). */
export function formatColor({ r, g, b, a = 1 }) {
  if (a >= 0.9995) return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  const c = (v) => Math.round(clamp01(v) * 255);
  return `rgba(${c(r)}, ${c(g)}, ${c(b)}, ${Number(a.toFixed(3))})`;
}

function rgbToHsl({ r, g, b }) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const denominator = 1 - Math.abs(2 * l - 1);
  const s = denominator > 1e-9 ? Math.min(1, d / denominator) : 0;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

/**
 * CSS Color 5 `color-mix()` of two resolved colors in `srgb` or `oklab`:
 * percentages are normalized (one missing = 100% minus the other, both missing =
 * 50/50), a sum below 100% becomes an alpha multiplier, and channels are
 * interpolated premultiplied by alpha.
 */
export function mixColors(space, x, px, y, py) {
  let p1 = px;
  let p2 = py;
  if (p1 === null && p2 === null) {
    p1 = 0.5;
    p2 = 0.5;
  } else if (p1 === null) {
    p1 = 1 - p2;
  } else if (p2 === null) {
    p2 = 1 - p1;
  }
  if (!(p1 >= 0 && p1 <= 1 && p2 >= 0 && p2 <= 1)) return null;
  const sum = p1 + p2;
  if (sum <= 0) return null;
  const multiplier = Math.min(1, sum);
  const w1 = p1 / sum;
  const w2 = p2 / sum;
  const alpha = x.a * w1 + y.a * w2;
  const unpremultiply = (v) => (alpha > 0 ? v / alpha : 0);
  let rgb;
  if (space === "oklab") {
    const lx = rgbToLab(x);
    const ly = rgbToLab(y);
    const mix = (key) => unpremultiply(lx[key] * x.a * w1 + ly[key] * y.a * w2);
    rgb = labToRgb({ L: mix("L"), a: mix("a"), b: mix("b") });
  } else if (space === "srgb") {
    const mix = (key) => unpremultiply(x[key] * x.a * w1 + y[key] * y.a * w2);
    rgb = { r: clamp01(mix("r")), g: clamp01(mix("g")), b: clamp01(mix("b")) };
  } else {
    return null;
  }
  return { ...rgb, a: alpha * multiplier };
}

/* ------------------------------------------------------- css tokenizing */

const COLOR_PROPERTY =
  /^(?:color|background(?:-color|-image)?|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-color)?|border-image(?:-source)?|outline(?:-color)?|(?:-webkit-|-moz-)?box-shadow|text-shadow|fill|stroke|caret-color|column-rule(?:-color)?|text-decoration(?:-color)?|text-emphasis(?:-color)?|-webkit-text-fill-color|-webkit-text-stroke(?:-color)?|-webkit-tap-highlight-color|accent-color|scrollbar-color|(?:-webkit-)?(?:backdrop-)?filter|stop-color|flood-color|lighting-color)$/;
// Properties whose whole value is a color: a token used here is a color token.
const PURE_COLOR_PROPERTY =
  /^(?:color|background-color|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?-color|outline-color|fill|stroke|caret-color|column-rule-color|text-decoration-color|text-emphasis-color|-webkit-text-fill-color|-webkit-text-stroke-color|-webkit-tap-highlight-color|accent-color|scrollbar-color|stop-color|flood-color|lighting-color)$/;
const COLOR_FUNCTION = new Set(["rgb", "rgba", "hsl", "hsla", "oklab", "oklch"]);
const NAMED_ARGUMENT_FUNCTION =
  /^(?:light-dark|color-mix|(?:-webkit-|-moz-)?(?:repeating-)?(?:linear|radial|conic)-gradient|-webkit-gradient|from|to|color-stop|drop-shadow)$/;
const TEXT_TOKEN = /^--rs-(?!.*(?:underline|background|bullet|ring|shadow|card))[\w-]*(?:color|text|muted|label)$/;
const UI_TOKEN = /^--rs-(?:accent|bullet-(?:focused|collapsed))$/;
// Custom properties holding a single identifier are recolored only when they are
// color tokens: never font families or other keyword-valued tokens (`Tan`, `Gold`).
const COLOR_TOKEN_NAME = /(?:colou?r|background|bg|fg|accent|fill|stroke|tint|ink)$/i;
const OTHER_TOKEN_NAME =
  /(?:^|-)(?:font|family|face|size|weight|width|height|radius|spacing|padding|margin|gap|indent|leading|line|letter|style|transform|duration|delay|ease|easing|timing|opacity|underline|decoration|content|icon|image|z-index|display|cursor|align|justify)(?:-|$)/i;
const GUARD_TARGET = { text: MIN_CONTRAST, ui: 3 };
const IDENT_CHAR = /[-\w\u0080-￿]/;
const IDENT_START = /[a-z_\u0080-￿-]/i;

const isSpace = (c) => c === " " || c === "\n" || c === "\t" || c === "\r" || c === "\f";
const isDigit = (c) => c >= "0" && c <= "9";
const isDigitOrDot = (c) => isDigit(c) || c === ".";
function startsNumber(text, i) {
  const c = text[i];
  if (isDigit(c)) return true;
  if (c === ".") return isDigit(text[i + 1]);
  if (c === "+" || c === "-") return isDigit(text[i + 1]) || (text[i + 1] === "." && isDigit(text[i + 2]));
  return false;
}

function skipComment(text, i) {
  const end = text.indexOf("*/", i + 2);
  return end === -1 ? text.length : end + 2;
}

function skipString(text, i) {
  const quote = text[i];
  for (let j = i + 1; j < text.length; j++) {
    if (text[j] === "\\") j++;
    else if (text[j] === quote) return j + 1;
  }
  return text.length;
}

/** End (exclusive) of an identifier starting at `i`, including `\` escapes. */
function identEnd(text, i, end) {
  let j = i;
  while (j < end) {
    if (text[j] === "\\") j += 2;
    else if (IDENT_CHAR.test(text[j])) j++;
    else break;
  }
  return Math.min(j, end);
}

/**
 * For the `(` of an unquoted `url(…)` token, the index of its closing `)` (escapes
 * such as `\)` included in the token), else -1. `url("…")` is an ordinary function.
 */
function unquotedUrlClose(text, open, end) {
  if (open < 3 || !/^url$/i.test(text.slice(open - 3, open))) return -1;
  if (open > 3 && (IDENT_CHAR.test(text[open - 4]) || text[open - 4] === "\\")) return -1;
  let k = open + 1;
  while (k < end && /\s/.test(text[k])) k++;
  if (text[k] === '"' || text[k] === "'") return -1;
  for (; k < end; k++) {
    if (text[k] === "\\") k++;
    else if (text[k] === ")") return k;
  }
  return end;
}

/** Index of the parenthesis closing the one at `open`, or `end`. */
function closeParen(text, open, end) {
  const url = unquotedUrlClose(text, open, end);
  if (url >= 0) return url;
  let depth = 0;
  for (let i = open; i < end; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === '"' || c === "'") i = skipString(text, i) - 1;
    else if (c === "/" && text[i + 1] === "*") i = skipComment(text, i) - 1;
    else if (c === "(") {
      const nested = i === open ? -1 : unquotedUrlClose(text, i, end);
      if (nested >= 0) i = nested;
      else depth++;
    } else if (c === ")" && --depth === 0) return i;
  }
  return end;
}

/** Top-level commas in text[start, end), ignoring strings, comments, escapes and nested functions. */
function topLevelCommas(text, start, end) {
  const commas = [];
  for (let i = start; i < end; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === '"' || c === "'") i = skipString(text, i) - 1;
    else if (c === "/" && text[i + 1] === "*") i = skipComment(text, i) - 1;
    else if (c === "(") i = closeParen(text, i, end);
    else if (c === ",") commas.push(i);
  }
  return commas;
}

/** text[start, end) without surrounding whitespace and comments, as [s, e). */
function trimRange(text, start, end) {
  let s = start;
  let e = end;
  for (;;) {
    while (s < e && /\s/.test(text[s])) s++;
    if (s + 1 < e && text[s] === "/" && text[s + 1] === "*") s = Math.min(e, skipComment(text, s));
    else break;
  }
  for (;;) {
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (e - 2 >= s && text[e - 2] === "*" && text[e - 1] === "/") {
      const open = text.lastIndexOf("/*", e - 3);
      if (open < s) break;
      e = open;
    } else break;
  }
  return [s, e];
}

/** `name(…)` spanning exactly text[s, e), as { name, open, close }, else null. */
function wholeFunction(text, s, e) {
  const j = identEnd(text, s, e);
  if (j === s || text[j] !== "(") return null;
  const close = closeParen(text, j, e);
  return close === e - 1 ? { name: text.slice(s, j).toLowerCase(), open: j, close } : null;
}

/** Names of all custom properties referenced through var() in a value. */
function varNames(value) {
  return [...stripComments(value).matchAll(/var\(\s*(--[^\s,()]+)/gi)].map((m) => m[1]);
}

/** Custom properties a value IS (directly, through var() fallbacks or light-dark() branches). */
function directRefs(text, start, end, out = []) {
  const [s, e] = trimRange(text, start, end);
  const fn = wholeFunction(text, s, e);
  if (fn?.name === "var") {
    const commas = topLevelCommas(text, fn.open + 1, fn.close);
    out.push(stripComments(text.slice(fn.open + 1, commas.length ? commas[0] : fn.close)).trim());
    if (commas.length) directRefs(text, commas[0] + 1, fn.close, out);
  } else if (fn?.name === "light-dark") {
    const commas = topLevelCommas(text, fn.open + 1, fn.close);
    if (commas.length === 1) {
      directRefs(text, fn.open + 1, commas[0], out);
      directRefs(text, commas[0] + 1, fn.close, out);
    }
  }
  return out;
}

/**
 * Collects color slots in text[start, end). `named` allows CSS named colors at
 * this level (never in font lists or other free identifiers). Light-dark()
 * arguments carry their own mode context. Tokens (strings, comments, escaped
 * identifiers, hash tokens, numbers with units, `url(…)`) are consumed whole.
 */
function scanValue(text, start, end, ctx, named, slots, depth = 0) {
  if (depth > MAX_NESTING) throw new Error(`CSS functions nested deeper than ${MAX_NESTING} levels`);
  let i = start;
  while (i < end) {
    const c = text[i];
    if (c === '"' || c === "'") {
      i = skipString(text, i);
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      i = skipComment(text, i);
      continue;
    }
    if (c === "#") {
      let j = i + 1;
      while (j < end && /[\da-f]/i.test(text[j])) j++;
      const k = identEnd(text, j, end);
      const color = k === j ? parseHex(text.slice(i, j)) : null;
      if (color) slots.push({ start: i, end: j, color, ctx });
      i = Math.max(k, i + 1);
      continue;
    }
    if (startsNumber(text, i)) {
      // A number with its unit (`1e3`, `-.5em`, `40%`): never a color.
      let j = i + 1;
      while (j < end && isDigitOrDot(text[j])) j++;
      j = identEnd(text, j, end);
      if (text[j] === "%") j++;
      i = j;
      continue;
    }
    if (c === "\\" || IDENT_START.test(c)) {
      const j = identEnd(text, i, end);
      const name = text.slice(i, j).toLowerCase();
      if (text[j] === "(" && !name.includes("\\")) {
        const close = closeParen(text, j, end);
        if (name === "url") {
          // Consumed atomically: never recolor anything inside a URL.
        } else if (COLOR_FUNCTION.has(name)) {
          const inner = stripComments(text.slice(j + 1, close));
          const computed = /\b(?:var|calc|env|attr|min|max|clamp)\s*\(|\bfrom\b/i.test(inner);
          const color = computed ? null : parseColor(`${name}(${inner})`);
          if (color) slots.push({ start: i, end: close + 1, color, ctx });
        } else if (name === "light-dark") {
          const commas = topLevelCommas(text, j + 1, close);
          if (commas.length === 1) {
            scanValue(text, j + 1, commas[0], "light", true, slots, depth + 1);
            scanValue(text, commas[0] + 1, close, "dark", true, slots, depth + 1);
          }
        } else if (name === "var") {
          const commas = topLevelCommas(text, j + 1, close);
          if (commas.length) scanValue(text, commas[0] + 1, close, ctx, named, slots, depth + 1);
        } else {
          scanValue(text, j + 1, close, ctx, named || NAMED_ARGUMENT_FUNCTION.test(name), slots, depth + 1);
        }
        i = close + 1;
        continue;
      }
      if (named && !name.includes("\\") && !name.startsWith("-")) {
        const color = namedColor(name);
        if (color) slots.push({ start: i, end: j, color, ctx });
      }
      i = Math.max(j, i + 1);
      continue;
    }
    i++;
  }
}

function namedColor(name) {
  return name === "transparent" || name === "currentcolor" ? null : (named(name) ?? null);
}

/* ------------------------------------------------------------ media queries */

const not3 = (v) => (v === null ? null : !v);
const and3 = (x, y) => (x === false || y === false ? false : x === null || y === null ? null : true);
const or3 = (x, y) => (x === true || y === true ? true : x === null || y === null ? null : false);

function mediaTokens(text) {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) {
      i++;
    } else if (c === "(") {
      const close = closeParen(text, i, text.length);
      tokens.push(text.slice(i, close + 1));
      i = close + 1;
    } else {
      let j = i;
      while (j < text.length && !/[\s()]/.test(text[j])) j++;
      if (j === i) j = i + 1;
      tokens.push(text.slice(i, j).toLowerCase());
      i = j;
    }
  }
  return tokens;
}

function mediaInParens(token, mode) {
  if (!token || token[0] !== "(" || token[token.length - 1] !== ")") return null;
  const inner = token.slice(1, -1).trim();
  const scheme = inner.match(/^prefers-color-scheme\s*:\s*([a-z-]+)$/i);
  if (scheme) {
    const value = scheme[1].toLowerCase();
    return value === "dark" || value === "light" ? value === mode : false;
  }
  if (inner.startsWith("(") || /^not[\s(]/i.test(inner)) return mediaCondition(mediaTokens(inner), mode);
  return null;
}

function mediaCondition(tokens, mode) {
  if (!tokens.length) return null;
  if (tokens[0] === "not") return tokens.length === 2 ? not3(mediaInParens(tokens[1], mode)) : null;
  let value = mediaInParens(tokens[0], mode);
  let op = null;
  for (let i = 1; i < tokens.length; i += 2) {
    const next = tokens[i];
    if ((next !== "and" && next !== "or") || (op && op !== next) || i + 1 >= tokens.length) return null;
    op = next;
    const other = mediaInParens(tokens[i + 1], mode);
    value = op === "and" ? and3(value, other) : or3(value, other);
  }
  return value;
}

function mediaQuery(text, mode) {
  const tokens = mediaTokens(text);
  if (!tokens.length) return null;
  let i = 0;
  let negate = false;
  if ((tokens[0] === "not" || tokens[0] === "only") && tokens[1] && tokens[1][0] !== "(") {
    negate = tokens[0] === "not";
    i = 1;
  }
  let value;
  if (tokens[i][0] !== "(" && tokens[i] !== "not") {
    const type = tokens[i++];
    // Roam renders on a screen: `all`/`screen` match, `print` and the others never do.
    value = type === "all" || type === "screen";
    if (i < tokens.length) {
      if (tokens[i] !== "and") return null;
      value = and3(value, mediaCondition(tokens.slice(i + 1), mode));
    }
  } else {
    value = mediaCondition(tokens.slice(i), mode);
  }
  return negate ? not3(value) : value;
}

/**
 * Evaluates a media query list for one color-scheme `mode`: true, false, or null
 * when it depends on something else (width, resolution, …). Comma lists are ORed,
 * `not`/`and`/`or` and nested conditions are honored.
 */
export function evaluateMedia(text, mode) {
  const clean = stripComments(text).trim();
  if (!clean) return true;
  const commas = topLevelCommas(clean, 0, clean.length);
  let start = 0;
  let value = false;
  for (const end of [...commas, clean.length]) {
    value = or3(value, mediaQuery(clean.slice(start, end), mode));
    start = end + 1;
  }
  return value;
}

/** Replaces each `(prefers-color-scheme: …)` feature outside comments by an always-true/false one. */
function replaceSchemeFeatures(raw, mode) {
  let out = "";
  let i = 0;
  while (i < raw.length) {
    const c = raw[i];
    if (c === "/" && raw[i + 1] === "*") {
      const e = skipComment(raw, i);
      out += raw.slice(i, e);
      i = e;
    } else if (c === '"' || c === "'") {
      const e = skipString(raw, i);
      out += raw.slice(i, e);
      i = e;
    } else if (c === "(") {
      const close = closeParen(raw, i, raw.length);
      if (close >= raw.length) {
        out += raw.slice(i);
        break;
      }
      const body = raw.slice(i + 1, close);
      const scheme = stripComments(body).trim().match(/^prefers-color-scheme\s*:\s*(dark|light)$/i);
      out += scheme ? (scheme[1].toLowerCase() === mode ? MEDIA_TRUE : MEDIA_FALSE) : `(${replaceSchemeFeatures(body, mode)})`;
      i = close + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

function mediaReplacement(raw, mode) {
  const simple = raw.includes("/*") ? null : raw.trim().match(/^\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)$/i);
  if (simple) return simple[1].toLowerCase() === mode ? " all" : " not all";
  return replaceSchemeFeatures(raw, mode);
}

/* ------------------------------------------------------------ root rules */

/** Root-compound selector (`html`, `:root`, `.cls`, `[attr]`, `:not()`, `:is()`, `:where()`), or null. */
export function parseRootCompound(selector) {
  const text = selector.trim();
  let i = 0;
  let html = false;
  let root = false;
  const spec = [0, 0, 0];
  const tests = [];
  while (i < text.length) {
    const rest = text.slice(i);
    let m;
    if ((m = rest.match(/^html(?![\w-])/i))) {
      html = true;
      spec[2]++;
    } else if ((m = rest.match(/^:root(?![\w-])/i))) {
      root = true;
      spec[1]++;
    } else if ((m = rest.match(/^\.(-?[_a-z][\w-]*)/i))) {
      const cls = m[1];
      tests.push({ kind: "class", name: cls });
      spec[1]++;
    } else if ((m = rest.match(/^\[\s*([\w-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+))\s*(?:[is]\s*)?)?\]/i))) {
      tests.push({ kind: "attr", name: m[1].toLowerCase(), op: m[2] ?? null, value: m[3] ?? m[4] ?? m[5] ?? null });
      spec[1]++;
    } else if ((m = rest.match(/^:(not|is|where)\(/i))) {
      const close = closeParen(text, i + m[0].length - 1, text.length);
      const inner = text.slice(i + m[0].length, close);
      const options = inner.split(",").map((part) => parseRootCompound(part.trim().startsWith(":") || part.trim().startsWith(".") || part.trim().startsWith("[") || /^(html|:root)/i.test(part.trim()) ? part : `__invalid__`));
      const kind = m[1].toLowerCase();
      // `:not(<non-root thing>)` cannot be decided here: never a root rule then.
      if (options.some((o) => !o)) return null;
      tests.push({ kind, options });
      if (kind !== "where") {
        const best = options.reduce((acc, o) => (compareSpec(o.spec, acc) > 0 ? o.spec : acc), [0, 0, 0]);
        spec[0] += best[0];
        spec[1] += best[1];
        spec[2] += best[2];
      }
      i = close + 1;
      continue;
    } else {
      return null;
    }
    i += m[0].length;
  }
  if (!html && !root && !tests.length) return null;
  return { spec, tests, anchored: html || root };
}

function compareSpec(x, y) {
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

function compareKeys(x, y) {
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const a = x[i] ?? -Infinity;
    const b = y[i] ?? -Infinity;
    if (a !== b) return a < b ? -1 : 1;
  }
  return 0;
}

function matchesRoot(compound, classes, attrs) {
  for (const test of compound.tests) {
    if (test.kind === "class") {
      if (!classes.has(test.name)) return false;
    } else if (test.kind === "attr") {
      const value = attrs?.[test.name];
      if (value === undefined || value === null) return false;
      if (test.op === "=" && value !== test.value) return false;
      if (test.op === "~=" && !value.split(/\s+/).includes(test.value)) return false;
      if (test.op === "^=" && !value.startsWith(test.value)) return false;
      if (test.op === "$=" && !value.endsWith(test.value)) return false;
      if (test.op === "*=" && !value.includes(test.value)) return false;
      if (test.op === "|=" && value !== test.value && !value.startsWith(`${test.value}-`)) return false;
    } else if (test.kind === "not") {
      if (test.options.some((o) => matchesRoot(o, classes, attrs))) return false;
    } else if (!test.options.some((o) => matchesRoot(o, classes, attrs))) {
      return false;
    }
  }
  return true;
}

function collectRootTests(compound, classes, attrs) {
  for (const test of compound.tests) {
    if (test.kind === "class") classes.add(test.name);
    else if (test.kind === "attr") attrs.add(test.name);
    else if (test.options) for (const o of test.options) collectRootTests(o, classes, attrs);
  }
}

function selectorContext(selector) {
  const parts = topLevelCommas(selector, 0, selector.length);
  let start = 0;
  let dark = 0;
  let light = 0;
  let total = 0;
  for (const end of [...parts, selector.length]) {
    const part = selector.slice(start, end).replace(/:not\([^()]*\)/g, "");
    start = end + 1;
    total++;
    if (/\.bp3-dark(?![\w-])/.test(part)) dark++;
    else if (/\.bp3-light(?![\w-])/.test(part)) light++;
  }
  if (total && dark === total) return "dark";
  if (total && light === total) return "light";
  return "auto";
}

const BOTH = Object.freeze({ light: true, dark: true });
const ctxOf = (possible) => (possible.dark && !possible.light ? "dark" : possible.light && !possible.dark ? "light" : null);
let anonymousLayers = 0;

/* ------------------------------------------------------------- compile */

/**
 * Compiles a Roam Studio stylesheet into text pieces + color slots, the style rules'
 * text/background declarations, the root rules that define its tokens (with their
 * @media/@supports/@layer conditions), and how its custom properties are used.
 */
export function compileStylesheet(css) {
  const slots = [];
  const mediaSlots = [];
  const styleRules = [];
  const rootRules = [];
  const bodyRules = [];
  const rootClasses = new Set();
  const rootAttrs = new Set();
  const customDecls = new Map();
  const varRefs = new Map();
  const tokenUse = new Map();
  const customRefs = new Map();
  const localTokens = new Set();
  const textSeeds = [];
  const uiSeeds = [];
  const layerOrder = [];
  const layerSeen = new Set();
  const top = { type: "list", possible: BOTH, definite: BOTH, supports: [], excluded: false, layer: null };
  const stack = [top];
  let itemStart = 0;
  let itemFirst = -1;
  let itemLast = 0;
  let order = 0;

  const frame = () => stack[stack.length - 1];
  const inherit = (f) => ({ possible: f.possible, definite: f.definite, supports: f.supports, excluded: f.excluded, layer: f.layer });
  const count = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);

  function registerLayer(parent, text) {
    const names = text ? text.split(".").map((part) => part.trim()).filter(Boolean) : [`\u0000${++anonymousLayers}`];
    let full = parent;
    for (const name of names) {
      full = full ? `${full}.${name}` : name;
      if (!layerSeen.has(full)) {
        layerSeen.add(full);
        layerOrder.push(full);
      }
    }
    return full;
  }

  function declaration(end) {
    const current = frame();
    const raw = css.slice(itemStart, end);
    const m = raw.match(/^((?:\s|\/\*[\s\S]*?\*\/)*)(--[\w-]+|-?[a-z][\w-]*)\s*:/i);
    if (!m) return;
    const custom = m[2].startsWith("--");
    // Custom property names are case-sensitive; standard properties are not.
    const property = custom ? m[2] : m[2].toLowerCase();
    const valueStart = itemStart + m[0].length;
    let valueEnd = end;
    const tail = css.slice(valueStart, end).match(/\s*!\s*important\s*$/i);
    if (tail) valueEnd = end - tail[0].length;
    const important = Boolean(tail);
    const value = css.slice(valueStart, valueEnd);
    const refs = varNames(value);
    for (const name of refs) count(varRefs, name);
    if (custom) {
      if (!customRefs.has(property)) customRefs.set(property, new Set());
      for (const name of refs) customRefs.get(property).add(name);
      // Declared on other elements, or only under conditions this module cannot
      // evaluate: its value at a given element is not the root's.
      if (!current.rule?.root || current.rule.root.uncertain) localTokens.add(property);
    } else if (refs.length) {
      const kind = PURE_COLOR_PROPERTY.test(property) ? "color" : COLOR_PROPERTY.test(property) ? "mixed" : "other";
      for (const name of refs) {
        if (!tokenUse.has(name)) tokenUse.set(name, { color: 0, mixed: 0, other: 0 });
        tokenUse.get(name)[kind]++;
      }
    }
    const rule = current.rule;
    if (rule?.root || rule?.body) {
      if (custom || property === "color" || property === "background" || property === "background-color") {
        (rule.root ?? rule.body).decls.push({ property, value: value.trim(), important, start: valueStart, end: valueEnd });
      }
    }
    if (current.type === "skip" || (!custom && !COLOR_PROPERTY.test(property))) return;
    const before = slots.length;
    if (custom && /-hsl$/.test(property) && /^\s*-?[\d.]+(?:deg)?\s*,\s*[\d.]+%\s*,\s*[\d.]+%\s*$/.test(value)) {
      const [h, s, l] = value.split(",").map((t) => Number.parseFloat(t));
      const lead = value.length - value.trimStart().length;
      slots.push({ start: valueStart + lead, end: valueStart + value.trimEnd().length, color: { ...hslToRgb(h, s / 100, l / 100), a: 1 }, ctx: current.ctx, format: "hsl-tuple" });
    } else if (custom && /rgb/.test(property) && /^\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*$/.test(value)) {
      const [r, g, b] = value.split(",").map((t) => Number.parseInt(t, 10) / 255);
      const lead = value.length - value.trimStart().length;
      slots.push({ start: valueStart + lead, end: valueStart + value.trimEnd().length, color: { r, g, b, a: 1 }, ctx: current.ctx, format: "rgb-tuple" });
    } else {
      // A custom property that is a single identifier may be a named color; whether
      // it is one is decided by how the token is used (see tokenUsage()).
      const single = custom && /^\s*[a-z][\w-]*\s*$/i.test(stripComments(value));
      scanValue(css, valueStart, valueEnd, current.ctx, !custom || single, slots);
      if (single) for (let k = before; k < slots.length; k++) slots[k].candidate = true;
    }
    const added = slots.slice(before);
    const textish = property === "color" || property === "-webkit-text-fill-color" || (custom && TEXT_TOKEN.test(property));
    const uiish = custom && UI_TOKEN.test(property);
    if (textish) textSeeds.push(...refs);
    else if (uiish) uiSeeds.push(...refs);
    if (custom) {
      if (!customDecls.has(property)) customDecls.set(property, []);
      customDecls.get(property).push({ refs, slots: added });
    }
    const selection = /::?selection/.test(rule?.selector ?? "");
    for (const slot of added) {
      if (slot.ctx === "auto" && current.ctx !== "auto") slot.ctx = current.ctx;
      slot.property = property;
      if (textish) slot.guard = "text";
      else if (uiish) slot.guard = "ui";
      if (selection) slot.selection = property.startsWith("background") ? "bg" : property === "color" ? "fg" : null;
    }
    if (rule && !custom && (property === "color" || property === "background" || property === "background-color")) {
      const kind = property === "color" ? "fg" : "bg";
      const prev = rule[kind];
      if (!prev || important || !prev.important) rule[kind] = { start: valueStart, end: valueEnd, important };
    }
  }

  const n = css.length;
  let i = 0;
  while (i < n) {
    const c = css[i];
    if (c === "/" && css[i + 1] === "*") {
      i = skipComment(css, i);
      continue;
    }
    if (isSpace(c)) {
      i++;
      continue;
    }
    if (c !== "{" && c !== ";" && c !== "}") {
      if (itemFirst < 0) itemFirst = i;
      if (c === '"' || c === "'") i = skipString(css, i);
      else if (c === "(") i = closeParen(css, i, n) + 1;
      else if (c === "\\") i += 2;
      else i++;
      itemLast = Math.min(i, n);
      continue;
    }
    const current = frame();
    if (c === "{") {
      const prelude = stripComments(css.slice(itemStart, i)).trim();
      let next;
      if (prelude.startsWith("@")) {
        const name = prelude.slice(1).match(/^[\w-]+/)?.[0].toLowerCase() ?? "";
        const rest = prelude.slice(1 + name.length).trim();
        if (name === "media") {
          const light = evaluateMedia(rest, "light");
          const dark = evaluateMedia(rest, "dark");
          if (/prefers-color-scheme/i.test(rest) && itemFirst >= 0) {
            mediaSlots.push({ start: itemFirst + 6, end: itemLast, prelude: css.slice(itemFirst + 6, itemLast) });
          }
          next = {
            ...inherit(current),
            type: "list",
            possible: { light: current.possible.light && light !== false, dark: current.possible.dark && dark !== false },
            // Root tokens count for a mode only under media that surely match it.
            definite: { light: current.definite.light && light === true, dark: current.definite.dark && dark === true },
          };
        } else if (/keyframes$/.test(name)) {
          next = { ...inherit(current), type: "keyframes" };
        } else if (name === "supports") {
          next = { ...inherit(current), type: "list", supports: [...current.supports, rest] };
        } else if (name === "layer") {
          next = { ...inherit(current), type: "list", layer: registerLayer(current.layer, rest) };
        } else if (["container", "document", "-moz-document", "scope", "starting-style"].includes(name)) {
          // Rendered like any other rules, but never used to resolve root tokens.
          next = { ...inherit(current), type: "list", excluded: true };
        } else {
          next = { ...inherit(current), type: "skip", ctx: "auto" };
        }
      } else if (current.type === "keyframes") {
        next = { ...inherit(current), type: "decls", ctx: ctxOf(current.possible) ?? "auto", rule: null };
      } else if (current.type === "skip") {
        next = { ...inherit(current), type: "skip", ctx: "auto" };
      } else {
        const ctx = ctxOf(current.possible) ?? selectorContext(prelude);
        const rule = { selector: prelude, fg: null, bg: null, ctx };
        const applicable = !current.excluded && (current.definite.light || current.definite.dark);
        if (current.type === "list" && applicable) {
          const parts = topLevelCommas(prelude, 0, prelude.length);
          let s = 0;
          const compounds = [];
          let bodySpec = null;
          for (const e of [...parts, prelude.length]) {
            const part = prelude.slice(s, e).trim();
            s = e + 1;
            const compound = parseRootCompound(part);
            if (compound) {
              compounds.push(compound);
              collectRootTests(compound, rootClasses, rootAttrs);
            } else {
              const body = part.match(/^(?:(html|:root)\s+)?body$/i);
              if (body) {
                const spec = [0, body[1]?.toLowerCase() === ":root" ? 1 : 0, body[1]?.toLowerCase() === "html" ? 2 : 1];
                if (!bodySpec || compareSpec(spec, bodySpec) > 0) bodySpec = spec;
              }
            }
          }
          // A class/attribute-only compound (`.bp3-popover`) also matches other
          // elements, except the mode classes and Roam Studio's own <html> options.
          const elsewhere = compounds.some(
            (compound) => !compound.anchored && compound.tests.some((t) => t.kind !== "class" || !/^(?:bp3-(?:dark|light)$|roamstudio-)/.test(t.name)),
          );
          const uncertain =
            elsewhere || current.excluded || (current.possible.light && !current.definite.light) || (current.possible.dark && !current.definite.dark);
          const conditions = { definite: current.definite, supports: current.supports, excluded: current.excluded, layer: current.layer, uncertain };
          if (compounds.length) {
            rule.root = { ...conditions, compounds, order: order++, decls: [] };
            rootRules.push(rule.root);
          } else if (bodySpec) {
            rule.body = { ...conditions, spec: bodySpec, order: order++, decls: [] };
            bodyRules.push(rule.body);
          }
        }
        next = { ...inherit(current), type: "decls", ctx, rule };
        styleRules.push(rule);
      }
      stack.push(next);
      itemStart = i + 1;
      itemFirst = -1;
      i++;
      continue;
    }
    if (c === ";") {
      if (current.type === "decls" || current.type === "skip") {
        declaration(i);
      } else if (current.type === "list") {
        const statement = stripComments(css.slice(itemStart, i)).trim();
        if (/^@layer\s/i.test(statement)) {
          for (const name of statement.slice(6).split(",")) if (name.trim()) registerLayer(current.layer, name.trim());
        }
      }
      itemStart = i + 1;
      itemFirst = -1;
      i++;
      continue;
    }
    // c === "}"
    if ((current.type === "decls" || current.type === "skip") && css.slice(itemStart, i).trim()) declaration(i);
    if (stack.length > 1) stack.pop();
    itemStart = i + 1;
    itemFirst = -1;
    i++;
  }

  // Tokens referenced (transitively) by text colors are guarded as text; tokens
  // behind the bullet tokens as non-text UI.
  const propagate = (seeds, kind) => {
    const seen = new Set();
    const todo = [...seeds];
    while (todo.length) {
      const name = todo.pop();
      if (seen.has(name)) continue;
      seen.add(name);
      for (const decl of customDecls.get(name) ?? []) {
        for (const slot of decl.slots) if (slot.guard !== "text") slot.guard = kind;
        todo.push(...decl.refs);
      }
    }
  };
  propagate(uiSeeds, "ui");
  propagate(textSeeds, "text");

  // How often each custom property is the whole text or fill color of a rule that
  // sets both (see tokenUsage(): a token used only there is dedicated to it).
  const pairs = styleRules.filter((rule) => rule.fg && rule.bg);
  const pairUse = new Map();
  for (const rule of pairs) {
    for (const [role, decl] of [["fg", rule.fg], ["bg", rule.bg]]) {
      for (const name of directRefs(css, decl.start, decl.end)) {
        if (!pairUse.has(name)) pairUse.set(name, { fg: 0, bg: 0 });
        pairUse.get(name)[role]++;
      }
    }
  }

  return {
    source: css,
    slots,
    mediaSlots,
    pairs,
    rootRules,
    bodyRules,
    rootClasses,
    rootAttrs,
    layerOrder,
    varRefs,
    pairUse,
    tokenUse,
    customRefs,
    localTokens,
  };
}

const slotIndexes = new WeakMap();
function slotAt(compiled, start) {
  let index = slotIndexes.get(compiled);
  if (!index) {
    index = new Map(compiled.slots.map((slot) => [slot.start, slot]));
    slotIndexes.set(compiled, index);
  }
  return index.get(start) ?? null;
}

/** Usage of custom properties across the theme and settings stylesheets. */
function tokenUsage(sheets) {
  const refs = new Map();
  const pairs = new Map();
  const use = new Map();
  const graph = new Map();
  const local = new Set();
  for (const compiled of sheets) {
    for (const name of compiled.localTokens) local.add(name);
    for (const [name, n] of compiled.varRefs) refs.set(name, (refs.get(name) ?? 0) + n);
    for (const [name, p] of compiled.pairUse) {
      const acc = pairs.get(name) ?? { fg: 0, bg: 0 };
      pairs.set(name, { fg: acc.fg + p.fg, bg: acc.bg + p.bg });
    }
    for (const [name, u] of compiled.tokenUse) {
      const acc = use.get(name) ?? { color: 0, mixed: 0, other: 0 };
      use.set(name, { color: acc.color + u.color, mixed: acc.mixed + u.mixed, other: acc.other + u.other });
    }
    for (const [name, set] of compiled.customRefs) {
      if (!graph.has(name)) graph.set(name, new Set());
      for (const ref of set) graph.get(name).add(ref);
    }
  }
  let consumers = null;
  const classify = () => {
    const spread = (kind) => {
      const seen = new Set();
      const todo = [...use].filter(([, u]) => u[kind] > 0).map(([name]) => name);
      while (todo.length) {
        const name = todo.pop();
        if (seen.has(name)) continue;
        seen.add(name);
        for (const ref of graph.get(name) ?? []) todo.push(ref);
      }
      return seen;
    };
    consumers = { color: spread("color"), other: spread("other") };
  };
  return {
    /** Declared on non-root elements or under undecidable conditions somewhere. */
    local: (name) => local.has(name),
    /** Every reference to `name` is the whole `role` color of a text/fill rule. */
    dedicated(name, role) {
      const total = refs.get(name) ?? 0;
      return total > 0 && (pairs.get(name)?.[role] ?? 0) === total;
    },
    /** Whether a custom property holding a lone identifier is a color token. */
    isColorToken(name) {
      if (!COLOR_TOKEN_NAME.test(name) && OTHER_TOKEN_NAME.test(name)) return false;
      if (!consumers) classify();
      const color = consumers.color.has(name);
      const other = consumers.other.has(name);
      if (color !== other) return color;
      return COLOR_TOKEN_NAME.test(name);
    },
  };
}

/* ----------------------------------------------------------- root tokens */

function layerKeys(sheets) {
  const keys = new Map();
  const counts = new Map();
  for (const compiled of sheets) {
    for (const name of compiled.layerOrder ?? []) {
      if (keys.has(name)) continue;
      const dot = name.lastIndexOf(".");
      const parent = dot < 0 ? "" : name.slice(0, dot);
      const index = counts.get(parent) ?? 0;
      counts.set(parent, index + 1);
      keys.set(name, [...(parent ? (keys.get(parent) ?? []) : []), index]);
    }
  }
  return keys;
}

function ruleApplies(rule, mode, supports) {
  if (rule.excluded || !rule.definite?.[mode]) return false;
  for (const condition of rule.supports ?? []) {
    let ok = false;
    try {
      ok = typeof supports === "function" && supports(condition) === true;
    } catch {
      ok = false;
    }
    if (!ok) return false;
  }
  return true;
}

/** CSS cascade order of two root declarations (importance, layer, specificity, order). */
function beats(candidate, previous) {
  if (candidate.important !== previous.important) return candidate.important;
  const layer = compareKeys(candidate.layer, previous.layer);
  if (layer) return candidate.important ? layer < 0 : layer > 0;
  const spec = compareSpec(candidate.spec, previous.spec);
  if (spec) return spec > 0;
  return candidate.order >= previous.order;
}

/**
 * Winning root declarations (custom properties, color, background) for one mode,
 * across one or more stylesheets in document order. Rules under @media that do not
 * surely match the mode, under @supports that `supports(condition)` does not
 * confirm, or under @container/@scope/@starting-style are skipped; @layer order and
 * unlayered precedence are respected.
 */
export function rootDeclarations(sheets, { mode, classes, attrs, supports } = {}) {
  const list = Array.isArray(sheets) ? sheets : [sheets];
  const set = new Set(classes ?? []);
  set.delete("bp3-dark");
  set.delete("bp3-light");
  set.add(mode === "dark" ? "bp3-dark" : "bp3-light");
  const layers = layerKeys(list);
  const layerOf = (layer) => (layer ? [...(layers.get(layer) ?? []), Infinity] : [Infinity]);
  const winners = new Map();
  let body = null;
  list.forEach((compiled, sheetIndex) => {
    const base = sheetIndex * 1e9;
    for (const rule of compiled.rootRules) {
      if (!ruleApplies(rule, mode, supports)) continue;
      let best = null;
      for (const compound of rule.compounds) {
        if (matchesRoot(compound, set, attrs) && (!best || compareSpec(compound.spec, best) > 0)) best = compound.spec;
      }
      if (!best) continue;
      const layer = layerOf(rule.layer);
      for (const decl of rule.decls) {
        const key = decl.property === "background-color" ? "background" : decl.property;
        const candidate = { ...decl, spec: best, layer, order: base + rule.order, sheet: compiled };
        const previous = winners.get(key);
        if (!previous || beats(candidate, previous)) winners.set(key, candidate);
      }
    }
    for (const rule of compiled.bodyRules) {
      if (!ruleApplies(rule, mode, supports)) continue;
      const layer = layerOf(rule.layer);
      for (const decl of rule.decls) {
        if (decl.property !== "color") continue;
        const candidate = { ...decl, spec: rule.spec, layer, order: base + rule.order, sheet: compiled };
        if (!body || beats(candidate, body)) body = candidate;
      }
    }
  });
  return { vars: winners, bodyColor: body?.value ?? null };
}

function parseMixSide(part) {
  const text = part.trim();
  const lead = text.match(/^([\d.]+)%\s+([\s\S]+)$/);
  if (lead) return { color: lead[2], pct: Number(lead[1]) / 100 };
  const tail = text.match(/^([\s\S]*?)\s+([\d.]+)%$/);
  if (tail) return { color: tail[1], pct: Number(tail[2]) / 100 };
  return { color: text, pct: null };
}

/** Resolves a value through root custom properties, light-dark() and color-mix(in srgb|oklab). */
export function resolveColor(value, mode, vars, depth = 0) {
  if (value == null || depth > 24) return null;
  let text = stripComments(String(value)).trim();
  for (let guard = 0; guard < 32 && /var\(/i.test(text); guard++) {
    const start = text.search(/var\(/i);
    const close = closeParen(text, start + 3, text.length);
    const inner = text.slice(start + 4, close);
    const comma = topLevelCommas(inner, 0, inner.length)[0];
    const name = (comma === undefined ? inner : inner.slice(0, comma)).trim();
    const fallback = comma === undefined ? null : inner.slice(comma + 1).trim();
    const own = vars.get(name)?.value ?? null;
    const replacement = own ?? fallback;
    if (replacement === null) return null;
    text = text.slice(0, start) + stripComments(replacement) + text.slice(close + 1);
  }
  text = text.trim();
  const ld = text.match(/^light-dark\(/i);
  if (ld) {
    const close = closeParen(text, 10, text.length);
    if (close !== text.length - 1) return null;
    const inner = text.slice(11, close);
    const commas = topLevelCommas(inner, 0, inner.length);
    if (commas.length !== 1) return null;
    return resolveColor(mode === "dark" ? inner.slice(commas[0] + 1) : inner.slice(0, commas[0]), mode, vars, depth + 1);
  }
  const mix = text.match(/^color-mix\(\s*in\s+([a-z-]+)\s*,/i);
  if (mix) {
    const close = closeParen(text, 9, text.length);
    if (close !== text.length - 1) return null;
    const inner = text.slice(mix[0].length, close);
    const commas = topLevelCommas(inner, 0, inner.length);
    if (commas.length !== 1) return null;
    const x = parseMixSide(inner.slice(0, commas[0]));
    const y = parseMixSide(inner.slice(commas[0] + 1));
    const cx = resolveColor(x.color, mode, vars, depth + 1);
    const cy = resolveColor(y.color, mode, vars, depth + 1);
    if (!cx || !cy) return null;
    return mixColors(mix[1].toLowerCase(), cx, x.pct, cy, y.pct);
  }
  if (/^transparent$/i.test(text)) return { r: 0, g: 0, b: 0, a: 0 };
  return parseColor(text);
}

/**
 * Resolves a declaration value (text[start, end) of `compiled`) to its color for
 * one mode, following var() through the winning root declarations of any sheet and
 * light-dark() branches. When the color is exactly one slot, returns that slot, so
 * a contrast guard can change the declaration that actually paints it.
 */
function resolveSource(compiled, start, end, mode, scope, branch = null, depth = 0) {
  if (depth > 24) return null;
  const { vars, local } = scope;
  const text = compiled.source;
  const [s, e] = trimRange(text, start, end);
  if (s >= e) return null;
  const fn = wholeFunction(text, s, e);
  if (fn?.name === "var") {
    const commas = topLevelCommas(text, fn.open + 1, fn.close);
    const name = stripComments(text.slice(fn.open + 1, commas.length ? commas[0] : fn.close)).trim();
    // A token redeclared on other elements has no single, statically known value.
    if (local(name)) return null;
    const decl = vars.get(name);
    if (decl) return resolveSource(decl.sheet, decl.start, decl.end, mode, scope, branch, depth + 1);
    return commas.length ? resolveSource(compiled, commas[0] + 1, fn.close, mode, scope, branch, depth + 1) : null;
  }
  if (fn?.name === "light-dark") {
    const commas = topLevelCommas(text, fn.open + 1, fn.close);
    if (commas.length !== 1) return null;
    return mode === "dark"
      ? resolveSource(compiled, commas[0] + 1, fn.close, mode, scope, "dark", depth + 1)
      : resolveSource(compiled, fn.open + 1, commas[0], mode, scope, "light", depth + 1);
  }
  const slot = slotAt(compiled, s);
  if (slot && slot.end === e && !slot.format) {
    return { color: slot.color, slot, ctx: slot.ctx !== "auto" ? slot.ctx : (branch ?? "auto") };
  }
  // Computed values (color-mix(), rgba(var(--x-rgb), …)): never through local tokens.
  if (varNames(text.slice(s, e)).some(local)) return null;
  const color = resolveColor(text.slice(s, e), mode, vars);
  return color ? { color, slot: null, ctx: branch ?? "auto" } : null;
}

function opaque(color, under) {
  return color.a >= 0.999 ? color : over(color, under);
}

/**
 * The page background, body text and accent for a mode, as OKLab, from one compiled
 * stylesheet or several in document order (a theme plus Roam Studio's settings).
 */
export function resolveAnchors(sheets, { mode, classes, attrs, supports }) {
  const { vars, bodyColor } = rootDeclarations(sheets, { mode, classes, attrs, supports });
  const fallback = DEFAULT_ANCHORS[mode];
  const white = { r: 1, g: 1, b: 1, a: 1 };
  const black = { r: 0, g: 0, b: 0, a: 1 };
  let bg = resolveColor("var(--rs-main-background)", mode, vars) ?? resolveColor(vars.get("background")?.value, mode, vars);
  if (!bg || bg.a < 0.5) bg = parseHex(fallback.bg);
  bg = opaque(bg, mode === "dark" ? black : white);
  const bgLab = rgbToLab(bg);
  const htmlColor = resolveColor(vars.get("color")?.value, mode, vars);
  const body = resolveColor(bodyColor, mode, vars);
  const candidates = mode === "dark" ? [htmlColor, body] : [body, htmlColor];
  candidates.push(resolveColor("var(--rs-bullet-focused)", mode, vars), parseHex(fallback.fg));
  let fg = null;
  for (const candidate of candidates) {
    if (!candidate) continue;
    const lab = rgbToLab(opaque(candidate, bg));
    if (Math.abs(lab.L - bgLab.L) >= 0.3 && (mode === "dark" ? lab.L > bgLab.L : lab.L < bgLab.L)) {
      fg = lab;
      break;
    }
  }
  fg ??= rgbToLab(parseHex(mode === "dark" ? "#e6e6e6" : "#1f2328"));
  const accentColor = resolveColor("var(--rs-accent)", mode, vars);
  const accent = accentColor ? rgbToLab(opaque(accentColor, bg)) : null;
  return { bg: bgLab, fg, accent, vars };
}

/* ---------------------------------------------------------- color transfer */

const ROLE_HUES = [
  ["red", 0, 40],
  ["orange", 40, 75],
  ["yellow", 75, 115],
  ["green", 115, 170],
  ["cyan", 170, 225],
  ["blue", 225, 290],
  ["magenta", 290, 358],
];

function hueRole(degrees) {
  const h = ((degrees % 360) + 360) % 360;
  for (const [role, from, to] of ROLE_HUES) if (h >= from && h < to) return role;
  return "red";
}

const hueDegrees = (lab) => ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360;
const hueDistance = (x, y) => Math.abs(((x - y + 540) % 360) - 180);

/** The Omarchy roles (OKLab) for one palette and mode, mirroring palette.css fallbacks. */
export function paletteRoles(palette) {
  const colors = palette.colors;
  const lab = (key) => (colors[key] ? rgbToLab(parseHex(colors[key])) : null);
  const bg = lab("background");
  const fg = lab("foreground");
  const accent = lab("accent") ?? lab("blue") ?? fg;
  const roles = { accent };
  for (const role of ["red", "orange", "yellow", "green", "cyan", "blue", "magenta"]) {
    const bright = palette.mode === "dark" ? lab(`bright_${role}`) : null;
    roles[role] = bright ?? lab(role) ?? accent;
  }
  return {
    mode: palette.mode,
    bg,
    fg,
    roles,
    selectionBg: colors.selection_background ? parseHex(colors.selection_background) : null,
    selectionFg: colors.selection_foreground ? parseHex(colors.selection_foreground) : null,
  };
}

function toRgb(lab, alpha) {
  return { ...labToRgb(lab), a: alpha };
}

/** Source anchors `A` and Omarchy targets `T` for a mode context (swapped for inverse islands). */
function frameFor(ctx, env) {
  const island = ctx !== env.roles.mode;
  return {
    A: env.anchors[ctx],
    T: island ? { bg: env.roles.fg, fg: env.roles.bg } : { bg: env.roles.bg, fg: env.roles.fg },
    island,
  };
}

/**
 * Transfers one source color (mode context `ctx`) onto the Omarchy palette.
 * Returns { lab, t, T, A } where `t` is the source tonal position (0 = bg, 1 = fg).
 */
export function transferColor(color, ctx, env) {
  const { A, T, island } = frameFor(ctx, env);
  const src = rgbToLab(color);
  const span = A.fg.L - A.bg.L;
  const t = (src.L - A.bg.L) / span;
  const tc = Math.max(0, Math.min(1, t));
  const axis = { a: A.bg.a + (A.fg.a - A.bg.a) * tc, b: A.bg.b + (A.fg.b - A.bg.b) * tc };
  const dev = { a: src.a - axis.a, b: src.b - axis.b };
  const devChroma = Math.hypot(dev.a, dev.b);
  const spanT = T.fg.L - T.bg.L;
  const accentRef = A.accent;
  const isAccent = accentRef && Math.hypot(src.L - accentRef.L, src.a - accentRef.a, src.b - accentRef.b) < 0.02;

  let lab;
  if (!isAccent && devChroma < NEUTRAL_CHROMA) {
    if (t >= 1) lab = { ...T.fg };
    else if (t >= 0) lab = mixLab(T.bg, T.fg, t);
    else lab = { L: clamp01(T.bg.L - t * Math.abs(spanT) * Math.sign(T.bg.L - T.fg.L || 1)), a: T.bg.a, b: T.bg.b };
  } else {
    let refT = 0.5;
    let refChroma = DEFAULT_REF_CHROMA;
    let role;
    if (accentRef) {
      const accentT = (accentRef.L - A.bg.L) / span;
      const accentAxisT = Math.max(0, Math.min(1, accentT));
      const accentDev = {
        a: accentRef.a - (A.bg.a + (A.fg.a - A.bg.a) * accentAxisT),
        b: accentRef.b - (A.bg.b + (A.fg.b - A.bg.b) * accentAxisT),
      };
      const accentChroma = Math.hypot(accentDev.a, accentDev.b);
      refT = accentT;
      if (accentChroma >= 0.06) refChroma = accentChroma;
      if (isAccent || (accentChroma >= 0.04 && hueDistance(hueDegrees(dev), hueDegrees(accentDev)) <= 35)) role = "accent";
    }
    role ??= hueRole(hueDegrees(dev));
    const R = env.roles.roles[role];
    if (isAccent && !island) {
      lab = { ...R };
    } else {
      const ratio = isAccent ? 1 : Math.min(1.25, devChroma / refChroma);
      const C = chroma(R) * ratio;
      const h = Math.atan2(R.b, R.a);
      const lo = Math.min(T.bg.L, T.fg.L) - 0.08;
      const hi = Math.max(T.bg.L, T.fg.L) + 0.08;
      const baseL = island ? T.bg.L + refT * spanT : R.L;
      const L = Math.max(0, Math.min(1, Math.max(lo, Math.min(hi, baseL + (t - refT) * spanT))));
      lab = { L, a: C * Math.cos(h), b: C * Math.sin(h) };
    }
  }
  return { lab, t, T, A };
}

const enough = (fLab, alpha, bgRgb, tau) => contrast(over(toRgb(fLab, alpha), bgRgb), bgRgb) >= tau - 0.01;

/** Moves text toward `target` (OKLab) until it reaches `tau` against `bgRgb`. */
function guardTowards(fLab, target, bgRgb, tau, alpha) {
  for (let k = 0.1; k <= 1.0001; k += 0.1) {
    const next = mixLab(fLab, target, Math.min(1, k));
    if (enough(next, alpha, bgRgb, tau)) return next;
  }
  return { ...target };
}

/** Raises translucent text's alpha only as far as needed to reach `tau`. */
function guardAlpha(fLab, alpha, bgRgb, tau) {
  let a = alpha;
  while (a < 1 && !enough(fLab, a, bgRgb, tau)) a = Math.min(1, a + 0.05);
  return a;
}

/** Maps one slot to its output text, applying the page-text guard where relevant. */
function mapSlot(slot, env, cache, paired) {
  const ctx = slot.ctx === "auto" ? env.roles.mode : slot.ctx;
  const guard = paired.has(slot) ? null : (slot.guard ?? null);
  const key = `${slot.format ?? ""}|${formatColor(slot.color)}|${ctx}|${guard ?? ""}|${slot.selection ?? ""}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let rgb;
  if (slot.selection === "bg" && env.roles.selectionBg && ctx === env.roles.mode) {
    rgb = { ...env.roles.selectionBg, a: slot.color.a };
  } else if (slot.selection === "fg" && env.roles.selectionFg && ctx === env.roles.mode) {
    rgb = { ...env.roles.selectionFg, a: slot.color.a };
  } else {
    const { lab, t, T, A } = transferColor(slot.color, ctx, env);
    let out = lab;
    let alpha = slot.color.a;
    // Ordinary page text/UI (on the text side of the page background): never weaker
    // than min(AA 4.5 for text or 3 for UI, the theme's own contrast, Omarchy's fg/bg).
    if (guard && t > 0) {
      const srcBg = labToRgb(A.bg);
      const tBg = labToRgb(T.bg);
      const tau = Math.min(GUARD_TARGET[guard], contrast(over(slot.color, srcBg), srcBg), contrast(labToRgb(T.fg), tBg));
      if (!enough(out, alpha, tBg, tau)) out = guardTowards(out, T.fg, tBg, tau, alpha);
      if (!enough(out, alpha, tBg, tau)) alpha = guardAlpha(out, alpha, tBg, tau);
    }
    rgb = toRgb(out, alpha);
  }
  const text = formatSlot(rgb, slot.format);
  cache.set(key, text);
  return text;
}

function formatSlot(rgb, format) {
  if (format === "rgb-tuple") return `${Math.round(rgb.r * 255)}, ${Math.round(rgb.g * 255)}, ${Math.round(rgb.b * 255)}`;
  if (format === "hsl-tuple") {
    const [h, s, l] = rgbToHsl(rgb);
    return `${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%`;
  }
  return formatColor(rgb);
}

/** A slot whose declaration paints only this rule's `role` (a literal in it, or a token used only there). */
function dedicatedSlot(slot, role, usage) {
  if (!slot || slot.format) return false;
  return !slot.property.startsWith("--") || usage.dedicated(slot.property, role);
}

/** First index in sorted `slots` starting at or after `start`. */
function firstSlotFrom(slots, start) {
  let lo = 0;
  let hi = slots.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (slots[mid].start < start) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The render state shared by all sheets of one render: the text of every slot
 * (mapped, or overridden by a contrast guard), and rule-local fixes.
 */
function createRender(sheets, env, usage) {
  const overrides = new Map();
  const paired = new Set();
  const cache = new Map();
  const fixes = new Map();
  const slotText = (compiled, slot) => {
    if (slot.candidate && !usage.isColorToken(slot.property)) return compiled.source.slice(slot.start, slot.end);
    return overrides.get(slot) ?? mapSlot(slot, env, cache, paired);
  };
  /** compiled.source[s, e) with every color slot inside it rendered. */
  const renderRange = (compiled, s, e) => {
    let out = "";
    let cursor = s;
    for (let k = firstSlotFrom(compiled.slots, s); k < compiled.slots.length; k++) {
      const slot = compiled.slots[k];
      if (slot.start >= e) break;
      if (slot.start < cursor || slot.end > e) continue;
      out += compiled.source.slice(cursor, slot.start) + slotText(compiled, slot);
      cursor = slot.end;
    }
    return out + compiled.source.slice(cursor, e);
  };
  return { overrides, paired, cache, fixes, slotText, renderRange };
}

/**
 * Text/fill pairs: every rule that sets both `color` and `background(-color)`, with
 * both resolved through the winning root tokens of every sheet (so Roam Studio's
 * tag and date color/background settings are checked together, wherever each one
 * is set). The rendered text keeps at least min(4.5, the source pair's contrast,
 * Omarchy fg/bg) against the rendered fill.
 *
 * Fixes never touch a token that also paints something else:
 * - a dedicated text slot (a literal in the rule, or a token used only as this kind
 *   of rule's text) is strengthened on its own side, then set to inverse ink on the
 *   exact Omarchy fill, then the fill is moved away and deepened;
 * - shared text on a dedicated fill: the fill is moved away from the text;
 * - otherwise the rule's own `color` (and if needed `background`) value becomes
 *   `light-dark(…)` with the fixed color in the failing mode's branch.
 */
function guardPairs(sheets, env, vars, usage, state) {
  const mode = env.roles.mode;
  const { overrides, paired, fixes, renderRange } = state;
  const renderedVars = (m) => ({
    get(name) {
      const decl = vars[m].get(name);
      return decl ? { value: renderRange(decl.sheet, decl.start, decl.end) } : undefined;
    },
  });
  const rendered = { light: renderedVars("light"), dark: renderedVars("dark") };
  const fixFor = (rule, role) => {
    if (!fixes.has(rule)) fixes.set(rule, { fg: {}, bg: {} });
    return fixes.get(rule)[role];
  };
  for (const compiled of sheets) {
    for (const rule of compiled.pairs) {
      for (const m of ["light", "dark"]) {
        const scope = { vars: vars[m], local: usage.local };
        const f = resolveSource(compiled, rule.fg.start, rule.fg.end, m, scope);
        const b = f && resolveSource(compiled, rule.bg.start, rule.bg.end, m, scope);
        if (!f || !b) continue;
        // Only colors painted together in this mode (an inactive light-dark()
        // branch never renders on a shared background).
        if ((f.ctx === "auto" ? mode : f.ctx) !== m || (b.ctx === "auto" ? mode : b.ctx) !== m) continue;
        if (f.slot?.selection || b.color.a < 0.05) continue;
        const fDedicated = dedicatedSlot(f.slot, "fg", usage);
        const bDedicated = dedicatedSlot(b.slot, "bg", usage);
        // Text on its own fill: the page-text guard no longer applies to it.
        if (fDedicated) paired.add(f.slot);
        const fNow = resolveColor(renderRange(compiled, rule.fg.start, rule.fg.end), m, rendered[m]);
        const bNow = resolveColor(renderRange(compiled, rule.bg.start, rule.bg.end), m, rendered[m]);
        if (!fNow || !bNow) continue;
        const { A, T } = frameFor(m, env);
        const tPage = labToRgb(T.bg);
        const srcB = over(b.color, labToRgb(A.bg));
        const tau = Math.min(MIN_CONTRAST, contrast(over(f.color, srcB), srcB), contrast(labToRgb(T.fg), tPage));
        let fLab = rgbToLab(fNow);
        let alpha = fNow.a;
        let bLab = rgbToLab(bNow);
        let bAlpha = bNow.a;
        let bRgb = over(bNow, tPage);
        if (enough(fLab, alpha, bRgb, tau)) continue;

        const lighterText = luminance(over(fNow, bRgb)) >= luminance(bRgb);
        const [light, dark] = T.fg.L >= T.bg.L ? [T.fg, T.bg] : [T.bg, T.fg];
        const own = lighterText ? light : dark;
        const other = lighterText ? dark : light;
        // Moves the fill away from the text (then deepens it); returns its new text.
        const movedFill = (textLab) => {
          const startLab = bLab;
          let bA = bAlpha;
          for (let k = 0.1; k <= 1.0001; k += 0.1) {
            bLab = mixLab(startLab, other, Math.min(1, k));
            bRgb = over(toRgb(bLab, bA), tPage);
            if (enough(textLab, alpha, bRgb, tau)) break;
          }
          // Translucent scrims/highlights: deepen them before touching the text.
          while (bA < 1 && !enough(textLab, alpha, bRgb, tau)) {
            bA = Math.min(1, bA + 0.05);
            bRgb = over(toRgb(bLab, bA), tPage);
          }
          bAlpha = bA;
          return formatColor(toRgb(bLab, bA));
        };
        const writeFill = (text) => {
          if (bDedicated) overrides.set(b.slot, text);
          else fixFor(rule, "bg")[m] = text;
        };

        if (!fDedicated && bDedicated) {
          // Shared text on its own fill: move the fill if that is enough.
          const saved = { bLab, bAlpha, bRgb };
          const text = movedFill(fLab);
          if (enough(fLab, alpha, bRgb, tau)) {
            writeFill(text);
            continue;
          }
          ({ bLab, bAlpha, bRgb } = saved);
        }
        // 1. Strengthen the text on its own side of the fill.
        const strengthened = guardTowards(fLab, own, bRgb, tau, alpha);
        if (enough(strengthened, alpha, bRgb, tau)) {
          fLab = strengthened;
        } else if (enough(other, alpha, bRgb, tau)) {
          // 2. Inverse ink on the fill (keeps the fill's exact Omarchy color).
          fLab = { ...other };
        } else {
          // 3. Move the fill away from the text, then raise text alpha.
          fLab = { ...own };
          writeFill(movedFill(fLab));
          alpha = guardAlpha(fLab, alpha, bRgb, tau);
        }
        const text = formatColor(toRgb(fLab, alpha));
        if (fDedicated) overrides.set(f.slot, text);
        else fixFor(rule, "fg")[m] = text;
      }
    }
  }
}

/**
 * Renders compiled Roam Studio stylesheets (the theme, then optionally
 * `#roamstudio-settings`) onto an Omarchy palette, as one CSS text per sheet.
 * `anchors` comes from themeAnchors() for the THEME stylesheet; its `root` (the
 * `<html>` classes/attributes and an optional `supports()` probe) also resolves
 * the tokens that text/fill pairs use across all sheets.
 */
export function renderSheets(sheets, { palette, anchors }, inspect = null) {
  const roles = paletteRoles(palette);
  const env = { roles, anchors };
  const root = anchors.root ?? {};
  const vars = {
    light: rootDeclarations(sheets, { ...root, mode: "light" }).vars,
    dark: rootDeclarations(sheets, { ...root, mode: "dark" }).vars,
  };
  const usage = tokenUsage(sheets);
  const state = createRender(sheets, env, usage);
  guardPairs(sheets, env, vars, usage, state);
  return sheets.map((compiled) => {
    const edits = [];
    for (const slot of compiled.slots) {
      if (slot.candidate && !usage.isColorToken(slot.property)) continue;
      const text = state.slotText(compiled, slot);
      inspect?.set(slot, text);
      edits.push({ start: slot.start, end: slot.end, text });
    }
    for (const media of compiled.mediaSlots) {
      edits.push({ start: media.start, end: media.end, text: mediaReplacement(media.prelude, roles.mode) });
    }
    for (const rule of compiled.pairs) {
      const fix = state.fixes.get(rule);
      if (!fix) continue;
      for (const role of ["fg", "bg"]) {
        if (fix[role].light === undefined && fix[role].dark === undefined) continue;
        const [s, e] = trimRange(compiled.source, rule[role].start, rule[role].end);
        const original = state.renderRange(compiled, s, e);
        const text = `light-dark(${fix[role].light ?? original}, ${fix[role].dark ?? original})`;
        inspect?.set(rule, { ...inspect.get(rule), [role]: text });
        edits.push({ start: s, end: e, text });
      }
    }
    // Rule-local fixes cover the slots inside them: wider edits first.
    edits.sort((x, y) => x.start - y.start || y.end - x.end);
    const out = [];
    let cursor = 0;
    for (const edit of edits) {
      if (edit.start < cursor) continue;
      out.push(compiled.source.slice(cursor, edit.start), edit.text);
      cursor = edit.end;
    }
    out.push(compiled.source.slice(cursor));
    return out.join("");
  });
}

/** Renders a single compiled stylesheet (see renderSheets()). */
export function renderStylesheet(compiled, options, inspect = null) {
  return renderSheets([compiled], options, inspect)[0];
}

/**
 * Both modes' anchors for the root's current classes/attributes, from a compiled
 * theme or [theme, settings]. `supports(condition)` (e.g. CSS.supports) lets rules
 * under @supports count; without it they are skipped.
 */
export function themeAnchors(sheets, { classes, attrs, supports } = {}) {
  const root = { classes: [...(classes ?? [])], attrs: attrs ?? {}, supports };
  return {
    light: resolveAnchors(sheets, { ...root, mode: "light" }),
    dark: resolveAnchors(sheets, { ...root, mode: "dark" }),
    root,
  };
}

/**
 * The parts of the root element's state that the stylesheets' root token rules
 * depend on: matching option classes (minus the mode classes) and attributes.
 * `key` changes exactly when the resolved anchors can change. Takes one compiled
 * stylesheet or several.
 */
export function rootState(sheets, classes, getAttribute) {
  const list = Array.isArray(sheets) ? sheets : [sheets];
  const rootClasses = new Set(list.flatMap((compiled) => [...compiled.rootClasses]));
  const rootAttrs = new Set(list.flatMap((compiled) => [...compiled.rootAttrs]));
  const keep = [];
  for (const cls of new Set(classes)) {
    if (cls !== "bp3-dark" && cls !== "bp3-light" && rootClasses.has(cls)) keep.push(cls);
  }
  keep.sort();
  const attrs = {};
  const parts = [];
  for (const name of [...rootAttrs].sort()) {
    // `class` is matched through `classes`; inline `style` holds this extension's
    // own --omarchy-* variables and never selects a theme's root tokens.
    if (name === "class" || name === "style") continue;
    const value = getAttribute(name);
    if (value === null || value === undefined) continue;
    attrs[name] = String(value);
    parts.push(`${name}=${attrs[name]}`);
  }
  return { classes: keep, attrs, key: `${keep.join(" ")}|${parts.join("|")}` };
}
