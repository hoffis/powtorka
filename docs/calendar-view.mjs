import { cardKey, localDay } from "./learning.mjs";
import { activityTypes, assessmentLessons, assessmentTypes, dayDate, finalDay, mastery, monthDays, studyPlanGoal } from "./planner.mjs";
import { studyPlanLink } from "./study-plan-view.mjs";
import { backLink, button, dateLabel, empty, escape, field, heading, lessonLink } from "./ui.mjs";

const weekdays = ["Pn", "Wt", "Śr", "Cz", "Pt", "So", "Nd"];

function labelDay(day) {
  return dateLabel(dayDate(day));
}

export function calendarPage(day, lessons, progress) {
  const month = day.slice(0, 7);
  const title = new Intl.DateTimeFormat("pl-PL", { month: "long", year: "numeric" }).format(dayDate(month + "-01"));
  const events = new Map();
  function add(date, kind) {
    if (!events.has(date)) events.set(date, new Set());
    events.get(date).add(kind);
  }
  for (const entry of progress.assessments) {
    add(entry.day, "termin");
    add(finalDay(entry), "quiz końcowy");
  }
  const reviews = new Map();
  for (const lesson of lessons) {
    for (const card of lesson.cards) {
      const review = progress.reviews[cardKey(lesson, card)];
      if (!review) continue;
      add(review.due, "fiszki");
      if (!reviews.has(review.due)) reviews.set(review.due, new Set());
      reviews.get(review.due).add(lesson);
    }
  }
  for (const entry of progress.study) add(entry.day, "dziennik");
  const plans = progress.studyPlans.filter(plan => plan.days.some(entry => entry.day === day && entry.lessons.length));
  for (const plan of progress.studyPlans) {
    for (const entry of plan.days) {
      if (entry.lessons.length) add(entry.day, "plan nauki");
    }
  }
  const upcoming = progress.assessments.filter(entry => entry.day >= localDay()).sort((a, b) => a.day.localeCompare(b.day));
  const assessments = progress.assessments.filter(entry => [entry.day, finalDay(entry)].includes(day));
  const scheduledQuizIds = new Set(assessments.filter(entry => finalDay(entry) === day).map(entry => "final-" + entry.id));
  const studies = progress.study.filter(entry => entry.day === day && !scheduledQuizIds.has(entry.lessonId));
  function eventLabel(entry) {
    if (entry.day === day) return assessmentTypes[entry.type];
    const completed = progress.attempts.some(attempt => attempt.assessmentId === entry.id &&
      !attempt.retry && attempt.assessmentVersion === entry.updatedAt);
    return completed ? "Quiz końcowy zapisany" : "Quiz końcowy do zrobienia";
  }
  return `${heading("Kalendarz", "Sprawdź terminy, plany nauki i historię.", '<div class="button-row"><a href="#plan-nauki" class="button secondary">Plany nauki</a><a href="#dziennik" class="button secondary">Dziennik nauki</a></div>')}
    <div class="parent-grid">
      <section class="panel calendar-panel">
        <div class="month-nav">
          ${button("←", "previous-month", { id: month, className: "secondary compact", extra: 'aria-label="Poprzedni miesiąc"' })}
          <h2 tabindex="-1">${escape(title)}</h2>
          ${button("→", "next-month", { id: month, className: "secondary compact", extra: 'aria-label="Następny miesiąc"' })}
        </div>
        <div class="calendar-grid">
          ${weekdays.map(name => `<span aria-hidden="true">${name}</span>`).join("")}
          ${monthDays(month).map(date => {
            if (!date) return '<span aria-hidden="true"></span>';
            const kinds = [...(events.get(date) ?? [])];
            return `<a href="#kalendarz/${date}" ${date === day ? 'aria-current="date"' : ""} class="${kinds.length ? "marked-day" : ""}" aria-label="${escape(labelDay(date) + (kinds.length ? " · " + kinds.join(", ") : ""))}">${Number(date.slice(-2))}${kinds.length ? '<span aria-hidden="true"></span>' : ""}</a>`;
          }).join("")}
        </div>
        <div class="button-row calendar-actions">
          <a class="button primary compact" href="#plan/${day}">Dodaj termin</a>
          <a class="button secondary compact" href="#edytuj-nauke/${day}">Zaplanuj naukę</a>
          <a class="button secondary compact" href="#dziennik/${day}">Zapisz temat z lekcji</a>
        </div>
      </section>
      <div class="detail-side">
        <section class="panel parent-panel">
          <h2>${escape(labelDay(day))}</h2>
          <ul class="agenda-list">
          ${assessments.map(entry => `<li><a href="#termin/${entry.id}">${escape(entry.title)}</a> · ${eventLabel(entry)}</li>`).join("")}
          ${plans.map(plan => `<li><a href="${studyPlanLink(plan.id)}">${escape(studyPlanGoal(plan, progress.assessments).title)}</a> · Plan nauki</li>`).join("")}
          ${[...(reviews.get(day) ?? [])].map(lesson => `<li><a href="${lessonLink(lesson)}">${escape(lesson.title)}</a> · Fiszki do powtórki</li>`).join("")}
          ${studies.map(entry => `<li>${escape(entry.title)} · ${activityTypes[entry.type]}</li>`).join("")}
          ${!assessments.length && !plans.length && !reviews.has(day) && !studies.length ? "<li>Brak wpisów na ten dzień.</li>" : ""}
          </ul>
        </section>
        <section class="panel parent-panel">
          <h2>Nadchodzące terminy</h2>
          ${upcoming.length ? `<ul class="agenda-list">${upcoming.map(entry => `<li><a href="#termin/${entry.id}">${escape(entry.title)}</a> · ${escape(labelDay(entry.day))}</li>`).join("")}</ul>` : "<p>Dodaj termin sprawdzianu lub kartkówki.</p>"}
          ${button("Importuj pakiet planu", "select-plan", { className: "secondary compact" })}
          <input id="import-plan" type="file" accept=".json,application/json" hidden>
        </section>
      </div>
    </div>`;
}

