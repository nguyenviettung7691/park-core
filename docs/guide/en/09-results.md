# Results and history

Every lesson attempt ends with a result panel. You see at once whether you passed and what to do next.

## When you pass

The panel {ui:successTitle} appears about two seconds after you secure the car in the bay.

{shot:recap-success | The result panel after completing lesson 1.}

1. Press {ui:continue} to return to the main menu. The next lesson is already selected.
2. To practise the same lesson again, press {ui:retryLesson}.

## See where the car went

On the left of the result panel is your attempt seen from above. A solid violet line means the car went forwards, a dashed pink line that it reversed. The violet blocks are other cars, walls, pillars or kerbs.

{shot:attempt-path | Lesson 8 with one correction: a little forwards, then back into the bay.}

1. **The start.** The front of the car then points up in the picture.
2. **The bay.** The green frame.
3. **A stop.** Each white dot is a place where the car stopped on its way.
4. **The closest distance.** The blue diamond is where the sensors measured something nearest to the car. If you did not pass, a red X shows the place of the fault instead. People and moving cars are not drawn, so either mark can stand beside nothing.
5. **{ui:pathSlider}.** Drag the slider, or press the left and right arrow keys, to move the car along its way again.

The list beside the picture says the same in words.

## See the details of an attempt

Press {ui:metricDetails} to open the measurements of the attempt. A few lines need explaining:

- {ui:historyClosestClearance}: measured by the sensors, so the sides of the car do not count.
- {ui:historyNearMisses}: a person or car had to brake because of you.
- {ui:historyAids}: the 360° camera, reversing camera, path estimate, view from outside the car or help that you opened.
- {ui:historyObservation}: for each time you moved off, signalled or reversed, which places you looked at.

## When you do not pass

The attempt stops as soon as something goes wrong. Lessons that are open stay open, and you can try again as often as you like.

{shot:recap-fail | An attempt at lesson 1 that ended because a wheel climbed over the wheel stop.}

1. Read the reason in the red frame and the advice in the box {ui:practiceLabel}.
2. Find the red X in the picture to see where it went wrong.
3. Press {ui:retryLesson} to drive the lesson again from the beginning.

## Seven reasons for not passing

Find the reason you got, then see what to do next time.

- {fail:collision}. The car touched a person, another car, a wall, a pillar or an obstacle. Go slowly and look in the mirrors, because the sensors do not cover the sides.
- {fail:curb-contact}. A wheel climbed the kerb, or the body of the car went over it. If a tyre only touches the edge, you just get a warning: when you see {ui:curbTouchWarning}, stop, then steer away from the kerb.
- {fail:out-of-bounds}. A corner of the car left the area of the lesson. This area is not drawn while you drive, so stay close to the path in the picture of the lesson in [chapter 8](08-lessons.md). After this fault, the picture from above shows its boundary as a dotted yellow line.
- {fail:tipped}. The car leaned more than 30 degrees. Go slowly and keep the wheels off the kerb.
- {fail:speed-envelope}. The car went faster than 15 km/h for more than one second. Let it roll by itself. If you need the accelerator, press it only in short taps.
- {fail:wheel-stop-mounted}. A wheel climbed over the wheel stop at the end of the bay. Do not press the accelerator there. Let the car roll by itself until it stops.
- {fail:missed-observation}. From lesson 5: you reversed before you had looked everywhere, or too long after you looked. The names of the places you missed come right after the reason. Look in all four places, then reverse at once, as in [chapter 8](08-lessons.md).

## Attempt history

Park-Core keeps the attempts you passed and those you did not, so that you can see your progress. Free drive and attempts you gave up are not recorded.

{shot:history | The attempt history, with the newest at the top. Green: passed. Red: not passed.}

1. On the main menu, press {ui:openHistory}.
2. Press an attempt to see its details and where the car went. Attempts saved before this picture existed have none. Press {ui:backToHistory} to go back.
3. To see older attempts, scroll down and press {ui:showMoreHistory}.
4. To clear everything, press {ui:historyReset}, then {ui:confirmHistoryReset}. You cannot get a cleared history back, but the lessons you have completed stay completed.
