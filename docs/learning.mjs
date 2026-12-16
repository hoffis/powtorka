import { equalNumbers, normalizeGenerator, readNumber } from "./math.mjs";

export const maxLessonItems = 20;
export const maxLibrarySize = 250;
export const maxImportBytes = 2_000_000;
const dayIntervals = [1, 3, 7, 14, 30];

function isKey(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,80}$/.test(value);
}

function clean(value, maxLength) {
  return typeof value === "string" && value.trim().length <= maxLength ? value.trim() : "";
}

export function localDay(date = new Date(), daysLater = 0) {
  const local = new Date(date);
  local.setDate(local.getDate() + daysLater);
  return [local.getFullYear(), local.getMonth() + 1, local.getDate()]
    .map(part => String(part).padStart(2, "0")).join("-");
}

export function nextReview(previous, remembered, date = new Date()) {
  const stage = remembered ? Math.min((previous?.stage ?? -1) + 1, dayIntervals.length - 1) : -1;
  return { stage, due: localDay(date, dayIntervals[stage] ?? 1) };
}

export function dueCards(lessons, reviews, date = new Date()) {
  const today = localDay(date);
  return lessons.flatMap(lesson => lesson.cards
    .filter(card => {
      const review = reviews[cardKey(lesson, card)];
      return review && review.due <= today;
    })
    .map(card => ({ lesson, card })));
}

export function cardKey(lesson, card) {
  return lesson.id + "/" + card.id;
}

function onlyFields(value, fields) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Oczekiwano obiektu JSON.");
  const extra = Object.keys(value).find(key => !fields.includes(key));
  if (extra) throw new Error("Nieobsługiwane pole: " + extra);
}

function optionalText(value, maxLength) {
  if (value == null || value === "") return "";
  const result = clean(value, maxLength);
  if (!result && !(typeof value === "string" && !value.trim())) throw new Error("Nieprawidłowa długość pola tekstowego.");
  return result;
}

export function normalizeTags(tags) {
  if (!Array.isArray(tags) || tags.length > 12) throw new Error("Podaj do 12 tagów.");
  const result = tags.map(tag => clean(tag, 35).normalize("NFC").toLocaleLowerCase("pl").replace(/\s+/g, " "));
  if (result.some(tag => !/^[\p{L}\p{N}]+(?:[ -][\p{L}\p{N}]+)*$/u.test(tag)) ||
      new Set(result).size !== result.length) throw new Error("Tagi muszą być różne i składać się z wyrazów oddzielonych spacją lub łącznikiem.");
  return result;
}

export function comparableText(value) {
  return String(value).normalize("NFC").toLocaleLowerCase("pl").trim().replace(/\s+/g, " ").replace(/[.!?]+$/, "").trim();
}

export function gradeAnswer(question, value) {
  if (question.type === "choice") return question.answer === value;
  if (question.type === "number") return equalNumbers(question.answers[0], value);
  return question.answers.some(answer => comparableText(answer) === comparableText(value));
}

function normalizeQuestion(question, index) {
  try {
    const type = question?.type ?? "choice";
    const prompt = clean(question?.prompt, 300);
    const explanation = clean(question?.explanation, 500);
    if (!prompt || !explanation) throw new Error("Podaj treść i wyjaśnienie po odpowiedzi.");
    if (type === "choice") {
      onlyFields(question, ["type", "prompt", "explanation", "options", "answer"]);
      const options = Array.isArray(question.options) ? question.options.map(option => clean(option, 180)) : [];
      if (options.length < 2 || options.length > 4 || options.some(option => !comparableText(option)) ||
          new Set(options.map(comparableText)).size !== options.length ||
          !Number.isInteger(question.answer) || question.answer < 0 || question.answer >= options.length) {
        throw new Error("Podaj 2–4 różne odpowiedzi i poprawny indeks odpowiedzi.");
      }
      return { type, prompt, options, answer: question.answer, explanation };
    }
    if (!["text", "number"].includes(type)) throw new Error("Nieznany typ pytania.");
    onlyFields(question, ["type", "prompt", "explanation", "answers"]);
    const answers = Array.isArray(question.answers) ? question.answers.map(answer => clean(answer, 180)) : [];
    if (!answers.length || answers.length > 8 || answers.some(answer => !comparableText(answer)) ||
        new Set(answers.map(comparableText)).size !== answers.length) {
      throw new Error("Podaj od 1 do 8 różnych akceptowanych odpowiedzi.");
    }
    if (type === "number" && (answers.length !== 1 || !readNumber(answers[0]))) {
      throw new Error("Podaj jedną odpowiedź liczbową, np. 48, 0,25 lub 1/4.");
    }
    return { type, prompt, answers, explanation };
  } catch (error) {
    throw new Error(`Pytanie ${index + 1}. ${error.message}`, { cause: error });
  }
}

