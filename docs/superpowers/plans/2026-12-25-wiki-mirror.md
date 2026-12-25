# Wiki Mirror Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every document in the repository also appears in the GitHub wiki, in the same folders, and stays current.

**Architecture:** A pure function turns the repository's files into the wiki's files and lists every link that would break. A small command writes them to a folder. A workflow runs the command on `main` and pushes the result to the wiki.

**Tech Stack:** Node built-ins, Vitest, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-25-wiki-mirror-design.md` (issue #6)

## Global Constraints

- No new dependency. No stored secret: the workflow uses its own token, with write access in that job only.
- Nothing is pushed to the wiki except by the workflow on `main`.
- The text of a document is not changed, except its links and the note at the end.
- Text inside code blocks and inline code is copied exactly.

## Review Focus

- A link example inside code must stay as written.
- A picture inside a link (the README badges) must have both addresses handled.
- A document deleted from the repository must disappear from the wiki.
- Two documents with the same file name must fail, not overwrite each other.
- A link form the converter does not understand must fail, not pass silently.

### Task 1: Converter and command

**Files:**
- Create: `tools/wiki-pages.mjs`
- Test: `src/test/wiki-pages.test.mjs`

**Interfaces:**
- Produces: `buildWiki({ files, read, repo }): { pages: Map<string, string>, copies: string[], problems: string[] }`. `files` are the repository's tracked paths, `read(path)` returns text, `repo` is `owner/name`. `pages` maps wiki path to text; `copies` are files copied unchanged.
- Produces: `node tools/wiki-pages.mjs <empty folder>`; it exits 1 and writes nothing when there are problems or the folder holds anything besides `.git`.

- [ ] **Step 1:** Write tests: page paths and `Home.md`; excluded AI files; links to pages, anchors, `README.md`, pictures, licence, other files and folders; web links untouched; code untouched; badge in a link; note at the end; sidebar tree; every problem kind (missing file, missing heading, same page name, unsupported link form, name with a forbidden character); the command writing and refusing; and the repository's own documents giving no problems.
- [ ] **Step 2:** Run `npx vitest run src/test/wiki-pages.test.mjs`. Expected: FAIL, the module does not exist.
- [ ] **Step 3:** Write `tools/wiki-pages.mjs`.
- [ ] **Step 4:** Run the same command. Expected: PASS.

### Task 2: Workflow and documents

**Files:**
- Create: `.github/workflows/wiki.yml`
- Modify: `docs/development.md`, `docs/superpowers/specs/2026-12-23-organize-documents-design.md`

- [ ] **Step 1:** Write the workflow: on a push to `main` that changes `README.md`, `docs/**`, `tools/wiki-pages.mjs` or the workflow, and by hand on `main` only. It checks out the repository and its wiki, empties the wiki folder, runs the command, and commits and pushes only when something changed. One run at a time.
- [ ] **Step 2:** Run the workflow's shell steps here against a local copy of the real wiki, without pushing to GitHub: first sync, second sync with no change, and a sync after a document is deleted.
- [ ] **Step 3:** Add a "Wiki" section to `docs/development.md`, and link the new design from the old one.
- [ ] **Step 4:** Run `npm test`, `npm run typecheck` and the link check. Expected: all pass.
- [ ] **Step 5:** Commit, push, and update the pull request and issue #6.
