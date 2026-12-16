import { readFile, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { ESLint } from "eslint";
import { maxPackBytes, privatePackage, readPrivateFile } from "../docs/private.mjs";

const paths = process.argv.slice(2);
const makePack = paths[0] === "--pack";
if (makePack && paths.length !== 3) throw new Error("Podaj ścieżkę indeksu i nazwę nowego pliku pakietu.");
const destination = makePack ? paths.pop() : null;
if (makePack) paths.shift();
if (!paths.length) paths.push("docs/przyklady.json");
const eslint = new ESLint();

async function load(path, limit) {
  const info = await stat(path);
  if (!info.isFile() || info.size > limit) throw new Error("Plik jest niedostępny lub przekracza dozwolony rozmiar.");
  const contents = await readFile(path);
  if (path.endsWith(".json")) {
    const [json] = await eslint.lintText(contents.toString("utf8"), { filePath: "docs/przyklady.json" });
    if (json.errorCount) {
      const first = json.messages.find(message => message.severity === 2);
      throw new Error(`${path}, wiersz ${first.line}, kolumna ${first.column}. ${first.message}`);
    }
  }
  return new Blob([contents]);
}

for (const path of paths) {
  try {
    const index = await realpath(path);
    const root = dirname(index);
    const pack = await readPrivateFile(await load(index, maxPackBytes), {
      readEntry: async (name, limit) => {
        const file = await realpath(resolve(root, name));
        const target = relative(root, file);
        if (target === ".." || target.startsWith(".." + sep) || isAbsolute(target)) {
          throw new Error("Plik musi znajdować się w katalogu biblioteki.");
        }
        return load(file, limit);
      }
    });
    if (makePack) {
      await writeFile(destination, await privatePackage(pack.records, pack.assessments, pack.studyPlans), { flag: "wx" });
    }
    console.log(`${path} — poprawne materiały (${pack.records.length} lekcji)`);
  } catch (error) {
    console.error(`${path} — ${error.message}`);
    process.exitCode = 1;
  }
}
