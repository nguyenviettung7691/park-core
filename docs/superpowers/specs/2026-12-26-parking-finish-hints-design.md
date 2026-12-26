# What still stops a parked car from finishing: design

Approved 2026-12-26 ("Build all three"). Two additions were approved the same day ("keep both additions"): the missing
P, parking brake or engine-off, and the car that stands back to front. The other additions made while building are
marked **Added**.
Issue: https://github.com/nguyenviettung7691/park-core/issues/139

## Intent

A learner who has parked and secured the car is never left with every step ticked, a lesson that does not
finish, and no word about why.

## What the learner sees

**The tick.** *Vào trong ô đỗ* ticks only when the whole car is inside, by the same test as finishing.

**The messages.** While the car stands still in the bay, the step card lists everything that is wrong:

| Problem | Message |
|---|---|
| An end or side is past the line | Đầu xe / Đuôi xe / Bên trái xe / Bên phải xe còn ngoài vạch |
| **Added:** inside the line, but closer to it than the rule allows | Đầu xe / Đuôi xe / Bên trái xe / Bên phải xe còn sát vạch |
| The car is at an angle | Xe còn chéo so với ô |
| **Approved addition:** it faces the wrong way, more than 135 degrees off (instead of the line above) | Xe đang quay ngược đầu so với ô |
| Too close to the kerb (lessons 4, 8, 9) | Xe quá sát lề, cần 15–30 cm |
| Too far from the kerb (lessons 4, 8, 9) | Xe còn xa lề, cần 15–30 cm |
| **Approved addition:** every step is ticked, but P, the parking brake or engine-off is missing | Chuyển về số P / Kéo phanh tay / Tắt động cơ |
| Nothing: the two seconds are running | Giữ yên hai giây |

- They show in all nine lessons, lesson 9 included, during the last step and after every step is ticked.
- "Stands still in the bay" means the middle of the car is in the bay and its speed is below the finishing limit.
- *Giữ yên hai giây* shows only when the finishing rule holds, engine off included, and every step is done. In
  lessons 5, 8 and 9 the hazard lights are part of the last step, so it waits for them too.
- During the last step its check items name a missing P, parking brake, engine-off or hazard-lights-off. Once every step
  is ticked those items are gone, so a learner who starts again to correct the car is told in the messages, in the same
  words. The hazard lights are not among them: the finishing rule does not check them.

## Rules that do not change

What finishes a lesson: the poses, tolerances, 5 cm margin, kerb gap and two seconds. Early steps are still skipped
as soon as the middle of the car is in the bay.

One consequence of the stricter tick: the last step now completes only with the whole car inside. In lessons 5, 8
and 9 the hazard lights must therefore be off at that moment, not at some earlier one with the car half in.

## How it works

- `src/lessons/parking.ts` judges the car's place once. The list of reasons **is** the rule: the place is right when
  the list is empty. `updateParking` and the tick both use it.
- "Past the line" or "close to it" is read from the car's real outline (body and mirrors). The rule itself uses a
  box as wide as the mirrors over the car's whole length, so it can fail a rear corner that is still inside the line.
- `src/lessons/parking-hints.ts` turns the result into hints and steadies them: a new list shows once it has held for
  0.3 s of simulated time, and goes away at once when the car moves off.
- The preview tells the app only when the list changes. The step card keeps the hints in a live region of their own,
  so a new hint is read out alone and an unchanged one is not read again.
- The hints sit in their own block below the steps. Later additions to the card (#140) can add another block.
- In a window no taller than 800 px they take the place of the step's general advice and the pause reminder, so that
  several at once do not push the car status card off the screen.

## Out of scope

Scores, and advice while the car is moving.
