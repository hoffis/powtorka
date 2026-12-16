import { readFile, stat } from "node:fs/promises";
import { ESLint } from "eslint";
import { maxImportBytes, readLibrary } from "../docs/learning.mjs";

const paths = process.argv.slice(2);
if (!paths.length) paths.push("docs/przyklady.json");
const eslint = new ESLint();

for (const path of paths) {
  try {
    if ((await stat(path)).size > maxImportBytes) throw new Error("Plik przekracza limit importu 2 MB.");
    const source = await readFile(path, "utf8");
    // Run the same JSON rules on import files outside the repository.
    const [json] = await eslint.lintText(source, { filePath: "docs/przyklady.json" });
    if (json.errorCount) {
      const first = json.messages.find(message => message.severity === 2);
      throw new Error(`JSON, wiersz ${first.line}, kolumna ${first.column}. ${first.message}`);
    }
    const lessons = readLibrary(JSON.parse(source));
    if (!lessons.length) throw new Error("Plik z materiałami musi zawierać co najmniej jedną lekcję.");
    console.log(`${path} — poprawne materiały (${lessons.length})`);
  } catch (error) {
    console.error(`${path} — ${error.message}`);
    process.exitCode = 1;
  }
}
