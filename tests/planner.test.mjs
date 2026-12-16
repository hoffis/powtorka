import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { decodePayload, encodePayload, readLibrary } from "../docs/learning.mjs";
import { generateWorksheet, normalizeGenerator } from "../docs/math.mjs";
import {
  assessmentLessons, assessmentStudyDays, bestQuizAttempts, finalDay, makePlan, mastery, monthDays, moveMonth,
  normalizeAssessment, normalizeStudyPlan, quizQuestions, readPlan, studyDayStatus, studyPlanDates, studyPlanGoal
} from "../docs/planner.mjs";

const lessons = readLibrary(JSON.parse(await readFile(new URL("../docs/przyklady.json", import.meta.url), "utf8")));
const entry = normalizeAssessment({
  id: "sprawdzian-1", title: "Dwa tematy", type: "test", day: "2027-01-01", updatedAt: 0,
  tags: ["Ułamki", "obieg wody", "zmiany stanów skupienia"]
});

test("wiąże sprawdzian z wieloma tagami bez powielania lekcji i wylicza poprzedni dzień", () => {
  assert.equal(finalDay(entry), "2026-12-31");
  assert.deepEqual(assessmentLessons(entry, lessons).map(lesson => lesson.id), ["ulamki", "woda"]);
  assert.throws(() => normalizeAssessment({ ...entry, day: "2026-02-29" }), /datę/);
  assert.equal(monthDays("2028-02").filter(Boolean).length, 29);
  assert.equal(moveMonth("2026-12", 1), "2027-01");
});

test("liczy opanowanie z ostatniego pełnego quizu na aktualnej wersji tematu", () => {
  const topics = assessmentLessons(entry, lessons);
  const c = { id: "ulamki", total: topics[0].questions.length };
  const attempts = [
    { ...c, score: 3, date: "2026-12-01" },
    { ...c, score: 6, date: "2026-12-02", retry: true },
    { ...c, score: 5, date: "2026-12-03", kind: "math" },
    { ...c, score: 2, date: "2026-12-04", total: 4 }
  ];
  const measure = mastery(topics, attempts);
  assert.equal(measure.percent, 50);
  assert.equal(measure.checked, 1);
  assert.equal(measure.topics[1].score, null);
  assert.equal(mastery([{ ...topics[0], updatedAt: 1 }], attempts).checked, 0);
});

test("quiz wybiera sześć pytań wyboru i dwie odpowiedzi wpisywane z dostępnych tematów", () => {
  const topics = assessmentLessons(entry, lessons);
  const questions = quizQuestions(topics, () => 0.3);
  assert.equal(new Set(questions).size, 8);
  assert.equal(questions.filter(question => question.type === "choice").length, 6);
  for (const lesson of topics) {
    assert.ok(questions.some(question => lesson.questions.includes(question)));
  }
  const short = quizQuestions([topics[1]], () => 0.3);
  assert.equal(short.length, topics[1].questions.length);
  const long = { ...topics[0], questions: [...questions, ...topics[0].questions] };
  assert.equal(mastery([long], [{ id: long.id, score: 6, total: 8, date: "2026-12-01" }]).percent, 75);
});

test("plan nauki liczy przeczytanie i zapisane punkty z danego dnia", () => {
  const days = studyPlanDates("2026-12-31", 2);
  assert.deepEqual(days, ["2026-12-31", "2027-01-01"]);
  const plan = normalizeStudyPlan({
    id: "powtorki", title: " Powtórki ", updatedAt: 1,
    days: days.map(day => ({ day, lessons: ["ulamki"] }))
  });
  assert.equal(plan.title, "Powtórki");
  assert.throws(() => normalizeStudyPlan({ ...plan, days: [plan.days[0], plan.days[0]] }), /daty/);
  const earlier = { id: "ulamki", day: days[0], score: 8, total: 8 };
  const saved = { id: "ulamki", day: days[1], score: 5, total: 8 };
  const progress = {
    study: [{ type: "reading", lessonId: "ulamki", day: days[0] }],
    attempts: [earlier, saved, { ...saved, score: 2 }, { ...saved, score: 7, retry: true }]
  };
  const status = studyDayStatus(days[1], progress);
  assert.equal(status.read.has("ulamki"), false);
  assert.deepEqual(status.quizzes.get("ulamki"), saved);
  assert.deepEqual(bestQuizAttempts(progress.attempts).get("ulamki"), earlier);
});

test("plan nauki pobiera aktualny cel z terminu i podpowiada dni poprzedzające sprawdzian", () => {
  const days = assessmentStudyDays(entry, "2026-12-30");
  assert.deepEqual(days, [{ day: "2026-12-30", lessons: [] }, { day: "2026-12-31", lessons: [] }]);
  const plan = normalizeStudyPlan({
    id: "powtorka", title: entry.title, updatedAt: 1, assessmentId: entry.id, targetDay: entry.day,
    days: [{ ...days[0], lessons: ["ulamki"] }, days[1]]
  });
  const moved = { ...entry, day: "2027-01-04" };
  assert.equal(studyPlanGoal(plan, [moved]).day, moved.day);
  assert.equal(studyPlanGoal(plan, []).day, entry.day);
  assert.throws(() => normalizeStudyPlan({ ...plan, targetDay: "2027-02-29" }), /datę/);
});

test("przesyła plan wraz z materiałami potrzebnymi odbiorcy", async () => {
  const payload = makePlan([entry], lessons);
  const restored = readPlan(await decodePayload(await encodePayload(payload)));
  assert.deepEqual(restored.assessments, [entry]);
  assert.deepEqual(restored.lessons, assessmentLessons(entry, lessons));
  assert.deepEqual(Object.keys(payload).sort(), ["assessments", "kind", "lessons", "version"]);
});

test("generator daje poprawne wyniki i odrzuca błędne przepisy", () => {
  const whole = { title: "Rachunki", a: [4, 4], b: [5, 5] };
  const expected = { addition: 9, subtraction: 1, multiplication: 20, division: 5, "fraction-of": 10 };
  for (const [operation, answer] of Object.entries(expected)) {
    const recipe = normalizeGenerator({ ...whole, operation, ...(operation === "fraction-of" ? { numerator: 2 } : {}) });
    const [problem, duplicate] = generateWorksheet(recipe, 5, () => 0);
    assert.equal(problem.answer, answer);
    assert.equal(duplicate, undefined);
  }
  assert.throws(() => normalizeGenerator({ ...whole, operation: "division", formula: "a / b" }), /obsługiwany/);
  assert.throws(() => normalizeGenerator({ ...whole, operation: "fraction-of", numerator: 4 }), /licznik/);
});
