import {
  cardKey, checkMaterialText, decodeLesson, decodePayload, dueCards, gradeAnswer, localDay, maxLessonItems,
  maxLibrarySize, mergeByRevision, nextReview, normalizeLesson, readLibrary, scoreAnswers, shuffled
} from "./learning.mjs";
import {
  libraryRecords, loadPrivateRecords, maxPhotos, openPrivateLibrary, privatePackage,
  readPhoto, readPrivateFile, recordsFor, savePrivateRecords
} from "./private.mjs?v=3";
import { fetchGitHubPack, githubSettings, loadGitHubSource, lockToken, saveGitHubSource, unlockToken } from "./github.mjs?v=3";
import { equalNumbers, generateWorksheet, operations, readNumber } from "./math.mjs";
import {
  activityTypes, assessmentLessons, assessmentStudyDays, bestQuizAttempts, dayDate, finalDay, moveMonth,
  normalizeAssessment, normalizeStudyPlan, quizQuestions, quizSize, readPlan, studyPlanDates
} from "./planner.mjs";
import { assessmentDetails, calendarPage, historyPage, planEditor } from "./calendar-view.mjs";
import { studyDayFields, studyPlanEditor, studyPlanLink, studyPlanPage, studyPlansPage, todayPlan } from "./study-plan-view.mjs";
import { backLink, button, dateLabel, empty, escape, field, heading, lessonLink } from "./ui.mjs";

const main = document.querySelector("main");
const message = document.querySelector("#message");
const dueBadge = document.querySelector("#due-count");
const storageWarning = document.querySelector("#storage-warning");
const storagePrefix = "powtorka-v1:" + location.pathname.replace(/index\.html$/, "").replace(/\/?$/, "/") + ":";
const numberWords = {
  lessons: ["lekcja", "lekcje", "lekcji"],
  cards: ["fiszka", "fiszki", "fiszek"],
  questions: ["pytanie", "pytania", "pytań"],
  quizzes: ["quiz", "quizy", "quizów"],
  practiceTests: ["próbny sprawdzian", "próbne sprawdziany", "próbnych sprawdzianów"]
};
const subjects = {
  "Matematyka": { icon: "➗", tone: "purple" },
  "Przyroda": { icon: "🌿", tone: "green" },
  "Język polski": { icon: "✏️", tone: "peach" },
  "Historia": { icon: "🏛️", tone: "peach" },
  "Język angielski": { icon: "💬", tone: "green" },
  "Informatyka": { icon: "💻", tone: "purple" }
};

let published = [];
let privateRecords = [];
let privateDatabase;
let githubSource;
let githubBusy = false;
let photoUrls = [];
function emptyProgress() {
  return { opened: {}, reviews: {}, attempts: [], assessments: [], study: [], studyPlans: [] };
}

let progress = emptyProgress();
let worksheet;
let quiz;
let review;
let filter = "Wszystkie";
let search = "";
const openMaterialUnits = new Map();
const materialOrder = new Intl.Collator("pl", { numeric: true });
let noticeTimer;
let routeToken = 0;
let ready = false;
let libraryError = false;

function count(number, forms) {
  const last = number % 10;
  return number + " " + forms[number === 1 ? 0 : last >= 2 && last <= 4 && (number % 100 < 12 || number % 100 > 14) ? 1 : 2];
}

function storageProblem() {
  storageWarning.hidden = false;
  storageWarning.textContent = "Przeglądarka zablokowała zapis. Dane z tej sesji mogą zniknąć po zamknięciu strony.";
}

function stored(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(storagePrefix + key) ?? "null") ?? fallback;
  } catch {
    storageProblem();
    return fallback;
  }
}

function persist(key, value) {
  try {
    localStorage.setItem(storagePrefix + key, JSON.stringify(value));
    return true;
  } catch {
    storageProblem();
    return false;
  }
}

function updateProgress(change) {
  progress = { ...emptyProgress(), ...stored("postepy", progress) };
  change(progress);
  const saved = persist("postepy", progress);
  updateBadge();
  return saved;
}

async function loadLocalLibrary() {
  const legacy = stored("materialy", []);
  let legacyLessons = [];
  try {
    legacyLessons = readLibrary({ version: 1, lessons: legacy }, { editorial: false });
    privateDatabase = await openPrivateLibrary(storagePrefix + "prywatne");
    privateRecords = await loadPrivateRecords(privateDatabase);
    githubSource = await loadGitHubSource(privateDatabase);
    const migrated = new Set(privateRecords.map(record => record.lesson.id));
    const remaining = legacyLessons.filter(lesson => !migrated.has(lesson.id));
    if (remaining.length) await saveLocal(recordsFor(remaining));
    if (legacy.length) localStorage.removeItem(storagePrefix + "materialy");
  } catch {
    const storedIds = new Set(privateRecords.map(record => record.lesson.id));
    privateRecords.push(...recordsFor(legacyLessons.filter(lesson => !storedIds.has(lesson.id))));
    storageProblem();
  }
}

function logStudy(data, lesson, type, day = localDay()) {
  if (data.study.some(entry => entry.lessonId === lesson.id && entry.type === type && entry.day === day)) return;
  data.study.push({ id: crypto.randomUUID(), lessonId: lesson.id, title: lesson.title, subject: lesson.subject, type, day });
}

function activityLink(day) {
  return "#kalendarz/" + day;
}

function assessmentLink(id) {
  return "#termin/" + id;
}

function mergePlans(current, incoming) {
  const plans = mergeByRevision(current, incoming);
  if (plans.length > maxLibrarySize) throw new Error("Możesz zapisać do 250 planów nauki.");
  return plans;
}

function mergeCalendar(current, incoming) {
  const assessments = mergeByRevision(current, incoming);
  if (assessments.length > maxLibrarySize) throw new Error("Kalendarz może zawierać do 250 terminów.");
  return assessments;
}

async function savePlan({ records, assessments, studyPlans = [] }) {
  const storedState = stored("postepy", progress);
  mergeCalendar(storedState.assessments ?? [], assessments);
  mergePlans(storedState.studyPlans ?? [], studyPlans);
  if (records.length) await saveLocal(records);
  if (assessments.length || studyPlans.length) {
    updateProgress(data => {
      data.assessments = mergeCalendar(data.assessments, assessments);
      data.studyPlans = mergePlans(data.studyPlans, studyPlans);
    });
  }
}

function currentRecords() {
  return libraryRecords(published, githubSource?.records ?? [], privateRecords);
}

function library() {
  return [...currentRecords().values()].map(record => record.lesson);
}

async function saveLocal(records) {
  if (!privateDatabase) throw new Error("Przeglądarka zablokowała prywatną bibliotekę.");
  privateRecords = await savePrivateRecords(privateDatabase, records);
  updateBadge();
}

function lessonPhotos(lesson) {
  return currentRecords().get(lesson.id)?.photos ?? [];
}

function assessmentsInLibrary() {
  return mergeByRevision(githubSource?.assessments ?? [], progress.assessments);
}

function studyPlansInLibrary() {
  return mergeByRevision(githubSource?.studyPlans ?? [], progress.studyPlans);
}

function studyReturn(context) {
  if (context === "@dzis") return "#";
  if (studyPlansInLibrary().some(plan => plan.id === context)) return studyPlanLink(context);
  return "#materialy";
}

function importControl() {
  return `${button("Importuj pakiet", "select-import", { className: "secondary" })}
    <input id="import-file" type="file" accept=".json,application/json" hidden>`;
}

function findLesson(id) {
  return currentRecords().get(id)?.lesson;
}

function due() {
  return dueCards(library(), progress.reviews);
}

function updateBadge() {
  const number = due().length;
  dueBadge.hidden = !number;
  dueBadge.textContent = number;
}

function notify(text) {
  window.clearTimeout(noticeTimer);
  message.textContent = text;
  noticeTimer = window.setTimeout(() => { message.textContent = ""; }, 6500);
}

function show(markup, focus = false) {
  main.innerHTML = markup;
  for (const url of photoUrls) URL.revokeObjectURL(url);
  photoUrls = [...main.querySelectorAll("[data-lesson-photo]")].map(image => {
    const lesson = findLesson(image.dataset.lessonPhoto);
    const url = URL.createObjectURL(lessonPhotos(lesson)[Number(image.dataset.photoIndex)].blob);
    image.src = url;
    return url;
  });
  main.setAttribute("aria-busy", "false");
  if (focus) main.querySelector("h1")?.focus();
}

function subjectInfo(name) {
  return Object.hasOwn(subjects, name) ? subjects[name] : { icon: "📘", tone: "purple" };
}

function lessonProgress() {
  const read = new Set(progress.study.filter(entry => entry.type === "reading").map(entry => entry.lessonId));
  return { read, quizzes: bestQuizAttempts(progress.attempts) };
}