export function planEditor(day, entry, lessons) {
  const tags = [...new Set([...lessons.flatMap(lesson => lesson.tags), ...(entry?.tags ?? [])])].sort((a, b) => a.localeCompare(b, "pl"));
  return `${backLink(entry ? "#termin/" + entry.id : "#kalendarz/" + day, "Kalendarz")}
    ${heading(entry ? "Edytuj termin" : "Dodaj termin")}
    ${!tags.length ? empty("Najpierw oznacz lekcje tagami", "Edytuj materiały i dopisz tagi opisujące tematy sprawdzianu.", '<a class="button primary" href="#rodzic">Dla rodzica</a>') : `
    <form id="plan-form" class="editor" data-id="${entry?.id ?? ""}">
      <section class="panel">
        ${field("Tytuł", "title", entry?.title, 100, { placeholder: "np. Sprawdzian z ułamków" })}
        <div class="form-grid">
          <label class="field"><span>Rodzaj</span><select name="type">${Object.entries(assessmentTypes).map(([key, title]) => `<option value="${key}" ${entry?.type === key ? "selected" : ""}>${title}</option>`).join("")}</select></label>
          <label class="field"><span>Data w szkole</span><input type="date" name="day" required value="${day}"></label>
        </div>
        <fieldset class="editor-item"><legend>Tematy do powtórki</legend>
          <p>Zakres obejmuje lekcje, które mają co najmniej jeden z wybranych tagów.</p>
          <div class="tag-picker">${tags.map(tag => `<label><input type="checkbox" name="tags" value="${escape(tag)}" ${entry?.tags.includes(tag) ? "checked" : ""}> ${escape(tag)}</label>`).join("")}</div>
        </fieldset>
        <button class="button primary" type="submit">Zapisz termin</button>
        <p class="form-error" role="alert"></p>
      </section>
    </form>`}`;
}