function normalizeDiagram(input) {
  onlyFields(input, ["root", "branches"]);
  const root = clean(input.root, 80);
  if (!root || !Array.isArray(input.branches) || input.branches.length < 2 || input.branches.length > 6) {
    throw new Error("Schemat musi mieć nazwę i od 2 do 6 gałęzi.");
  }
  const branches = input.branches.map(branch => {
    onlyFields(branch, ["title", "description", "examples"]);
    const title = clean(branch.title, 60);
    const description = clean(branch.description, 200);
    const examples = Array.isArray(branch.examples) ? branch.examples.map(example => clean(example, 60)) : [];
    if (!title || !description || !examples.length || examples.length > 4 || examples.some(example => !example)) {
      throw new Error("Podaj nazwę, opis i od 1 do 4 przykładów dla każdej gałęzi schematu.");
    }
    return { title, description, examples };
  });
  if (new Set(branches.map(branch => comparableText(branch.title))).size !== branches.length) {
    throw new Error("Użyj różnych nazw gałęzi schematu.");
  }
  return { root, branches };
}

export function normalizeLesson(input) {
  onlyFields(input, ["id", "updatedAt", "subject", "unit", "title", "summary", "body", "task", "cards", "questions", "tags", "generators", "diagram"]);
  if (!isKey(input.id)) throw new Error("Nieprawidłowy identyfikator lekcji.");
  if (Object.hasOwn(input, "updatedAt") && (!Number.isSafeInteger(input.updatedAt) || input.updatedAt < 0)) {
    throw new Error("Pole updatedAt musi być nieujemną liczbą całkowitą.");
  }
  const lesson = {
    id: input.id,
    updatedAt: input.updatedAt ?? 0,
    subject: clean(input.subject, 45),
    unit: clean(input.unit, 65),
    title: clean(input.title, 90),
    summary: clean(input.summary, 180),
    body: clean(input.body, 9000),
    task: optionalText(input.task, 600),
    tags: normalizeTags(Object.hasOwn(input, "tags") ? input.tags : []),
    cards: [],
    questions: [],
    generators: []
  };
  if (!lesson.subject || !lesson.unit || !lesson.title || !lesson.summary || !lesson.body) {
    throw new Error("Uzupełnij przedmiot, dział, tytuł, opis i notatkę w podanych limitach.");
  }
  if (!Array.isArray(input.cards) || input.cards.length > maxLessonItems ||
      !Array.isArray(input.questions) || !input.questions.length || input.questions.length > maxLessonItems) {
    throw new Error("Lekcja może mieć do 20 fiszek i musi mieć od 1 do 20 pytań.");
  }
  lesson.cards = input.cards.map(card => {
    onlyFields(card, ["id", "front", "back"]);
    const front = clean(card.front, 250);
    const back = clean(card.back, 450);
    if (!isKey(card.id) || !front || !back) throw new Error("Uzupełnij identyfikator i obie strony każdej fiszki.");
    return { id: card.id, front, back };
  });
  if (new Set(lesson.cards.map(card => card.id)).size !== lesson.cards.length ||
      new Set(lesson.cards.map(card => comparableText(card.front))).size !== lesson.cards.length) {
    throw new Error("Identyfikatory i pytania fiszek w lekcji muszą być unikalne.");
  }
  lesson.questions = input.questions.map(normalizeQuestion);
  if (new Set(lesson.questions.map(question => comparableText(question.prompt))).size !== lesson.questions.length) {
    throw new Error("Usuń powtórzone pytania z lekcji.");
  }
  if (Object.hasOwn(input, "generators")) {
    if (!Array.isArray(input.generators) || input.generators.length > 5) throw new Error("Dodaj maksymalnie 5 generatorów.");
    lesson.generators = input.generators.map(normalizeGenerator);
    if (new Set(lesson.generators.map(item => comparableText(item.title))).size !== lesson.generators.length) {
      throw new Error("Nadaj generatorom różne tytuły.");
    }
  }
  if (Object.hasOwn(input, "diagram")) lesson.diagram = normalizeDiagram(input.diagram);
  return lesson;
}

