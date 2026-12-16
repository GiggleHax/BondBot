## 2026-12-10 — Run progress timeline

- Implemented design 03 in the existing web/Electron tool disclosure. Explicit public milestones appear before their associated tool calls live and in saved replies. They do not become chat messages; provider reasoning is not a source for milestones. The tool activity setting still controls the disclosure. Native mobile is unchanged.
- Kept existing action-row markup, tool categories, failure indicators, palette selectors and theme tokens intact. Tests compare the themed tool row markup with and without a milestone, and cover live event ordering, replay, and final reply text.
- Verification: 510 focused tests passed. Biome (changed source files), `git diff --check`, and contracts/core/adapters typechecks passed. The web typecheck reported Markdown dependency type mismatches in unchanged `markdown-math.ts`. Browser E2E and prompt evals were not run. No deployment.

## 2026-12-10 — Branch deployment preparation

- Rechecked the deployment diff: 443 tests across the disclosure, executor, message events, and snapshot replay suites passed; Biome passed for all 13 changed source files, and `git diff --check` was clean.
- No schema, migration, Compose, or theme changes. Deploy by building the shared app image from this branch and verifying the running API, web, worker, and supervisor use it.

## 2026-12-11 — Timeline 03 local merge

- Included the finish-check fix so repeated retry verdicts publish only one final reply. Kept the macOS RAM patch separate for batch testing.
- Biome, staged diff checks, and 453 focused tests passed on the tested checkout. The full suite and browser E2E were not run; nothing was deployed.

## 2026-12-11 — BondBot minor version bump

- Bumped web and desktop to 0.29.0 and the API to 1.31.0. Added release notes for the run timeline, duplicate-reply fix, and macOS RAM meter.
- Biome and a version consistency check passed. No builds, tags, or deploys ran.

## 2026-12-11 — Sparse timestamps integration

- Reconciled progress milestones with tool call timestamps, preserving grouped calls, pending call timing, and finish times in both live updates and replay. The integration regression fails on the main-side reducer and passes with the combined behavior.
- Installed frozen-lockfile dependencies and generated Prisma types. All 514 focused tests passed across 11 suites, along with changed-file Biome, `git diff --check`, and the contracts, core, adapters, and mobile typechecks.
- Full lint still flags unchanged workspace YAML formatting. Repository ratchets also fail on main; web typecheck remains blocked by the unchanged Markdown dependency type mismatch. Browser and native screenshots were not run.

## 2026-12-11 — Sparse timestamp review and release bump

- Added one reply clock for mixed-content web replies. Hidden tool steps no longer suppress delayed reply clocks on web or mobile.
- Call events include any finish already recorded when emitted; both live and replay preserve it even if completion arrived before the call event.
- Reproduced all five regression assertions before fixing them; 408 focused tests, changed-file Biome, diff checks, and core and mobile typechecks passed. Full lint and repository checks still report baseline issues. Direct adapter and web typechecks report errors in unchanged Stripe and Markdown code. Browser and native E2E were not rerun; the separate single-call duplicate clock is unchanged.
- Bumped web and desktop to 0.30.0 and API to 1.32.0; added release notes. No deployment.

## 2026-12-11 — Card action rail clock on narrow screens

- Below the `md` breakpoint the transcript pads 1rem, so a card frame leaves 144px beside it, and a rail with the clock and three actions needs 146px. That rail made the chat scroll 2px sideways at 720px. Card rails with three or more actions now hide the clock below `md`; the exact time stays in More. Bubbles and two-action rails keep their clock.
- Reproduced on `main` at `d54478ee`. Chromium `transcript-width.spec.ts` passes against a local gallery build. At 720px, the secret and product card rails show three actions with no clock. The MCP approval rail keeps its clock. At 1024 and 1440px every rail shows its clock, with no overflow. 36 focused unit tests, changed-file Biome, and `git diff --check` passed. The web typecheck reports the same Markdown dependency errors as clean `main`. Nothing was pushed or deployed.

## 2026-12-11 — Single tool call duplicate clock

- An expanded single tool call no longer repeats the header clock on its row when both show the same time. Distinct row clocks, multicall clocks, the three-minute threshold, collapse/expand, and reply clocks are unchanged.
- Reproduced on `main` at `d54478ee`. Seeded Chromium before/after screenshots covered live, reload, pause/resume, collapsed, and expanded states. 72 focused tests across six suites, changed-file Biome, and `git diff --check` passed. The web typecheck reports the same two Markdown dependency errors in unchanged `markdown-math.ts` as clean `main`. Browser E2E suite and native were not run; nothing was pushed or deployed.

## 2026-12-13 — Expo SDK 58 iOS simulator preflight

- Aligned the four native dependencies with Expo 58.1.3 and moved the unchanged SwiftUI bottom-sheet patch to `@expo/ui` 58.1.2. Expo preflight and the frozen lockfile check pass without relaxing dependency policy.
- Clean iOS prebuild replaced stale `expo-sharing` source paths and installed all 156 pods. The documented Release command now selects `--scheme BondBot` explicitly; without it, Expo selected the watch target.
- Mobile typecheck, focused tests (51), manifest formatting and diff checks passed. The full mobile suite did not finish within 60 seconds.
- The Release build succeeded and installed and opened version 1.0.25 (1) on an iPhone 18 Pro simulator; the installed app contains its JS bundle. Expo push and updates were detached. Physical-device signing, TestFlight and push delivery were not tested.