export function assessmentDetails(entry, lessons, attempts, plans) {
  const topics = assessmentLessons(entry, lessons);
  const indicator = mastery(topics, attempts);
  const last = [...attempts].reverse().find(item => item.assessmentId === entry.id && !item.retry && item.assessmentVersion === entry.updatedAt);
  const ready = localDay() >= finalDay(entry);
  return `${backLink("#kalendarz/" + entry.day, "Kalendarz")}
    ${heading(entry.title, assessmentTypes[entry.type] + " · " + labelDay(entry.day), `<a class="button secondary" href="#edytuj-termin/${entry.id}">Edytuj termin</a>`)}
    <div class="parent-grid">
      <section class="panel parent-panel">
        <h2>Opanowanie materiału</h2>
        ${indicator.percent === null ? "<p>Wynik pojawi się po pierwszym pełnym quizie z lekcji.</p>" : `<p><strong class="mastery-score">${indicator.percent}%</strong> średnio ze sprawdzonych tematów</p><progress value="${indicator.percent}" max="100" aria-label="Średnia ostatnich wyników z lekcji"></progress>`}
        <p>Sprawdzone tematy: ${indicator.checked} z ${topics.length}. Liczy się ostatni pełny quiz z każdej lekcji.</p>
        <div class="lesson-tags">${entry.tags.map(tag => `<span>${escape(tag)}</span>`).join("")}</div>
        <ul class="agenda-list">${indicator.topics.map(({ lesson, score }) => `<li><a href="${lessonLink(lesson)}">${escape(lesson.title)}</a> · ${score === null ? "Do sprawdzenia" : score + "%"}</li>`).join("")}</ul>
        ${topics.length ? "" : '<p>W bibliotece brakuje lekcji z tymi tagami.</p>'}
      </section>
      <div class="detail-side">
        <section class="panel parent-panel"><h2>Quiz końcowy</h2>
          <p>Termin powtórki: ${escape(labelDay(finalDay(entry)))}. Quiz miesza pytania z lekcji objętych sprawdzianem.</p>
          ${last ? `<p class="final-score">Ostatni wynik: <strong>${last.score}/${last.total}</strong></p>` : ""}
          ${ready && topics.length ? `<div class="button-row">${button(last ? "Rozwiąż ponownie" : "Rozpocznij quiz końcowy", "final-quiz", { id: entry.id })}</div>` : ""}
        </section>
        <section class="panel parent-panel">
          <h2>Plany nauki</h2>
          ${plans.length ? `<ul class="agenda-list">${plans.map(plan => `<li><a href="${studyPlanLink(plan.id)}">Plan od ${escape(labelDay(plan.days[0].day))}</a></li>`).join("")}</ul>` : ""}
          <div class="button-row"><a class="button secondary" href="#edytuj-nauke/termin/${entry.id}">Zaplanuj naukę do tego terminu</a></div>
        </section>
        <section class="panel parent-panel"><h2>Przekaż termin</h2>
          <p>Prywatny pakiet zawiera termin, powiązane plany, lekcje i ich zdjęcia. Odbiorca otworzy go w zakładce Kalendarz.</p>
          <div class="button-row">${button("Pobierz prywatny plan", "export-plan", { id: entry.id, className: "secondary" })}</div>
        </section>
      </div>
    </div>`;
}

export function historyPage(study, day) {
  const entries = [...study].sort((a, b) => b.day.localeCompare(a.day));
  const selected = day ?? localDay();
  return `${backLink("#kalendarz/" + selected, "Kalendarz")}
    ${heading("Dziennik nauki", "Historia nauki w aplikacji i tematy dopisane po zajęciach w szkole.",
      entries.length ? button("Pobierz dziennik", "export-study", { className: "secondary" }) : "")}
    ${day ? `<form id="study-form" class="panel editor">
      <h2>Dodaj temat z lekcji w szkole</h2>
      <div class="form-grid">
        <label class="field"><span>Data lekcji</span><input type="date" name="day" value="${selected}" required></label>
        ${field("Przedmiot", "subject", "", 45)}
      </div>
      ${field("Temat", "title", "", 120, { placeholder: "np. Dodawanie ułamków o tym samym mianowniku" })}
      <button class="button primary" type="submit">Zapisz temat</button>
      <p class="form-error" role="alert"></p>
    </form>` : `<a class="button secondary calendar-actions" href="#dziennik/${selected}">Dodaj temat z lekcji</a>`}
    ${entries.length ? `<div class="panel results-list journal-list">${entries.map(entry => `<article class="result-row">
      <div><h2>${escape(entry.title)}</h2><p>${escape(entry.subject)} · ${activityTypes[entry.type]}</p></div>
      <time datetime="${entry.day}">${escape(labelDay(entry.day))}</time>
    </article>`).join("")}</div>` : empty("Dziennik jest pusty", "Oznacz przeczytaną lekcję, zrób ćwiczenie lub dopisz temat ze szkoły.")}`;
}
