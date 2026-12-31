# GitHub Copilot Instructions for Park-Core

## Project Context & Objectives

- **Project Name:** Park-Core
- **Description:** Web-based 3D parking simulator (1st/3rd person) focused on training and spatial guidance.
- **Tech Stack:** TypeScript, Vite, Three.js (rendering), Cannon-es (physics).
- **Core Constraint:** Extreme token efficiency to remain under GitHub Copilot Pro+ limits. Code generation must avoid complex graphics, dynamic shaders, or heavy architectural abstractions.
- **Additional Context:** See the [architecture](../docs/architecture.md) and
  [asset catalog](../docs/asset-catalog.md).
- **Asset tasks:** Follow the [shared asset workflow](../docs/asset-pipeline.md):
  inspect references, record inferred choices and feature impacts, generate a
  candidate, and present runtime comparison captures for developer approval.

## Token & Code Optimization Rules

- **Zero Fluff:** Provide raw, functional code without verbose explanations, conversational filler, or excessive inline comments.
- **Strict Typing:** Write strict TypeScript. Define interfaces for state, telemetry, and input beforehand. This reduces AI hallucination loops and saves debugging tokens.
- **Micro-Scoping:** Output only the specifically requested function or file. Never rewrite unchanged sections of a file.
- **Fallback Simplicity:** If a mathematical or 3D coordinate problem requires deep reasoning, default to the simplest hardcoded or static alternative to conserve Premium tier requests.

## Technical Implementation Rules

### Rendering (Three.js)

- Treat 1440p at 60 Hz or more as the approved benchmark target (p95 <=18 ms, mean >=57 FPS, zero loss, the same for every screen), not a verified compatibility guarantee; more than 60 Hz can be measured, but no result exists yet.
- **Lighting:** Author models unlit; the app lights them at load for the shipped weather and times of day. No dynamic shadows.
- **Mirrors:** Implement rearview and side mirrors using RenderTargets, but cap their update rate to 15 FPS to conserve draw calls.
- **360 Camera:** Simulate via a single high-altitude orthographic camera facing downward, composited on top of the UI.
- **UI:** Use vanilla HTML/CSS DOM overlays. Avoid React/Vue/Svelte to minimize framework overhead.

### Physics (Cannon-es)

- Use `RaycastVehicle` for all vehicle mechanics.
- Implement Ackermann steering geometry.
- Drivetrain is automatic only (P, R, N, D). Simulate idle creep (moving forward slowly without throttle in D).
- Use simple bounding box colliders for environment mapping.
- **Parking Sensors:** Attach raycasters to front/rear bumpers mapped to UI proximity arcs.

### Hardware & Controls

- Keys, gamepad buttons and calibration: see [controls](../docs/features.md#controls).
- `src/input/bindings.ts` is the only table of keys and buttons. Do not repeat it elsewhere.

## Design Language

- **Aesthetic:** High-contrast minimalist HUD.
- **Accent Color:** Violet, from the `--accent-*` values in `src/ui/theme.css`. Amethyst (`#9B59B6`) is only for target bays and path lines in the 3D scene.
- **Color Restrictions:** Green, yellow and red carry a meaning (ready, warning, danger, sensor distance). Do not use them, blue or orange as an accent.
