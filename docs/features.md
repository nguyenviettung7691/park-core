# Features

What Park-Core does and how to control it. Labels are quoted as the app shows them, in
Vietnamese. For how it works inside, see [architecture](architecture.md).

## Lessons

Nine lessons are taken in order. Finishing one unlocks the next, with either car.

| # | Lesson | Map | Time and weather | Level |
|---|---|---|---|---|
| 1 | Forward into a bay | Basement | morning, clear | easy |
| 2 | Reverse into a bay | Basement | noon, clear | easy |
| 3 | Forward into a lay-by | Park | daybreak, cloudy | easy |
| 4 | Parallel park at the curb | One-way street | afternoon, light rain | easy |
| 5 | Parallel park in a narrow alley | Alley | sunset, fog | medium |
| 6 | Reverse into a narrow bay | Basement | night, clear | medium |
| 7 | Forward into an angled bay | Car park | afternoon, cloudy | medium |
| 8 | Parallel park at the curb of a two-way street | Two-way street | night, heavy rain | hard |
| 9 | Parallel park with an adapted approach | One-way street | sunset, storm | hard |

Each lesson has at least one moving road user, a walker or a car.

A short briefing shows the manoeuvre, the car, the conditions and the first goal. Nothing
moves until the learner presses *Bắt đầu lái*.

![Briefing for lesson 1: a diagram of the bay, the car and conditions, the first goal and the start button](images/app/briefing.png)

While driving, the step card at the top left shows what is done, what is current and what
comes next. Each requirement of the current step is ticked as it is met. Lesson 9 shows only the
step titles.

![Step card: the first step done, the second current with two open requirements, the third still to come](images/app/lesson-checklist.png)

In the last step of lessons 1 to 4, the step card also says when to steer, one line at a time: what to
do now and what to watch for, such as *Đánh hết lái sang phải* and *Giữ tới khi xe chéo khoảng 35° so với
lề*. The lines follow the car's place and angle, and lead a learner who missed one back to where it works
again. *Nhắc đánh lái (bài 1 đến 4)* in the settings turns them off. Lessons 5 to 9 have none.

In lessons 1 to 4, a second card lists where to look before moving off, reversing or
signalling. Lessons 5 to 8 only remind the learner to look around, and lesson 9 says nothing.
From lesson 5, check all three mirrors and the rear window before reversing, or the lesson
fails. Looks count only in the inside view.

![Driving screen: step card and looking checklist at the top left, quick settings at the top right, sensors, speed and gear at the bottom left](images/app/hud.png)

