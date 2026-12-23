# The driving screen

The information you need sits in the corners of the screen, so the middle stays clear for watching the road.

{shot:hud-lesson | The screen at the start of lesson 1, seen from the driver’s seat.}

1. **Step card.** What to do now. Just below it are the places you need to look.
2. **Quick settings.** The driving aids and the keys that turn them on and off.
3. **Sensors.** The distance from the car to the nearest object.
4. **Car status card.** Speed, lamps, parking brake, gear, accelerator and brake pedal.

## Follow the step card

You do not have to remember the whole lesson. This card shows it step by step.

1. Read the step in bright, bold text. That is the step you are on.
2. Do each task with a square box. When all are ticked, the card moves on by itself.
3. If the card asks you to press {key:acknowledge}, stop completely and then press it.

> The ticks of the current step follow the car. For example, if the card asks for {ui:checkItemBrakeOn} and you release the brake again, the tick goes away.

## Look before you move

Look around before you move off, reverse or change direction. The box below the step card lists where to look: the mirrors, over your shoulder or through the rear window.

1. Stay in the view {ui:driverCamera}. If you see the car from outside, press {key:cameraView}.
2. Move the mouse to look at each place in the list. Any order is fine.
3. Hold still for a moment, until that place turns green and gets a tick.
4. Move the car only when every place is ticked.

From lesson 5 the list shrinks to {ui:observationPromptShort}. If you then reverse before you have looked everywhere, the attempt ends with the reason {fail:missed-observation}. In lesson 9 this box is gone, and the step card shows only the names of the steps.

> To look through the rear window, move the mouse right until you face backwards.

## Distance sensors

Sensors at the front and rear of the car show how far away an obstacle is, up to 2.5 metres.

1. Look at the number. It is the distance to the nearest object, in metres. The text “2.5m+” means that the sensors have found nothing.
2. Look at the curved lines around the small car. The lit one shows where the object is.
3. Listen to the beeps. The closer you get, the faster they are.

| Colour | Distance | Beeps | What to do |
|---|---|---|---|
| Green | 1.2 to 2.5 m | One every second | Drive slowly |
| Yellow | 0.6 to 1.2 m | Faster | Keep your foot over the brake |
| Red | 0.3 to 0.6 m | Very fast | Move very slowly |
| Red | Under 0.3 m | One long tone | Stop |

> There are no sensors along the sides of the car, and the sensors can miss an obstacle. Always check your mirrors.

## Speed, gear and lamps

The card in the bottom left corner shows the state of the car. Before you move, take a quick look:

1. The seat belt lamp is no longer red.
2. The gear you want is lit: D to go forward, R to reverse.
3. The parking brake symbol is off.

| On the card | Meaning | Key |
|---|---|---|
| Left and right arrows | Flash green when the indicator is on | {key:indicatorLeft} {key:indicatorRight} |
| {ui:headlights} | Green when they are on | {key:headlights} |
| {ui:wipers} | Green when they are running | {key:wipers} |
| {ui:seatbelt} | Red when your belt is not fastened | {key:seatbelt} |
| {ui:hazard} | A red triangle that flashes with both arrows | {key:hazard} |
| {ui:parkingBrake} | A P in a circle, red when the brake is on | {key:handbrake} |
| P R N D | The gear you are in lights up. Hold the brake to change gear | {key:gearShift} |
| Green bar and red bar | How far you press the accelerator and the brake | {key:throttle} {key:brake} |

> No speed or gear on the card? The engine is off. Press {key:ignition} to start it.

## Quick settings

While you drive, the mouse is for looking around, so you turn the driving aids on and off with keys. The six boxes in the top right corner show which key does what.

1. Find the box you need. A purple box is on.
2. Press the key shown in that box. Press it again to go back.

| Box on screen | Key | What it does |
|---|---|---|
| {ui:viewTab} | {key:cameraView} | Switches between {ui:driverCamera} and {ui:chaseCamera} |
| {ui:quickOverhead} | {key:camera360} | Shows the car from above in the bottom right corner |
| {ui:aidTrajectory} | {key:trajectory} | Draws where the car is likely to go on the ground, in D or R |
| {ui:quickSensors} | {key:sensors} | Turns the sensor card and the beeps on or off |
| {ui:audioTab} | {key:sound} | Turns all sound on or off |
| {ui:quickFullscreen} | {key:fullscreen} | Fills the whole screen with Park-Core |

> Know a lesson well? Try turning off the sensors and the path estimate, and rely more on your mirrors.

## On-screen reminders

Park-Core reminds you when you forget something or when an action is not allowed.

1. When a reminder appears just above the sensor card, press the key it names. Examples are {ui:headlightsHint} and {ui:wipersHint}. The reminder then goes away by itself.
2. Stop completely and hold {key:brake} before you move the gear stick. Otherwise the middle of the screen shows {ui:gearRejected}.
3. If the middle of the screen shows {ui:curbTouchWarning}, stop, then steer away from the kerb.

> When the car is under a roof, you do not see the reminders for headlights and wipers.

## Pause and carry on

You can pause at any time to take a break, look up a key or change a setting. Everything stands still until you come back.

1. Press {key:pause}. The pause panel opens on the left.
2. Choose what you need:
   - {ui:settingsTitle}: change the view, the sound or the controls.
   - {ui:help}: look up the keys.
   - {ui:retryLesson}: do the lesson again from the beginning.
   - {ui:closePreview}: give up this attempt and go to the main menu.
3. To carry on, release every key and pedal, then choose {ui:resumeLesson}.

In free drive the button to carry on is {ui:resumePreview}. After a collision you cannot carry on, and you need to choose {ui:resetPreview}.

> Park-Core also pauses by itself when you switch to another window.