function totalQuizPoints() {
  return [...bestQuizAttempts(progress.attempts, true).values()].reduce((total, result) => total + result.score, 0);
}

function lessonStatuses(lesson, { read, quizzes }) {
  const statuses = [];
  if (read.has(lesson.id)) statuses.push('<span class="lesson-status read-status">✓ Przeczytane</span>');
  const result = quizzes.get(lesson.id);
  if (result) statuses.push(`<span class="lesson-status quiz-status">✓ Quiz · ${result.score}/${result.total} pkt</span>`);
  return statuses.length ? `<span class="lesson-statuses">${statuses.join("")}</span>` : "";
}

function lessonCard(lesson, status) {
  const { icon, tone } = subjectInfo(lesson.subject);
  return `<article class="lesson-card">
    <div class="lesson-art ${tone}"><span aria-hidden="true">${icon}</span></div>
    <div class="lesson-info">
      <p class="subject ${tone}">${escape(lesson.subject)} <span aria-hidden="true">·</span> ${escape(lesson.unit)}</p>
      <h3><a href="${lessonLink(lesson)}">${escape(lesson.title)}</a></h3>
      <p class="lesson-description">${escape(lesson.summary)}</p>
      ${lessonStatuses(lesson, status)}
      <div class="lesson-meta"><span>${count(Math.min(lesson.questions.length, quizSize), numberWords.questions)}</span><a aria-label="Otwórz lekcję: ${escape(lesson.title)}" href="${lessonLink(lesson)}">Otwórz <span aria-hidden="true">→</span></a></div>
    </div>
  </article>`;
}

function renderHome(focus) {
  const lessons = library();
  const status = lessonProgress();
  const plans = studyPlansInLibrary();
  const opened = lessons.filter(lesson => Object.hasOwn(progress.opened, lesson.id)).length;
  const dueCount = due().length;
  show(`<div class="dashboard">
    <section class="hero">
      <div class="hero-copy">
        <h1 tabindex="-1">Cześć! Czego<br class="hero-break"> się dziś uczymy?</h1>
        <p>Wybierz lekcję, przypomnij sobie materiał i sprawdź, ile już umiesz.</p>
        <a class="button primary" href="#materialy">Przejdź do lekcji <span aria-hidden="true">→</span></a>
      </div>
      <img src="./maskotka.png" width="1536" height="1024" alt="">
    </section>
    ${todayPlan(plans, assessmentsInLibrary(), lessons, progress)}
    <section class="summary" aria-label="Twoja nauka">
      <article class="summary-card"><span class="stat-icon purple" aria-hidden="true">▤</span><div><strong>${opened}</strong><span>Otwarte lekcje</span></div></article>
      <a class="summary-card" href="#powtorki"><span class="stat-icon green" aria-hidden="true">↻</span><div><strong>${dueCount}</strong><span>Fiszki na dziś</span></div></a>
      <a class="summary-card" href="#wyniki"><span class="stat-icon peach" aria-hidden="true">★</span><div><strong>${totalQuizPoints()}</strong><span>Punkty z quizów</span></div></a>
    </section>
    <section aria-labelledby="latest-title">
      <div class="section-heading"><h2 id="latest-title">Lekcje do nauki</h2><a href="#materialy">Wszystkie lekcje <span aria-hidden="true">→</span></a></div>
      ${lessons.length ? `<div class="lesson-grid">${[...lessons].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3).map(lesson => lessonCard(lesson, status)).join("")}</div>` : empty("Wczytaj swoje lekcje", libraryError ? "Odśwież stronę albo wczytaj materiały ze swojego źródła." : "Podłącz prywatne repozytorium lub wczytaj otrzymany plik.",
        '<a class="button secondary" href="#materialy">Otwórz materiały</a>')}
    </section>
  </div>`, focus);
}

function isPracticeTest(lesson) {
  return lesson.tags.some(tag => tag === "próbny sprawdzian" || tag.startsWith("próbny sprawdzian "));
}

function materialCount(total, tests) {
  return [
    total > tests && count(total - tests, numberWords.lessons),
    tests > 0 && count(tests, numberWords.practiceTests)
  ].filter(Boolean).join(" · ") || count(0, numberWords.lessons);
}

function materialGroups(lessons) {
  const groups = new Map();
  for (const lesson of lessons) {
    if (!groups.has(lesson.subject)) groups.set(lesson.subject, new Map());
    const units = groups.get(lesson.subject);
    if (!units.has(lesson.unit)) units.set(lesson.unit, []);
    units.get(lesson.unit).push(lesson);
  }
  return groups;
}

function materialRow(lesson, status) {
  return `<li><a class="material-row" href="${lessonLink(lesson)}">
    <span class="material-row-title">${escape(lesson.title)}</span>
    <span class="material-row-meta">${lessonStatuses(lesson, status)}
      <span class="material-questions">${count(Math.min(lesson.questions.length, quizSize), numberWords.questions)}</span>
    </span>
    <span class="material-arrow" aria-hidden="true">→</span>
  </a></li>`;
}

function materialUnit(subject, unit, items, status, expandByDefault) {
  const key = JSON.stringify([subject, unit]);
  const tests = items.filter(isPracticeTest);
  const lessons = items.filter(lesson => !isPracticeTest(lesson));
  const read = lessons.filter(lesson => status.read.has(lesson.id)).length;
  const expanded = search.trim() || (openMaterialUnits.get(key) ?? expandByDefault);
  return `<details class="material-unit" data-unit="${escape(key)}" ${expanded ? "open" : ""}>
    <summary>
      <span class="material-unit-title">${escape(unit)}</span>
      <span class="material-unit-meta">
        <span>${materialCount(items.length, tests.length)}</span>
        ${read ? `<span class="lesson-status read-status">${read}/${lessons.length} przeczytanych</span>` : ""}
      </span>
    </summary>
    ${lessons.length ? `<ul class="material-rows">${lessons.map(lesson => materialRow(lesson, status)).join("")}</ul>` : ""}
    ${tests.length ? `<div class="material-tests">
      <h3>Próbny sprawdzian</h3>
      <ul class="material-rows">${tests.map(lesson => materialRow(lesson, status)).join("")}</ul>
    </div>` : ""}
  </details>`;
}

function updateMaterials() {
  const needle = search.toLocaleLowerCase("pl").trim();
  const matches = library().filter(lesson => (filter === "Wszystkie" || lesson.subject === filter) &&
    [lesson.title, lesson.subject, lesson.unit, ...lesson.tags].some(value => value.toLocaleLowerCase("pl").includes(needle)));
  const groups = materialGroups(matches);
  const expandByDefault = groups.size === 1 && groups.values().next().value.size === 1;
  const status = lessonProgress();
  document.querySelector("#material-count").textContent = materialCount(matches.length, matches.filter(isPracticeTest).length);
  document.querySelector("#material-list").innerHTML = matches.length
    ? [...groups].sort(([a], [b]) => materialOrder.compare(a, b)).map(([subject, units]) => {
      const { icon, tone } = subjectInfo(subject);
      return `<section class="materials-subject">
        <h2><span class="stat-icon ${tone}" aria-hidden="true">${icon}</span>${escape(subject)}</h2>
        ${[...units].sort(([a], [b]) => materialOrder.compare(a, b))
          .map(([unit, items]) => materialUnit(subject, unit, items, status, expandByDefault)).join("")}
      </section>`;
    }).join("")
    : empty("Nie znaleziono lekcji", "Spróbuj wybrać inny przedmiot lub zmienić tekst wyszukiwania.");
}

function renderMaterials(focus) {
  const tags = ["Wszystkie", ...new Set(library().map(lesson => lesson.subject))];
  if (!tags.includes(filter)) filter = "Wszystkie";
  show(`${heading("Materiały", "Wybierz dział lub wczytaj otrzymany pakiet.",
    `<div class="button-row">${importControl()}${githubSource
      ? button("Pobierz z GitHuba", "github-sync", { className: "secondary" })
      : '<a class="button secondary" href="#github">Połącz z GitHubem</a>'}</div>`)}
    <div class="filter-bar">
      <div class="filters" aria-label="Filtr przedmiotów">${tags.map(tag => button(tag, "filter", { id: tag, className: "chip", extra: `aria-pressed="${tag === filter}"` })).join("")}</div>
      <label class="search"><span class="sr-only">Szukaj lekcji</span><input id="search" type="search" placeholder="Szukaj lekcji…" value="${escape(search)}"></label>
    </div>
    <p id="material-count" class="muted" aria-live="polite"></p><div id="material-list"></div>`, focus);
  updateMaterials();
}

main.addEventListener("toggle", event => {
  const unit = event.target;
  if (unit.matches(".material-unit") && unit.isConnected && !search.trim()) {
    openMaterialUnits.set(unit.dataset.unit, unit.open);
  }
}, true);

