# Changing the user guide

For whoever changes the guide, person or agent. No page of the guide is made from this file.

| Where | What |
|---|---|
| `vi/`, `en/` | One Markdown file per chapter, with the same names in both folders |
| `labels-en.json` | The English meaning of every Vietnamese name that the English guide quotes |
| `changelog.json` | The editions, newest first. The first row is on the cover and in the footer |
| `images/`, `*.pdf`, `guide.lock.json` | Made by the build. Never edit or merge them by hand |

## Commands

- `npm run guide:build` retakes outdated pictures, prints the PDFs and updates the lock. Commit all of it.
  Add `-- --all` to redo everything.
- `npm run guide:check` needs no browser. It says what is outdated, missing or misspelt.

After a build, look at the printed pages that changed: each lesson and the control card must stay on one page.

## Tokens

Never type a name or key from the app: write a token, and the build fills in what the app says today.

| Token | Prints | The id comes from |
|---|---|---|
| `{ui:startStage}` | A label or message | `src/messages.ts` |
| `{stage:5}` | A lesson's name | `src/lessons/stage-ids.ts` |
| `{map:alley}`, `{time:night}`, `{weather:fog}` | A map, a time of day, the weather | `src/ui/condition-labels.ts` |
| `{fail:collision}` | A reason for failing | `src/ui/attempt-summary.ts` |
| `{key:seatbelt}` | The key on the keyboard | `src/input/bindings.ts` |
| `{pad:seatbelt}` | The gamepad's buttons, or the key with "(keyboard)" | the same actions |
| `{wheel:brake}` | The same for a steering wheel set up with a ready-made profile | the same actions |
| `{shot:menu \| The main menu.}` | A picture and its caption, alone on its line. | `tools/guide/shots.mjs` |

- In English a Vietnamese name is followed by its meaning. Add it to `labels-en.json`, with the app's exact text as `vi`:
  `"ui:startStage": { "vi": "Bắt đầu bài học", "en": "Start lesson" }`. A key or button with a Vietnamese
  name needs `"cap:phím mũi tên"` in the same way. Remove entries that nothing uses.
- A message with a gap that the app fills in while it runs, such as `{button}`, cannot be quoted.
- Both languages need the same chapters, the same number of `##` headings and the same pictures in the same order.
- The guide's fonts have Vietnamese, `↑` and `↓`, but not `←`, `→`, `✓`, `≥` or `★`. Use words instead.

## Adding a picture

1. Add an entry to `tools/guide/shots.mjs`. It names a state of the app from `tests/guide/states.ts`; write a new state
   there if none fits.
2. Use `{shot:id | caption}` in the same place in both languages, then build.

## When the app changes

The check asks for every lesson, map, time of day, weather, fail reason, key and group of settings, and for nothing else.
The rest is yours to find:

| You add | Also change |
|---|---|
| A lesson | A `## Bài N:` / `## Lesson N:` page in chapter 8 (one paragraph, then the `lesson-N` picture), its row in the table of difficulty, the sentences that list lessons by number, the drawings in `shots.mjs`, and "nine lessons" |
| A map | A `map-<id>` picture and "Six maps" in chapter 10 |
| A fail reason | "Seven reasons" in chapter 9 |
| A key | Its row in `control-card.md`. The check sees the key, **not** the gamepad and steering wheel columns |
| A setting in an existing group | Chapter 11. **The check does not notice it** |
| A message about a problem | Chapter 13. **The check does not notice it** |

Counts are typed by hand in titles and sentences, in both languages: search for "nine", "chín" and so on.

So are other facts: 15 km/h, 8, 6 and 5 degrees, 15 and 8 seconds, how slippery the road is, distances, car sizes.
When you change a number in the app, search the guide for the old one. `src/test/guide-facts.test.mjs` compares only three
things with the app: the table of difficulty, the time and weather of each lesson, and the keys typed into the steering wheel
column of the control card.

## Near the size limit

Each PDF may have at most 2,097,152 bytes, and the build warns from 95%.

The build already writes the drawing of each printed page shorter, so that it looks the same
(`tools/guide/compact-content.mjs`): the letters of a line in one string, a rounded corner as one curve, a place to
1/200 point. That needs nothing from whoever writes the guide. After a new version of Playwright, look at the sizes the
build prints: what the new Chromium writes differently is left as it is, so a PDF that grows by hundreds of KB with no
new picture means this step has stopped working.

So pictures take most of the space. Crop one more tightly (`crop`), save it smaller (`width: 800`, or 640 for the maps)
or drop one, in `tools/guide/shots.mjs`. Keep them JPEG: a JPEG goes into the PDF byte for byte, while Chromium unpacks
a PNG or WebP and stores it many times larger.
