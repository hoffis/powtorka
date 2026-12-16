import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  decodeLesson, dueCards, encodeLesson, gradeAnswer, mergeByRevision, nextReview, normalizeLesson, readLibrary, scoreAnswers
} from "../docs/learning.mjs";

const samples = readLibrary(JSON.parse(await readFile(new URL("../docs/przyklady.json", import.meta.url), "utf8")));
const lesson = samples[0];

test("przesuwa poprawnie znane fiszki i resetuje odstęp po pomyłce", () => {
  const day = new Date(2026, 11, 31, 18);
  const first = nextReview(undefined, true, day);
  assert.deepEqual(first, { stage: 0, due: "2027-01-01" });
  assert.deepEqual(nextReview(first, true, day), { stage: 1, due: "2027-01-03" });
  assert.deepEqual(nextReview({ stage: 4 }, true, day), { stage: 4, due: "2027-01-30" });
  assert.deepEqual(nextReview(first, false, day), { stage: -1, due: "2027-01-01" });
});

test("pokazuje tylko zaplanowane fiszki z terminem najpóźniej dziś", () => {
  const reviews = {
    "ulamki/licznik": { due: "2027-01-01", stage: 0 },
    "ulamki/mianownik": { due: "2027-01-03", stage: 1 }
  };
  const result = dueCards([lesson], reviews, new Date(2027, 0, 1, 9));
  assert.deepEqual(result.map(({ card }) => card.id), ["licznik"]);
});

test("w linku zachowuje treść lekcji i polskie znaki", async () => {
  const encoded = await encodeLesson(lesson);
  assert.match(encoded, /^[gj]\.[a-zA-Z0-9_-]+$/);
  assert.deepEqual(await decodeLesson(encoded), lesson);
  await assert.rejects(decodeLesson("uszkodzone dane"), /link/i);
});

test("starsza kopia lekcji nie nadpisuje nowszej", () => {
  const current = { ...lesson, title: "Nowy tytuł", updatedAt: 100 };
  assert.deepEqual(mergeByRevision([current], [lesson]), [current]);
  assert.deepEqual(mergeByRevision([lesson], [current, samples[1]]), [current, samples[1]]);
});

test("sprawdza klucz quizu i oblicza wynik", () => {
  const questions = [{ ...lesson.questions[0], answer: 4 }];
  assert.throws(() => normalizeLesson({ ...lesson, questions }), /odpowiedzi/i);
  assert.equal(scoreAnswers([{ correct: false }, { correct: true }, { correct: true }]), 2);
});

test("sprawdza przypomnienie z pamięci i liczby zapisane na różne sposoby", () => {
  const text = lesson.questions.find(question => question.type === "text");
  const number = lesson.questions.find(question => question.type === "number");
  assert.equal(gradeAnswer(text, "  LICZNIK UŁAMKA.  "), true);
  assert.equal(gradeAnswer(text, "mianownik"), false);
  assert.equal(gradeAnswer(number, "1/4"), true);
  assert.equal(gradeAnswer(number, "0,25"), true);
  assert.equal(gradeAnswer(number, "1/0"), false);
});

test("odrzuca nieznane pola, powtórzone pytania i tekst zastępczy", () => {
  assert.throws(() => readLibrary({ version: 2, lessons: [{ ...lesson, answerKey: true }] }), /ulamki.*answerKey/);
  assert.throws(() => normalizeLesson({ ...lesson, questions: [lesson.questions[0], lesson.questions[0]] }), /powtórzone/);
  assert.throws(() => readLibrary({ version: 2, lessons: [{ ...lesson, body: "[uzupełnij materiał]" }] }), /tekst zastępczy/);
});

test("nadal przyjmuje materiały z poprzedniej wersji pliku", () => {
  const legacy = { ...lesson, questions: [{ prompt: "Wybierz liczbę parzystą.", options: ["2", "3"], answer: 0, explanation: "2 jest podzielne przez 2." }] };
  delete legacy.tags;
  delete legacy.generators;
  const [result] = readLibrary({ version: 1, lessons: [legacy] });
  assert.equal(result.questions[0].type, "choice");
  assert.deepEqual(result.tags, []);
  assert.deepEqual(result.generators, []);
});

test("zachowuje prawidłowy schemat i odrzuca błędne gałęzie podczas importu", () => {
  const first = { title: "Klasy", description: "Grupy uczniów.", examples: ["4a", "4b"] };
  const second = { title: "Sale", description: "Miejsca nauki.", examples: ["Sala 14"] };
  const diagram = { root: "Szkoła", branches: [first, second] };
  const readDiagram = input => readLibrary({ version: 2, lessons: [{ ...lesson, diagram: input }] })[0].diagram;
  assert.deepEqual(readDiagram(diagram), diagram);
  assert.throws(() => readDiagram({ ...diagram, branches: [first] }), /od 2 do 6/);
  assert.throws(() => readDiagram({ ...diagram, branches: [first, { ...second, examples: [] }] }), /przykładów/);
  assert.throws(() => readDiagram({ ...diagram, branches: [first, { ...second, title: first.title }] }), /różnych nazw/);
  assert.throws(() => readDiagram({ ...diagram, branches: [first, { ...second, examples: ["<strong>Sala</strong>"] }] }), /HTML/);
});