function lessonDiagram(diagram) {
  return `<figure class="lesson-diagram">
    <figcaption class="diagram-root">${escape(diagram.root)}</figcaption>
    <ul class="diagram-branches" role="list">
      ${diagram.branches.map(branch => `<li>
        <div class="diagram-branch">
          <h3>${escape(branch.title)}</h3>
          <p>${escape(branch.description)}</p>
          <p class="diagram-examples"><strong>Przykłady</strong> ${escape(branch.examples.join(", "))}</p>
        </div>
      </li>`).join("")}
    </ul>
  </figure>`;
}

function renderLesson(lesson, focus) {
  const { tone } = subjectInfo(lesson.subject);
  const best = bestQuizAttempts(progress.attempts).get(lesson.id);
  const back = studyReturn(location.hash.split("/")[2]);
  const [intro, ...paragraphs] = lesson.body.split(/\n\s*\n/);
  show(`${backLink(back, back === "#materialy" ? "Wszystkie lekcje" : back === "#" ? "Co na dziś" : "Plan nauki")}
    <div class="lesson-head">
      <p class="subject ${tone}">${escape(lesson.subject)} · ${escape(lesson.unit)}</p>
      ${heading(lesson.title, lesson.summary)}
      ${lesson.tags.length ? `<div class="lesson-tags">${lesson.tags.map(tag => `<span>${escape(tag)}</span>`).join("")}</div>` : ""}
    </div>
    <div class="detail-grid">
      <article class="panel study">
        <h2>Do przeczytania</h2>
        <p>${escape(intro)}</p>
        ${lesson.diagram ? lessonDiagram(lesson.diagram) : ""}
        ${paragraphs.map(paragraph => `<p>${escape(paragraph)}</p>`).join("")}
        ${lessonPhotos(lesson).length ? `<section class="lesson-photos" aria-label="Zdjęcia do lekcji">
          ${lessonPhotos(lesson).map(({ name }, index) => `<figure>
            <img data-lesson-photo="${lesson.id}" data-photo-index="${index}" alt="${escape(name)}" loading="lazy">
            <figcaption>${escape(name)}</figcaption>
          </figure>`).join("")}
        </section>` : ""}
        ${lesson.task ? `<div class="task"><h3>Spróbuj samodzielnie</h3><p>${escape(lesson.task)}</p></div>` : ""}
        ${progress.study.some(entry => entry.type === "reading" && entry.lessonId === lesson.id && entry.day === localDay())
          ? '<p class="reading-state">✓ Przeczytane dzisiaj</p>' : button("Oznacz jako przeczytane", "mark-reading", { id: lesson.id, className: "secondary" })}
      </article>
      <aside class="detail-side" aria-label="Ćwiczenia do lekcji">
        ${lesson.cards.length ? `<article class="panel activity"><h2>Fiszki</h2><p>Spróbuj odpowiedzieć z pamięci. Potem odwróć kartę i porównaj odpowiedzi.</p>
        ${button("Ćwicz z fiszkami", "practice", { id: lesson.id, className: "secondary" })}</article>` : ""}
        <article class="panel activity"><h2>Quiz</h2><p>${count(Math.min(lesson.questions.length, quizSize), numberWords.questions)}${best ? ` · Najlepszy wynik ${best.score}/${best.total} pkt` : ""}</p>
        ${button(best ? "Popraw wynik" : "Rozpocznij quiz", "quiz", { id: lesson.id })}</article>
        ${lesson.generators.length ? `<article class="panel activity"><h2>Zadania do wyliczenia</h2><p>Rozpisz działania na kartce, a potem sprawdź wyniki.</p>
          ${lesson.generators.map((item, index) => button(item.title, "worksheet", { id: lesson.id, className: "secondary", extra: `data-generator="${index}"` })).join("")}
        </article>` : ""}
      </aside>
    </div>`, focus);
}

function renderReviews(focus) {
  const cards = due();
  const enrolled = library().flatMap(lesson => lesson.cards.map(card => progress.reviews[cardKey(lesson, card)]).filter(Boolean));
  const next = enrolled.map(entry => entry.due).filter(day => day > localDay()).sort()[0];
  show(`${heading("Powtórki", "Najpierw odpowiedz z pamięci. Potem sprawdź tył fiszki.")}
    ${cards.length ? `<article class="panel review-overview"><div>
      <h2>${count(cards.length, numberWords.cards)} na dziś</h2>
      <p>${[...new Set(cards.map(({ lesson }) => lesson.title))].map(escape).join(" · ")}</p>
      </div>${button("Zacznij powtórkę", "due")}</article>` :
    empty(next ? "Fiszki na dziś zrobione!" : "Czas na pierwsze fiszki", next
      ? "Najbliższa powtórka: " + dateLabel(next + "T12:00:00") + ". Fiszki z wybranej lekcji możesz ćwiczyć w dowolnym momencie."
      : "Otwórz lekcję i przećwicz jej fiszki. Tutaj zobaczysz, kiedy do nich wrócić.",
      '<a class="button primary" href="#materialy">Wybierz lekcję</a>')}`, focus);
}

function renderPractice(focus) {
  const { cards, index, revealed, back, completed } = review;
  if (completed) {
    show(`${heading("Fiszki przećwiczone!")}${empty("Dobra robota!", "Kolejne powtórki znajdziesz w zakładce Powtórki.", `<a class="button primary" href="${back}">Wróć do nauki</a>`)}`, focus);
    return;
  }
  const { lesson, card } = cards[index];
  show(`${backLink(back, "Wróć")}
    ${heading("Fiszki")}
    <div class="exercise-wrap">
      <div class="exercise-step"><span>${escape(lesson.title)}</span><span>${index + 1} z ${cards.length}</span></div>
      <progress value="${index}" max="${cards.length}" aria-label="Postęp fiszek"></progress>
      <article class="panel flashcard">
        <h2>${escape(card.front)}</h2>
        ${revealed ? `<p class="flash-answer" tabindex="-1">${escape(card.back)}</p>
          <div class="button-row">${button("Jeszcze ćwiczę", "grade-again", { className: "secondary" })}${button("Umiałem odpowiedzieć", "grade-known")}</div>`
          : `<p>Odpowiedz w myślach lub na głos.</p>${button("Odsłoń odpowiedź", "reveal")}`}
      </article>
    </div>`, focus);
  if (revealed) main.querySelector(".flash-answer").focus();
}

function renderQuiz(focus) {
  const { lesson, questions, index, answers, retry, finishedAt, saved } = quiz;
  const back = lesson.returnTo ?? lessonLink(lesson);
  const title = lesson.kind === "final" ? "Quiz końcowy" : "Quiz";
  if (finishedAt) {
    const score = scoreAnswers(answers);
    const mistakes = answers.filter(item => !item.correct);
    show(`${heading(lesson.kind === "final" ? "Wynik quizu końcowego" : "Wynik quizu", lesson.title)}
      <div class="exercise-wrap"><article class="panel result">
        <p class="result-score">${score} <span>/ ${questions.length} pkt</span></p>
        <h2>${mistakes.length ? "Każda próba pomaga się nauczyć" : "Wszystkie odpowiedzi poprawne!"}</h2>
        <p>${saved ? (saved === "stored" ? "Wynik zapisany." : "Wynik dostępny w tej sesji.") : "Zapisać ten wynik?"}</p>
        <div class="button-row">
          ${saved ? "" : button("Zapisz wynik", "quiz-save")}
          ${button("Spróbuj ponownie", "quiz-again", { className: saved ? "primary" : "secondary" })}
          <a class="button secondary" href="${back}">${saved ? "Wróć" : "Wróć bez zapisu"}</a>
        </div>
        ${saved && mistakes.length ? `<div class="button-row">${button("Powtórz błędne pytania", "quiz-retry", { className: "secondary" })}</div>` : ""}
      </article>
      ${mistakes.length ? `<section class="panel mistakes"><h2>Warto przypomnieć</h2>${mistakes.map(({ question }) => `<div><h3>${escape(question.prompt)}</h3><p>${escape(question.explanation)}</p></div>`).join("")}</section>` : ""}
      </div>`, focus);
    return;
  }
  const { question, options } = questions[index];
  const answer = answers[index];
  show(`${backLink(back, "Wróć")}
    ${heading(retry ? "Powtórka pytań" : title, lesson.title)}
    <div class="exercise-wrap">
      <div class="exercise-step"><span>Pytanie</span><span>${index + 1} z ${questions.length}</span></div>
      <progress value="${answers.length}" max="${questions.length}" aria-label="Postęp quizu"></progress>
      <article class="panel question-panel">
        <h2 tabindex="-1">${escape(question.prompt)}</h2>
        ${question.type === "choice" ? `<div class="options">${options.map(({ label, key }, position) => {
          const status = answer ? key === question.answer ? "correct" : key === answer.chosen ? "incorrect" : "" : "";
          return `<button class="option ${status}" type="button" data-action="answer" data-id="${key}" ${answer ? "disabled" : ""}><span class="letter">${String.fromCharCode(65 + position)}</span><span>${escape(label)}</span>${status ? `<span aria-label="${status === "correct" ? "Poprawna odpowiedź" : "Błędna odpowiedź"}">${status === "correct" ? "✓" : "×"}</span>` : ""}</button>`;
        }).join("")}</div>` : answer ? `<p class="written-result">Twoja odpowiedź: <strong>${escape(answer.chosen)}</strong></p>`
          : `<form id="written-answer" class="answer-form">
            <label class="field"><span>${question.type === "number" ? "Wpisz wynik bez jednostki" : "Wpisz krótką odpowiedź"}</span><input name="answer" required maxlength="180" autocomplete="off"></label>
            <button type="submit" class="button primary">Sprawdź odpowiedź</button>
            <p class="form-error" role="alert"></p>
          </form>`}
        ${answer ? `<div class="feedback ${answer.correct ? "correct" : "incorrect"}" tabindex="-1"><strong>${answer.correct ? "Dobrze!" : "Sprawdź poprawną odpowiedź"}</strong><p>${escape(question.explanation)}</p>${question.type !== "choice" ? `<p>Poprawna odpowiedź: <strong>${escape(question.answers[0])}</strong></p>` : ""}</div>
          ${button(index + 1 === questions.length ? "Zobacz wynik" : "Następne pytanie", "quiz-next")}` : ""}
      </article>
    </div>`, focus);
  if (answer) main.querySelector(".feedback").focus();
  else if (!focus) main.querySelector(".question-panel h2").focus();
}

