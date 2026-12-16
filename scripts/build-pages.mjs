import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const destination = process.argv[2];
if (!destination) throw new Error("Podaj nowy katalog docelowy dla GitHub Pages.");

const files = [
  ".nojekyll", "index.html", "style.css", "app.js", "learning.mjs", "math.mjs", "planner.mjs",
  "private.mjs", "github.mjs", "ui.mjs", "calendar-view.mjs", "study-plan-view.mjs", "maskotka.png"
];

await mkdir(destination);
await Promise.all(files.map(name => copyFile(new URL("../docs/" + name, import.meta.url), join(destination, name))));
await writeFile(join(destination, "przyklady.json"), '{"version":2,"lessons":[]}\n');
