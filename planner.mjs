import { localDay, mergeByRevision, normalizeTags, readLibrary, shuffled } from "./learning.mjs";

export const assessmentTypes = { test: "Sprawdzian", quiz: "Kartkówka" };
export const activityTypes = {
  reading: "Przeczytany materiał",
  review: "Fiszki",
  quiz: "Quiz",
  math: "Zadania matematyczne",
  final: "Quiz końcowy",
  school: "Lekcja w szkole"
};

export function dayDate(day) {
  const match = typeof day === "string" && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(day);
  const date = match ? new Date(day + "T12:00:00") : new Date(NaN);
  if (!Number.isFinite(date.getTime()) || localDay(date) !== day) throw new Error("Wybierz prawidłową datę.");
  return date;
}

export function normalizeAssessment(input) {
  if (!input || typeof input.id !== "string" || !/^[a-z0-9-]{1,81}$/.test(input.id) ||
      !Object.hasOwn(assessmentTypes, input.type) ||
      !Number.isSafeInteger(input.updatedAt) || input.updatedAt < 0 ||
      typeof input.title !== "string" || !input.title.trim() || input.title.trim().length > 100) {
    throw new Error("Podaj tytuł i rodzaj terminu.");
  }
  const tags = normalizeTags(input.tags);
  if (!tags.length) throw new Error("Wybierz przynajmniej jeden tag.");
  dayDate(input.day);
  return { id: input.id, updatedAt: input.updatedAt, type: input.type, title: input.title.trim(), day: input.day, tags };
}

export function finalDay(assessment) {
  return localDay(dayDate(assessment.day), -1);
}

export function assessmentLessons(assessment, lessons) {
  return lessons.filter(lesson => lesson.tags.some(tag => assessment.tags.includes(tag)));
}

export const quizSize = 8;

export function isFullQuiz(attempt) {
  return !attempt.retry && (!attempt.kind || attempt.kind === "quiz");
}

export function bestQuizAttempts(attempts, includeFinal = false) {
  const best = new Map();
  for (const attempt of attempts) {
    if (!isFullQuiz(attempt) && !(includeFinal && attempt.kind === "final" && !attempt.retry)) continue;
    const previous = best.get(attempt.id);
    if (!previous || attempt.score > previous.score ||
        (attempt.score === previous.score && attempt.total < previous.total)) best.set(attempt.id, attempt);
  }
  return best;
}

export function mastery(lessons, attempts) {
  const byId = new Map(lessons.map(lesson => [lesson.id, lesson]));
  const latest = new Map();
  for (const attempt of attempts) {
    const lesson = byId.get(attempt.id);
    // Material edits and shorter retry sets do not replace the current full quiz.
    if (!lesson || !isFullQuiz(attempt) || (attempt.lessonVersion ?? 0) !== lesson.updatedAt ||
        ![lesson.questions.length, Math.min(lesson.questions.length, quizSize)].includes(attempt.total)) continue;
    if (!latest.has(attempt.id) || latest.get(attempt.id).date <= attempt.date) latest.set(attempt.id, attempt);
  }
  const topics = lessons.map(lesson => {
    const attempt = latest.get(lesson.id);
    return { lesson, score: attempt ? Math.round(100 * attempt.score / attempt.total) : null };
  });
  const checked = topics.filter(topic => topic.score !== null);
  const percent = checked.length ? Math.round(checked.reduce((sum, topic) => sum + topic.score, 0) / checked.length) : null;
  return { topics, checked: checked.length, percent };
}

export function quizQuestions(lessons, random = Math.random) {
  const groups = shuffled(lessons, random).map(({ questions }) => ({
    choice: shuffled(questions.filter(question => question.type === "choice"), random),
    written: shuffled(questions.filter(question => question.type !== "choice"), random)
  }));
  const choice = groups.reduce((sum, group) => sum + group.choice.length, 0);
  const written = groups.reduce((sum, group) => sum + group.written.length, 0);
  const total = Math.min(quizSize, choice + written);
  const writtenTarget = Math.min(written, Math.max(Math.min(2, total), total - choice));
  const remaining = { choice: total - writtenTarget, written: writtenTarget };
  const result = [];

  // Give topics with only one question type first use of that type's quota.
  groups.sort((a, b) => Number(Boolean(a.choice.length && a.written.length)) -
    Number(Boolean(b.choice.length && b.written.length)));
  while (result.length < total) {
    for (const group of groups) {
      const type = remaining.choice && group.choice.length ? "choice" : "written";
      if (!remaining[type] || !group[type].length) continue;
      result.push(group[type].pop());
      remaining[type]--;
    }
  }
  return shuffled(result, random);
}

