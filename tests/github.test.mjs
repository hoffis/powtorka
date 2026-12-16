import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fetchGitHubPack, githubSettings, lockToken, unlockToken } from "../docs/github.mjs";

const settings = githubSettings("https://github.com/rodzic/zadania-anna", "pakiety/Materiały Anny.json");
const token = "github_pat_" + "x".repeat(30);
const source = await readFile(new URL("../docs/przyklady.json", import.meta.url), "utf8");

test("pobiera prywatny plik z GitHuba przez dwa zapytania tylko do odczytu", async () => {
  const calls = [];
  const result = await fetchGitHubPack(settings, token, {
    fetcher: async (url, options) => {
      calls.push({ url, options });
      return calls.length === 1 ? Response.json({ private: true }) : new Response(source, { headers: { ETag: '"v1"' } });
    }
  });
  assert.equal(result.records.length, 3);
  assert.equal(result.etag, '"v1"');
  assert.equal(calls[0].url, "https://api.github.com/repos/rodzic/zadania-anna");
  assert.equal(calls[1].url, "https://api.github.com/repos/rodzic/zadania-anna/contents/pakiety/Materia%C5%82y%20Anny.json");
  assert.equal(calls[1].options.headers.Accept, "application/vnd.github.raw+json");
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

test("odświeżenie respektuje ETag i odrzuca utracony dostęp", async () => {
  const etag = '"v1"';
  const unchanged = await fetchGitHubPack(settings, token, {
    etag,
    fetcher: async (url, options) => {
      if (!url.includes("/contents/")) return Response.json({ private: true });
      assert.equal(options.headers["If-None-Match"], etag);
      return new Response(null, { status: 304 });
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
    fetcher: async url => url.includes("/contents/")
      ? Response.json({ kind: "powtorka-private", version: 1, entries: [], assessments: [] })
      : Response.json({ private: true })
  });
  assert.deepEqual(result.records, []);
  assert.deepEqual(result.assessments, []);
});
