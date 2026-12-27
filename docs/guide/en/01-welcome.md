# Welcome to Park-Core

Park-Core is a 3D parking simulator that runs in your browser. You sit in the driver’s seat, take one lesson at a time and try again as often as you like.

## Start from the main menu

Park-Core has nine lessons, from easy to hard. Finish one and the next one opens. To just drive, scroll down to {ui:freeDrive}, pick a map, a time of day and the weather, then press {ui:startFreeDrive}.

{shot:menu | The main menu. Bright border: selected lesson. Green tick: finished. Padlock: still locked.}

1. Choose a lesson in {ui:curriculum}. Its goal appears at the top.
2. To change cars, scroll down to {ui:setupLabel}.
3. Press {ui:startStage}, read the briefing, then press {ui:startDriving}.

> Park-Core opens with a short introduction the first time. To see it again, open {ui:help} and choose {ui:replayTutorial}.

## What you need

A laptop or desktop computer is enough, with nothing to install first.

1. **Computer.** The weakest one measured is a laptop with an Intel Core i5-13420H, built-in graphics and 16 GB of memory. It shows about 60 pictures per second on all six maps, at the highest graphics level. A weaker one may work too. If the picture is jerky, lower the graphics level as in [chapter 11](11-settings.md).
2. **Screen.** It must be at least 1024 pixels wide, so a phone is not suitable. If the window is narrower, a notice in Vietnamese appears at the top: widen the window or zoom out.
3. **Browser.** It needs WebGL2, which draws 3D pictures on web pages. Use an up-to-date Chrome or Edge. Not sure whether your computer has WebGL2? Just open a lesson. If it is not supported, Park-Core tells you so.
4. **Keyboard and mouse.** You can drive with them straight away, with nothing to set up.
5. **Gamepad or steering wheel, if you have one.** Choose it under {ui:inputSource} and set it up before you drive.
6. **Internet.** You need it only the first time. Once the main menu shows {ui:offlineReady}, you can disconnect and still drive.

## How to read this guide

The screens of Park-Core are in Vietnamese. This guide prints each name in purple, exactly as it is on screen, with its meaning after it, for example {ui:startStage}. Keys are drawn as boxes, for example {key:pause}. The lesson cards call a lesson {ui:historyStage} and use the same numbers.

## Limits of the prototype

Park-Core is still a prototype and has not been approved for driver training. It does not replace a driving teacher. While you practise, remember:

- The cars in Park-Core use typical figures, so they will not behave exactly like yours.
- The sensors only help you observe and can miss an obstacle.
- The {ui:aidTrajectory} drawn on the ground is only an estimate.
- Gamepads and some steering wheels can vibrate, but there is no force feedback.

> Finishing a lesson here does not mean you are ready to park on the road. Practise in a real car with a teacher.