## 2026-12-13 — BondBot app image release tags

- Desktop workflows create Git release tags with `GITHUB_TOKEN`, which does not trigger the tag-push image workflow. The main app build now tags the checked manifest with the exact version on a version bump and verifies it matches the commit tag. Unchanged versions are left alone; pending main image builds queue rather than replacing one another.
- Publication regression smoke failed before the fix and passed after it. Compose smokes, ShellCheck, and Biome passed. The installed actionlint needs exclusions for documented queue syntax and the existing matrix output filter; repo checks reproduced the clean-main failures. Typecheck could not start without Turbo in the worktree. No live publishing or deployment was triggered.

## 2026-12-13 — Skill-pack and image publication CI follow-up

- Fixed the four skill-pack ratchets with scoped `useSave`, shared headings, separate mobile metadata, and library tests that run without native module mocks. Removed the now-unused mobile mock allowance.
- Updated the image publication workflow test to require retained queued builds while validation jobs still replace waiting runs. The production workflow was not changed.
- `pnpm checks` (327), targeted Vitest (35), `pnpm lint`, mobile typecheck, and `git diff --check` passed. Web typecheck reproduced all 59 diagnostics from clean main with the same dependency cache. The full Vitest run and native/browser smoke were not run.

### 2026-12-15 — Keep visible reasoning through live work updates

Live work updates keep the run's reasoning when a saved update replaces its streamed text. Completion can save a reasoning-only reply; a failed turn keeps only its streamed reasoning alongside any partial reply. Reasoning blocks remain excluded from conversation replay. Both regressions failed on main; 190 focused tests passed after the fix. Cancellation and browser CI were not verified.

### 2026-12-15 — Latest reasoning shimmer

Web chat animates only the latest reasoning paragraph for the same active run, using the existing reduced-motion-aware shimmer. The activity store now accepts transient thinking markers without moving the durable event cursor. The regression failed before the fix; 164 focused tests passed after it. Browser CI is not yet verified.

### 2026-12-15 — Expand tool usage history

Added per-tool disclosure and a group Expand all control. A separate protected message field retains redacted call details without changing model replay. The owner-scoped reader leaves details out of snapshots and live events. Passed 22 focused tests, 327 repository checks, changed-file Biome, and web and adapter typechecks. The API typecheck was killed locally; the PostgreSQL privacy regression and browser suite await CI.

Re-redact displayed arguments and results at finalization against secrets learned later in the turn. All three capture tests passed with the new regression.

Review follow-up: Withhold display arguments and results when recognizable cookie or authentication headers are present, suppressing marked results before the display size limit. Model replay is unchanged. Exercised the authenticated tool-usage RPC through its router on PostgreSQL 18.7 using the runtime role: the run owner receives saved details, and a second Space member can read the reply but not those details. The five privacy regressions failed before the fix; 45 focused tests, the PostgreSQL test, 327 repository checks, the adapters typecheck, changed-file Biome and `git diff --check` passed.

## 2026-12-15 — Mobile trackpad declaration

- Reproduced TS2353 in the supervisor suite. The mobile trackpad implementation accepted options that its declaration did not list. Matched the declaration to the implementation without changing runtime behavior.
- Supervisor typecheck, 594 supervisor tests (17 skipped), 327 repository checks, changed-file Biome, and `git diff --check` passed. Full lint reported existing formatting errors in the changelog and updater publication test. Browser E2E was not run locally.

## 2026-12-15 — Restore protected RPC coverage

- Reproduced TS2345 in `@rakazo/testkit` on `main`. The exhaustive authorization fixture omitted `threads/toolUsage`, added in #86. Added it to the existing HTTP 401 matrix without changing production authorization or the exhaustiveness guard.
- `pnpm --filter @rakazo/testkit check`, changed-file Biome, and `git diff --check` passed. The database-backed authorization run timed out locally; full lint and repository checks did not complete cleanly locally. CI still needs to run.

## 2026-12-15 — Native computer macOS leg on the self-hosted Mac

- `ci.yml` `native-computer` now picks `[self-hosted, macOS]` for the `macos-latest` matrix leg when the PR head is in this repo; fork PRs keep `macos-latest`, so outside code never runs on the self-hosted Mac. The matrix value and check names are unchanged, and Windows is untouched.
- The job only runs on pull requests (it needs the PR-only `changes` job), so there is no push case. Editing `ci.yml` sets `native=true`, so this PR exercises the self-hosted leg.
- Verified: actionlint reports no new findings (the same three existing `concurrency.queue` findings as main) and `git diff --check` passes. The self-hosted run result is on the PR.
- Released as BondBot v0.35.1 / API 1.37.1 (patch bump plus changelog entry, committed with `[ci skip]`).
## 2026-12-15 — Ad hoc signing for the manual macOS DMG

