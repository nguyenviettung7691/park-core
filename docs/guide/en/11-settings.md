# Settings

The settings help you sit at the right height, keep the picture smooth and make the sound comfortable. Every change works at once and is remembered for next time.

## Open the settings

{ui:settingsTitle} has three tabs: {ui:viewTab}, {ui:audioTab} and {ui:inputTab}.

1. On the main menu, press {ui:settingsTitle}. While you are driving, press {key:pause}, then choose {ui:settingsTitle}.
2. Choose the tab you need, then scroll down to see all of it.

While you are driving, the settings open on the left, in the place of the pause panel. The driving picture stays in view on the right, so you see each change at once.

You can change the section {ui:settingsGroupGraphics} only when you open the settings from the main menu. The section {ui:settingsGroupInput}, in the tab {ui:inputTab}, is explained in [chapter 4](04-controls.md).

## {ui:settingsGroupView}

This section is in the tab {ui:viewTab}. With the seat at the right height, you see both the road and the mirrors clearly.

{shot:settings-view | The view and the driver’s seat before any changes.}

1. Drag {ui:driverFov} to the right to see a wider area. Everything will look smaller and further away.
2. Drag {ui:seatForeAft} to move the seat back or forward by up to 10 cm. Drag {ui:seatHeight} to raise or lower it by a few centimetres.
3. Not happy with it? Press one of the reset buttons at the end of this section, as in the table below. Each car remembers its own seat and mirrors.
4. Want to choose for yourself when to steer? Turn off {ui:steeringCues}. The step card then no longer tells you each time, as it does in [chapter 8](08-lessons.md).

| Button | Puts back |
|---|---|
| {ui:recenterView} | The direction you look: straight ahead. This button is there only while you are driving |
| {ui:resetMirrors} | All three mirrors of the car |
| {ui:resetDriverFov} | {ui:driverFov} inside the car |
| {ui:resetSeat} | The driver’s seat |

A button is faded when there is nothing to reset.

While you are driving, you can adjust the seat only if the car is stopped and in P or has the parking brake set. {ui:overheadView}, {ui:reversingCameraView}, {ui:trajectoryView} and the mirrors are in [chapter 6](06-views.md).

## {ui:settingsGroupGraphics}

Scroll further down in the tab {ui:viewTab} to reach this section. The better the picture, the harder the computer has to work.

{shot:settings-graphics | The graphics at the highest level, which is also the level you start with.}

1. The picture is jerky? Change {ui:graphicsPreset} to {ui:graphicsPresetBalanced}.
2. Still jerky? Choose {ui:graphicsPresetPerformance}. The picture gets less sharp but is the easiest for the computer.

Each of these three levels sets all five boxes below it at once. When you change one box yourself, the level shows {ui:graphicsPresetCustom}.

After a drive that was jerky for several seconds, the pause panel or the result panel may offer you one level lower. Press {ui:graphicsOfferAccept}, and the new level is used from the next drive. Press {ui:graphicsOfferDecline}, and Park-Core does not ask again. The level never changes by itself.

## {ui:graphicsBenchmarkTitle}

This measurement shows how smoothly your computer runs the current graphics settings. One press measures six scenes one after the other, one on each map; the last one is a stormy night. It takes about two minutes in all.

1. On the main menu, open {ui:settingsTitle}. At the end of the section {ui:settingsGroupGraphics}, press {ui:graphicsBenchmarkTitle}.
2. Press {ui:benchmarkAutofill} to let Park-Core fill in the boxes about your computer. You can also leave them empty.
3. Scroll down and press the wide button just below them. Then do not touch the mouse, keys or steering wheel. The bar at the top, which is in Vietnamese, shows which scene is being measured, such as 2/6, and about how long is left. To stop, press {key:pause}.
4. If you touch the mouse or a key by accident, the measurement stops at that scene. Press the same wide button again: it repeats that scene and goes on with the rest. The finished results stay.
5. Read the results, which are in Vietnamese. In the line of each scene, the number before the first “FPS” is the average number of pictures per second: the higher, the smoother. If a line contains “Gợi ý” (Suggestion), Park-Core suggests changing a setting, usually to a lower one. It does not change it by itself. You choose a suitable level above.

The button {ui:benchmarkAutofill} reads what the browser tells about your computer and measures the refresh rate of the screen. A browser does not tell the name of the processor (CPU) or the version of the graphics driver. Type them once, and the button fills them in for you the next time. It never replaces what you typed. These details are remembered only in this browser and are not sent anywhere.

A screen faster than 60 Hz can be measured too, and the target stays the same. Each result then also gives the percentage of pictures that came in time for your screen. The faster the screen, the more your computer has to draw, so do not compare the results of two screens with different refresh rates.

## {ui:settingsGroupAudio}

This section is in the tab {ui:audioTab}. The beeps of the sensors and the sounds of the car have separate sliders.

{shot:settings-audio | Sound and vibration before any changes.}

1. Drag {ui:masterVolume} to adjust all sound at once.
2. Drag {ui:drivingSoundsVolume} if the engine drowns out the beeps. This slider does not make the beeps quieter.
3. Turn on {ui:muteAll} when you need silence. While you are driving, the key {key:sound} does the same.
4. Using a gamepad? Turn {ui:controllerRumble} on or off, then drag {ui:rumbleIntensity} until it feels right. Some steering wheels cannot vibrate.
