# Version 0.2.0 and the release button

Status: approved by the owner on 2026-12-25.

## Intent

Give people a named, tested version of Park-Core that they can read about and return to, and a way to make the
next one. 0.2.0 is the first release: the app has said 0.1.0 since it began, with no tag or release.

## Goals

- The app, the README and GitHub all say 0.2.0.
- One button on GitHub creates a release, and refuses a commit that is not live and fully tested.
- All of it is ready now, and nothing is merged or published before #117 is complete.

Not goals: automatic releases, a release for 0.1.0, deploying from tags, a GitHub milestone, built files attached
to the release. The site still deploys on every merge to `main`.

It has failed if the live site says 0.2.0 before #117 is in, or if a release can point at an untested commit.

## Approaches

1. **A button after checks. Chosen by the owner.** One extra click, and nothing is published by accident.
2. Automatic when the version changes. No click, but the merge becomes the release, perhaps before the full
   browser tests ran on it.
3. A release bot that reads commit messages. Ours do not follow the format it needs.

## Design

**Version.** `package.json` and `package-lock.json` change to 0.2.0. The About page follows by itself. The sample
values in `info-content.test.ts` change too. Dated design records keep 0.1.0.

**README.** A version badge beside the others, read from `package.json` on `main`.

**Notes.** `docs/releases/v0.2.0.md`, in English, for learners first: what the app offers, what the last maps
changed, how to open it, the user guide, and the prototype limits. The wiki copies it, like every document.

**Button.** `.github/workflows/release.yml`, started by hand on `main`, with nothing to type. The rules live in a
small tested script in `tools/`. The run stops, saying what to do, unless:

- it was started on `main`, and both package files hold the same version
- no tag or release has that version
- `docs/releases/v<version>.md` exists
- the Pages run on `main` for this exact commit passed, so it is live
- the Full tests run on `main` for this exact commit passed; if not, start Full tests by hand and try again

Then it creates the tag `v<version>` on that commit and the release "Park-Core <version>" with the notes. Only
that step can write to the repository.

**Development guide.** `docs/development.md` explains how to make a release, and tells it apart from a deployment.

## Order

1. Now: build all of this on one branch and open it as a draft pull request marked "on hold for #117".
2. Hold until PR #135 and the car park pull request are merged and #117 is closed.
3. Merge `main` in, update the notes with what #117 finally shipped, and run the checks again.
4. With the owner's go-ahead: merge, wait for Pages, start Full tests on `main`, then press the button.
5. Check the release page, the tag, the README badge and the live About page.

No other pull request should merge between the merge and the button. If one does, the button asks for new tests.

## Limits

- The button can only be started once it is on `main`, so its first real run is the 0.2.0 release. Its rules are
  unit-tested before that, and a refused run creates nothing.
- After the release, later merges still say 0.2.0 until the next version change. The About page also shows the
  exact build.

## Left to the builder

The script's shape, the wording of its messages, the badge's colour and place, and the wording of the notes.