function startQuiz(lesson, selected = quizQuestions(lesson.quizTopics ?? [lesson]), retry = false) {
  quiz = {
    lesson, retry, index: 0, answers: [],
    questions: shuffled(selected).map(question => ({
      question, options: shuffled((question.options ?? []).map((label, key) => ({ label, key })))
    }))
  };
  renderQuiz(true);
}

function submitAnswer(chosen) {
  const { question } = quiz.questions[quiz.index];
  if (quiz.answers[quiz.index]) return;
  quiz.answers.push({ question, chosen, correct: gradeAnswer(question, chosen) });
  renderQuiz(false);
}

function saveQuizResult() {
  const { lesson, answers, retry, questions, finishedAt } = quiz;
  const kind = lesson.kind ?? "quiz";
  const day = localDay(finishedAt);
  const attempt = {
    id: lesson.id, subject: lesson.subject, title: lesson.title, date: finishedAt.toISOString(), day,
    score: scoreAnswers(answers), total: questions.length, retry, kind, lessonVersion: lesson.updatedAt
  };
  if (kind === "final") {
    attempt.assessmentId = lesson.assessmentId;
    attempt.assessmentVersion = lesson.updatedAt;
  }
  const saved = updateProgress(data => {
    data.attempts.push(attempt);
    logStudy(data, lesson, kind, day);
  });
  quiz.saved = saved ? "stored" : "session";
  renderQuiz(true);
}

function renderWorksheet(focus) {
  const { lesson, recipe, problems, answers } = worksheet;
  show(`${backLink(lessonLink(lesson), "Wróć do lekcji")}
    ${heading(recipe.title, "Rozpisz działania na kartce. Wpisz wyniki i porównaj swoje rozwiązania z wyjaśnieniami.")}
    <form id="worksheet-form" class="editor">
    ${problems.map((problem, index) => {
      const chosen = answers?.[index];
      const correct = answers && equalNumbers(problem.answer, chosen);
      return `<article class="panel question-panel"><h2>${index + 1}. ${escape(problem.prompt)}</h2>
      <label class="field"><span>Twój wynik</span><input name="result" maxlength="60" autocomplete="off" value="${escape(chosen)}" ${answers ? "readonly" : "required"}></label>
      ${answers ? `<div class="feedback ${correct ? "correct" : "incorrect"}">
      <strong>${correct ? "Dobrze!" : "Poprawny wynik: " + problem.answer}</strong><p>${escape(problem.steps)}</p></div>` : ""}</article>`;
    }).join("")}
    ${answers ? `<p class="worksheet-score" tabindex="-1">Twój wynik: ${problems.filter((problem, index) => equalNumbers(problem.answer, answers[index])).length}/${problems.length}</p>
      ${button("Wylosuj kolejny zestaw", "worksheet-again")}` :
      '<button class="button primary" type="submit">Sprawdź zestaw</button><p class="form-error" role="alert"></p>'}
    </form>`, focus);
  if (answers) main.querySelector(".worksheet-score").focus();
}

function attemptKind(item) {
  return item.retry ? "Powtórka pytań" : activityTypes[item.kind ?? "quiz"];
}

function renderResults(focus) {
  const attempts = [...progress.attempts].sort((a, b) => b.date.localeCompare(a.date));
  const lessonIds = new Set(library().map(lesson => lesson.id));
  const assessmentIds = new Set(assessmentsInLibrary().map(entry => entry.id));
  function resultTitle(item) {
    const title = escape(item.title);
    if (lessonIds.has(item.id)) return `<a href="${lessonLink(item)}">${title}</a>`;
    if (assessmentIds.has(item.assessmentId)) return `<a href="${assessmentLink(item.assessmentId)}">${title}</a>`;
    return title;
  }
  show(`${heading("Twoje wyniki", "Tutaj znajdziesz historię ćwiczeń z tej przeglądarki.",
    `<div class="button-row"><a class="button secondary" href="#dziennik">Dziennik nauki</a>${attempts.length ? button("Pobierz wyniki", "export-results", { className: "secondary" }) : ""}</div>`)}
    ${attempts.length ? `<section class="panel points-summary"><h2>${totalQuizPoints()} pkt z quizów</h2><p>Liczy się najlepszy zapisany wynik z każdego pełnego quizu.</p></section>
    <div class="panel results-list">${attempts.map(item => `<article class="result-row">
      <div><h2>${resultTitle(item)}</h2><p>${escape(item.subject)} · ${dateLabel(item.date)} · ${attemptKind(item)}</p></div>
      <strong class="score-pill">${item.score}/${item.total} pkt</strong>
    </article>`).join("")}</div>` : empty("Tu pojawią się Twoje wyniki", "Rozwiąż pierwszy quiz, żeby zobaczyć swój wynik.", '<a class="button primary" href="#materialy">Wybierz lekcję</a>')}`, focus);
}

function cardFields(card = {}) {
  return `<fieldset class="editor-item" data-card="${escape(card.id || "")}">
    <legend>Fiszka</legend>
    ${field("Przód", "front", card.front, 250)}
    ${field("Odpowiedź", "back", card.back, 450, { lines: 2 })}
    ${button("Usuń fiszkę", "remove-item", { className: "text-button" })}
  </fieldset>`;
}

function questionFields(question = {}) {
  const kind = question.type ?? "choice";
  const names = { choice: "Pytanie wyboru", text: "Krótka odpowiedź", number: "Odpowiedź liczbowa" };
  return `<fieldset class="editor-item" data-question="${kind}">
    <legend>${names[kind]}</legend>
    ${field("Treść pytania", "prompt", question.prompt, 300)}
    ${kind === "choice" ? `<div class="form-grid">${[0, 1, 2, 3].map(index => field(
      "Odpowiedź " + (index + 1) + (index >= 2 ? " (opcjonalna)" : ""),
      "option" + index, question.options?.[index], 180, { optional: index >= 2 }
    )).join("")}</div>
    <label class="field"><span>Poprawna odpowiedź</span><select name="answer" required>
      <option value="">Wybierz odpowiedź</option>
      ${[0, 1, 2, 3].map(index => `<option value="${index}" ${question.answer === index ? "selected" : ""}>${index + 1}</option>`).join("")}
    </select></label>`
    : field(kind === "text" ? "Akceptowane odpowiedzi (po jednej w wierszu)" : "Poprawny wynik", "answers", question.answers?.join("\n"), kind === "text" ? 1447 : 60, { lines: kind === "text" ? 3 : 0 })}
    ${field("Wyjaśnienie po odpowiedzi", "explanation", question.explanation, 500, { lines: 2 })}
    ${button("Usuń pytanie", "remove-item", { className: "text-button" })}
  </fieldset>`;
}

