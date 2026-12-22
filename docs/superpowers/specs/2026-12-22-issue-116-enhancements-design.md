# Issue #116 enhancements: design

Approved 2026-12-22. Issue: https://github.com/nguyenviettung7691/park-core/issues/116

## Intent

Polish for people already driving with a gamepad or wheel: less clutter on screen, a pause button
that works both ways, and collisions and rain that behave believably. No new features.

## Design

1. **Turn-signal text.** The telemetry panel no longer shows "Xi-nhan trái/phải". The arrow lamps stay.
2. **Pause button resumes.** A fresh press of the calibrated pause button in the pause menu resumes
   the drive, with the same checks as "Tiếp tục" (controller ready, pedals released). A button still
   held from the press that paused does not count. It does nothing after a collision stop, or while
   Settings, Help or calibration is open.
3. **Pause-menu devices.** The pause menu keeps the input source, the device picker and the calibrate
   button. The "needs setup" notice and the saved-calibration button appear only when needed. The
   help text, match status, default profiles, search button and missing-look-buttons notice stay in
   Settings and the main menu only.
4. **Briefing tags.** One simple line icon for each of the 6 times of day and 6 weather types, in the
   style of the car icon.
5. **Tips.** The bottom-left tip is as wide as the telemetry panel; long tips wrap.
6. **Free-drive collisions.** Touching an NPC car or walker triggers the existing "Dừng khẩn cấp"
   stop, worded for a car or person. Only Reset or Menu continue. It applies even if the actor hits
   the learner, as in lessons. Lessons already fail on actor contact; they are unchanged.
7. **Rain.** Drops and wiper blades are drawn on the car's real windscreen, so the dashboard,
   pillars, wheel, mirror and roof hide them. Falling rain is not drawn inside the car.

## Non-goals and constraints

- No GLB changes (so no asset candidate review), no new failure rules in free drive for curbs,
  bounds or tipping, no change to drop build-up or wiper timing.
- No shader compiled mid-drive; drop and streak cost stays bounded as today.

## Approaches

- **Rain:** drops in the 3D scene on the windscreen (chosen); clipping the 2D overlay to the
  windscreen's outline was rejected, because drops would still cover the steering wheel and mirror.
- **Collisions:** the existing emergency stop (chosen); the lesson results screen was rejected,
  because free drive has no attempt to score.
- **The rest:** one sensible way each, reusing what exists.

## Left to the builder

Icon drawings, exact stop wording, how the windscreen plane is found in the model.
