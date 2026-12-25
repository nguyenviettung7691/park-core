# Main menu redesign (#133)

## Why

The menu grew one feature at a time. It repeats the car and input device in three places, mixes free-drive settings
with settings that also apply to lessons, and hides every choice in a plain dropdown. After this change each choice
appears once, sits with the mode it affects, and can be made by looking at it.

For: Vietnamese learners on a desktop browser, 1024 px wide or more, as today.

## Decided by the owner

- Every choice is a visible tile, not a dropdown.
- Layout 1: the three buttons in a bar under the header, and one large map picture with six small ones below it.
- The lesson's own drawing, faded, is the background of its card.
- "Cài đặt" uses the gear icon.
- The selected lesson has no "ĐANG CHỌN" text; its highlight is enough.
- The interface links only to the Vietnamese guide.
- The work is built on PR #129 (user guide) and PR #132 (footer).

## The page, from top to bottom

1. **Header.** Logo and title on the left. On the right, the offline status and "Cài đặt ứng dụng". The "XE" and
   "ĐIỀU KHIỂN" tags go.
2. **Bar.** Lịch sử lượt lái, Trợ giúp and Cài đặt on the left; "Hướng dẫn sử dụng (PDF)" on the right.
3. **Lesson spotlight.** The top left of the drawing shows two tags in the briefing's style: car, and input device. They
   replace "GIAI ĐOẠN ## // …" and the car tag on the right. The large title keeps "Giai đoạn N", because nothing
   else there gives the number.
4. **Lộ trình luyện tập.** Card titles lose "Giai đoạn N — ". Each card has its faded drawing on the right side.
   Titles elsewhere (briefing, history, results, guide) do not change.
5. **Notices.** Storage warnings and "a new version is available" stay above the panels, because they need an action.
   Only the "ready offline" text moves to the header.
6. **Xe và điều khiển**, used by lessons and free drive.
   - Left: the chosen car turning in a painted bay, with a Sedan / CUV switch under it.
   - Right: two tiles, Bàn phím and Tay lái / gamepad, then the device settings and "Xem đầy đủ điều khiển".
7. **Lái tự do**, used by free drive only.
   - Left: a large picture of the chosen map with its name, and six small named pictures.
   - Right: time of day (six icons), weather (six icons), world (three switches with icons), then a large "Bắt đầu".
   - "Lái tự do không mở khóa bài học." sits in the panel's heading row.
   - The notes for indoor maps and maps without obstacles stay beside the setting they explain.
8. **Footer** from #132, without the note that moved into the panel.

## Behaviour

- **Tiles** are standard radio buttons in a labelled group. Tab reaches the group, arrow keys change the choice, and
  focus stays on the choice after the menu redraws. The switches stay checkboxes.
- **"Bắt đầu"** is announced as "Bắt đầu lái tự do", so it is not confused with "Bắt đầu bài học". Both stay disabled
  until a chosen controller is ready.
- **Selected lesson:** screen readers still hear which card is selected.
- **Car preview**
  - It loads after the menu is on screen, and only the chosen car (about 0.5 MB, saved for offline use as today).
  - One canvas lives outside the redrawn menu, so changing a setting does not restart it.
  - It stops when the menu is covered, scrolled out of view or in a hidden tab, and frees its graphics memory before a
    drive loads.
  - It stands still with reduced motion.
  - If 3D is unavailable or the model does not load, a still picture of the car takes its place. No error appears.
  - A tab that an update has outdated does not load models, as today.
- **The device list** stays a dropdown, because controller names are long and vary. Input controls in Settings and the
  pause menu keep their current form.

## Pictures

- Six map pictures and two still car pictures are files in `public/assets/menu/`, saved for offline use. The target is
  at most 60 KB each.
- `npm run menu:pictures` takes them from the real models. It records the hash of each model file, and a unit test fails
  when a model has changed but its picture has not been retaken.
- The basement picture shows today's map until #130 is merged. After that, any PR that changes a map must also retake
  its picture. This includes #130 and the four-maps work if this lands first.

## User guide

- The English link goes from the menu and from the Trợ giúp popup. The English PDF stays in the repository and on the
  site, linked from the README.
- The English PDF is no longer saved for offline use, which cuts up to 2 MB from the offline download.
- Chapters 3, 10 and 12, and any other text that describes the old menu, are updated in both languages. The affected
  pictures and both PDFs are rebuilt in the same PR.

## Not included

- Lesson content, unlocking, saved data, the briefing and the HUD.
- A layout for phones or windows under 1024 px.
- New colours or fonts: the existing design system is kept.

## Approaches considered

| Question | Chosen | Not chosen |
|---|---|---|
| How to choose | Visible tiles: one click, everything in view; a taller page | Picture dropdowns: compact, but choices stay hidden and take two clicks |
| Layout | 1: buttons on top, one large map | 2: buttons at the bottom, six equal maps; easier to compare, but the buttons are far down a longer page |
| Card background | Drawing: shows the manoeuvre, never goes out of date | 3D scene: closer to a screenshot, but the three garage lessons look alike |
| Base | #129 and #132 now; the PR shows their commits until they are merged | Wait for the merges; or start from `main` and resolve conflicts later |

## Done when

- All six points of #133 are visible in the running app, with the changes above.
- The menu works by keyboard alone, and with 3D unavailable.
- Unit tests, the type check, the build, the mapped browser specs and the production (offline) specs pass. The PR gets
  the `full-tests` label, because many specs start from this menu.
- `npm run guide:check` passes.
- The PR shows screenshots of the new menu and says to merge #129 and #132 first.

## Left to the builder

File split, class names, exact sizes and timing, camera angles for the pictures, and the order of the work.
