# When to steer, said inside the lesson: design

Approved by the owner 2026-12-26. What was settled while building is marked **Settled**.
Issue: https://github.com/nguyenviettung7691/park-core/issues/140

## Intent

A beginner in lessons 1 to 4 does not have to remember the guide: the step card says what to do now and what to watch
for, one cue at a time, and leads them back when they are late.

## What the learner sees

One highlighted block on the step card, two short lines: **what to do**, and **what to watch for**, which is where
the next cue comes. Example: *Đánh hết lái sang phải / Giữ tới khi xe chéo khoảng 35° so với lề*.

- Lessons 1 to 4, in both cars, from the moment the last step is reached (gear in, parking brake off).
- A cue follows where the car is and how it is turned. No cue waits for, or goes away after, a time.
- On unless the learner turns it off: *Cài đặt › Góc nhìn › Góc nhìn & ghế lái › Nhắc đánh lái (bài 1 đến 4)*. A save without the setting means on.
- A cue never names a key, so it reads the same on a keyboard, a gamepad and a wheel.
- A missed cue never fails the lesson. No finishing, failure or observation rule and no tolerance changes.

## The method the cues teach

Lessons 1 and 2: keep the wheel straight; steer lightly when the car is off its line.

**Settled:** lessons 3 and 4 use the S in three parts: full lock towards the bay, wheel straight, full lock back. The
guide taught two parts, going from one full lock straight to the other at 40 or 45 degrees. Both land in the bay when done
on time. Driven on the real vehicle physics, the two-part S gives the learner no room to be late: turning back 0.6 s late
in lesson 4 ends the drive (`out-of-bounds`) in both cars, and each second moves the car about 0.8 m sideways. With the
wheel straight in between, the car no longer turns while the learner reads the next cue. The guide changes to match.

**Settled, what to watch for:** chosen from pictures of the moment each cue ends, in both cars, and measured on the
drives that make up the sweep. One wording is true in both cars, so no cue is per car.

| Moment | The words | Seen or measured, both cars |
|---|---|---|
| Lesson 3, first turn ends | about 30° to the road | the car ends up at 28° to 35° |
| Lesson 4, first turn ends | about 35° to the kerb | the car ends up at 33° to 40°; 45° is never reached |
| Lesson 3, turn back | the front of the car is in the bay | 0.1 m to 3 m inside, as the learner acts |
| Lesson 4, turn back | the right mirror covers the tail of the car in front | mirror at 59° to the right, tail within 10° of it |

`steering-cues.sweep.test.ts` holds the words to this. From the chase view the right mirror is not seen; the next cue
still comes at the right moment.

Correcting a car that is not in place, one move at a time, always from a standstill to a standstill:

| The car | What the cues ask |
|---|---|
| Fits if it rolls on | Roll straight until the whole car is in the bay |
| Can get there in a few moves | The clear way with the fewest: turn, roll straight, turn parallel, roll on |
| Would need more moves than coming in again | Back to where the lesson starts, and enter again |
| Can do neither in one go | The one move after which it can |

**Settled:** a correction names no angle in degrees. A learner who brakes late is stopped early on purpose, so the car
would not be at that angle. Where the end of a move looks like nothing in particular, the card says *Lăn chậm tới khi
có lời nhắc dừng*.

## Which cue, exactly

`src/lessons/steering-cues.ts` is a pure function: the plan so far, the car and the bay in, the next plan out. A plan is a
gear, a phase (towards the line, straight across, back to parallel, roll, stop) and whether this is a careful correction.
The next phase begins where the turn back would end on the line if this learner acted on it now.

- **The learner's own pace.** How long they take to brake after a "stop" and to turn the wheel is measured (0.2 to 3.2 s;
  0.5 s until known), and every cue comes that much earlier. So is how far they turn it for "all the way" and "lightly".
