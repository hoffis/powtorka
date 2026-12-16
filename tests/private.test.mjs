import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { readLibrary } from "../docs/learning.mjs";
import { libraryRecords, mergePrivateRecords, privatePackage, readPhoto, readPrivateFile } from "../docs/private.mjs";

const data = JSON.parse(await readFile(new URL("../docs/przyklady.json", import.meta.url), "utf8"));
const [lesson] = readLibrary(data);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1cAAAAASUVORK5CYII=", "base64");

test("prywatny pakiet przechowuje zdjęcia i terminy z dala od formatu publicznych przykładów", async () => {
  const attachment = await readPhoto(new File([png], "Zeszyt.png", { type: "image/png" }));
  const assessment = { id: "kartkowka", type: "quiz", updatedAt: 123, day: "2027-01-02", title: "Ułamki", tags: ["ułamki"] };
  const encoded = await privatePackage([{ lesson, photos: [attachment] }], [assessment]);
  const pack = await readPrivateFile(new Blob([encoded]));
  assert.deepEqual(pack.assessments, [assessment]);
  assert.deepEqual(pack.records[0].lesson, lesson);
  const [unpacked] = pack.records[0].photos;
  assert.equal(unpacked.name, "Zeszyt.png");
  assert.deepEqual(Buffer.from(await unpacked.blob.arrayBuffer()), png);
  assert.throws(() => readLibrary(JSON.parse(encoded)), /Nieobsługiwane pole/);
});

test("aktualizacja tekstu zachowuje zdjęcia, chyba że edytor poda nową listę", () => {
  const photo = { name: "Zeszyt.png", blob: new Blob([png], { type: "image/png" }) };
  const previous = { lesson, photos: [photo] };
  const updated = { lesson: { ...lesson, updatedAt: 500 } };
  const records = mergePrivateRecords([previous], [updated]);
  assert.deepEqual(records, [{ ...updated, photos: [photo] }]);
  assert.deepEqual(mergePrivateRecords(records, [{ ...previous, photos: [] }]), records);
  assert.deepEqual(mergePrivateRecords(records, [{ ...updated, photos: [] }]), [{ ...updated, photos: [] }]);
});

test("nowsza wersja z GitHuba zastępuje starszą lekcję z importu wraz z jej zdjęciami", () => {
  const local = { lesson, photos: [{ name: "Starsze zdjęcie" }] };
  const remote = { lesson: { ...lesson, updatedAt: 2, diagram: { root: "Figury" } }, photos: [{ name: "Nowsze zdjęcie" }] };
  assert.deepEqual(libraryRecords([], [remote], [local]).get(lesson.id), remote);
  const edited = { ...local, lesson: { ...lesson, updatedAt: 3 } };
  assert.deepEqual(libraryRecords([], [remote], [edited]).get(lesson.id), edited);
});

test("wczytuje dotychczasowe pliki lekcji i odrzuca podmienione zdjęcia", async () => {
  const original = await readPrivateFile(new Blob([JSON.stringify(data)]));
  assert.equal(original.records.length, 3);
  assert.deepEqual(original.studyPlans, []);
  assert.equal(original.records[0].lesson.id, lesson.id);
  await assert.rejects(readPhoto(new File(["<svg></svg>"], "zdjecie.png", { type: "image/png" })), /prawidłowe zdjęcie/);
});

test("prywatny pakiet przenosi plan nauki i przypisane lekcje", async () => {
  const assessment = { id: "kartkowka", type: "quiz", updatedAt: 123, day: "2027-01-03", title: "Ułamki", tags: ["ułamki"] };
  const plan = { id: "powtorki", title: "Ułamki", updatedAt: 123, days: [{ day: "2027-01-02", lessons: [lesson.id] }],
    assessmentId: assessment.id, targetDay: assessment.day };
  const encoded = await privatePackage([{ lesson }], [assessment], [plan]);
  const pack = await readPrivateFile(new Blob([encoded]));
  assert.deepEqual(pack.studyPlans, [plan]);
  assert.deepEqual(pack.records[0].lesson, lesson);
  assert.deepEqual(pack.assessments, [assessment]);
});
