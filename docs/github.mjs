import { maxPackBytes, readPrivateFile } from "./private.mjs?v=3";

const api = "https://api.github.com";
const storeName = "github";
const active = "active";

export function githubSettings(repository, filename) {
  const match = /^(?:https:\/\/github\.com\/)?([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,100})\/?$/i.exec(repository.trim());
  if (!match || [".", ".."].includes(match[2])) throw new Error("Wpisz adres repozytorium lub nazwę w formacie właściciel/repozytorium.");
  const path = filename.trim() || "materialy-prywatne.powtorka.json";
  if (path.length > 240 || !path.toLowerCase().endsWith(".json") ||
      path.split("/").some(part => !part || part === "." || part === ".." || /[\p{Cc}\\?#]/u.test(part))) {
    throw new Error("Podaj ścieżkę pliku JSON względem katalogu głównego repozytorium.");
  }
  return { owner: match[1], repo: match[2], path };
}

function checkToken(token) {
  if (!/^github_pat_[a-zA-Z0-9_]{20,250}$/.test(token)) {
    throw new Error("Wprowadź token GitHub typu fine-grained.");
  }
}

async function githubRequest(path, token, accept, fetcher) {
  let response;
  try {
    response = await fetcher(api + path, {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
      headers: {
        Accept: accept,
        Authorization: "Bearer " + token,
        "X-GitHub-Api-Version": "2026-03-10"
      }
    });
  } catch {
    throw new Error("Nie udało się połączyć z GitHubem. Sprawdź połączenie i spróbuj ponownie.");
  }
  if (response.status === 401) throw new Error("GitHub odrzucił token. Sprawdź jego ważność lub zapisz nowy token.");
  if (response.status === 403 || response.status === 429) throw new Error("GitHub odmówił dostępu. Sprawdź uprawnienia tokenu lub spróbuj później.");
  if (response.status === 404) throw new Error("GitHub nie znalazł repozytorium lub pliku. Sprawdź ścieżkę i zakres dostępu tokenu.");
  if (!response.ok) throw new Error("GitHub nie udostępnił pliku. Spróbuj ponownie później.");
  return response;
}

async function readLimitedBody(response, limit) {
  const sizeError = () => new Error("Plik z GitHuba przekracza dozwolony rozmiar.");
  if (Number(response.headers.get("Content-Length")) > limit) {
    await response.body?.cancel();
    throw sizeError();
  }
  if (!response.body) throw new Error("GitHub zwrócił pustą odpowiedź.");
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return new Blob(chunks);
      length += value.byteLength;
      if (length > limit) throw sizeError();
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function encodePath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

export async function fetchGitHubPack(settings, token, { fetcher = fetch, revision: previousRevision } = {}) {
  checkToken(token);
  const repository = "/repos/" + encodePath(settings.owner + "/" + settings.repo);
  const metadata = await (await githubRequest(repository, token, "application/vnd.github+json", fetcher)).json();
  if (metadata.private !== true) throw new Error("Wybierz prywatne repozytorium z materiałami.");
  if (typeof metadata.default_branch !== "string" || !metadata.default_branch) throw new Error("Repozytorium nie ma domyślnej gałęzi.");
  const ref = await githubRequest(repository + "/git/ref/heads/" + encodePath(metadata.default_branch), token, "application/vnd.github+json", fetcher);
  const revision = (await ref.json()).object?.sha;
  if (typeof revision !== "string" || !/^[a-f0-9]{40}$/.test(revision)) throw new Error("Nie udało się odczytać wersji biblioteki.");
  if (revision === previousRevision) return null;

  async function read(path, limit) {
    const url = repository + "/contents/" + encodePath(path) + "?ref=" + revision;
    return readLimitedBody(await githubRequest(url, token, "application/vnd.github.raw+json", fetcher), limit);
  }
  const base = settings.path.slice(0, settings.path.lastIndexOf("/") + 1);
  const pack = await readPrivateFile(await read(settings.path, maxPackBytes), {
    allowEmpty: true, readEntry: (path, limit) => read(base + path, limit)
  });
  return { ...pack, revision };
}

export async function lockToken(token) {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const value = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(token));
  return { key, iv, value };
}

export async function unlockToken({ key, iv, value }) {
  const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, value);
  return new TextDecoder().decode(bytes);
}

export function loadGitHubSource(database) {
  return new Promise((resolve, reject) => {
    const request = database.transaction(storeName).objectStore(storeName).get(active);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function saveGitHubSource(database, source, expected) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    const store = transaction.objectStore(storeName);
    const current = store.get(active);
    let stale = false;
    current.onsuccess = () => {
      stale = expected && current.result?.id !== expected;
      if (stale) transaction.abort();
      else if (source) store.put(source, active);
      else store.delete(active);
    };
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(stale
      ? new Error("Ustawienia zmieniły się w innej karcie. Odśwież stronę.")
      : transaction.error ?? new Error("Przeglądarka przerwała zapis połączenia z GitHubem."));
  });
}
