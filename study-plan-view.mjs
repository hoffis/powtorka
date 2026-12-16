import { localDay } from "./learning.mjs";
import { assessmentLessons, assessmentTypes, dayDate, finalDay, studyDayStatus, studyPlanGoal } from "./planner.mjs";
import { backLink, button, dateLabel, empty, escape, field, heading, lessonLink } from "./ui.mjs";

export function studyPlanLink(id) {
  return "#plan-nauki/" + id;
}

function dayLabel(day) {
  return dateLabel(dayDate(day));
}

function targetLabel(day) {
  return new Intl.DateTimeFormat("pl-PL", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(dayDate(day));
}

function plansWithGoals(plans, assessments) {
  return plans.map(plan => ({ plan, goal: studyPlanGoal(plan, assessments) }))
    .sort((a, b) => (a.goal.day ?? "9999-12-31").localeCompare(b.goal.day ?? "9999-12-31") ||
      a.plan.days[0].day.localeCompare(b.plan.days[0].day));
}

function dayTasks(entry, lessons, progress, context) {
  const { read, quizzes } = studyDayStatus(entry.day, progress);
  return `<ul class="study-tasks">${entry.lessons.map(id => {
    const lesson = lessons.get(id);
    if (!lesson) return '<li>Wczytaj brakującą lekcję, aby otworzyć to zadanie.</li>';
    const result = quizzes.get(id);
    return `<li class="study-task">
      <div>
        <h3><a href="${lessonLink(lesson)}/${context}">${escape(lesson.title)}</a></h3>
        <p>${escape(lesson.subject)} · ${escape(lesson.unit)}</p>
        <div class="lesson-statuses">
          <span class="lesson-status ${read.has(id) ? "read-status" : ""}">${read.has(id) ? "✓ Przeczytane" : "Do przeczytania"}</span>
          <span class="lesson-status ${result ? "quiz-status" : ""}">${result ? "✓ Quiz · " + result.score + "/" + result.total + " pkt" : "Quiz do zrobienia"}</span>
        </div>
      </div>
      <div class="button-row">
        <a class="button secondary compact" href="${lessonLink(lesson)}/${context}">${read.has(id) ? "Otwórz lekcję" : "Przeczytaj"}</a>
        ${button(result ? "Popraw wynik" : "Zrób quiz", "plan-quiz", { id, className: "primary compact", extra: `data-plan="${context}"` })}
      </div>
    </li>`;
  }).join("")}</ul>`;
}

export function todayPlan(plans, assessments, lessons, progress) {
  const today = localDay();
  const byId = new Map(lessons.map(lesson => [lesson.id, lesson]));
  const withGoals = plansWithGoals(plans, assessments);
  const scheduled = withGoals.flatMap(({ plan, goal }) => plan.days.filter(entry => entry.day === today && entry.lessons.length)
    .map(entry => ({ plan, goal, entry })));
  const finals = assessments.filter(entry => finalDay(entry) === today);
  return `<section class="panel today-panel" aria-labelledby="today-title">
    <div class="section-heading"><h2 id="today-title">Co na dziś</h2><a href="#plan-nauki">Plany nauki <span aria-hidden="true">→</span></a></div>
    ${scheduled.map(({ plan, goal, entry }) => `<div class="today-plan">
      <p class="study-plan-name"><a href="${studyPlanLink(plan.id)}">${escape(goal.title)}</a></p>
      ${goal.day ? `<p class="study-goal-date">Termin · <time datetime="${goal.day}">${escape(targetLabel(goal.day))}</time></p>` : ""}
      ${dayTasks(entry, byId, progress, "@dzis")}
    </div>`).join("")}
    ${finals.length ? `<ul class="agenda-list">${finals.map(entry => {
      const saved = progress.attempts.some(attempt => !attempt.retry && attempt.assessmentId === entry.id && attempt.assessmentVersion === entry.updatedAt);
      return `<li><a href="#termin/${entry.id}">Quiz końcowy · ${escape(entry.title)}</a>${saved ? " · ✓ Zapisany" : ""}</li>`;
    }).join("")}</ul>` : ""}
    ${scheduled.length || finals.length ? "" : "<p>Na dziś nie ma zaplanowanych lekcji.</p>"}
  </section>`;
}

export function studyPlansPage(plans, assessments) {
  const today = localDay();
  const ordered = plansWithGoals(plans, assessments);
  ordered.sort((a, b) => Number((a.goal.day ?? a.plan.days.at(-1).day) < today) -
    Number((b.goal.day ?? b.plan.days.at(-1).day) < today));
  return `${backLink("#kalendarz", "Kalendarz")}
    ${heading("Plany nauki", "Każdy plan ma własny cel i termin. Zadania z kilku planów mogą przypadać tego samego dnia.",
      '<a class="button primary" href="#edytuj-nauke">Nowy plan</a>')}
    ${ordered.length ? `<div class="panel results-list">${ordered.map(({ plan, goal }) => `<article class="result-row">
      <div><h2><a href="${studyPlanLink(plan.id)}">${escape(goal.title)}</a></h2>
      ${goal.day ? `<p><time datetime="${goal.day}">${escape(targetLabel(goal.day))}</time></p>` : ""}
      <p>${escape(dayLabel(plan.days[0].day))} – ${escape(dayLabel(plan.days.at(-1).day))}</p></div>
      <a class="button secondary compact" href="${studyPlanLink(plan.id)}">Otwórz</a>
    </article>`).join("")}</div>` : empty("Brak planów nauki", "Dodaj plan i przypisz lekcje do wybranych dni.")}`;
}

export function studyPlanPage(plan, assessments, lessons, progress) {
  const byId = new Map(lessons.map(lesson => [lesson.id, lesson]));
  const today = localDay();
  const { title, day, assessment } = studyPlanGoal(plan, assessments);
  return `${backLink("#plan-nauki", "Plany nauki")}
    ${heading(title, day ? "Termin celu · " + targetLabel(day) : "",
      `<div class="button-row"><a class="button secondary" href="#edytuj-nauke/${plan.id}">Edytuj plan</a>
      ${assessment ? `<a class="button secondary" href="#termin/${assessment.id}">Otwórz termin</a>` : ""}
      ${button("Pobierz prywatny plan", "export-study-plan", { id: plan.id, className: "secondary" })}</div>`)}
    <div class="editor">${plan.days.map(entry => `<section class="panel study-day" ${entry.day === today ? 'aria-current="date"' : ""}>
      <h2>${entry.day === today ? "Dziś · " : ""}${escape(dayLabel(entry.day))}</h2>
      ${entry.lessons.length ? dayTasks(entry, byId, progress, plan.id) : "<p>Dzień bez zaplanowanych lekcji.</p>"}
    </section>`).join("")}</div>`;
}

export function studyDayFields(days, lessons, openIndex, assessment) {
  const scope = assessment ? new Set(assessmentLessons(assessment, lessons).map(lesson => lesson.id)) : new Set();
  const ordered = [...lessons].sort((a, b) => Number(scope.has(b.id)) - Number(scope.has(a.id)));
  return days.map(({ day, lessons: selected }, index) => {
    const options = new Map(ordered.map(lesson => [lesson.id, lesson.title + " · " + lesson.subject + " / " + lesson.unit]));
    for (const id of selected) {
      if (!options.has(id)) options.set(id, "Brakujący materiał · " + id);
    }
    return `<details class="study-day-fields" ${openIndex === index ? "open" : ""}>
      <summary>${escape(dayLabel(day))}<span data-selection-count>${selected.length ? selected.length + " w planie" : "Wolny dzień"}</span></summary>
      <div class="study-picker" role="group" aria-label="Lekcje na ${escape(dayLabel(day))}">
      ${[...options].map(([id, label]) => `<label><input type="checkbox" name="day-${index}" value="${id}" ${selected.includes(id) ? "checked" : ""}> ${escape(label)}</label>`).join("")}
      </div>
    </details>`;
  }).join("");
}

export function studyPlanEditor({ plan, days, lessons, assessments, selected }) {
  const options = [...assessments].sort((a, b) => a.day.localeCompare(b.day));
  const goal = plan ? studyPlanGoal(plan, assessments) : {};
  return `${backLink(plan ? studyPlanLink(plan.id) : "#plan-nauki", "Plany nauki")}
    ${heading(plan ? "Edytuj plan nauki" : "Nowy plan nauki")}
    ${!lessons.length && !plan ? empty("Wczytaj lekcje", "Potrzebujesz lekcji, które możesz przypisać do planu.",
      '<a class="button primary" href="#materialy">Otwórz materiały</a>') : `
    <form id="study-plan-form" class="editor" data-id="${plan?.id ?? ""}">
      <section class="panel">
        <label class="field"><span>Cel planu</span>
          <select name="assessment"><option value="">Własny cel</option>
          ${options.map(entry => `<option value="${entry.id}" ${entry.id === selected?.id ? "selected" : ""}>
            ${escape(assessmentTypes[entry.type] + " · " + entry.title + " · " + targetLabel(entry.day))}
          </option>`).join("")}</select>
        </label>
        <fieldset class="editor-item" id="custom-goal" ${selected ? "hidden disabled" : ""}><legend>Własny cel</legend>
          <div class="form-grid">
            ${field("Nazwa celu", "title", plan?.title, 100, { placeholder: "np. Powtórka z tabliczki mnożenia" })}
            <label class="field"><span>Termin celu</span><input type="date" name="target" min="1000-01-01" max="9999-12-31" required value="${goal.day ?? days.at(-1).day}"></label>
          </div>
        </fieldset>
        <div class="form-grid">
          <label class="field"><span>Początek planu</span><input type="date" name="start" min="1000-01-01" max="9999-12-31" required value="${days[0].day}"></label>
          <label class="field"><span>Liczba dni</span><input type="number" name="length" min="1" max="30" required value="${days.length}"></label>
        </div>
        <fieldset class="editor-item"><legend>Lekcje na każdy dzień</legend>
          <p>Otwórz dzień i wybierz lekcje do przeczytania oraz quizy do zrobienia.</p>
          <div id="study-plan-days">${studyDayFields(days, lessons, 0, selected)}</div>
        </fieldset>
        <button class="button primary" type="submit">Zapisz plan</button>
        <p class="form-error" role="alert"></p>
      </section>
    </form>`}`;
}
