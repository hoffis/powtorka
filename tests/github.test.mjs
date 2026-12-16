import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fetchGitHubPack, githubSettings, lockToken, unlockToken } from "../docs/github.mjs";

const settings = githubSettings("https://github.com/rodzic/zadania-anna", "pakiety/Materiały Anny.json");
const token = "github_pat_" + "x".repeat(30);
const source = await readFile(new URL("../docs/przyklady.json", import.meta.url), "utf8");
const metadata = { private: true, default_branch: "main" };
const revision = "a".repeat(40);
const ref = sha => Response.json({ object: { sha } });

test("pobiera dotychczasowy pakiet z prywatnego repozytorium tylko do odczytu", async () => {
  const calls = [];
  const result = await fetchGitHubPack(settings, token, {
    fetcher: async (url, options) => {
      calls.push({ url, options });
      if (calls.length === 1) return Response.json(metadata);
      if (calls.length === 2) return ref(revision);
      return new Response(source);
    }
  });
  assert.equal(result.records.length, 3);
  assert.equal(result.revision, revision);
  assert.equal(calls[0].url, "https://api.github.com/repos/rodzic/zadania-anna");
  assert.match(calls[1].url, /\/git\/ref\/heads\/main$/);
  assert.equal(calls[2].url, "https://api.github.com/repos/rodzic/zadania-anna/contents/pakiety/Materia%C5%82y%20Anny.json?ref=" + revision);
  assert.equal(calls[2].options.headers.Accept, "application/vnd.github.raw+json");
  for (const { url, options } of calls) {
    assert.equal(url.includes(token), false);
    assert.equal(options.headers.Authorization, "Bearer " + token);
    assert.equal(options.method, "GET");
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
  }
});

test("odrzuca publiczne repozytorium i nie pobiera pliku", async () => {
  let calls = 0;
  await assert.rejects(fetchGitHubPack(settings, token, {
    fetcher: async () => { calls++; return Response.json({ private: false }); }
  }), /prywatne repozytorium/i);
  assert.equal(calls, 1);
  assert.throws(() => githubSettings("https://inna-strona.example/u/repo", ""), /adres repozytorium/);
  assert.throws(() => githubSettings("u/repo", "../inne.json"), /ścieżkę/);
});

test("odświeżenie sprawdza aktualny commit i odrzuca utracony dostęp", async () => {
  const unchanged = await fetchGitHubPack(settings, token, {
    revision,
    fetcher: async url => {
      assert.equal(url.includes("/contents/"), false);
      return url.includes("/git/ref/") ? ref(revision) : Response.json(metadata);
    }
  });
  assert.equal(unchanged, null);
  await assert.rejects(fetchGitHubPack(settings, token, {
    fetcher: async () => new Response(null, { status: 401 })
  }), /odrzucił token/);
});

test("token można zapisać jako zaszyfrowane bajty z niewydobywalnym kluczem", async () => {
  const locked = await lockToken(token);
  assert.equal(locked.key.extractable, false);
  assert.ok(locked.value instanceof ArrayBuffer);
  assert.equal(new TextDecoder().decode(locked.value).includes(token), false);
  assert.equal(await unlockToken(structuredClone(locked)), token);
});

test("można podłączyć nowo założone repozytorium z pustym pakietem", async () => {
  const result = await fetchGitHubPack(settings, token, {
    fetcher: async url => {
      if (url.includes("/git/ref/")) return ref(revision);
      if (url.includes("/contents/")) return Response.json({ kind: "powtorka-private", version: 1, entries: [], assessments: [] });
      return Response.json(metadata);
    }
  });
  assert.deepEqual(result.records, []);
  assert.deepEqual(result.assessments, []);
});

test("odświeża lekcję nawet przy niezmienionym indeksie i czyta wszystkie pliki z jednego commitu", async () => {
  const [lesson] = JSON.parse(source).lessons;
  const index = { kind: "powtorka-library", version: 1, lessons: ["matematyka/ulamki.json"], calendar: ["terminy.json"] };
  const assessment = { id: "test", title: "Test", type: "test", day: "2026-12-18", tags: ["ułamki"], updatedAt: 1 };
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1cAAAAASUVORK5CYII=", "base64");
  const newRevision = "b".repeat(40);
  const result = await fetchGitHubPack(settings, token, {
    revision,
    fetcher: async url => {
      if (url.includes("/git/ref/")) return ref(newRevision);
      if (!url.includes("/contents/")) return Response.json(metadata);
      assert.equal(new URL(url).searchParams.get("ref"), newRevision);
      const file = decodeURIComponent(new URL(url).pathname.split("/contents/")[1]);
      switch (file) {
        case "pakiety/Materiały Anny.json": return Response.json(index);
        case "pakiety/matematyka/ulamki.json": return Response.json({
          lesson: { ...lesson, title: "Zmieniony tytuł" }, photos: [{ name: "Rysunek", path: "zdjecia/rysunek.png" }]
        });
        case "pakiety/matematyka/zdjecia/rysunek.png": return new Response(png);
        case "pakiety/terminy.json": return Response.json({ assessments: [assessment] });
        default: throw new Error(file);
      }
    }
  });
  assert.equal(result.revision, newRevision);
  assert.equal(result.records[0].lesson.title, "Zmieniony tytuł");
  assert.deepEqual(result.assessments, [assessment]);
  assert.deepEqual(Buffer.from(await result.records[0].photos[0].blob.arrayBuffer()), png);
});
