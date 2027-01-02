# Free drive

No lessons, just you and the car. Free drive does not unlock lessons and is not recorded in the history.

## Start a drive

You choose the map, the time of day, the weather and what is on the road under {ui:freeDrive}, as shown in [chapter 3](03-main-menu.md).

1. When you have chosen, press {ui:startFreeDrive}.
2. Fasten your seat belt, change gear and drive as in the lessons.
3. To go back to where you started, press {key:pause} and choose {ui:resetPreview}.
4. To change the map, press {key:pause}, choose {ui:closePreview}, then choose again.

Once the car has moved, {ui:resetPreview} and {ui:closePreview} ask first, as in a lesson. After a collision they do not ask.

## People, cars and obstacles

Three switches under {ui:worldElementsLabel} decide what is on the road. For quiet practice, turn all three off.

| Switch | When it is on |
|---|---|
| {ui:worldPedestrians} | People walk about on every map |
| {ui:worldCars} | Cars drive around on every map |
| {ui:worldObstacles} | There are extra motorbikes and parked cars, or rocks and branches in the park |

People and cars try to avoid you, but not always in time:

- Pedestrians stop and wait, or step aside, when your car comes. If your car blocks their way, they walk round you or turn back.
- Cars brake when you are in front of them, and wait until you move on. In {map:roadside}, they may overtake you, but only in the middle part of the street. In {map:alley}, {map:two-way} and {map:park}, a car that meets you nose to nose backs away after a few seconds.
- In rain and fog, all the cars drive more slowly, except in {map:garage} and under cover in {map:carpark}.

## Six maps

Just starting? Choose {map:garage}. For parking beside a kerb, choose {map:roadside}, {map:two-way} or {map:park}. For tight spaces, choose {map:alley}. All the pictures are seen from above.

{shot:map-garage | Wide, indoors and one-way, with two ramps, many pillars and marked bays. Good for reversing into a bay.}

{shot:map-roadside | A shopping street about 100 m long, with two one-way lanes and a loop round a block. Good for parallel parking.}

{shot:map-alley | Small alleys between houses, only a little wider than the car. Good for driving slowly and watching the mirrors.}

{shot:map-two-way | A street with shops, a crossing and cars parked at the kerb. Good for parking while cars go by.}

{shot:map-park | A road past a lotus pond, with a gravel parking place on each side. Good for pulling over.}

{shot:map-carpark | Three levels, one-way, the lower two covered. Good for driving on ramps and entering angled bays.}

In {map:garage} and {map:carpark}, round mirrors hang at the blind corners. [Chapter 6](06-views.md) shows how to use them.

## Practise parking in an empty bay

To practise parking without starting a lesson, choose an empty bay nearby. It turns violet, as in the lessons, and Park-Core tells you when you have parked correctly. Every map has at least three bays.

{shot:bay-practice | A bay just chosen in the park. The card says on which side the bay is and how far away.}

1. Stop completely, no more than 25 m from an empty bay, then press {key:acknowledge}. On a gamepad it is {pad:acknowledge}, and on a steering wheel the button you set up for confirming a step.
2. Read the card {ui:bayTitle} to see where the bay is. For another bay, press the same key again while the car stands still.
3. Drive into the bay, change to P, set the parking brake and turn off the engine. If the car stands in the bay but not correctly, the card says what is still wrong.
4. Keep still for two seconds. The panel {ui:bayParkedTitle} opens with the measurements of this parking, as in [chapter 9](09-results.md).
5. Press {ui:bayDriveOn}, then press {key:ignition} to start the engine and drive on.

With each press Park-Core moves on to a bay a little further away, up to six bays. A bay straight behind the car comes last. One more press after the last bay clears the choice. You cannot choose a bay with a car or a person in it.

The rules are those of lessons 1 to 4: the whole car is inside the bay and at most 8 degrees off. In a bay beside a kerb, the body of the car is 15 to 30 cm from the kerb. If it is not right yet, correct it: no mistake ends the practice. Only a collision still stops the drive, as always.

| While you practise | The bay you chose |
|---|---|
| You drive on, more than 40 m from the bay or to another floor | Cleared by itself, and not counted as a mistake |
| Another car enters the bay and stands there for two seconds | Cleared, with a message |
| You collide, then press {ui:putBack} | Kept, with the measurements starting again from zero |
| You press {ui:resetPreview}, or change the car or the map | Gone |

> This panel is shown only once. It is not saved in the history and does not unlock lessons.

## Time of day

The time of day changes only the light, not how the car drives.

- {time:daytime}, {time:noon} and {time:afternoon}: bright, and the easiest to see in.
- {time:daybreak} and {time:sunset}: the light is weaker, and the other cars have their lights on.
- {time:night}: very dark. Press {key:headlights} before you move off.

Street lamps, shop signs and shops light up at {time:daybreak}, {time:sunset} and {time:night}, and in {weather:fog}, {weather:heavy-rain} and {weather:storm}. The lamps under a roof, as in {map:garage}, are always on. Under each lamp there is a faint patch of light on the ground. It helps you see who is standing there, but you still need your headlights.

{shot:night | Night in the one-way street. There is a faint light under each street lamp, but you see clearly only the part of the road in your headlights.}

## Weather

Rain makes the road more slippery, so the car takes longer to stop. Rain and fog also hide what is far away. In {map:garage} and under cover in {map:carpark}, the road is always dry. The roof and its ramps get wet.

| Weather | Tyre grip | Everything is hidden beyond |
|---|---|---|
| {weather:clear}, {weather:cloudy} | Normal | Nothing is hidden |
| {weather:fog} | Normal | 25 m |
| {weather:light-rain} | Down to 75% | 120 m |
| {weather:heavy-rain} | Down to 60% | 60 m |
| {weather:storm} | Down to 55% | 40 m |

{shot:fog | Fog in the alley. The far end has faded away completely.}

{shot:storm | A storm in the alley. Turn on both the headlights and the wipers.}

> When it rains, brake earlier and do not steer sharply.

## After a collision

The drive stops when the body of the car touches a person, another car or an obstacle, or when you leave the map through a gateway or past the end of a road. You cannot drive on from there.

{shot:contact | The car has just hit the back of a parked car. The message says that it touched an obstacle or the ground.}

1. Read the message. It says what stopped you: a person, a moving car, an obstacle such as a parked car, or the end of the driving area.
2. Press {ui:putBack}. The car goes back to a safe place you have just passed and stands there in P, with the parking brake on. The time of day, the weather, the people and the cars on the road stay as they were.
3. To go back to where you started and begin again, press {ui:resetPreview}.
4. To change the map or take a break, press {ui:closePreview}.

You do not need the mouse. {ui:putBack} is already selected, so just press Enter on the keyboard, or the pause button on your gamepad or steering wheel.

> If you collide again soon after, the car goes back further. When there is no safe place nearby, it goes back to the start.
