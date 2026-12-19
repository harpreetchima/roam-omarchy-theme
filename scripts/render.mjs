// Renders src/extension.js.tpl into a single self-contained extension.js.
// Shared by scripts/build.mjs and the tests so both exercise the same output.

import { readFileSync } from "node:fs";

export const CSS_PLACEHOLDER = '/*__OMARCHY_THEME_CSS__*/ ""';
export const ROAMSTUDIO_PLACEHOLDER = "/*__OMARCHY_ROAMSTUDIO__*/ null";
export const REF_PLACEHOLDER = '/*__OMARCHY_RELEASE_REF__*/ null';
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
export const DEFAULT_RELEASE_REF = validateReleaseRef(pkg.config?.releaseRef);
// Depot distributes the generated module without the repository's LICENSE file.
const license = readFileSync(new URL("../LICENSE", import.meta.url), "utf8").trimEnd();

// The extension hands users a shell command. Never embed a moving branch or tag.
export function validateReleaseRef(ref) {
  if (typeof ref !== "string" || !/^[0-9a-f]{40}$/.test(ref)) {
    throw new Error("Invalid release ref: expected a full lowercase git commit SHA");
  }
  return ref;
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
  const body = template
    .replace(CSS_PLACEHOLDER, () => JSON.stringify(themeCss))
    .replace(ROAMSTUDIO_PLACEHOLDER, () => inlineModule(roamStudioSource))
    .replace(REF_PLACEHOLDER, () => JSON.stringify(ref));
  return `/*!\n${license}\n*/\n${body}`;
}
