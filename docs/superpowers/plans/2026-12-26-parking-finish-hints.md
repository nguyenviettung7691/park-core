# Parking finish hints: plan

Design: [2026-12-26-parking-finish-hints-design.md](../specs/2026-12-26-parking-finish-hints-design.md). Each step is
test-first.

1. **Pin the rule.** A sweep of poses over the nine lessons and both cars, against a rule written out again in the
   test, passes on the old code and must keep passing.
2. **Reasons** in `parking.ts`: lines (part, past or close), angle, kerb. `updateParking` uses them.
3. **Tick**: the `target` region checkpoint uses the whole car; `alternativeRegionId` keeps the middle.
4. **Hints** in `parking-hints.ts`: when they show, and steadying.
5. **Preview and app**: one event, sent on change only, cleared when an attempt ends or a new one starts.
6. **Step card**: the block, its live region, its look.
7. **Guide**: chapters 2, 5, 8 and 13 in both languages, and `changelog.json`. The build waits for #145.
8. **Pictures** for the owner, `npm run test:affected`, PR.
