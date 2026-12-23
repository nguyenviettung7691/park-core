# User guide manual (#3)

Marks used below: **[Owner]** = decided by the repository owner. **[Call]** = the author's proposal,
open to correction.

## Intent

Park-Core has nine lessons, six maps, weather, two cars, three kinds of input device and many
settings. The only help inside the app is a short popup: the controls, two notices and a tutorial
replay. Learners need one friendly document that shows everything the app can do and how to do it.

**[Call]** The reader is a learner practising alone, with no technical or driving-school background.

## Goals

- A complete, friendly user guide as PDF: Vietnamese (main) and English. **[Owner]**
- Source text, pictures and PDFs live in `docs`. **[Owner]**
- It opens from a menu item in the game. **[Owner]**
- The PR that changes a feature also updates the guide. **[Owner]**
- Every picture shows the current version. Outdated pictures in the repository are retaken or
  removed. **[Owner]**

## Non-goals

- Translating the app. The interface stays Vietnamese.
- A web version of the guide, or an in-game reader. **[Owner: PDFs only]**
- Video, narration, or a Word/Google Docs version.
- Phone layouts. The app needs a screen at least 1024 px wide (#110).
- Rewriting the technical documents (#6).

## Anti-goals

- A guide that reads like a specification or a list of settings.
- A guide that claims driving-instructor approval or real-world training value.
- A check so noisy that people learn to ignore it.
- English readers searching for an English button that does not exist on screen.

## Approaches

| | Trade-off | Decision |
|---|---|---|
| **A. PDFs only**, printed from text files in `docs` by one command | Best for printing and sharing, least to maintain. Reads like a document, not part of the game. | **Chosen [Owner]** |
| B. A guide page in the app's style, plus PDFs printed from it | Direct links to topics and a smaller offline download, but a second layout to design and test. | Not chosen |
| C. Word or Canva, exported to PDF | Free layout, but pictures are retaken by hand and nothing can check them. | Ruled out |
| D. PDFs built only at release | Always fresh, but they would not be in `docs` or visible in a PR. | Ruled out |

## What the reader gets

Two A4 PDFs with the same chapters and pictures, about 30–40 pages each **[Call]**:

- `docs/guide/park-core-huong-dan-su-dung.pdf` (Vietnamese)
- `docs/guide/park-core-user-guide-en.pdf` (English)

Light pages that print well, in the app's fonts and purple accent, with dark app screenshots.
Clickable contents, PDF bookmarks, page numbers, selectable text. **[Call]**

```
┌──────────────────────────────────────────────┐
│ 5  Màn hình khi lái                          │
│ Mọi thứ bạn cần nhìn đều ở bốn góc màn hình. │
│ ┌──────────────────────────────────────────┐ │
│ │ ①                                     ②  │ │
│ │        (current screenshot)              │ │
│ │ ③                                        │ │
│ │ ④                                        │ │
│ └──────────────────────────────────────────┘ │
│ ① Bước của bài học   ② Cài đặt nhanh         │
│ ③ Cảm biến           ④ Tốc độ, cần số, đèn   │
│ Mẹo: nhấn [R] để ẩn hoặc hiện cảm biến.      │
│ Ấn bản 1 · 23/12/2026                   12   │
└──────────────────────────────────────────────┘
```

### Chapters **[Call]**

| # | Chapter | Covers |
|---|---|---|
| 1 | Welcome | What Park-Core is, what you need (screen, browser with WebGL2), prototype limits |
| 2 | Your first drive | Onboarding, then lesson 1 from start to parked, in numbered steps |
| 3 | Main menu | Every part of the menu, choosing a car, lesson states |
| 4 | Controls | Keyboard, gamepad and wheel; the gear gate; choosing a device, controller profiles, manual calibration, reconnecting |
| 5 | Driving screen | Step card and checklist, sensors, speed/gear/lamp card, quick settings, hints, pause panel |
| 6 | Seeing around the car | Inside and chase views, looking around, mirrors and adjusting them, 360° camera, path estimate |
| 7 | Car systems | Seat belt, ignition, parking brake, indicators, hazard lights, headlights, wipers, dashboard lamps |
| 8 | Lessons | How lessons work: briefing, observation checks, confirming a step, unlocking, three difficulty levels. Then one page per lesson (1–9): diagram, goal, time and weather, steps, common mistakes |
| 9 | Results and history | Pass and fail recaps, each fail reason with its advice, details, history, clearing it |
| 10 | Free drive | Six maps, six times of day, six weathers and their effects, people/cars/obstacles switches, how traffic behaves, collisions |
| 11 | Settings | View and seat, graphics, performance measurement, sound, controller rumble, input |
| 12 | Offline, install, updates | Offline status, installing, updating, what is saved on the device and how to reset it |
| 13 | Troubleshooting | Each message a learner can meet, and what to do |
| – | One-page control card | Printable: every action on keyboard, gamepad and wheel |
| – | What's new | Edition number, date, change, ticket |

Each topic follows one pattern: what it is for, how to do it in numbered steps, one tip. Sentences are
short, and keys are drawn as keycaps.

**English guide.** Screenshots stay Vietnamese. Each button is named as on screen with its meaning:
**Bắt đầu bài học** (Start lesson).

**Editions.** The app has no version number in use (`package.json` has always said 0.1.0). The guide
has its own edition number and date, taken from the top row of "What's new". A PR that changes what a
learner sees adds a row. **[Call]**

## In the game **[Call]**

```
[ Lái tự do               › ] [ Lịch sử lượt lái    › ]
[ Trợ giúp                › ] [ Cài đặt             › ]
[ Hướng dẫn sử dụng (PDF) ↗ ] [ English guide (PDF) ↗ ]
```

- The main menu gets a **Hướng dẫn sử dụng (PDF)** item that opens the Vietnamese guide in a new tab, with
  **English guide (PDF)** beside it.
- The Help popup gets the same two links. Help also opens from the pause panel, so the guide is
  reachable mid-drive while the car stays paused.
- They are normal links, so no app state changes. The popup's keyboard focus loop (`trapFocus` in
  `src/ui/popup-frame.ts`) ignores links today and must include them.
- Both guides work offline. The build copies them to `/guide/` and adds them to the saved files.
- A browser without a PDF viewer downloads the file instead; that is acceptable.

**Size limit:** 2 MB (2,097,152 bytes) per PDF. This is also the largest file the offline tool saves by
default. The offline download grows from about 6.7 MB to at most about 10.7 MB. A trial PDF with 44
screenshots was 2.8 MB, so the guide uses about 40 pictures, most of them cropped or at reduced size.

## How it is made

```
docs/guide/
  vi/*.md  en/*.md          chapter text, same file names in both languages
  labels-en.json            English meaning of each app label used
  changelog.json            "What's new" rows in both languages
  guide.css                 page design
  images/*.jpg              screenshots, made by the command
  guide.lock.json           fingerprints for the freshness check
  LICENSE                   text MIT, artwork pictures CC BY-NC 4.0
  *.pdf                     the two guides
```

- **Names come from the app.** Text refers to labels and keys by code, for example
  `{ui:startStage}` and `{key:seatbelt}`, filled from `src/messages.ts` and
  `src/input/bindings.ts`. Renaming a button updates the guide; removing one fails the build.
- **`npm run guide:build`** starts the app, retakes screenshots whose sources changed, prints the
  PDFs whose contents changed with Playwright's Chromium and updates the fingerprints. `--all` retakes everything, and
  `--channel chrome` uses installed Chrome, as `icons:generate` does.
- **Screenshots are scripted.** Each one lists the state to reach (map, time, weather, screen), an
  optional crop, numbered markers placed on named elements, and the source folders it depends on.
  The success recap reuses the existing test driver to complete lesson 1.
- **No needless changes.** A retaken picture that looks the same keeps the old file. Randomness is
  seeded during capture. A trial on this project gave identical driving pictures twice, about 3 s each.
- **One new development package**, `marked`, turns the text into pages. Nothing is added to the app
  itself. **[Call]**

### Freshness check: `npm run guide:check`

It needs no browser and runs in CI on every PR. It fails, naming the cause and the fix, when:

1. a screenshot or PDF is older than the sources it depends on;
2. the text names a label or key that the app no longer has;
3. an English meaning belongs to a Vietnamese label that has since changed;
4. the two languages differ in chapters, sections or pictures;
5. **something in the app is missing from the guide**: every lesson, map, time, weather, control,
   fail reason and settings group must be mentioned in both languages;
6. a PDF is over the size limit, or a picture is not used.

Rule 1 compares file fingerprints, so even an internal clean-up of a screen's code asks for a rebuild.
That is deliberate: the command is quick, and when nothing looks different it only updates
`guide.lock.json`. Test files never count as sources. **[Call]**

On `main` the check only warns. Two PRs can each pass and still combine into a stale guide, and that
must not block a deployment. The next PR that touches the app then has to rebuild.

The check cannot judge wording. A behaviour change with no new label still needs its author to
update the text, so `AGENTS.md` gets a short rule about it.

## Screenshot clean-up (moved to #6)

**[Owner]** On 2026-12-23 this part moved to #6. The table records what was agreed here.

| Pictures | Action |
|---|---|
| 28 files used nowhere in the repository (about 14.2 MB) | Delete. Old PRs link to fixed commits or their own branches, not to `main`. |
| `README.md` pictures | Compare each with the app. Replace outdated ones with guide pictures. Known outdated: menu (5 lessons, now 9), driving HUD, chase view, recap, night headlights. Remove near-duplicates. |
| `docs/phase-8-asset-catalog.md` pictures | Compare with the current cars, which gained wipers in #118. Retake those that differ, with no change to the artwork. |
| Pictures in dated plans and the Phase 7 record | Keep as history. **[Call]** |

The README gains links to both guides.

## Constraints

- Existing stack and hosting: TypeScript, Vite, Playwright, GitHub Pages. No server.
- `tests/production/precache.spec.ts` requires every built file to be saved offline or listed as
  excluded, so the PDFs must be added to the offline file patterns.
- Interface text goes in `src/messages.ts`, and new controls work by keyboard.
- Pictures show CC BY-NC 4.0 artwork, so each PDF carries the attribution line.
- Automated checks do not replace reading: the owner reviews the Vietnamese and English text.

## Delivery **[Call]**

Three PRs, in order:

1. **Guide tooling and a sample.** Command, check (warning only), page design and chapters 1 and 5 in both
   languages. **The owner approves the look before the rest is written.**
2. **Full guide and menu item.** All chapters, the links in the game, offline support, and the check
   made required on PRs.
3. **Screenshot clean-up.** README, asset catalogue and unused files. Moved to #6, so the second PR closes #3.

#117 will rename one map and rework all six, in three parts. Whichever lands second updates the guide pictures;
neither blocks the other.

## Acceptance criteria

- [ ] Both PDFs exist in `docs/guide`, each at most 2 MB, with contents, bookmarks and selectable
      Vietnamese text.
- [ ] Every lesson, map, time, weather, control, fail reason and settings group is in both guides.
- [ ] Every picture was taken from the current app.
- [ ] The main menu and Help open both guides in a new tab, by mouse and keyboard, and also offline.
- [ ] Opening the guide from a paused drive leaves the drive paused and intact.
- [ ] Renaming a label without rebuilding fails the check, and rebuilding fixes it.
- [ ] Adding a map or lesson without documenting it fails the check.
- [ ] No unused picture remains in `docs/guide/images`. (The README and `docs/images` are now part of #6.)
- [ ] The owner has read and approved both languages.

## Known limits

- A PR that visibly changes many screens adds up to about 4 MB of PDFs, plus pictures, to the
  repository history.
- Two open PRs that both rebuild the PDFs will conflict. The fix is to merge `main` and run the
  command again.
- An update to the 3D library that changes rendering is not detected. Run `guide:build --all` after one.

## Left to the builder

Module layout under `tools/guide`, the exact picture list and crops, the similarity threshold,
page styling within the approved sample, and test placement.
