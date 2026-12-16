import { maxImportBytes, maxLibrarySize, readLibrary } from "./learning.mjs";
import { normalizeStudyPlan, readPlan } from "./planner.mjs";

const kind = "powtorka-private";
const storeName = "lessons";
export const maxPhotos = 8;
const maxPhotoBytes = 5 * 1024 * 1024;
export const maxPackBytes = 40 * 1024 * 1024;
const signatures = {
  "image/jpeg": bytes => bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
  "image/png": bytes => bytes.slice(0, 8).join(",") === "137,80,78,71,13,10,26,10",
  "image/webp": bytes => String.fromCharCode(...bytes.slice(0, 4), ...bytes.slice(8, 12)) === "RIFFWEBP"
};

function requirePhotoSize(size) {
  if (!size || size > maxPhotoBytes) throw new Error("Zdjęcie musi mieć do 5 MB.");
}

function photo(name, mime, bytes) {
  if (!Object.hasOwn(signatures, mime) || !signatures[mime](bytes)) {
    throw new Error("Wybierz prawidłowe zdjęcie JPG, PNG lub WebP.");
  }
  if (typeof name !== "string" || !name.trim()) throw new Error("Zdjęcie potrzebuje nazwy.");
  requirePhotoSize(bytes.byteLength);
  return { name: name.trim().slice(0, 140), blob: new Blob([bytes], { type: mime }) };
}

export async function readPhoto(file) {
  requirePhotoSize(file.size);
  return photo(file.name, file.type, new Uint8Array(await file.arrayBuffer()));
}

function decodePhoto(input) {
  if (!input || typeof input.data !== "string" || input.data.length > Math.ceil(maxPhotoBytes / 3) * 4 ||
      input.data.length % 4 !== 0 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(input.data)) {
    throw new Error("Nieprawidłowe dane zdjęcia w pakiecie.");
  }
  const bytes = Uint8Array.from(atob(input.data), character => character.charCodeAt(0));
  return photo(input.name, input.mime, bytes);
}

async function encodePhoto({ name, blob }) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return { name, mime: blob.type, data: btoa(binary) };
}

function readAssessments(assessments) {
  if (!Array.isArray(assessments)) throw new Error("Pakiet ma nieprawidłową listę terminów.");
  return assessments.length ? readPlan({ kind: "powtorka-plan", version: 1, assessments, lessons: [] }).assessments : [];
}

function readStudyPlans(input = []) {
  if (!Array.isArray(input) || input.length > maxLibrarySize) throw new Error("Pakiet ma nieprawidłową listę planów nauki.");
  const plans = input.map(normalizeStudyPlan);
  if (new Set(plans.map(plan => plan.id)).size !== plans.length) throw new Error("Powtórzony plan nauki w pakiecie.");
  return plans;
}

export async function privatePackage(records, assessments = [], studyPlans = []) {
  const images = records.flatMap(record => record.photos ?? []);
  if (images.reduce((bytes, image) => bytes + image.blob.size, 0) > maxPackBytes * 0.75) {
    throw new Error("Pakiet jest za duży. Pobierz lekcje w osobnych plikach.");
  }
  const entries = [];
  for (const record of records) {
    const photos = await Promise.all((record.photos ?? []).map(encodePhoto));
    entries.push({ lesson: record.lesson, photos });
  }
  const payload = JSON.stringify({ kind, version: 1, entries, assessments, ...(studyPlans.length ? { studyPlans } : {}) });
  if (new Blob([payload]).size > maxPackBytes) throw new Error("Pakiet jest za duży. Pobierz lekcje w osobnych plikach.");
  return payload;
}

export function recordsFor(lessons) {
  return lessons.map(lesson => ({ lesson }));
}

export async function readPrivateFile(file, { allowEmpty = false } = {}) {
  if (file.size > maxPackBytes) throw new Error("Prywatny pakiet może mieć do 40 MB.");
  const data = JSON.parse(await file.text());
  if (data?.kind !== kind) {
    if (file.size > maxImportBytes) throw new Error("Plik z samym tekstem może mieć do 2 MB.");
    if (data?.kind === "powtorka-plan") {
      const plan = readPlan(data);
      return { records: recordsFor(plan.lessons), assessments: plan.assessments, studyPlans: [] };
    }
    const lessons = readLibrary(data);
    if (!allowEmpty && !lessons.length) throw new Error("Plik nie zawiera lekcji.");
    return { records: recordsFor(lessons), assessments: [], studyPlans: [] };
  }
  if (data.version !== 1 || !Array.isArray(data.entries) || data.entries.length > maxLibrarySize ||
      Object.keys(data).some(key => !["kind", "version", "entries", "assessments", "studyPlans"].includes(key))) {
    throw new Error("To nie jest obsługiwany prywatny pakiet Powtórki.");
  }
  const assessments = readAssessments(data.assessments);
  const studyPlans = readStudyPlans(data.studyPlans);
  if (!allowEmpty && !assessments.length && !data.entries.length && !studyPlans.length) {
    throw new Error("Pakiet nie zawiera lekcji, terminów ani planów nauki.");
  }
  const lessons = readLibrary({ version: 2, lessons: data.entries.map(entry => entry?.lesson) });
  const records = data.entries.map((entry, index) => {
    if (!Array.isArray(entry.photos) || entry.photos.length > maxPhotos ||
        Object.keys(entry).some(key => !["lesson", "photos"].includes(key))) throw new Error("Lekcja może mieć do 8 zdjęć.");
    return { lesson: lessons[index], photos: entry.photos.map(decodePhoto) };
  });
  return { records, assessments, studyPlans };
}

export function mergePrivateRecords(current, incoming) {
  const records = new Map(current.map(record => [record.lesson.id, record]));
  addNewerRecords(records, incoming);
  if (records.size > maxLibrarySize) throw new Error("Prywatna biblioteka może zawierać do 250 lekcji.");
  return [...records.values()];
}

function addNewerRecords(records, incoming) {
  for (const entry of incoming) {
    const old = records.get(entry.lesson.id);
    if (!old || old.lesson.updatedAt <= entry.lesson.updatedAt) {
      records.set(entry.lesson.id, { lesson: entry.lesson, photos: entry.photos ?? old?.photos ?? [] });
    }
  }
}

export function libraryRecords(published, remote, local) {
  const privateRecords = new Map();
  addNewerRecords(privateRecords, remote);
  addNewerRecords(privateRecords, local);
  return new Map([...recordsFor(published).map(record => [record.lesson.id, record]), ...privateRecords]);
}

export function openPrivateLibrary(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 2);
    request.onupgradeneeded = event => {
      if (event.oldVersion < 1) request.result.createObjectStore(storeName, { keyPath: "lesson.id" });
      request.result.createObjectStore("github");
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
}

export function loadPrivateRecords(database) {
  return new Promise((resolve, reject) => {
    const request = database.transaction(storeName).objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function savePrivateRecords(database, incoming) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    const store = transaction.objectStore(storeName);
    const request = store.getAll();
    let result;
    let failure;
    request.onsuccess = () => {
      try {
        result = mergePrivateRecords(request.result, incoming);
        const affected = new Set(incoming.map(record => record.lesson.id));
        for (const record of result) {
          if (affected.has(record.lesson.id)) store.put(record);
        }
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error("Zapis lekcji został przerwany."));
  });
}
