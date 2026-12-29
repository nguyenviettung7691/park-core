# Park-Core

[![Build and deploy](https://github.com/nguyenviettung7691/park-core/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/nguyenviettung7691/park-core/actions/workflows/pages.yml)
[![Nightly tests](https://github.com/nguyenviettung7691/park-core/actions/workflows/full-tests.yml/badge.svg?branch=main)](https://github.com/nguyenviettung7691/park-core/actions/workflows/full-tests.yml)
[![Live site](https://img.shields.io/website?url=https%3A%2F%2Fpark-core.nguyenviettung.id.vn&label=live%20site)](https://park-core.nguyenviettung.id.vn/)
[![Version](https://img.shields.io/github/package-json/v/nguyenviettung7691/park-core?label=version)](https://github.com/nguyenviettung7691/park-core/releases)
[![Three.js](https://img.shields.io/github/package-json/dependency-version/nguyenviettung7691/park-core/three?logo=threedotjs&label=Three.js)](https://threejs.org/)
[![cannon-es](https://img.shields.io/github/package-json/dependency-version/nguyenviettung7691/park-core/cannon-es?label=cannon-es)](https://pmndrs.github.io/cannon-es/)
[![TypeScript](https://img.shields.io/github/package-json/dependency-version/nguyenviettung7691/park-core/dev/typescript?logo=typescript&label=TypeScript)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/github/package-json/dependency-version/nguyenviettung7691/park-core/dev/vite?logo=vite&label=Vite)](https://vite.dev/)
[![Code: MIT](https://img.shields.io/badge/code-MIT-9B59B6)](LICENSE)
[![Artwork: CC BY-NC 4.0](https://img.shields.io/badge/artwork-CC%20BY--NC%204.0-9B59B6)](public/assets/LICENSE)

Park-Core is a 3D parking simulator that runs in the browser. It teaches slow manoeuvres and
spatial awareness, with an interface in Vietnamese.

**[Open Park-Core](https://park-core.nguyenviettung.id.vn/)** in a desktop browser such as
Chrome or Edge, in a window at least 1024 px wide. A laptop with built-in graphics can be enough:
the weakest one [measured](docs/development.md#results-so-far) holds 60 frames per second.

**User guide (PDF):** [Hướng dẫn sử dụng](docs/guide/park-core-huong-dan-su-dung.pdf) ·
[English guide](docs/guide/park-core-user-guide-en.pdf). The game opens the Vietnamese one
from the main menu and from Help.

![Main menu: a bar of buttons, the selected lesson with its diagram, and the path of nine lessons](docs/images/app/menu.png)

## Features

- **Nine lessons**, from driving forward into a bay to parallel parking in a storm
- **Step-by-step guidance** with a live checklist, looking reminders and a recap
- **Free drive** on six maps, with six times of day and six kinds of weather
- **Other road users**: walkers and cars that react to the learner
- **Two cars** with working dashboards, a camera screen, live mirrors and parking sensors
- **Inside, chase and overhead views and a reversing camera**, with an estimate of the car's path
- **Keyboard, gamepad or steering wheel**, with rumble where supported
- **Works offline** after one visit, and can be installed as an app
- **Private**: progress stays in the browser, with no account

| Chase view with the overhead picture | Inside view during a lesson |
|---|---|
| ![CUV from behind in the basement car park, with a view from above in the corner](docs/images/app/driving.png) | ![Lesson from the driver's seat, with the step card, sensors, speed and gear](docs/images/app/hud.png) |

See [all features](docs/features.md).

## First drive

| Key | Action |
|---|---|
| `W` / `S` | Throttle / brake |
| `A` / `D` | Steer |
| Arrow keys, with the brake held | Move the gear stick |
| `Space` | Parking brake |
| Mouse | Look around |
| `Escape` | Pause and help |

From P to D, hold `S` and press right, down, down, down, left. Then press `Space` to release the
parking brake. See
[all controls](docs/features.md#controls), including gamepad and wheel.

## Run it locally

You need Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`.

```powershell
npm ci
```

```powershell
npm run dev
```

Tests, builds and releases are described in [development](docs/development.md).

## Documents

- [Features](docs/features.md): what the app does and how to control it
- [Changing the user guide](docs/guide/README.md): how its text, pictures and PDFs are made
- [Architecture](docs/architecture.md): how it is built, and the rules it keeps
- [Development](docs/development.md): set up, test, measure and release
- [Asset pipeline](docs/asset-pipeline.md): how to change a 3D model
- [Asset catalog](docs/asset-catalog.md): the cars and maps that ship today

`docs/superpowers/` holds dated design records. They are not updated.

## Prototype limits

Park-Core is a prototype. It has not been validated by a driving instructor, on real steering
wheels, or against a real car. It does not prove driving skill, and it does not replace
qualified teaching or supervised practice.

## Licence

Code, tools and documents are [MIT](LICENSE). The 3D artwork, its
[sources](tools/asset-designs/LICENSE) and pictures of it, in the
[documents](docs/images/LICENSE) and the [user guide](docs/guide/LICENSE), are
[CC BY-NC 4.0](public/assets/LICENSE): free to share and adapt with attribution, but not for
commercial use. Third-party packages keep their own licences.