export function checkMaterialText(lesson) {
  const values = [lesson.title, lesson.summary, lesson.body, lesson.task,
    ...lesson.cards.flatMap(card => [card.front, card.back]),
    ...lesson.questions.flatMap(question => [question.prompt, question.explanation, ...(question.options ?? question.answers)]),
    ...lesson.generators.map(generator => generator.title)];
  if (lesson.diagram) {
    values.push(lesson.diagram.root, ...lesson.diagram.branches.flatMap(branch => [branch.title, branch.description, ...branch.examples]));
  }
  const invalid = values.find(value => /<\/?[a-z][^>]*>|\b(?:https?:\/\/|javascript:)|\b(?:TODO|TBD|lorem ipsum)\b|\[(?:uzupełnij|wstaw|placeholder)[^\]]*\]/iu.test(value));
  if (invalid) {
    throw new Error("Usuń HTML, linki lub tekst zastępczy z materiału: " + invalid.slice(0, 65));
  }
  return lesson;
}

export function readLibrary(input, { editorial = true } = {}) {
  onlyFields(input, ["version", "lessons"]);
  if (![1, 2].includes(input.version) || !Array.isArray(input.lessons) || input.lessons.length > maxLibrarySize) {
    throw new Error("To nie jest obsługiwany plik materiałów Powtórki.");
  }
  const lessons = input.lessons.map((lesson, index) => {
    try {
      const normalized = normalizeLesson(lesson);
      return editorial ? checkMaterialText(normalized) : normalized;
    } catch (error) {
      throw new Error(`Lekcja ${index + 1} (${lesson?.id ?? "bez id"}). ${error.message}`, { cause: error });
    }
  });
  if (new Set(lessons.map(lesson => lesson.id)).size !== lessons.length) {
    throw new Error("Każda lekcja w bibliotece musi mieć osobny identyfikator.");
  }
  return lessons;
}

export function mergeByRevision(current, incoming) {
  const byId = new Map(current.map(lesson => [lesson.id, lesson]));
  for (const lesson of incoming) {
    const previous = byId.get(lesson.id);
    if (!previous || previous.updatedAt <= lesson.updatedAt) byId.set(lesson.id, lesson);
  }
  return [...byId.values()];
}

export function shuffled(items, random = Math.random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

export function scoreAnswers(answers) {
  return answers.reduce((score, item) => score + Number(item.correct), 0);
}

async function transformBytes(bytes, stream, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return new Uint8Array(await new Blob(chunks).arrayBuffer());
      length += value.length;
      if (length > limit) throw new Error("Materiał jest za duży do udostępnienia w linku. Użyj pliku JSON.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
}

export async function encodePayload(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  if (bytes.length > 200_000) throw new Error("Materiał jest za duży do udostępnienia w linku. Użyj pliku JSON.");
  const compressed = typeof CompressionStream === "function";
  const packed = compressed ? await transformBytes(bytes, new CompressionStream("gzip"), 24_000) : bytes;
  if (packed.length > 24_000) throw new Error("Materiał jest za duży do udostępnienia w linku. Użyj pliku JSON.");
  const data = btoa(String.fromCharCode(...packed)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  return (compressed ? "g." : "j.") + data;
}

export async function decodePayload(encoded) {
  if (!/^[gj]\.[a-zA-Z0-9_-]{1,32000}$/.test(encoded)) throw new Error("Link do lekcji jest niepełny lub uszkodzony.");
  const bytes = Uint8Array.from(atob(encoded.slice(2).replaceAll("-", "+").replaceAll("_", "/")), value => value.charCodeAt(0));
  const unpacked = encoded.startsWith("g.") ? await transformBytes(bytes, new DecompressionStream("gzip"), 200_000) : bytes;
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(unpacked));
}

export function encodeLesson(lesson) {
  return encodePayload(normalizeLesson(lesson));
}

export async function decodeLesson(encoded) {
  return normalizeLesson(await decodePayload(encoded));
}
