# Confirm steps and change views from a gamepad or wheel (#141)

Status: approved by the owner on 2026-12-26 ("Build all three"). The gamepad view switches go beyond
the text of the issue; the owner was told and agreed.

## Problem

Lessons 2, 4, 5, 8 and 9 have a step confirmed with `F`, and nothing on a gamepad or wheel does that.
The view switches are keyboard keys too. A learner with a pad has to reach for the keyboard to finish
more than half of the lessons.

## What the learner gets

| Action | Keyboard | Standard gamepad | Wheel, or a captured button |
|---|---|---|---|
| Confirm a step | `F` | `R3` + D-pad down | `acknowledgeButton` |
| Inside / chase view | `C` | `Menu` + D-pad up | `cameraViewButton` |
| 360° camera | `O` | `Menu` + D-pad right | `camera360Button` |
| Path estimate | `T` | `Menu` + D-pad left | `trajectoryButton` |
| Parking sensors | `R` | `Menu` + D-pad down | `sensorsButton` |

Sound (`N`) and full screen (`V`) stay on the keyboard. Moving through menus with a pad is out of scope.

## Rules

1. **When a combination exists.** A standard-mapping pad with no R/D buttons, no D-pad direction claimed
   by the calibration, and the holding button free or in its usual role: `R3` re-centres the view,
   `Menu` selects a mirror. The two are independent: losing one keeps the other.
2. **A captured button replaces the combination** for that action only. The other three directions stay.
3. **`Menu` acts on release** whenever its combination exists, and only if no D-pad direction was pressed
   meanwhile. A mirror button captured elsewhere still acts on press.
4. **While a holding button is down the D-pad does nothing else**: no gear shift, no mirror tilt. A
   direction stays inert until released, even after the holding button goes up. If both holding buttons
   are down, `R3` wins and neither does its own job on release.
5. **The view combination ignores whether a mirror may be selected**, so it works while driving and in
   the chase view.
6. **Nothing held fires later.** A pause, a reset, a new calibration or a lost pad forgets the pending
   `Menu` tap and treats every held button as already pressed.
7. **Calibration.** Five optional steps after "ignition", each with Skip. `R3` and `Menu` are refused for
   the eight actions the combinations serve, so capturing one cannot silently end the rest. On a pad that
   has the combination the step says so. The saved record stays version 3: the new keys are optional, so
   old records load unchanged and nobody is asked to calibrate again.

## Shape of the code

- `src/input/switch-buttons.ts` owns both combinations: the two direction tables, the resolved binding
  (`switchBinding`) and the input action each name produces.
- `src/input/controller.ts` uses the tables. A view switch is the input action
  `{ type: 'toggle-view', view }`.
- `src/render/preview.ts` takes `toggle-view` out of the poll before the car or the lesson sees it and
  reports it (`onViewSwitch`). `src/app.ts` runs it through the same `quick-setting` action as the
  keyboard, so saving, drawing and the "aids used" record are shared.
- `src/input/bindings.ts` names the controls. Lesson card, Help, calibration and the chips in the drive
  all read it. A label also has a `short` form ("Menu ↑") for the chips, which have little room.

## Proof for "all nine lessons without a keyboard"

- A unit test lists every checkpoint kind and observation target the nine scenarios use, maps each to its
  controls, and checks that none is keyboard-only on a pad, with and without calibration. The map is
  typed over the checkpoint kinds, so a new kind does not compile until it is given a control.
- A browser test completes a lesson with a confirmation step using a simulated pad and no key press.
- Real devices are not tested here; that is #143.

## Plan

1. Combinations: binding, controller, preview, app. Tests first at each layer.
2. Calibration keys, steps, refusals and pictures.
3. Labels: bindings, Help templates, chips, gamepad picture; the lesson proof test.
4. Browser test, then pictures for the owner.
5. User guide text in both languages, control card, changelog; build after #145 is on main.
