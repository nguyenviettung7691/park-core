# Keyboard, gamepad and steering wheel

You can drive with the keyboard, a gamepad, or a steering wheel with pedals. The [end of this guide](control-card.md) has a table of all controls to print for your desk.

## Drive with the keyboard

The keyboard and mouse work straight away, with nothing to set up. Your left hand accelerates, brakes and steers. Your right hand moves the gear stick and the mouse.

1. Press {key:throttle} to go faster. To go slowly, release it and let the car roll by itself.
2. Hold {key:brake} to brake. This key does not make the car reverse. To reverse, change to R.
3. Hold {key:steer} to steer left or right. Let go, and the steering wheel returns to the centre.
4. Move the mouse to look around.

## Move the gear stick

The gear stick moves in a channel. You push it right to enter the channel, up or down to the row you want, then left into gear. From top to bottom the rows are P, R, N, D.

1. Stop the car completely.
2. Hold the brake, pressed at least 20%. On the keyboard, just hold {key:brake}.
3. Press the arrow keys, or a gamepad’s D-pad, one step at a time as in the table.
4. When the letter P, R or D you want is lit, the car is in gear.

| | To P | To R | To D |
|---|---|---|---|
| From P | | right, down, left | right, down, down, down, left |
| From R | right, up, left | | right, down, down, left |
| From D | right, up, up, up, left | right, up, up, left | |

> On the car status card, a letter with three dots (for example N…) means that the gear stick is still in the channel. Push it left into gear.

## Connect a gamepad or steering wheel

Park-Core needs to know which button does what, so you set the device up once before you drive.

1. Plug the device in, then press any button on it so that the browser notices it.
2. On the main menu, scroll down to {ui:setupLabel} and choose {ui:gamepad} under {ui:inputSource}. The same choice is also in {ui:settingsTitle}, in the tab {ui:inputTab}.
3. Choose your device in the box {ui:device}. Its name is not there? Press {ui:discoverDevices}.
4. Look at the list of ready-made profiles just below. If one has the tag {ui:profileSuggestedTag}, press it. No tag? Just try a profile of the same kind as your device. If the check does not match, see “Calibrate it yourself”.

## Use a ready-made profile

A profile already knows the buttons. You only need to try each part to see whether it is right.

{shot:calibration-profile | Checking a gamepad. The part to try lights up in the picture. The line below it says to turn the steering wheel fully left.}

For a gamepad, “steering wheel” means {pad:steer}, and the accelerator and brake pedals are {pad:throttle} and {pad:brake}.

1. Do what the line below the picture says. In this picture, you push the stick fully left.
2. When the screen shows {ui:profileRelease}, let go. The next step appears by itself.
3. Do the same for the rest. A gamepad has 4 steps: left, right, accelerator, brake. A steering wheel has 6, because the R and D gear buttons follow.
4. Press {ui:saveCalibration}. To change other buttons before you save, carry on with {ui:lookStepsProgress}. Step 4 of “Calibrate it yourself” gives their order. The right stick is not asked for here.

## Calibrate it yourself

Use this when no profile fits. You move each part to the position the screen asks for and record it.

{shot:calibration-manual | Calibrating a steering wheel. The first step is to turn it fully left.}

Record each position once, in the order the screen gives:

1. Press {ui:calibrate}. In the box {ui:calibrationIllustrationType}, choose {ui:gamepadIllustration} or {ui:wheelIllustration}.
2. Move the part to the position the screen asks for and keep it there. While you hold it, press {ui:captureCalibrationStep}.
3. Repeat for all the positions. A gamepad has 7: steering left, centre and right, accelerator released and pressed, brake released and pressed. A steering wheel has 9, with the R and D gear buttons last. Hold each of these buttons down while you click.
4. Assign the other buttons if you like: press the one you want each time. For anything you do not need, press {ui:skipLookStep}. The screen asks in this order: left indicator, right indicator, look left, look right, look behind, look ahead, pause, mirrors, headlights, wipers, seat belt, hazard lights, engine, confirm a step, switch view, 360° camera, path estimate, sensors, reversing camera. If a gamepad already has a pair of buttons for it, the screen says so: just skip it. Last comes the right stick: push it sideways, then up or down.
5. Press {ui:saveCalibration}.

> It keeps recording wrongly? Open {ui:rawValues}, move that part and see which axis or button number changes. Correct the boxes below the picture to match, then record again from the beginning.

## Drive with a gamepad

{pad:throttle} is the accelerator, {pad:brake} is the brake and {pad:steer} is the steering wheel. The button names in this section are those of the ready-made profile. If you calibrated the gamepad yourself, use the buttons you assigned. For anything you did not assign, or if the D-pad does not move the gear stick, use the keyboard and mouse. Only sound and full screen always need the keyboard.

{shot:gamepad-guide | The buttons on the gamepad. Left stick: steer. Right stick: look around. LT: brake. RT: accelerator. LB / RB: indicators. View: pause. Menu: mirrors. X / Y / B: glance. A: parking brake. D-pad: gear stick. L3: headlights, or hold it for the wipers. R3: look straight ahead. R3 with the D-pad down: confirm a step. Menu with the D-pad: views.}

Some buttons do more than the picture says:

1. Hold {pad:lookLeft} for the left mirror, longer to look over your left shoulder. Let go to look ahead.
2. Hold {pad:lookRight} for the rear-view mirror, then the right mirror, then over your right shoulder.
3. Hold {pad:lookBack} to look behind the car.
4. {pad:headlights} is a button hidden under the left stick: press the stick down. Press it briefly to turn on the headlights, or hold it for about half a second to turn on the wipers.
5. {pad:recenter} is under the right stick. Hold it, then press the D-pad: left for the seat belt, up for the hazard lights, right for the engine, down to confirm a step.
6. Press {pad:mirror} briefly to choose a mirror. Hold it, then press the D-pad: up to switch the view, right for the 360° camera, left for the path estimate, down for the sensors. Hold it and press {pad:lookBack} for the reversing camera.

> When you drive with a gamepad or steering wheel, the function keys on the keyboard still work. Only the keys {key:throttle} {key:brake} {key:steer} do not.

## Drive with a steering wheel

You steer, accelerate and brake as in a real car. The names of the gear buttons below are those of the ready-made profile. If you calibrated the steering wheel yourself, use the buttons you assigned.

1. Stop completely and hold {wheel:brake}.
2. Press {wheel:gearShift} to reverse or go forward. The gear stick moves through the channel by itself. Keep the brake held until the letter R or D lights up.
3. To go back to P, press the arrow keys on the keyboard, as in the table under “Move the gear stick”. The steering wheel has no button for P.
4. Use the mouse to look around. The parking brake, indicators, lights, confirming a step, the views and everything else are on the keyboard, as on the [control card](control-card.md). To use buttons on the wheel, assign them in {ui:lookStepsProgress} during setup.

## If the device is disconnected

If the gamepad or steering wheel loses its connection while you drive, Park-Core pauses by itself so that the car does not keep going.

1. Plug the device back in, then press any button on it.
2. In the pause panel, choose it again in the box {ui:device} if its name is not there.
3. Press {ui:verifySavedCalibration}. No new setup is needed.
4. Release the accelerator and brake completely, then choose {ui:resumeLesson} or {ui:resumePreview}.

Do the same the next time you open Park-Core, before you drive: press a button on the device, go to {ui:setupLabel}, choose the device again and press {ui:verifySavedCalibration}.

> Want to carry on without the device? Change {ui:inputSource} back to {ui:keyboard} right there in the pause panel.
