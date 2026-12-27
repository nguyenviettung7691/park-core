# Troubleshooting

Find your message in the tables below. Most problems take only a step or two.

## Picture and sound

Except for the last two, these messages appear in a panel in place of the driving screen. The last one is in the pause panel or the result panel.

| Message | Cause | What to do |
|---|---|---|
| {ui:webglUnsupported} | The browser cannot draw 3D pictures | Update Chrome or Edge, turn on hardware acceleration in its settings and reopen it. If that fails, you need another computer |
| {ui:webglContextLost} | The graphics card cut out while you were driving | Press {ui:reload}. If it happens again, close some tabs and choose {ui:graphicsPresetPerformance} as in [chapter 11](11-settings.md) |
| {ui:runtimeError} | The simulation ran into an error | Press {ui:retry} if it is there. If not, press {ui:closePreview}, reload the page and go in again |
| {ui:rendererFailed} | The part that draws the picture could not start | Press {ui:retry}. If it still fails, close the browser completely and open it again |
| {ui:physicsStartFailed} | The car could not come to rest at the start | Press {ui:retry} |
| {ui:assetLoadFailed} | Some data did not load. The message may name the car model or the surroundings | Check your internet, then press {ui:retry} |
| {ui:audioUnavailable} | The browser cannot play sound. You can still drive | Check your speakers or headphones, then reload the page |
| {ui:graphicsOfferTitle} | The picture was jerky for several seconds in this drive | Press {ui:graphicsOfferAccept} for a smoother picture from the next drive, or {ui:graphicsOfferDecline}. See [chapter 11](11-settings.md) |

## Keyboard, gamepad and steering wheel

If the controls stop working while you drive, Park-Core pauses by itself. When you have solved the problem, press {ui:resumeLesson} or {ui:resumePreview}. The box for choosing a device and the button {ui:calibrate} are right there in the pause panel.

| Message | Cause | What to do |
|---|---|---|
| {ui:keyboardFocusLost} | You clicked or switched to something outside the driving screen | Press the resume button in the pause panel |
| {ui:pointerLockDenied} | The browser does not let you look around with the mouse yet | Wait a second or two, then press the resume button again |
| {ui:keysNotReleased} | You are still holding a driving key | Release all keys, then press the resume button |
| {ui:pedalsNotReleased} | The accelerator or brake is still pressed | Release both. If the message stays, press {ui:calibrate} and record again |
| {ui:controllerDisconnected} | The device was unplugged or its battery is empty | Plug it back in, press a button on it, choose it again in the box {ui:device}, then press {ui:verifySavedCalibration} |
| {ui:controllerReplaced} | The computer found a different device | Choose the right device in the box {ui:device}, then press {ui:verifySavedCalibration}. For a new device, press {ui:calibrate} |
| {ui:controllerUnavailable} | The browser does not allow the device to be read | Open Park-Core in an up-to-date Chrome or Edge, or change {ui:inputSource} back to {ui:keyboard} |
| {ui:controllerNeedsSetup} | The device is not set up, or not confirmed since you reopened the page | Press {ui:verifySavedCalibration} if it is there. If not, set the device up as in [chapter 4](04-controls.md) |
| {ui:controllerControlsMissing} | The device has fewer buttons than when you set it up | Press {ui:calibrate} and set it up again |
| {ui:controllerInvalid} | The device sends wrong signals | Unplug it, plug it back in, then press {ui:calibrate} and set it up again |
| {ui:invalidCalibration} | The recorded positions do not fit together | In the setup panel, press {ui:restartCalibration} and record each position again |
| {ui:lookButtonsNotice} | No button on the device is set for looking around. This message is on the main menu and in the settings | Look around with the mouse, or press {ui:calibrate} and assign those buttons. From lesson 5, missing a place before you reverse is a fail |

## Saving data

While you drive, the message is in the middle of the screen. On the main menu, it is above {ui:setupLabel} and at the end of {ui:settingsTitle}. The two about the history are in the result panel and in {ui:openHistory}.

| Message | Cause | What to do |
|---|---|---|
| {ui:sessionOnlyNotice} | The browser does not allow saving. Closing the page loses the change | Leave the private window, allow the page to save data in the browser settings, or free up disk space. Then reload |
| {ui:sessionOnlyRecord} | The item named at the start of the line could not be saved | Do the same as in the row above |
| {ui:unreadableRecord} | A saved item is damaged. Its name is at the start of the line | Press {ui:requestResetRecord} beside it, then {ui:confirmResetRecord}. Only that item is deleted. For {ui:tutorialRecord}, open {ui:help}, press {ui:tutorialRecordReset}, then {ui:tutorialRecordConfirm} |
| {ui:resetRequiredNotice} | You changed a damaged item, so it was not saved | Open {ui:settingsTitle}, scroll to the end, then do the same as in the row above |
| {ui:historySessionOnly} | The last attempt could not be saved in the history | Do the same as in the first row of this table |
| {ui:historyResetRequired} | The history is damaged | Open {ui:openHistory}, press {ui:historyReset}, then {ui:confirmHistoryReset} |

> Is the damaged item {ui:progressRecord}? If you reset it, you start again from lesson 1.
