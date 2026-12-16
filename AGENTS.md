# Repository Guidelines

## Project Structure & Module Organization

The static site and its assets live in `docs/`. The main interface is in `app.js` and `style.css`, with calendar views in `calendar-view.mjs`. Shared learning, calendar, and math logic live in `learning.mjs`, `planner.mjs`, and `math.mjs`. Keep browser assets and the original demonstration lessons, `przyklady.json`, inside `docs/`. Place test files in `tests/` and command-line validation in `scripts/`.

## Build, Test, and Development Commands

- `npm ci` installs development tools with Node.js 22.13 or a newer LTS release.
- `npm run dev` starts the Python 3 static server at `http://127.0.0.1:8000/`.
- `npm run check` runs ESLint, Stylelint, material validation, and all tests.
- `npm run lint:materials -- path/to/materials.json` checks a separate import file.

GitHub Pages deploys the explicit file list in `.github/workflows/pages.yml` after validation. Store real lesson files and photos separately in private packages. The app serves static files directly and uses no runtime environment variables.

## Coding Style & Naming Conventions

Use two-space indentation and standard JavaScript modules. Use descriptive English names for code and Polish for interface text and lesson content. Keep imports relative so the app also works below a GitHub Pages repository path. Use stable lowercase ASCII identifiers for lessons and flashcards. Follow `MATERIALY-AI.md` when authoring lesson files.

## Context for Learning Materials

For Polish grade 4 science materials, read [the textbook and curriculum context](materialy-prywatne/kontekst-przyroda-klasa-4.md) in this workspace before drafting. Follow the latest scope supplied by the teacher and use `MATERIALY-AI.md` for the package format. Keep lesson packages, pupil data, and source photos in `materialy-prywatne/` or the designated private materials repository.

## Testing Guidelines

Run `npm test` with Node's built-in test runner. Files use the `*.test.mjs` suffix. Cover changes to answer scoring, material validation, scheduling, and generator algorithms with deterministic test data. Exercise the affected browser flow when changing the interface.

## Commit & Pull Request Guidelines

Use short, imperative commit subjects such as `Add lesson navigation`. Describe the change and how you verified it, link a related issue when available, and include screenshots for visible interface changes.