- **Not looking is not slow.** A "stop" that goes unanswered for longer than 3.2 s was not seen, so it says nothing about
  this learner's pace; twice running, it does. One quick answer after a late one brings the measured time down to at most
  twice the quick one. Otherwise a learner who once looked away is stopped far too early from then on.
- **Slow readers.** Who takes more than 1.2 s to turn the wheel is stopped before every turn: at 0.8 m/s the car would
  be past the place before they act. No move is shorter than what they roll before they brake. Until they have braked
  once, they are taken to be as slow at that.
- **Standing still.** A car that stands keeps its cue for as long as the learner reads. A learner may hold the brake to
  read each new cue, and then go on.
- **Not in circles.** A move that was asked for from the same place before costs more, so another way is tried. Coming in again
  is priced at what it takes this learner, and a car that stands at the start comes in the way that price assumes: when
  the two did not agree, slow readers were sent to and fro between the start and the bay.
- **Nobody is late by the same time twice.** A learner may take a third longer than they usually do. A way that leaves
  no room for that costs more, and nobody is asked to stop in a place shorter than they can manage.
- **Hands are not exact.** During a move the car is stopped when there is no room ahead for the way it is really going.

- **Stop first.** A correction begins with *Dừng lại*. Then, standing: start the engine, change gear, release the parking
  brake, each only if needed. Then the wheel, with "when it is clear" in the same line.
- **Reversing.** The cue that asks for R says to look in the four places first. The observation rules are unchanged.
- **Too far.** A learner who drives on past a stop without braking, 1.1 m forwards or 0.7 m backwards, gets a second,
  more urgent one; later for who is known to brake late. Who is already braking is left alone.
- **Room.** A correction keeps 0.25 m from the parked cars and the driving area if it can, 0.1 m if it must, and never
  swings the nose or a wheel into the kerb (`src/lessons/steering-way.ts`).

## With the parking messages (#139)

They say what is wrong with where the car stands; the cue says what to do about it. Both can show.

- The place is right: no cue. The messages and the check items lead through P, parking brake and engine-off.
- The place is wrong: the cue shows, and the messages leave out P, parking brake and engine-off until it is right. So the
  learner never reads "change to P" next to "change to R".
- The step's general advice gives way to the cue in every window size, since "stop and secure the car" can contradict it.
  In a window no taller than 800 px the pause reminder gives way too, as for the messages, and so do the steps already
  done: the card's heading still counts them. The fullest card (the longest cue and four messages) fits in 1280x720.

## Screen readers

The cue has a live region of its own, kept when the card is rebuilt. A new cue is read once. A cue must hold for 0.2 s of
simulated time before it shows, and after a stop the next one is chosen only when the car has been at rest for 0.3 s: it
rocks on its springs, and at the edge of the bay a few millimetres decide whether it is in place.

## Proof

- `src/lessons/lesson-sim-test-utils.ts` runs a lesson on the real vehicle physics without a screen, in the order the
  preview uses.
- `src/lessons/cue-follower-test-utils.ts` is a learner who knows only what the card shows, is up to a second late, steers
  at a beginner's speed, starts a little off, may miss a cue, and may look away while the card goes on without them.
- Four sweeps drive lessons 1 to 4 in both cars with it, a few cases in `npm test` and all of them at night:
  `steering-cues.sweep.test.ts` (late and imprecise), `.slow.sweep.test.ts` (up to 3 s late, or braking to read, in at most
  25 cues; and learners drawn at random who are late by a different time at every cue), `.missed.sweep.test.ts` (misses
  each cue in turn) and `.lost.sweep.test.ts` (first steers without the card, or rolls straight past).
- `steering-way.test.ts` checks that the ways end in the bay and go through nothing. `steering-cues.test.ts` checks which
  cue shows for a given place; a browser test that the line shows, changes and can be
  switched off.

## Out of scope

Automatic steering, a drawn ideal path on the ground, lessons 5 to 9.
