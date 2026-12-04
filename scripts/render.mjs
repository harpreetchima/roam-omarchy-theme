// Renders src/extension.js.tpl into a single self-contained extension.js.
// Shared by scripts/build.mjs and the tests so both exercise the same output.

export const CSS_PLACEHOLDER = '/*__OMARCHY_THEME_CSS__*/ ""';
export const ROAMSTUDIO_PLACEHOLDER = "/*__OMARCHY_ROAMSTUDIO__*/ null";
export const REF_PLACEHOLDER = '/*__OMARCHY_RELEASE_REF__*/ "main"';
export const DEFAULT_RELEASE_REF = "main";

/**
 * A git branch, tag or commit to fetch the bridge scripts from: safe to embed in a
 * raw.githubusercontent.com URL and a shell command (no spaces, quotes or `..`).
 */
export function validateReleaseRef(ref) {
  const value = String(ref ?? "");
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/.test(value) || value.includes("..") || value.includes("//") || value.endsWith("/")) {
    throw new Error(`Invalid release ref ${JSON.stringify(value)} (expected a branch, tag or commit, e.g. v1.0.0)`);
  }
  return value;
}

/**
 * Wraps an ES module with only top-level `export function|const` declarations
 * (no imports) into an IIFE expression returning a frozen namespace object, so its
 * private helpers can never collide with the template's own names.
 */
export function inlineModule(source) {
  const names = [];
  const body = source.replace(/^export\s+(function|const|let|class)\s+([A-Za-z_$][\w$]*)/gm, (_, kind, name) => {
    names.push(name);
    return `${kind} ${name}`;
  });
  if (/^\s*(?:import|export)\b/m.test(body)) {
    throw new Error("Inlined modules must not import or use other export forms");
  }
  return `(() => {\n${body}\nreturn Object.freeze({ ${names.join(", ")} });\n})()`;
}

export function renderExtension(template, { themeCss, roamStudioSource, releaseRef = DEFAULT_RELEASE_REF }) {
  const ref = validateReleaseRef(releaseRef);
  for (const placeholder of [CSS_PLACEHOLDER, ROAMSTUDIO_PLACEHOLDER, REF_PLACEHOLDER]) {
    if (!template.includes(placeholder)) {
      throw new Error(`Missing placeholder ${placeholder} in src/extension.js.tpl`);
    }
  }
  // Function replacements: `$` sequences in the inserted text stay literal.
  return template
    .replace(CSS_PLACEHOLDER, () => JSON.stringify(themeCss))
    .replace(ROAMSTUDIO_PLACEHOLDER, () => inlineModule(roamStudioSource))
    .replace(REF_PLACEHOLDER, () => JSON.stringify(ref));
}
