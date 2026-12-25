# The main menu

Everything starts here: choosing a lesson or a car, preparing for free drive and opening the settings. [Chapter 1](01-welcome.md) shows its upper part, with the lessons.

## Choose a lesson

{ui:curriculum} lists the nine lessons in order, with the number you have completed.

1. Press the card of a lesson. Its drawing, name and goal appear at the top. [Chapter 8](08-lessons.md) guides you through each lesson.
2. Press {ui:startStage} to open the briefing.
3. Read the goal, time of day and weather of the lesson, then press {ui:startDriving}. To choose another lesson, press {ui:closePreview}.

| On the lesson card | Meaning |
|---|---|
| {ui:completedStage} | You have finished this lesson and can drive it again at any time |
| {ui:menuUnlocked} | The next lesson for you to do |
| {ui:lockedStage} | You can already read the goal, but you cannot drive it yet |

## The buttons at the bottom of the page

The rest of Park-Core is behind four buttons and two links at the bottom of the page. The small buttons below them open information about the licence, the disclaimer, security, privacy and the app. Beside those is a link to the source code on GitHub.

| Button | Opens |
|---|---|
| {ui:freeDrive} | The map you chose, to drive as you like. It does not count towards your lesson progress ([chapter 10](10-free-drive.md)) |
| {ui:openHistory} | The results of your earlier lesson attempts ([chapter 9](09-results.md)) |
| {ui:help} | The control keys and the introduction |
| {ui:settingsTitle} | View, graphics, sound and controls ([chapter 11](11-settings.md)) |
| {ui:guideVi} | The Vietnamese version of this guide, in a new tab |
| {ui:guideEn} | The guide you are reading, in a new tab |

## Choose a car

There are two cars to practise with. The one you choose is used for both the lessons and free drive.

- {ui:sedan}: 4.6 m long, 1.45 m high.
- {ui:cuv}: 4.35 m long, 1.62 m high. Your eyes are about 18 cm higher.

1. Scroll down to {ui:setupLabel} and choose the car in the box {ui:vehicleLabel}.
2. Driving with a gamepad or steering wheel? Change the box {ui:inputSource} too, then set the device up as in [chapter 4](04-controls.md). Until it is set up, {ui:startStage} and {ui:freeDrive} stay dimmed.

## Prepare for free drive

The other boxes under {ui:setupLabel} are only for free drive, because each lesson has its own scene. Park-Core remembers all your choices for next time.

{shot:menu-setup | The car and controls, with the two-way street chosen as the map and noon as the time of day.}

Work from top to bottom:

1. Choose where to drive in {ui:freeDriveMapLabel}.
2. Choose {ui:timeOfDayLabel} and {ui:weatherLabel}. {map:garage} is indoors, so it gets no rain or fog.
3. Under {ui:worldElementsLabel}, choose whether to have {ui:worldPedestrians}, {ui:worldCars} and {ui:worldObstacles}.
4. Scroll down and press {ui:freeDrive}.