function generatorFields(recipe = {}) {
  return `<fieldset class="editor-item" data-generator-form>
    <legend>Generator zadań</legend>
    ${field("Tytuł zestawu", "generator-title", recipe.title, 65)}
    <label class="field"><span>Działanie</span><select name="operation">${Object.entries(operations).map(([key, title]) => `<option value="${key}" ${recipe.operation === key ? "selected" : ""}>${title}</option>`).join("")}</select></label>
    <div class="form-grid">${["a", "b"].map(key => ["min", "max"].map((end, index) =>
      field(key + " — " + end, key + "-" + end, recipe[key]?.[index], 4)
    ).join("")).join("")}</div>
    <div data-numerator ${recipe.operation === "fraction-of" ? "" : "hidden"}>
      ${field("Licznik ułamka", "numerator", recipe.numerator, 3, { optional: true })}
    </div>
    <p class="muted" data-operation-hint></p>
    ${button("Usuń generator", "remove-item", { className: "text-button" })}
  </fieldset>`;
}

const operationHints = {
  addition: "Z zakresów a i b losujemy dwa składniki.",
  subtraction: "Losujemy dwie liczby. Większa jest pierwsza w działaniu.",
  multiplication: "Z zakresów a i b losujemy dwa czynniki.",
  division: "Losujemy dzielnik a i wynik b. Dzielna to a × b.",
  "fraction-of": "Losujemy mianownik a i wielkość jednej części b. Liczba wyjściowa to a × b."
};

function updateGenerator(row) {
  const operation = row.querySelector("[name=operation]").value;
  row.querySelector("[data-numerator]").hidden = operation !== "fraction-of";
  row.querySelector("[data-operation-hint]").textContent = operationHints[operation];
}

function renderParent(focus) {
  show(`${heading("Dla rodzica", "Dodawaj lekcje i przekazuj je synowi w prywatnych pakietach.",
    '<a class="button primary" href="#edytor">＋ Dodaj lekcję</a>')}
    <div class="parent-grid">
      <section class="panel parent-panel">
        <h2>Prywatna biblioteka</h2>
        <div class="parent-list">${privateRecords.map(({ lesson, photos = [] }) => `<article>
          <div><h3>${escape(lesson.title)}</h3><p>${escape(lesson.subject)} · ${escape(lesson.unit)}${photos.length ? ` · Zdjęcia (${photos.length})` : ""}</p></div>
          <div class="button-row"><a class="button secondary compact" href="#edytor/${lesson.id}">Edytuj</a>
          ${button("Pobierz pakiet lekcji", "export-lesson", { id: lesson.id, className: "secondary compact" })}</div>
        </article>`).join("") || "<p>Dodaj lekcję lub wczytaj plik z materiałami.</p>"}</div>
      </section>
      <div class="detail-side">
        <section class="panel parent-panel"><h2>Przenieś materiały</h2>
          <p>Przekaż pobrany plik synowi osobno. Na swoim urządzeniu otworzy go przez <strong>Materiały → Importuj pakiet</strong>. Pakiet możesz też przechowywać w prywatnym repozytorium.</p>
          <div class="button-row">
            ${privateRecords.length ? button("Pobierz bibliotekę", "export-library", { className: "secondary" }) : ""}
            ${importControl()}
          </div>
        </section>
        <section class="panel parent-panel"><h2>Prywatne repozytorium</h2>
          <p>Każdy telefon może pobierać lekcje z innego repozytorium GitHub.</p>
          <a class="button secondary" href="#github">${githubSource ? "Ustawienia GitHuba" : "Połącz z GitHubem"}</a>
        </section>
        <section class="panel parent-panel"><h2>Jak działają powtórki</h2>
          <ul class="method-list">
            <li><strong>Przypominanie z pamięci.</strong> Fiszka pokazuje odpowiedź dopiero po samodzielnej próbie.</li>
            <li><strong>Odstępy między sesjami.</strong> Dobrze zapamiętane fiszki wracają po coraz dłuższych przerwach.</li>
            <li><strong>Informacja zwrotna.</strong> Quiz wyjaśnia odpowiedzi i pozwala wrócić do błędów.</li>
          </ul>
          <p class="source-row"><a href="https://www.psychologicalscience.org/publications/journals/pspi/learning-techniques.html" target="_blank" rel="noopener noreferrer">Badania APS</a> · <a href="https://ies.ed.gov/ncee/wwc/PracticeGuide/1" target="_blank" rel="noopener noreferrer">Poradnik IES</a></p>
        </section>
      </div>
    </div>`, focus);
}

function renderGitHub() {
  const repository = githubSource ? githubSource.settings.owner + "/" + githubSource.settings.repo : "";
  show(`${backLink("#materialy", "Materiały")}
    ${heading("Prywatne repozytorium GitHub")}
    <form id="github-form" class="editor">
      <section class="panel">
        ${githubSource ? `<p>Połączone repozytorium <strong>${escape(repository)}</strong>. Ostatnie pobranie ${dateLabel(githubSource.syncedAt)}.</p>` : ""}
        <p>Utwórz osobny token <em>fine-grained</em> dla tego repozytorium. Ustaw uprawnienie <strong>Contents → Read-only</strong>.</p>
        <p><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Utwórz token na GitHubie</a></p>
        ${field("Użytkownik/repozytorium lub adres GitHub", "repository", repository, 180, { placeholder: "np. rodzic/materialy-anna" })}
        ${field("Ścieżka pliku w repozytorium (opcjonalnie)", "filename", githubSource?.settings.path ?? "", 240, { optional: true, placeholder: "materialy-prywatne.powtorka.json" })}
        <label class="field"><span>${githubSource ? "Nowy token" : "Token GitHub"}</span><input type="password" name="github-token" autocomplete="off" spellcheck="false" maxlength="261" required></label>
        <div class="button-row calendar-actions">
          <button type="submit" class="button primary">Zapisz i pobierz materiały</button>
          ${githubSource ? button("Odłącz repozytorium", "github-disconnect", { className: "secondary" }) : ""}
        </div>
        <p class="form-error" role="alert"></p>
      </section>
    </form>`, true);
}

function renderEditor(lesson, focus) {
  const data = lesson ?? {};
  const subjectNames = new Set([...Object.keys(subjects), ...library().map(entry => entry.subject)]);
  show(`${backLink("#rodzic", "Dla rodzica")}
    ${heading(lesson ? "Edytuj lekcję" : "Dodaj lekcję")}
    <form id="lesson-form" data-id="${data.id ?? ""}" class="editor">
      <section class="panel study">
        <h2>Materiał do nauki</h2>
        <div class="form-grid">
          <label class="field"><span>Przedmiot</span><input name="subject" list="subjects-list" required maxlength="45" value="${escape(data.subject)}"></label>
          <datalist id="subjects-list">${[...subjectNames].map(name => `<option value="${escape(name)}"></option>`).join("")}</datalist>
          ${field("Dział", "unit", data.unit, 65)}
        </div>
        ${field("Tytuł", "title", data.title, 90)}
        ${field("Tagi do kalendarza (oddziel przecinkami)", "tags", data.tags?.join(", "), 450, { optional: true, placeholder: "np. ułamki, licznik i mianownik" })}
        ${field("Krótki opis", "summary", data.summary, 180)}
        ${field("Notatka do przeczytania", "body", data.body, 9000, { lines: 7, placeholder: "Oddziel akapity pustym wierszem." })}
        ${field("Zadanie do samodzielnego wyjaśnienia (opcjonalne)", "task", data.task, 600, { optional: true, lines: 3 })}
      </section>
      <section class="panel study"><h2>Prywatne zdjęcia</h2>
        <p>Do ${maxPhotos} zdjęć JPG, PNG lub WebP. Każde może mieć do 5 MB.</p>
        <label class="field"><span>Dodaj zdjęcia do lekcji</span><input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple></label>
        ${lessonPhotos(data).length ? `<fieldset class="editor-item"><legend>Zapisane zdjęcia</legend>
          <div class="tag-picker">${lessonPhotos(data).map(({ name }, index) => `<label><input type="checkbox" name="remove-photo" value="${index}"> Usuń ${escape(name)}</label>`).join("")}</div>
        </fieldset>` : ""}
      </section>
      <section class="panel study"><h2>Fiszki (opcjonalne)</h2>
        <div id="editor-cards">${(data.cards ?? []).map(cardFields).join("")}</div>
        ${button("＋ Dodaj fiszkę", "add-card", { className: "secondary" })}
      </section>
      <section class="panel study"><h2>Pytania do quizu</h2>
        <div id="editor-questions">${(data.questions ?? [{}]).map(questionFields).join("")}</div>
        <div class="button-row">
          ${button("＋ Pytanie wyboru", "add-question", { id: "choice", className: "secondary" })}
          ${button("＋ Krótka odpowiedź", "add-question", { id: "text", className: "secondary" })}
          ${button("＋ Odpowiedź liczbowa", "add-question", { id: "number", className: "secondary" })}
        </div>
      </section>
      <section class="panel study"><h2>Generatory matematyczne (opcjonalne)</h2>
        <div id="editor-generators">${(data.generators ?? []).map(generatorFields).join("")}</div>
        ${button("＋ Dodaj generator", "add-generator", { className: "secondary" })}
      </section>
      <div class="button-row"><button class="button primary" type="submit">Zapisz lekcję</button><a class="button secondary" href="#rodzic">Anuluj</a></div>
      <p class="form-error" role="alert"></p>
    </form>`, focus);
  for (const row of main.querySelectorAll("[data-generator-form]")) updateGenerator(row);
}