- `mac.identity=null` skipped sealing the app bundle. The pinned electron-builder supports `-` as a fallback after keychain lookup, so the manual build signs the unpacked app explicitly with the locked `@electron/osx-sign` signer before making the DMG. Release signing and the main-only runner restriction are unchanged.
- The manual workflow verifies the image checksum, logs SHA-256, mounts read-only, and checks that the mounted app is arm64 and passes strict/deep ad hoc signature verification before upload.
- Built and verified `BondBot-0.35.0-arm64.dmg` on Apple Silicon using the workflow commands. Actionlint, Bash and Node syntax, changed-file Biome, a simulated gate rejection test, and `git diff --check` passed. The Linux repository check run reported 322 passes and the same three missing-dependency failures on the baseline and patch.
- App launch and the main-only Actions run were not tested. No notarization or release publication.
## 2026-12-15 — Format expanded tool-call JSON

- Display JSON objects and arrays in the existing Work Timeline Arguments and Result blocks with two-space indentation. Plain text and incomplete JSON keep their original display. No changes to the live command path, stored data or access controls.
- The regression reproduced the compact display before the change. All 14 Work Timeline tests, changed-file Biome, and `git diff --check` passed. Full lint and repository checks timed out locally; browser E2E was left to CI.

## 2026-12-15 — Highlight shell commands in the Work Timeline

- Color existing shell command blocks with a Zsh-inspired light/dark palette. The browser lazily loads only Shiki's shell grammar and JavaScript engine; it never executes command text. Plain text is the fallback, and tool arguments, results, storage, and access controls are unchanged.
- The regression failed on the old renderer. The 17 timeline tests cover command roles, multiline text preservation, escaped variables, and unchanged non-shell details. Web typechecks, changed-file Biome, and 327 repository checks passed. A clean offline dependency install was blocked by uncached registry policy metadata; local verification used the locked, cached packages. Browser E2E was not run.

- Follow-up: bumped web/desktop to `0.35.4` and API to `1.37.4` on the same PR branch. Verified release values, changelog, and changed-file Biome.

## 2026-12-15 — Keep shell highlighting after completion

- Completed Work Timeline rows used to hide the shell command as soon as Arguments loaded. Shell rows now keep the existing command block and highlighting alongside Arguments and Result. Non-shell rows are unchanged.
- The component regression reproduced the missing command with loaded usage, then passed with the fix. All 18 timeline tests, web and web E2E typechecks, changed-file Biome, and `git diff --check` passed. Browser E2E was not run.

- Release follow-up: bumped web and desktop to `0.35.5` and API to `1.37.5`. Verified version files, changelog, and changed-file Biome.

## 2026-12-15 — RetroQuake sound style

- New `retroquake` sound style. Key, thinking and typing reuse the Retro computer voices (same objects, so "All of them" lists each once). Sent, working, needs attention and error use four sounds from the original Quake: shotgun pump, base computer hum, secret area and a player pain grunt.
- Needs attention now follows the style through a new default picker entry, "Match sound style". Retro computer and Earlier sounds map to Dungeon message, as before. A stored explicit choice is unchanged.
- Assets are AAC-LC 48 kHz mono like the existing cues, leveled against the Retro cues they replace: attention, error and the working hum match Retro's loudness, and the shotgun pump is 25% above Retro's sent sound. The working hum plays its full 5.7 s, so back-to-back tool calls can overlap it.
- Verified: sound and settings-panel tests (26) pass, including a new test that attention follows the style until a sound is picked. Web `tsc --noEmit` and `pnpm checks` (327) pass, and changed-file Biome is clean apart from a trailing blank line in `CHANGELOG-BONDBOT.md` that is already on `main`. Not tested: listening in the app, or browser E2E.
- Released as BondBot v0.37.0 / API 1.39.0.

## 2026-12-16 — RetroQuake nailguns and filtered hum (0.38.1)

- PR #104 merged at `2d3d8b992` (0.37.0) before three follow-up commits reached it, so main kept Retro's key and typing voices and the unfiltered comp1 hum. This branch cherry-picks them onto main after #107.
- Keys play the Quake nailgun (`weapons/rocket1i`) and typing the super nailgun (`weapons/spike2`), each as four 45 ms takes from the onset at 24 kHz, leveled to the mean of Retro's typing voices. Thinking stays on the Retro voices. #107's sound catalog builds its voice options from `tick-voices.ts`, so both show up in the new menu without catalog changes.
- `base-computer.m4a` is de-hissed (afftdn with a noise profile from a beep-free stretch, 100 Hz–4 kHz) and the fan whir between beeps is gated down about 20 dB. Encoded with macOS `afconvert`: ffmpeg's native AAC made the gated file about 1.1 dB louder with artifacts. Decodes within 0.01 dB of the approved source.
- Cherry-pick conflict: `BondBotSettingsPanel.test.tsx`, where #107 rewrote the test 0.37.x edited. Kept #107's version, which passes with the nailgun voices.
- Released as BondBot v0.38.1 / API 1.40.1.
