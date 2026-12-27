# Offer lower graphics when the computer is too slow (#174)

Everyone starts at the highest graphics level. A learner with a weak computer meets a slow app first, and has to
find Settings, measure and pick a lower level alone. So the app notices a slow drive by itself and, once the learner
has stopped, offers the next lower level. It never changes graphics unasked and shows nothing during a drive.

## What the learner sees

In the pause panel or the results of a slow drive, just above the main button:

> **Máy đang chạy hơi chậm**
> Giảm đồ họa xuống mức “Cân bằng” để hình mượt hơn? Hình sẽ kém nét hơn. Mức mới dùng từ lượt lái sau.
> [Giảm đồ họa] [Giữ nguyên]

The answer replaces the question in the same place. After a yes in the pause panel it also names the button that
starts the next drive now ("Thử lại bài học", "Đặt lại xe").

## Rules

1. **Slow means under 50 frames a second**, five sixths of 60, on average over a second of driving. 60 is the measure
   whatever the display: 80 on a 120 Hz screen is not slow. The measurement in Settings asks for more (57 and even
   frames); between the two a computer misses a frame now and then, which is no reason to bother a learner.
2. **For several seconds:** each second counts up when slow and down when not, between 0 and 16. The drive is slow
   from 8 on, looked at when it stops. So a burst from another program is forgotten after as many good seconds.
3. **Not counted:** the first 3 seconds after every start and resume. One frame counts as at most 0.1 s, as in the
   drive's own clock, so a second with one long frame in it is never a slow second.
4. **What counts is the loop, not the drawing.** The frame rate cap leaves frames out on purpose; the loop still runs
   at the display's pace on a computer that keeps up.
5. **The screen must be able to do better.** A 30 Hz screen, or a browser that saves energy at 30, looks exactly like
   a slow computer from inside the drive: both give a steady 33 ms. A lower level does not help there, and a guess
   from how even the frames are would also silence the offer for a computer that really needs 33 ms. So the app
   measures: once the drive has stopped and nothing is being drawn, it times 20 frames of the browser (a third of a
   second at 60 Hz). Only if the drive was slower than five sixths of *that* pace is there an offer.
6. **Which level:** the highest preset that makes something lighter and raises nothing. `high` gets `balanced`,
   `balanced` gets `performance`, `performance` gets nothing. `custom` follows the same rule, so nothing a learner
   chose by hand is ever turned up. A 30 FPS cap therefore rules every preset out (they allow 60): whoever set it has
   already found the graphics settings, and the offer can never be about their cap.
7. **When it takes effect:** from the next drive, because graphics are built when a drive starts and stay locked while
   it is paused. The choice is saved at once, but the paused drive keeps the graphics it was built with to its end.
8. **Once.** Each level is offered once, and a no ends all offers for good. After a yes to `balanced` that is still
   slow, `performance` may be offered: the learner asked for smoother pictures and there is one step left. So there
   are two offers at most, ever. An offer left unanswered stays in that drive's panels and is not repeated in a later
   drive until the app is opened again.
9. **Not in the alert after a contact stop** in free drive. That panel is about the contact.
10. **Focus** starts on the main button as before, and that button does not move on the screen when the offer opens.
    The text is a status message, so a screen reader reads it out. After an answer, focus goes to the text that
    replaced the question, not to a button that a held Enter would press.

## The frame rate cap had to be repaired first

`balanced` and `performance` cap at 60 FPS. On a 60 Hz screen the cap drew only 37 to 38 (measured on a computer that
draws 60 without it): a frame that came a hair less than 16.67 ms after the one before was left out, and the next came
at 33 ms. Accepting the offer would have made the picture less smooth. A frame is now due one cap interval after the
last one was *due*, not after it was drawn.

## Approaches

- **Judge the computer once, before the first drive** (from its graphics card, or a short test). Rejected: names say
  little, and a test makes everybody wait.
- **Read everything from the drive's frames.** Rejected for rule 5.
- **Watch the drive, then check the screen's own pace after it stopped.** Chosen.

## Parts

| File | Does |
|---|---|
| `src/render/slow-drive.ts` | Rules 1 to 4: counts the seconds of a drive. Numbers only, no allocation per frame |
| `src/render/display-pace.ts` | Rule 5: times the browser's empty frames |
| `src/views/graphics-settings.ts` | Rule 6: `lowerGraphicsPreset` |
| `src/storage/graphics-offer.ts` | Rule 8: the lowest level answered, under its own key |
| `src/graphics-offer.ts` | Puts these together for one drive after another |
| `src/ui/graphics-offer.ts` | The text and the two buttons |
| `src/render/preview.ts` | Reports every turn of the loop (`onLoop`), and the repaired cap |

A record that cannot be read counts as no answer, and the next answer replaces it: one word is not worth a reset
button. Without storage the answer holds until the app is closed, and the text does not claim more.