function editorLesson(form) {
  const data = new FormData(form);
  const oldLesson = findLesson(form.dataset.id);
  const lesson = Object.fromEntries(["subject", "unit", "title", "summary", "body", "task"].map(name => [name, data.get(name)]));
  lesson.id = oldLesson?.id ?? crypto.randomUUID();
  lesson.updatedAt = Math.max(Date.now(), (oldLesson?.updatedAt ?? 0) + 1);
  if (oldLesson?.diagram) lesson.diagram = oldLesson.diagram;
  lesson.tags = data.get("tags").split(",").map(tag => tag.trim()).filter(Boolean);
  lesson.generators = [...form.querySelectorAll("[data-generator-form]")].map(row => {
    const value = name => row.querySelector(`[name="${name}"]`).value;
    const operation = value("operation");
    return { title: value("generator-title"), operation,
      a: [Number(value("a-min")), Number(value("a-max"))],
      b: [Number(value("b-min")), Number(value("b-max"))],
      ...(operation === "fraction-of" ? { numerator: Number(value("numerator")) } : {}) };
  });
  lesson.cards = [...form.querySelectorAll("[data-card]")].map(row => {
    const front = row.querySelector("[name=front]").value.trim();
    const back = row.querySelector("[name=back]").value.trim();
    const previous = oldLesson?.cards.find(card => card.id === row.dataset.card);
    return { id: previous?.front === front && previous.back === back ? previous.id : crypto.randomUUID(), front, back };
  });
  lesson.questions = [...form.querySelectorAll("[data-question]")].map(row => {
    const type = row.dataset.question;
    const prompt = row.querySelector("[name=prompt]").value;
    const explanation = row.querySelector("[name=explanation]").value;
    if (type !== "choice") return { type, prompt, explanation,
      answers: row.querySelector("[name=answers]").value.split(/\r?\n/).map(answer => answer.trim()).filter(Boolean) };
    const selected = row.querySelector("[name=answer]").value;
    const available = [...row.querySelectorAll("[name^=option]")].map((element, index) => ({ index, value: element.value.trim() })).filter(option => option.value);
    return {
      type, prompt, explanation,
      options: available.map(option => option.value),
      answer: available.findIndex(option => option.index.toString() === selected)
    };
  });
  return checkMaterialText(normalizeLesson(lesson));
}