export function studyPlanDates(start, length) {
  const date = dayDate(start);
  if (!Number.isInteger(length) || length < 1 || length > 30) throw new Error("Plan może obejmować od 1 do 30 dni.");
  return Array.from({ length }, (_, index) => {
    const day = localDay(date, index);
    dayDate(day);
    return day;
  });
}

export function assessmentStudyDays(assessment, today = localDay()) {
  const exam = dayDate(assessment.day);
  const dates = Array.from({ length: 7 }, (_, index) => localDay(exam, index - 7))
    .filter(day => day >= "1000-01-01" && (today >= assessment.day || day >= today));
  return (dates.length ? dates : [assessment.day]).map(day => ({ day, lessons: [] }));
}

export function normalizeStudyPlan(input) {
  if (!input || typeof input.id !== "string" || !/^[a-z0-9][a-z0-9-]{0,80}$/.test(input.id) ||
      typeof input.title !== "string" || !input.title.trim() || input.title.trim().length > 100 ||
      !Number.isSafeInteger(input.updatedAt) || input.updatedAt < 0 ||
      !Array.isArray(input.days) || !input.days.length || input.days.length > 30) {
    throw new Error("Podaj tytuł i dni planu nauki.");
  }
  const dates = studyPlanDates(input.days[0]?.day, input.days.length);
  const days = dates.map((day, index) => {
    const entry = input.days[index];
    if (entry?.day !== day || !Array.isArray(entry.lessons) || entry.lessons.length > 250 ||
        entry.lessons.some(id => typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,80}$/.test(id)) ||
        new Set(entry.lessons).size !== entry.lessons.length) throw new Error("Sprawdź daty i lekcje w planie nauki.");
    return { day, lessons: [...entry.lessons] };
  });
  if (!days.some(entry => entry.lessons.length)) throw new Error("Zaplanuj co najmniej jedną lekcję.");
  const plan = { id: input.id, title: input.title.trim(), updatedAt: input.updatedAt, days };
  if (Object.hasOwn(input, "assessmentId")) {
    if (typeof input.assessmentId !== "string" || !/^[a-z0-9-]{1,81}$/.test(input.assessmentId)) {
      throw new Error("Wybierz prawidłowy sprawdzian lub kartkówkę.");
    }
    plan.assessmentId = input.assessmentId;
  }
  if (Object.hasOwn(input, "targetDay")) {
    dayDate(input.targetDay);
    plan.targetDay = input.targetDay;
  }
  return plan;
}

export function studyPlanGoal(plan, assessments) {
  const assessment = assessments.find(entry => entry.id === plan.assessmentId);
  return { title: assessment?.title ?? plan.title, day: assessment?.day ?? plan.targetDay, assessment };
}

export function studyDayStatus(day, progress) {
  return {
    read: new Set(progress.study.filter(entry => entry.type === "reading" && entry.day === day).map(entry => entry.lessonId)),
    quizzes: bestQuizAttempts(progress.attempts.filter(attempt => {
      return (attempt.day ?? localDay(new Date(attempt.date))) === day;
    }))
  };
}

export function monthDays(month) {
  const first = dayDate(month + "-01");
  const leading = (first.getDay() + 6) % 7;
  const numberOfDays = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const length = Math.ceil((numberOfDays + leading) / 7) * 7;
  return Array.from({ length }, (_, index) => {
    const day = index - leading + 1;
    return day > 0 && day <= numberOfDays ? localDay(first, day - 1) : null;
  });
}

export function moveMonth(month, step) {
  const date = dayDate(month + "-01");
  date.setMonth(date.getMonth() + step);
  return localDay(date).slice(0, 7);
}

export function readPlan(input) {
  if (input?.kind !== "powtorka-plan" || input.version !== 1 || !Array.isArray(input.assessments) ||
      !input.assessments.length || input.assessments.length > 250) throw new Error("Nieprawidłowy plik planu.");
  const assessments = input.assessments.map(normalizeAssessment);
  if (new Set(assessments.map(entry => entry.id)).size !== assessments.length) throw new Error("Powtórzony termin w pliku planu.");
  return { assessments, lessons: readLibrary({ version: 2, lessons: input.lessons }) };
}

export function makePlan(assessments, lessons) {
  const selected = assessments.flatMap(entry => assessmentLessons(entry, lessons));
  return { kind: "powtorka-plan", version: 1, assessments, lessons: mergeByRevision([], selected) };
}
