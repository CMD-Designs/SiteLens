import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const stageRoot = path.join(root, "build", "chrome-source");

function withoutItem(items, item) {
  return (items || []).filter((value) => value !== item);
}

function normalizeExtensionPath(value) {
  return typeof value === "string" ? value.replace(/^\/+/, "") : value;
}

function normalizeIconPaths(icons) {
  return Object.fromEntries(Object.entries(icons || {}).map(([size, value]) => [size, normalizeExtensionPath(value)]));
}

export function createChromeManifest(firefoxManifest) {
  const chromeManifest = structuredClone(firefoxManifest);

  chromeManifest.icons = normalizeIconPaths(chromeManifest.icons);
  chromeManifest.action.default_icon = normalizeIconPaths(chromeManifest.action.default_icon);
  chromeManifest.action.default_popup = normalizeExtensionPath(chromeManifest.action.default_popup);
  chromeManifest.background = { service_worker: "dist/js/background.js" };
  chromeManifest.minimum_chrome_version = "99";
  chromeManifest.permissions = withoutItem(chromeManifest.permissions, "tabs");

  delete chromeManifest.browser_specific_settings;
  delete chromeManifest.optional_host_permissions;

  return chromeManifest;
}

async function prepareChromeSource() {
  const firefoxManifest = JSON.parse(await readFile(path.join(root, "manifest.json"), "utf8"));
  const chromeManifest = createChromeManifest(firefoxManifest);

  await rm(stageRoot, { recursive: true, force: true });
  await mkdir(stageRoot, { recursive: true });
  await cp(path.join(root, "dist"), path.join(stageRoot, "dist"), { recursive: true });
  await cp(path.join(root, "images"), path.join(stageRoot, "images"), { recursive: true });
  await writeFile(path.join(stageRoot, "manifest.json"), `${JSON.stringify(chromeManifest, null, 2)}\n`);

  return chromeManifest;
}

async function verifyChromeSource(manifest) {
  const packageManifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  const expectedEntries = ["dist", "images", "manifest.json"];
  const actualEntries = (await readdir(stageRoot)).sort();

  if (JSON.stringify(actualEntries) !== JSON.stringify(expectedEntries)) {
    throw new Error(`Unexpected Chrome package entries: ${actualEntries.join(", ")}`);
  }

  const failures = [
    [manifest.version === packageManifest.version, "Chrome manifest and package versions must match."],
    [manifest.manifest_version === 3, "Chrome must use Manifest V3."],
    [manifest.minimum_chrome_version === "99", "Chrome minimum version must be 99."],
    [manifest.background?.service_worker === "dist/js/background.js", "Chrome service worker is missing."],
    [!manifest.background?.scripts, "Firefox background scripts leaked into the Chrome manifest."],
    [!manifest.browser_specific_settings, "Firefox browser settings leaked into the Chrome manifest."],
    [!manifest.optional_host_permissions, "Redundant optional host permissions leaked into the Chrome manifest."],
    [!manifest.permissions.includes("tabs"), "The unnecessary tabs permission leaked into the Chrome manifest."],
    [manifest.permissions.includes("webRequest"), "Chrome webRequest permission is required for network diagnostics."],
    [manifest.host_permissions.includes("http://*/*"), "Chrome HTTP host permission is required."],
    [manifest.host_permissions.includes("https://*/*"), "Chrome HTTPS host permission is required."],
  ].filter(([passed]) => !passed);

  if (failures.length) {
    throw new Error(failures.map(([, message]) => message).join("\n"));
  }

  console.log("Chrome manifest and package staging checks passed.");
}

async function main() {
  const command = process.argv[2] || "check";
  const manifest = await prepareChromeSource();
  await verifyChromeSource(manifest);

  if (command === "check") {
    return;
  }

  if (command !== "package") {
    throw new Error(`Unknown command: ${command}`);
  }

  const executable = process.platform === "win32" ? "web-ext.cmd" : "web-ext";
  const filename = `sitelens-chrome-${manifest.version}.zip`;

  execFileSync(
    executable,
    [
      "build",
      "--source-dir",
      stageRoot,
      "--artifacts-dir",
      path.join(root, "build"),
      "--filename",
      filename,
      "--overwrite-dest",
    ],
    { cwd: root, stdio: "inherit" },
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
