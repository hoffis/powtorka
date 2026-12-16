import { maxPackBytes, readPrivateFile } from "./private.mjs";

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

async function githubRequest(path, token, accept, fetcher, etag) {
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
        "X-GitHub-Api-Version": "2026-03-10",
        ...(etag ? { "If-None-Match": etag } : {})
      }
    });
  } catch {
    throw new Error("Nie udało się połączyć z GitHubem. Sprawdź połączenie i spróbuj ponownie.");
  }
  if (etag && response.status === 304) return response;
  if (response.status === 401) throw new Error("GitHub odrzucił token. Sprawdź jego ważność lub zapisz nowy token.");
  if (response.status === 403 || response.status === 429) throw new Error("GitHub odmówił dostępu. Sprawdź uprawnienia tokenu lub spróbuj później.");
  if (response.status === 404) throw new Error("GitHub nie znalazł repozytorium lub pliku. Sprawdź ścieżkę i zakres dostępu tokenu.");
  if (!response.ok) throw new Error("GitHub nie udostępnił pliku. Spróbuj ponownie później.");
  return response;
}

async function readLimitedBody(response) {
  const sizeError = () => new Error("Prywatny pakiet z GitHuba może mieć do 40 MB.");
  if (Number(response.headers.get("Content-Length")) > maxPackBytes) {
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
      if (length > maxPackBytes) throw sizeError();
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function fetchGitHubPack(settings, token, { fetcher = fetch, etag } = {}) {
  checkToken(token);
  const repository = "/repos/" + [settings.owner, settings.repo].map(encodeURIComponent).join("/");
  const metadata = await githubRequest(repository, token, "application/vnd.github+json", fetcher);
  if ((await metadata.json()).private !== true) throw new Error("Wybierz prywatne repozytorium z materiałami.");
  const path = settings.path.split("/").map(encodeURIComponent).join("/");
  const response = await githubRequest(repository + "/contents/" + path, token, "application/vnd.github.raw+json", fetcher, etag);
  if (response.status === 304) return null;
  const pack = await readPrivateFile(await readLimitedBody(response), { allowEmpty: true });
  return { ...pack, etag: response.headers.get("ETag") };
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
