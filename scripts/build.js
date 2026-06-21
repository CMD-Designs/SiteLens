const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");

const copies = [
  ["src/background/background.js", "dist/js/background.js"],
  ["src/content/page-analysis.js", "dist/js/content.js"],
  ["src/popup/dom.js", "dist/js/dom.js"],
  ["src/popup/popup.js", "dist/js/popup.js"],
  ["src/popup/popup.html", "dist/popup.html"],
  ["src/popup/style.css", "dist/css/style.css"],
];

function copyFile(source, target) {
  const from = path.join(root, source);
  const to = path.join(root, target);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

fs.rmSync(path.join(root, "dist"), { recursive: true, force: true });

for (const [source, target] of copies) {
  copyFile(source, target);
}

console.log("Built SiteLens extension files.");