To finish, complete every step and stay inside the bay in P, with the parking brake on and
the engine off, for two seconds. Correcting the car's position is never penalised. The exact
rules are in [architecture](architecture.md#lessons-parking-and-outcomes).

The recap gives the result first, then the measurements on request. After a failure it names
the reason and suggests what to practise. *Lịch sử lượt lái* keeps every finished attempt on
this device.

Beside the result is the attempt from above: the bay, what stands around it, the way of the car
(a solid line forwards, a dashed one backwards), where it stopped, and the place of the failure
or, after a success, of the closest pass that the sensors measured. People and moving cars are
not drawn, so either mark can stand beside nothing. A slider moves the car along its way, by
mouse or keyboard, and a list says the same in words. After leaving the driving area, the
drawing also shows its boundary. The history shows the drawing too; attempts saved before it
existed open without one. Free drive has no recap of this kind and records no path.

![Recap after finishing lesson 1, with buttons to continue, retry or return to the menu](images/app/recap.png)

## Free drive

*Lái tự do* opens any map without a lesson. It does not unlock lessons.

| Basement, *Hầm gửi xe B1* | One-way street, *Đường 1 chiều* |
|---|---|
| ![Basement car park with its ceiling hidden: numbered bays, one-way aisles, the ramp up and the street beyond](images/maps/garage.png) | ![One-way shopping street seen from above, with the loop round its block](images/maps/roadside.png) |

| Alley, *Ngõ hẹp* | Two-way street, *Đường hai chiều* |
|---|---|
| ![Alley between tube houses with tiled and sheet-metal roofs, seen from above](images/maps/alley.png) | ![Two-way street with shops, parked cars, a school and a crossing, seen from above](images/maps/two-way.png) |

| Park, *Công viên – đường quê* | Car park, *Bãi đỗ xe nhiều tầng* |
|---|---|
| ![Road through a park with gravel lay-bys, a pond, a pavilion and trees, seen from above](images/maps/park.png) | ![Multi-storey car park among houses, seen from above: the roof with angled bays, a car on the ramp up, the ramp down and the street](images/maps/carpark.png) |

The basement is about 42 x 53 m and driven one way, clockwise. One 1:8 ramp climbs 3 m to a
covered lane at street level, and another comes back down. The sound of the street grows up the
ramps. Driving out through a gateway stops the drive.

The one-way street is about 100 m long, with two lanes and a loop round a block. Driving past
either end stops the drive.

The alley is a Z of three lanes, 3.2 m wide and narrower beside the parked motorbikes. Its houses
have shutters, balconies and washing lines, with a tea stall and a small shrine. Dogs, kitchens,
televisions and passing motorbikes are heard.

The two-way street has one lane each way, shops, food carts, a bus stop and a school, and side
streets at both ends. Market chatter, horns, motorbikes and the school bell are heard.

The park road passes a lay-by on each side, a lotus pond, a pavilion, exercise frames and a drinks
cart. Birds, cicadas, crickets and frogs are heard, depending on the time and weather.

The car park has three decks of 36 x 44 m, 2.8 m apart, driven one way: 1:8 ramps climb on the west
side and come down on the east side. The two lower decks are covered. A way in and a way out lead to a
short street with shops. Echoing motorbikes, tyre squeaks, car doors and a lift chime are heard, and the
street is louder near the open edges and on the roof.

On these four maps too, driving out through a gateway or past the end of a road stops the drive.

![One-way street from the driver's seat: shop signs, parked cars and two lanes](images/maps/roadside-driver.png)

Free drive has its own panel at the bottom of the menu, below the car and the controls. A large
picture shows the chosen map. The menu remembers the map, conditions and world switches.

![The menu's car and controls panel with a turning car, and the free-drive panel with map pictures, time of day, weather and world switches](images/app/free-drive-setup.png)

**Time and weather.** *Thời điểm* offers daybreak, morning, noon, afternoon, sunset and
night. *Thời tiết* offers clear, cloudy, fog, light rain, heavy rain and storm. Rain makes the
road slippery, and rain and fog shorten the view. The basement and the covered parts of the car park
stay dry; the car park's roof and the ramps to it do not. The driving screen reminds the learner about
headlights and wipers when needed.

| Cloudy sunset | Night with headlights |
|---|---|
| ![One-way street at a cloudy sunset, from behind the car](images/weather/sunset-cloudy.png) | ![One-way street at night from the driver's seat: lit shops, a faint cone of light under each street lamp and the headlights on the road](images/weather/night.png) |

| Fog | Storm with wipers |
|---|---|
| ![One-way street in fog, the far end fading out](images/weather/fog.png) | ![Rain on the windscreen in a storm, the wipers in mid-sweep](images/weather/storm.png) |

**Lamps on the maps.** Street, park and wall lamps, shop signs, shops and lit windows are on at daybreak,
sunset and night, and in fog, heavy rain and storm. Otherwise they are off. What hangs under a roof is always
on: the tubes of the basement and of the car park's covered decks. Every lamp has its own faint cone of light
and a patch on the ground: a long oval under a street lamp, a round one under a park lamp, half a circle at the
foot of a wall. It is fainter where it is bright anyway. The headlights stay the main light, and the lamps do
not light the cars. The mirrors and camera pictures show the patches without the cones, and so does the
performance preset.

**World switches.** Under *Thế giới*, pedestrians, moving cars and obstacles can each be
turned off. Obstacles are things such as parked cars, motorbikes and rocks; fixed furniture stays.

**Practising in a bay.** While the car stands, the confirm control (F, R3 with D-pad down, or the button set up
on a steering wheel) marks an empty bay within 25 m. Each further press takes the next of the six nearest, and one after the
last clears the choice. The bay is outlined in violet as in the lessons. A card says where it is and, once the car stands
in it, what is still wrong by the rules of the easy lessons. When the car has stood correctly in P for two seconds, with the
parking brake on and the engine off, a short recap shows the facts once. Nothing is saved, failed or unlocked. Driving
more than 40 m away, or to another floor, clears the bay quietly. Every map has at least three bays that both cars can
reach, and a bay with a car or a person in it cannot be marked.

**On the ground.** A soft dark patch lies under every car, so the learner sees where it stands and how near
it is, also in the mirrors and the camera pictures. It is fainter at night, in fog and in rain.

**Round mirrors.** At the blind corners of the basement and the car park hang round mirrors, 80 cm across, that
show what comes round the corner, curved and small as in a real one, also at night. Falling rain is left out of
them. Looking into one does not count as looking in the car's mirrors. The performance preset shows a painted
picture instead.

![A round mirror at a corner of the car park by day and of the basement at night, each showing a car that is still behind the wall](images/app/round-mirrors.png)

![Cars on the one-way street by day, each with a soft dark patch on the road under it](images/app/ground-patches.png)

**Other road users.** Cars and walkers turn smoothly, cars with their front wheels turned into the
bend. Cars use their lights and indicators, slow for corners and bad weather,
and brake for the learner. Every car, the learner's too, shows white headlamps with a halo in front and dim red
rear lights while its headlights are on, bright red ones with a bar in the middle while it brakes, and white
ones right above the red in reverse.
Parked cars stay dark. Walkers keep to sidewalks and walls, and cross the
road at fixed places. For a fast or close car they
step aside or wait; they walk on when it is slow or far away, and walk round a stopped car or
turn back.

On the one-way street, cars wait behind a stopped learner. On the middle of the main street, the
first car overtakes when the other lane is clear. In the basement, cars come in from the street
down one ramp and leave up the other. They wait behind a stopped learner for as long as it takes.
Where aisles meet on the east side, cars about to join also give way to the learner.

In the alley, the two-way street and the park, cars also wait behind a stopped learner, but one
held nose to nose backs out after a few seconds. The alley's single car comes out of a side lane and
goes the learner's way; it waits in the gateway for a learner at the first corner. On the two-way
street, one car gives way to the other beside the parked row, and oncoming cars wait for a learner
there. In the park, one car drives each way, round bends hidden by bamboo.

In the car park, one car comes in from the street, drives up to the roof and down again, and leaves.
Another keeps circling the middle deck, and each deck has a walker. The cars wait behind a stopped learner
for as long as it takes, and give way to a learner turning in where the ramps meet the aisles.

| Daytime | Night |
|---|---|
| ![One-way street at noon: a car passes the learner while a walker uses the sidewalk](images/traffic/day-traffic.png) | ![Two-way street at night, from behind the learner's car, its rear lights dim red: an oncoming car whose headlamps shine white, each with a halo](images/traffic/night-traffic.png) |

**Contact.** Touching an obstacle, car or person, or leaving the map, stops the drive. *Đặt lại gần
đây* puts the car back at a safe place it passed a few seconds earlier, standing in P. The time, the
weather, the road users and the car's switches carry on as they were. *Đặt lại xe* begins the drive again
at the start, and the learner can also return to the menu. The first choice has the focus, so Enter takes
it, and so does the pause button of a gamepad or steering wheel. Lessons always begin again.

**Leaving a drive.** Once the car has moved, *Quay lại menu*, *Thử lại bài học* and *Đặt lại xe* in the pause
menu say what will be lost and ask first. The focus is on *Ở lại*, and `Escape` and the pause button of a gamepad
or steering wheel mean the same. Closing or reloading the page asks too, in the browser's own words. Nothing is
asked after a finished lesson, after a contact, or once the car stands in the marked bay.

![A paused lesson behind the question whether to go back to the menu: the lesson will stop and not count](images/app/leave-question.png)

## Controls

The first visit opens a three-step introduction to the goal, the controls and the pace. It
can be skipped, and replayed from Help. The main menu and Help also open the
[user guide](guide/park-core-huong-dan-su-dung.pdf), a PDF in Vietnamese. The
[English one](guide/park-core-user-guide-en.pdf) is linked only from here and the README. Small buttons at the bottom of the main menu open the
licence, disclaimer, security, privacy and app information, beside a link to the source code.

![First introduction step: a car in its bay and the three conditions for finishing](images/app/onboarding.png)

### Keyboard

The keyboard is the default.

| Key | Action |
|---|---|
| `W` | Throttle |
| `S` | Brake; it never reverses |
| `A` / `D` | Steer |
| Arrow keys, with the brake held | Move the gear stick |
| `Space` | Parking brake |
| `Q` / `E` | Left / right indicator |
| Mouse | Look around |
| `M` | Choose a mirror, then tilt it with the arrow keys |
| `L` | Headlights |
| `K` | Wipers |
| `B` | Seat belt |
| `H` | Hazard lights |
| `I` | Start or stop the engine |
| `F` | Confirm a lesson step, when stopped |
| `C` | Inside or chase view |
| `O` | Overhead view |
| `U` | Reversing camera |
| `T` | Path estimate |
| `R` | Parking sensors |
| `N` | Sound |
| `V` | Full screen |
| `Escape` | Pause and help |

**Gear stick.** The gate has P, R, N and D from top to bottom, with a channel on the right.
From P to D is right, down, down, down, left. The stick moves only when the car is stopped
and the brake is at least 20% pressed.

### Gamepad

Choose *Tay lái / gamepad* as the input and check the controls once before driving. Defaults for
a standard Xbox-style gamepad:

| Control | Action |
|---|---|
| `RT` / `LT` | Throttle / brake |
| Left stick | Steer |
| Right stick | Look around |
| D-pad, with the brake held | Move the gear stick |
| `A` | Parking brake |
| `LB` / `RB` | Left / right indicator |
| `X` / `B` / `Y` | Look left / right / back |
| `R3` | Centre the view |
| `L3` | Tap for headlights, hold for wipers |
| `R3` + D-pad left / up / right | Seat belt / hazard lights / engine |
| `R3` + D-pad down | Confirm a lesson step, when stopped |
| `Menu` | Tap to choose a mirror, then tilt it with the D-pad |
| `Menu` + D-pad up / right | Inside or chase view / overhead view |
| `Menu` + D-pad left / down | Path estimate / parking sensors |
| `Menu` + `Y` | Reversing camera |
| `View` | Pause; press again to resume |

Hold the first button of a combination, then press the second. Only sound and full screen need the
keyboard.

The D-pad moves the stick, and the combinations work, only on controllers the browser reports as standard. On any other
device without R and D buttons, hold the brake and use the arrow keys.

While a gamepad is selected, the keyboard still works for everything except throttle, brake
and steering. After pausing, release the pedals before resuming. If the browser does not
recapture the mouse, click the resume button.

### Wheels and calibration

Choose *Tay lái / gamepad* as the input, then pick a suggested profile and check each
movement, or capture every control by hand. Wheels change gear with their own R and D
buttons. The optional steps assign buttons for indicators, looking, pausing, mirrors, lights,
wipers and the other switches, confirming a step and the five views.

![Calibration: a controller drawing, the current instruction and the capture button](images/app/calibration.png)

A saved calibration must be checked again after reconnecting. Profile names are suggestions;
no wheel or controller has been certified.

**Rumble.** A supported controller shakes for curbs, wheel stops and collisions, for gear changes
and switches, and lightly while steering, braking or accelerating. It is rumble only: browsers cannot send steering
force feedback, and many wheels get no rumble at all. Turn it off or change its strength in
*Cài đặt*, under *Âm thanh*.

## Cars and views

There are two cars, a sedan (*Sedan (xe 4 chỗ)*) and a compact crossover (*CUV (xe gầm
cao)*), each with its own size, cockpit and working dashboard. Pictures are in the
[asset catalog](asset-catalog.md).

- **Inside view:** look around, lean to look over a shoulder, and use three live mirrors.
- **Chase view:** follows from behind.
- **Overhead view:** a picture from above, like the 360° camera of a real car. What
  lies on the ground is in its true place, and what stands on it leans away from the car.
- **Reversing camera:** a picture of what is behind the car, only while the
  car is in R. Lines on the ground mark 0.5, 1.5 and 3 m behind it, and dashed lines bend with the
  steering. Looking at it does not count as looking around.
- **Camera screen:** in the inside view, a screen in the middle of the dashboard shows one of the two
  cameras: the reversing camera in R when it is on, or else the overhead view. It says so when no camera is
  active, and is dark while the engine is off. In the chase view both are small pictures in the corner.
- **Path estimate:** shows where the car goes at the current steering angle.
- **Mirrors and seat** can be adjusted when the car is stopped in P or on the parking brake.

![Chase view of the CUV in lesson 1, with the overhead view in the corner](images/app/driving.png)

![Inside view of the CUV in R: the screen in the middle of the dashboard shows the reversing camera with its lines](images/app/camera-screen.png)

**Parking sensors** show the nearest distance in front and behind, with a colour, a label and
a beep. They can miss objects and do not confirm that the way is clear.

## Settings

*Cài đặt* has three tabs, from the menu or a paused drive:

- *Góc nhìn*: view, overhead view, reversing camera, path estimate, steering cues, field of view, seat, mirrors and graphics.
- *Âm thanh*: overall volume, driving sounds, and rumble strength.
- *Điều khiển*: keyboard or controller, and calibration.

Over a paused drive the settings stand on the left, in the place of the pause menu, and each change shows at
once in the picture beside them. Four buttons put the view, the mirrors, the field of view and the seat back.
Each is off while there is nothing to put back.

![Settings over a paused drive, view tab: the road and the mirrors stay in view on the right](images/app/settings.png)

Graphics has three presets, for quality, balance and performance, and separate controls for
resolution, frame rate, edge smoothing, mirrors and the overhead view (the reversing camera follows the overhead view's). *Đo hiệu năng*
measures the chosen settings on this computer. Both can be used only from the menu, not from a
paused drive.

When a drive stays under 50 frames a second for several seconds, on a screen that can do better,
the pause panel or the results offer the next lower level (*Máy đang chạy hơi chậm*). It counts
from the next drive. Nothing changes without a yes and nothing shows during a drive. A no is
remembered and the app does not ask again; after a yes to the middle level, the lowest may be offered once too.

## Offline use and installation

After one complete visit online, the whole app works without internet. The download, user guide included, is about 17 MB and runs in the background. The top right corner of the menu shows *Sẵn sàng dùng ngoại tuyến* when it is done, and below it the version and the build, such as *0.5.0 · 61fce57*.

Each time the menu opens, the app looks for a new version. The same corner says so with a moving bar,
*Đang tìm phiên bản mới…* and then *Đang tải phiên bản mới…*, without a percentage, because the browser
does not report one. A check that ends within 0.3 seconds shows nothing. When the new version has
downloaded, *Đã có phiên bản mới.* stands there with *Cập nhật ngay*. It never interrupts a drive, and
saved progress is kept.

In browsers that offer it, such as Chrome and Edge on desktop, the menu also shows *Cài đặt
ứng dụng*. The installed app has its own window and the same features.

Progress, settings and history stay in the browser. Each browser keeps its own, so an app
installed from Chrome and one from Edge do not share them.

## What it does not claim

Park-Core is a prototype for practice. It is not an official driving test, it does not
replace a qualified instructor, and finishing every lesson does not prove real driving skill.
