import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tokenizeBlueprint } from "../src/blueprint.mjs";
import { DEFAULT_RELEASE_REF, renderExtension, validateReleaseRef } from "./render.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

try {
  const [blueprint, paletteCss, template, roamStudioSource, pkg] = await Promise.all([
    readFile(join(root, "src", "themes", "blueprint.css"), "utf8"),
    readFile(join(root, "src", "palette.css"), "utf8"),
    readFile(join(root, "src", "extension.js.tpl"), "utf8"),
    readFile(join(root, "src", "roamstudio.mjs"), "utf8"),
    readFile(join(root, "package.json"), "utf8").then(JSON.parse),
  ]);
  // The git ref the settings panel's bridge install command fetches scripts from:
  // ROAM_OMARCHY_REF, else package.json config.releaseRef, else main.
  const releaseRef = validateReleaseRef(process.env.ROAM_OMARCHY_REF || pkg.config?.releaseRef || DEFAULT_RELEASE_REF);

  const { css, report } = tokenizeBlueprint(blueprint);
  const combinedCss = `${css}\n\n/* Local Omarchy palette roles */\n${paletteCss}\n`;
  const renderedJs = renderExtension(template, { themeCss: combinedCss, roamStudioSource, releaseRef });

  await writeFile(join(root, "extension.js"), renderedJs, "utf8");
  console.log(
    `Built extension.js (${report.replacements} color fallbacks, ${report.darkMedia} gated OS-dark branches, Roam Studio palette transfer inlined, bridge scripts from ${releaseRef}).`,
  );
} catch (error) {
  console.error(`Build failed: ${error.message}`);
  process.exitCode = 1;
}