function download(filename, data, mime) {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportPrivate(records, assessments = [], name = "materialy-prywatne", studyPlans = []) {
  download(name + ".powtorka.json", await privatePackage(records, assessments, studyPlans), "application/json");
}

async function exportCalendarPackage(assessments, plans, name) {
  const records = currentRecords();
  const lessons = [...records.values()].map(({ lesson }) => lesson);
  const ids = new Set(plans.flatMap(plan => plan.days.flatMap(entry => entry.lessons)));
  for (const assessment of assessments) {
    for (const lesson of assessmentLessons(assessment, lessons)) ids.add(lesson.id);
  }
  await exportPrivate([...ids].map(id => records.get(id)).filter(Boolean), assessments, name, plans);
}

async function editorRecord(form, data) {
  const lesson = editorLesson(form);
  const removed = new Set(data.getAll("remove-photo").map(Number));
  const existing = lessonPhotos(lesson).filter((_, index) => !removed.has(index));
  const files = data.getAll("photos").filter(file => file.name);
  if (existing.length + files.length > maxPhotos) throw new Error("Lekcja może mieć do 8 zdjęć.");
  return { lesson, photos: [...existing, ...await Promise.all(files.map(readPhoto))] };
}

async function route() {
  const token = ++routeToken;
  let [page, id, context] = location.hash.slice(1).split("/");
  if (["udostepnij", "udostepnij-termin"].includes(page)) {
    try {
      if (page === "udostepnij") {
        const lesson = await decodeLesson(id ?? "");
        if (token !== routeToken) return;
        await saveLocal(recordsFor([checkMaterialText(lesson)]));
        if (token !== routeToken) return;
        page = "lekcja";
        id = lesson.id;
        history.replaceState(null, "", lessonLink(lesson));
        notify("Lekcja jest już w Twoich materiałach.");
      } else {
        const plan = readPlan(await decodePayload(id ?? ""));
        if (token !== routeToken) return;
        await savePlan({ records: recordsFor(plan.lessons), assessments: plan.assessments });
        if (token !== routeToken) return;
        page = "termin";
        id = plan.assessments[0].id;
        history.replaceState(null, "", assessmentLink(id));
        notify("Termin jest już w Twoim kalendarzu.");
      }
    } catch {
      if (token !== routeToken) return;
      show(`${heading("Nie udało się otworzyć udostępnionego linku")}${empty("Sprawdź link", "Upewnij się, że masz cały link, lub poproś o plik JSON.", '<a class="button primary" href="#materialy">Przejdź do materiałów</a>')}`, true);
      return;
    }
  }
  quiz = undefined;
  review = undefined;
  worksheet = undefined;
  const pages = new Map([
    ["lekcja", "materialy"], ["edytor", "rodzic"], ["github", "rodzic"], ["plan", "kalendarz"], ["edytuj-termin", "kalendarz"],
    ["termin", "kalendarz"], ["dziennik", "kalendarz"], ["plan-nauki", "kalendarz"], ["edytuj-nauke", "kalendarz"]
  ]);
  const currentNav = pages.get(page) ?? (page || "home");
  for (const link of document.querySelectorAll("[data-nav]")) {
    if (link.dataset.nav === currentNav) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (id && ["kalendarz", "plan", "dziennik"].includes(page)) {
    try {
      dayDate(id);
    } catch {
      id = localDay();
    }
  }
  const assessment = assessmentsInLibrary().find(entry => entry.id === id);
  const lesson = findLesson(id);
  switch (page) {
    case "github":
      renderGitHub();
      break;
    case "materialy":
      renderMaterials(true);
      break;
    case "powtorki":
      renderReviews(true);
      break;
    case "wyniki":
      renderResults(true);
      break;
    case "kalendarz":
      show(calendarPage(id ?? localDay(), library(), {
        ...progress, assessments: assessmentsInLibrary(), studyPlans: studyPlansInLibrary()
      }), true);
      break;
    case "plan-nauki": {
      const plans = studyPlansInLibrary();
      const plan = plans.find(entry => entry.id === id);
      if (plan) show(studyPlanPage(plan, assessmentsInLibrary(), library(), progress), true);
      else if (id) show(heading("Nie znaleziono planu") + backLink("#plan-nauki", "Plan nauki"), true);
      else show(studyPlansPage(plans, assessmentsInLibrary()), true);
      break;
    }
    case "edytuj-nauke": {
      const assessments = assessmentsInLibrary();
      const fromAssessment = id === "termin" && context;
      const plan = fromAssessment ? undefined : studyPlansInLibrary().find(entry => entry.id === id);
      const selected = assessments.find(entry => entry.id === (fromAssessment || plan?.assessmentId));
      let start = localDay();
      if (id && !plan && !selected) {
        try {
          dayDate(id);
          start = id;
        } catch {
          show(heading("Nie znaleziono planu") + backLink("#plan-nauki", "Plan nauki"), true);
          break;
        }
      }
      const days = plan?.days ?? (selected ? assessmentStudyDays(selected) :
        studyPlanDates(start, start > "9999-12-25" ? 1 : 7).map(day => ({ day, lessons: [] })));
      show(studyPlanEditor({ plan, days, lessons: library(), assessments, selected }), true);
      break;
    }
    case "dziennik":
      show(historyPage(progress.study, id), true);
      break;
    case "plan":
    case "edytuj-termin":
      if (page === "edytuj-termin" && !assessment) show(heading("Nie znaleziono terminu") + backLink("#kalendarz", "Kalendarz"), true);
      else show(planEditor(assessment?.day ?? id ?? localDay(), assessment, library()), true);
      break;
    case "termin":
      if (assessment) show(assessmentDetails(assessment, library(), progress.attempts,
        studyPlansInLibrary().filter(plan => plan.assessmentId === assessment.id)), true);
      else show(heading("Nie znaleziono terminu") + backLink("#kalendarz", "Kalendarz"), true);
      break;
    case "rodzic":
      renderParent(true);
      break;
    case "edytor":
      if (id && !lesson) show(heading("Nie znaleziono tej lekcji") + backLink("#rodzic", "Dla rodzica"), true);
      else renderEditor(lesson, true);
      break;
    case "lekcja":
      if (lesson) {
        if (!Object.hasOwn(progress.opened, lesson.id)) updateProgress(data => Object.defineProperty(data.opened, lesson.id, { value: true, enumerable: true }));
        renderLesson(lesson, true);
      } else {
        show(heading("Nie znaleziono tej lekcji") + backLink("#materialy", "Wszystkie lekcje"), true);
      }
      break;
    default:
      renderHome(Boolean(location.hash));
  }
}

async function connectGitHub(data) {
  if (!privateDatabase || !crypto.subtle) throw new Error("Połączenie z GitHubem wymaga strony HTTPS i dostępu do pamięci przeglądarki.");
  const settings = githubSettings(data.get("repository"), data.get("filename"));
  const token = data.get("github-token").trim();
  const pack = await fetchGitHubPack(settings, token);
  const credentials = await lockToken(token);
  const source = { id: crypto.randomUUID(), settings, credentials, ...pack, syncedAt: new Date().toISOString() };
  await saveGitHubSource(privateDatabase, source);
  githubSource = source;
  updateBadge();
}

async function updateGitHub() {
  const source = githubSource;
  const pack = await fetchGitHubPack(source.settings, await unlockToken(source.credentials), { revision: source.revision });
  if (!pack) {
    notify("Materiały z GitHuba są aktualne.");
    return;
  }
  const next = { ...source, ...pack, id: crypto.randomUUID(), syncedAt: new Date().toISOString() };
  await saveGitHubSource(privateDatabase, next, source.id);
  githubSource = next;
  updateBadge();
  notify("Pobrano materiały z prywatnego repozytorium.");
}

async function handleAction(control) {
  const { action, id } = control.dataset;
  switch (action) {
    case "filter":
      filter = id;
      for (const chip of main.querySelectorAll("[data-action=filter]")) chip.setAttribute("aria-pressed", chip === control);
      updateMaterials();
      break;
    case "mark-reading": {
      const lesson = findLesson(id);
      updateProgress(data => logStudy(data, lesson, "reading"));
      renderLesson(lesson, false);
      main.querySelector(".reading-state").setAttribute("tabindex", "-1");
      main.querySelector(".reading-state").focus();
      notify("Zapisano w dzienniku nauki.");
      break;
    }
    case "previous-month":
    case "next-month":
      location.hash = activityLink(moveMonth(id, action === "next-month" ? 1 : -1) + "-01");
      break;
    case "github-sync":
    case "github-disconnect": {
      if (!githubSource || githubBusy) break;
      githubBusy = true;
      control.disabled = true;
      try {
        if (action === "github-sync") await updateGitHub();
        else {
          await saveGitHubSource(privateDatabase, undefined, githubSource.id);
          githubSource = undefined;
          updateBadge();
          notify("Odłączono repozytorium od tego urządzenia.");
        }
        if (control.isConnected) await route();
      } finally {
        githubBusy = false;
        control.disabled = false;
      }
      break;
    }
    case "select-plan":
      document.querySelector("#import-plan").click();
      break;
    case "export-plan":
    case "final-quiz": {
      const assessment = assessmentsInLibrary().find(entry => entry.id === id);
      if (!assessment) break;
      if (action === "final-quiz") {
        const topics = assessmentLessons(assessment, library());
        if (localDay() < finalDay(assessment) || !topics.length) break;
        startQuiz({ id: "final-" + assessment.id, title: assessment.title, subject: "Sprawdzian materiału",
          assessmentId: id, updatedAt: assessment.updatedAt, kind: "final", returnTo: assessmentLink(id), quizTopics: topics });
        break;
      }
      const plans = studyPlansInLibrary().filter(plan => plan.assessmentId === assessment.id);
      await exportCalendarPackage([assessment], plans, "plan-prywatny");
      break;
    }
    case "export-study-plan": {
      const plan = studyPlansInLibrary().find(entry => entry.id === id);
      if (!plan) break;
      const assessments = assessmentsInLibrary().filter(entry => entry.id === plan.assessmentId);
      await exportCalendarPackage(assessments, [plan], "plan-nauki-prywatny");
      break;
    }
    case "export-study": {
      const lines = [...progress.study].sort((a, b) => b.day.localeCompare(a.day)).map(entry =>
        `${entry.day} — ${entry.subject} — ${entry.title} — ${activityTypes[entry.type]}`);
      download("dziennik-powtorka.txt", ["Dziennik nauki — Powtórka", "", ...lines].join("\n"), "text/plain;charset=utf-8");
      break;
    }
    case "worksheet": {
      const lesson = findLesson(id);
      const recipe = lesson.generators[Number(control.dataset.generator)];
      worksheet = { lesson, recipe, problems: generateWorksheet(recipe) };
      renderWorksheet(true);
      break;
    }
    case "worksheet-again":
      worksheet = { ...worksheet, problems: generateWorksheet(worksheet.recipe), answers: undefined };
      renderWorksheet(true);
      break;
    case "practice": {
      const lesson = findLesson(id);
      review = { cards: shuffled(lesson.cards).map(card => ({ lesson, card })), index: 0, revealed: false, back: lessonLink(lesson) };
      renderPractice(true);
      break;
    }
    case "due": {
      const cards = due();
      if (!cards.length) {
        renderReviews(true);
        break;
      }
      review = { cards: shuffled(cards), index: 0, revealed: false, back: "#powtorki" };
      renderPractice(true);
      break;
    }
    case "reveal":
      review.revealed = true;
      renderPractice(false);
      break;
    case "grade-known":
    case "grade-again": {
      const { lesson, card } = review.cards[review.index];
      const key = cardKey(lesson, card);
      const remembered = action === "grade-known";
      updateProgress(data => {
        const previous = data.reviews[key];
        if (!previous || previous.due <= localDay() || !remembered) data.reviews[key] = nextReview(previous, remembered);
        logStudy(data, lesson, "review");
      });
      review.index++;
      review.revealed = false;
      review.completed = review.index === review.cards.length;
      renderPractice(true);
      break;
    }
    case "quiz":
    case "plan-quiz": {
      const lesson = findLesson(id);
      if (lesson) startQuiz({ ...lesson, returnTo: action === "quiz" ? location.hash : studyReturn(control.dataset.plan) });
      break;
    }
    case "answer":
      submitAnswer(Number(id));
      break;
    case "quiz-next":
      if (quiz.index + 1 < quiz.questions.length) {
        quiz.index++;
        renderQuiz(false);
      } else if (!quiz.finishedAt) {
        quiz.finishedAt = new Date();
        renderQuiz(true);
      }
      break;
    case "quiz-save":
      if (quiz?.finishedAt && !quiz.saved) saveQuizResult();
      break;
    case "quiz-again":
      startQuiz(quiz.lesson);
      break;
    case "quiz-retry":
      startQuiz(quiz.lesson, quiz.answers.filter(item => !item.correct).map(item => item.question), true);
      break;
    case "export-results": {
      const lines = [...progress.attempts].reverse().map(item =>
        `${dateLabel(item.date)} — ${item.subject} — ${item.title} — ${item.score}/${item.total} — ${attemptKind(item)}`);
      download("wyniki-powtorka.txt", ["Wyniki — Powtórka", "", ...lines].join("\n"), "text/plain;charset=utf-8");
      break;
    }
    case "export-library":
      await exportPrivate(privateRecords);
      break;
    case "select-import":
      document.querySelector("#import-file").click();
      break;
    case "export-lesson": {
      const record = privateRecords.find(item => item.lesson.id === id);
      if (record) await exportPrivate([record], [], "lekcja-prywatna");
      break;
    }
    case "add-card":
    case "add-generator":
    case "add-question": {
      const group = {
        "add-card": ["#editor-cards", cardFields, maxLessonItems],
        "add-generator": ["#editor-generators", generatorFields, 5],
        "add-question": ["#editor-questions", () => questionFields({ type: id }), maxLessonItems]
      };
      const [selector, markup, limit] = group[action];
      const list = document.querySelector(selector);
      if (list.children.length >= limit) {
        notify("Osiągnięto limit dla tego typu treści: " + limit + ".");
        break;
      }
      list.insertAdjacentHTML("beforeend", markup());
      const row = list.lastElementChild;
      if (action === "add-generator") updateGenerator(row);
      row.querySelector("input").focus();
      break;
    }
    case "remove-item": {
      const row = control.closest("fieldset");
      const list = row.parentElement;
      if (list.id === "editor-questions" && list.children.length === 1) {
        notify("Lekcja musi mieć przynajmniej jedno pytanie.");
        break;
      }
      row.remove();
      (list.nextElementSibling.querySelector("button") ?? list.nextElementSibling).focus();
      break;
    }
  }
}

main.addEventListener("click", event => {
  const control = event.target.closest("[data-action]");
  if (control) handleAction(control).catch(error => notify(error.message || "Nie udało się wykonać tej czynności."));
});

main.addEventListener("input", event => {
  if (event.target.id !== "search") return;
  search = event.target.value;
  updateMaterials();
});

function saveAssessment(form, data) {
  const current = assessmentsInLibrary().find(entry => entry.id === form.dataset.id);
  const assessment = normalizeAssessment({
    id: current?.id ?? crypto.randomUUID(),
    updatedAt: Math.max(Date.now(), (current?.updatedAt ?? 0) + 1),
    title: data.get("title"), type: data.get("type"), day: data.get("day"), tags: data.getAll("tags")
  });
  updateProgress(state => {
    state.assessments = mergeCalendar(state.assessments, [assessment]);
  });
  location.hash = assessmentLink(assessment.id);
}

function studyPlanDays(data) {
  return studyPlanDates(data.get("start"), Number(data.get("length"))).map((day, index) => ({
    day, lessons: data.getAll("day-" + index)
  }));
}

function saveStudyPlan(form, data) {
  const current = studyPlansInLibrary().find(plan => plan.id === form.dataset.id);
  const assessment = assessmentsInLibrary().find(entry => entry.id === data.get("assessment"));
  if (data.get("assessment") && !assessment) throw new Error("Wybierz dostępny termin sprawdzianu lub kartkówki.");
  const plan = normalizeStudyPlan({
    id: current?.id ?? crypto.randomUUID(),
    updatedAt: Math.max(Date.now(), (current?.updatedAt ?? 0) + 1),
    title: assessment?.title ?? data.get("title"), targetDay: assessment?.day ?? data.get("target"), days: studyPlanDays(data),
    ...(assessment ? { assessmentId: assessment.id } : {})
  });
  updateProgress(state => { state.studyPlans = mergePlans(state.studyPlans, [plan]); });
  location.hash = studyPlanLink(plan.id);
}

function updateStudyPlanFields(form, control) {
  const error = form.querySelector(".form-error");
  if (control.type === "checkbox") {
    const section = control.closest("details");
    const selected = section.querySelectorAll("input:checked").length;
    section.querySelector("[data-selection-count]").textContent = selected ? selected + " w planie" : "Wolny dzień";
    if (selected) error.textContent = "";
    return;
  }
  if (!["assessment", "start", "length"].includes(control.name)) return;
  const data = new FormData(form);
  const assessment = assessmentsInLibrary().find(entry => entry.id === data.get("assessment"));
  const custom = form.querySelector("#custom-goal");
  custom.hidden = custom.disabled = Boolean(assessment);
  try {
    const index = [...form.querySelectorAll(".study-day-fields")].findIndex(section => section.open);
    let days = studyPlanDays(data);
    if (control.name === "assessment" && assessment && !form.dataset.id && !days.some(entry => entry.lessons.length)) {
      days = assessmentStudyDays(assessment);
      form.elements.namedItem("start").value = days[0].day;
      form.elements.namedItem("length").value = days.length;
    }
    form.querySelector("#study-plan-days").innerHTML = studyDayFields(
      days, library(), Math.min(Math.max(0, index), days.length - 1), assessment);
    error.textContent = "";
  } catch (problem) {
    error.textContent = problem.message;
  }
}

function saveSchoolNote(data) {
  const day = data.get("day");
  const title = data.get("title").trim();
  const subject = data.get("subject").trim();
  dayDate(day);
  if (!title || !subject) throw new Error("Wpisz temat i przedmiot.");
  updateProgress(state => {
    state.study.push({ id: crypto.randomUUID(), title, subject, day, type: "school" });
  });
  location.hash = "#dziennik";
  notify("Zapisano temat z lekcji.");
}

function submitWorksheet(data) {
  if (worksheet.answers) return;
  const answers = data.getAll("result").map(answer => answer.trim());
  if (!answers.every(readNumber)) throw new Error("Wpisz liczby. Możesz użyć przecinka lub kreski ułamkowej, np. 1/2.");
  const { lesson, recipe, problems } = worksheet;
  const score = problems.filter((item, index) => equalNumbers(item.answer, answers[index])).length;
  updateProgress(state => {
    state.attempts.push({
      id: lesson.id, subject: lesson.subject, title: recipe.title, date: new Date().toISOString(),
      score, total: problems.length, kind: "math"
    });
    logStudy(state, lesson, "math");
  });
  worksheet.answers = answers;
  renderWorksheet(false);
}

main.addEventListener("submit", async event => {
  const form = event.target;
  const data = new FormData(form);
  event.preventDefault();
  try {
    switch (form.id) {
      case "github-form": {
        if (githubBusy) return;
        const submit = form.querySelector('button[type="submit"]');
        githubBusy = true;
        submit.disabled = true;
        form.querySelector('[name="github-token"]').value = "";
        form.querySelector(".form-error").textContent = "";
        try {
          await connectGitHub(data);
          if (form.isConnected) location.hash = "materialy";
          notify("Zapisano połączenie i pobrano prywatne materiały.");
        } finally {
          githubBusy = false;
          submit.disabled = false;
        }
        break;
      }
      case "lesson-form": {
        const submit = form.querySelector('button[type="submit"]');
        if (submit.disabled) return;
        submit.disabled = true;
        try {
          await saveLocal([await editorRecord(form, data)]);
          if (form.isConnected) location.hash = "rodzic";
          notify("Lekcja zapisana w prywatnej bibliotece.");
        } finally {
          submit.disabled = false;
        }
        break;
      }
      case "plan-form":
        saveAssessment(form, data);
        break;
      case "study-plan-form":
        saveStudyPlan(form, data);
        break;
      case "study-form":
        saveSchoolNote(data);
        break;
      case "written-answer": {
        const answer = data.get("answer").trim();
        if (!answer) throw new Error("Wpisz odpowiedź.");
        if (quiz.questions[quiz.index].question.type === "number" && !readNumber(answer)) {
          throw new Error("Wpisz liczbę, np. 48, 0,25 lub 1/4.");
        }
        submitAnswer(answer);
        break;
      }
      case "worksheet-form":
        submitWorksheet(data);
        break;
    }
  } catch (error) {
    form.querySelector(".form-error").textContent = error.message;
  }
});

main.addEventListener("change", async event => {
  const control = event.target;
  if (control.form?.id === "study-plan-form") updateStudyPlanFields(control.form, control);
  if (control.name === "operation") updateGenerator(control.closest("[data-generator-form]"));
  if (!["import-file", "import-plan"].includes(control.id)) return;
  const file = control.files[0];
  if (!file) return;
  control.value = "";
  try {
    const pack = await readPrivateFile(file);
    if (control.id === "import-plan" && !pack.assessments.length && !pack.studyPlans.length) {
      throw new Error("Ten plik zawiera lekcje. Wczytaj go w zakładce Materiały.");
    }
    await savePlan(pack);
    if (pack.studyPlans.length && control.isConnected) location.hash = studyPlanLink(pack.studyPlans[0].id);
    else if (pack.assessments.length && control.isConnected) location.hash = assessmentLink(pack.assessments[0].id);
    else if (control.isConnected) route();
    notify("Pakiet zapisany w tej przeglądarce.");
  } catch (error) {
    notify(error instanceof SyntaxError ? "Plik nie jest poprawnym plikiem JSON." : error.message);
  }
});

document.querySelector(".skip").addEventListener("click", event => {
  event.preventDefault();
  main.focus();
});

document.addEventListener("click", event => {
  const link = event.target.closest('a[href^="#"]');
  if (!event.defaultPrevented && ready && link && new URL(link.href).hash === location.hash) {
    event.preventDefault();
    route();
  }
});

window.addEventListener("hashchange", () => { if (ready) route(); });
window.addEventListener("storage", event => {
  if (event.key === storagePrefix + "postepy") progress = { ...emptyProgress(), ...stored("postepy", emptyProgress()) };
  if (ready) updateBadge();
});
window.addEventListener("focus", () => { if (ready) updateBadge(); });

async function init() {
  await loadLocalLibrary();
  progress = { ...emptyProgress(), ...stored("postepy", progress) };
  try {
    const response = await fetch("./przyklady.json", { cache: "no-cache" });
    if (!response.ok) throw new Error("Błąd odczytu biblioteki.");
    published = readLibrary(await response.json());
  } catch {
    libraryError = true;
    notify("Nie udało się wczytać materiałów z serwera. Twoje zapisane lekcje są dostępne.");
  }
  ready = true;
  updateBadge();
  await route();
}

init();
