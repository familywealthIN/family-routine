# iOS Notifications on a Mac: Session Handoff

**Branch:** `app-release-work` · **Prepared:** 2026-12-17 on the Windows PC · **Next:** a Mac with Xcode and an iPhone

If you're starting a fresh Claude Code session on the Mac, open with:

> Read `docs/ios-notifications-handoff.md`. Build the app on my iPhone and work
> through the device checklist.

This file says where the Swift notification work stands, what could not be checked
without a Mac, and the order to check it in. `docs/store-deployment.md` is the
signing and release runbook, and `docs/local-pipeline.md` covers Xcode Cloud.

---

## What is on this branch

The branch is `origin/master` (31f250f) with `ios-lockscreen-buttons` (8817b46)
merged in. It merged cleanly. That commit was written on Windows and has never
been compiled. Getting it to build and run on a real iPhone is the job.

### Status: step 1 of the checklist is done (2026-12-17, this Mac)

It compiles and links. The Swift needed no changes; one build setting did.
`OTHER_LDFLAGS` weak-linked AlarmKit unconditionally, and `-weak_framework` on
a framework absent from the SDK is a hard link error, so the App target failed
to link on anything below the iOS 26 SDK — including Xcode 16.2 here. It is now
`$(ALARMKIT_LDFLAGS)`, set for every SDK and overridden to empty for
`iphoneos1*` / `iphonesimulator1*` (15 through 18 are the only SDKs without
AlarmKit, so a future SDK needs no edit). The same variable was added to the
widget and the new test target, which had no weak link at all: built against
the iOS 26 SDK, Swift autolinking would have linked AlarmKit strongly and the
extension would have failed to load on iOS 17–25.

Also on this Mac: `yarn install` was stale (`@capacitor-firebase/analytics`
missing, so `pod install` could not resolve), and `Podfile.lock` had been
committed without that pod or GoogleSignIn — `pod install` adds them back.
Steps 2–8 still need a real iPhone; none has been connected to this machine.
Unit tests for the notification layers now run without one — see
`docs/notification-testing.md`.

Tests that passed on Windows after the merge:

| Suite | Result |
|---|---|
| apps/cron (incl. `tests/push.test.js`) | 126 passed |
| apps/server (incl. `deviceAlarms.test.js`, `pushTokenRelease.spec.js`) | 691 passed |
| apps/web-app (incl. `routineCues`, `pushSession`, `notificationRoutes`) | 1910 passed |

**Nothing Swift has been compiled.** Expect compile errors in the new files, most
likely in the AlarmKit APIs: they were written against the iOS 26 SDK docs, not
built with it.

### The feature

iOS shows a notification's buttons only on a long-press. This work puts the routine's
buttons on the lock screen without one:

- **Live Activity (iOS 17.2+).** The cron starts a lock-screen and Dynamic Island card
  instead of sending a plain notification. It uses the ActivityKit push-to-start
  token that the app registers through the `registerLiveActivity` mutation. The buttons
  follow the notification plan. If the start fails, the cron sends the normal
  notification.
- **Alarm (iOS 26+).** Routines set to Alarm ring through AlarmKit, with Stop and the
  routine's button. The server plans the next days (`deviceAlarms` query). The phone
  schedules them and reports back through `registerAlarmDevice`, so the cron skips the
  alarm push only for those routines at those times.
- The buttons run `RoutineButtonIntent`. It opens the app and routes the same way the
  notification button with that id does.

### Files

| File | Role |
|---|---|
| `apps/ios/App/App/RoutineCuesPlugin.swift` | Capacitor plugin `RoutineCues`: `status`, `endLiveActivities`, `requestAlarmAuthorization`, `syncAlarms`. It also watches push-to-start tokens and button intents |
| `apps/ios/App/App/RoutineAlarms.swift` | AlarmKit wrapper (`@available(iOS 26.0, *)`): authorization, `replaceAll(with:)` |
| `apps/ios/App/Shared/RoutineActivity.swift` | `RoutineActivityAttributes`, `RoutineButtonIntent`, `RoutineAlarmMetadata`. Compiled into **both** targets |
| `apps/ios/App/RoutineWidget/*` | New widget extension `com.routine.note.RoutineWidget`: the Live Activity UI and the bundle |
| `apps/ios/App/App/MainViewController.swift` | Registers the plugin |
| `apps/ios/App/App/Info.plist` | `NSSupportsLiveActivities`, `NSAlarmKitUsageDescription` |
| `apps/web-app/src/services/routineCues.js` | JS side: register the token, sync alarms, route button taps (`startRoutineCues` in `main.js`) |
| `apps/server/src/utils/deviceAlarms.js`, `resolvers/userItem.js` | The `deviceAlarms` query and the `registerLiveActivity` / `registerAlarmDevice` mutations |
| `apps/cron/src/utils/push.js` | Live Activity start payload, alarm skip (`localAlarmDevices`) |
| `fastlane/Fastfile` | `setup_widget_signing` lane, plus the widget profile in `pr_testflight` / `release` |

Deployment targets: the app is iOS 15.0 and the widget extension is 17.0. Every newer
API has to stay behind `#available`.

---

## Mac setup

```bash
git clone git@github.com:familywealthIN/family-routine.git && cd family-routine
git checkout app-release-work
# Node 20, Yarn 1, CocoaPods (brew install node@20 cocoapods; npm i -g yarn@1)
yarn install
```

Config isn't in git. Copy it over from the PC (`D:/keys/routine-notes/`) by hand,
and don't commit it or paste it into chat:

- `GoogleService-Info.plist` → `apps/ios/App/App/GoogleService-Info.plist`
- `app-config.env` → `~/routine-notes/app-config.env` (anywhere outside the repo)

Then write the web app's env, build, and open the project. These are the same steps
`ci_post_clone.sh` runs:

```bash
(cd apps/web-app && set -a && . ~/routine-notes/app-config.env && set +a && IS_DEVELOPMENT=false node ./scripts/create-env.js)
yarn workspace web-app build
cd apps/web-app && npx cap sync ios
cd ../ios/App && pod install
open App.xcworkspace                 # always the workspace, never the .xcodeproj
```

**Keep every `@capacitor/*` version as it is.** The pinned set is the one that
builds natively. Don't run `npm update` or `cap migrate`.

### Signing for a device run

The repo keeps `CODE_SIGN_STYLE = Manual` for fastlane match. For a local run from
Xcode, switch **both** targets (App and RoutineWidget) to *Automatically manage
signing* with the team. **Don't commit that change** to `project.pbxproj`. Xcode
Cloud's `ci_post_clone.sh` makes the same switch on its own machine only.

`App.entitlements` has `aps-environment = production`, which TestFlight and the App
Store need. A debug build from Xcode gets development APNs tokens. Push can still
reach it through FCM, but if a push-to-start never arrives, check this first. Test
remote pushes through a TestFlight build if in doubt.

The widget extension needs its own App ID and a match profile before TestFlight or
release can sign it. This is a one-time step from the Mac (see `docs/store-deployment.md`,
"The widget extension's profile"):

```bash
bundle exec fastlane ios setup_widget_signing   # needs MATCH_*, ASC_* env from the owner
```

### Which API the phone talks to

The new GraphQL fields (`deviceAlarms`, `registerLiveActivity`,
`registerAlarmDevice`, and the new `UserSchema` fields) are **not deployed** to
production. A build that points at the production API fails to register. Pick one:

1. Run the API on the Mac (`apps/server`, with the root `.env` copied over) and set
   `GQL_URL` to the Mac's LAN IP. The iPhone must be on the same network. The
   database is live Atlas, so test with your own account only.
2. Ask the owner to deploy the server. A deploy needs their explicit yes.

---

## Device checklist (in order)

1. **It compiles.** Build the App scheme for a real device. Fix the Swift errors. Add
   `Shared/RoutineActivity.swift` to both targets if Xcode says a type is missing.
2. **The app still works.** Sign in, Home loads, and an ordinary push notification still
   shows the planned buttons (Do now · Complete / Start agent / Build agent). Don't
   change the button set; it follows the Asana plan (1213751007474214).
3. **The plugin answers.** In Safari Web Inspector, run
   `Capacitor.Plugins.RoutineCues.status()`. It should report Live Activity support
   and the alarm authorization.
4. **The push-to-start token registers.** Watch for the `registerLiveActivity` call in
   the network log, then check that the user doc has `liveActivityTokens` (read only).
5. **The Live Activity renders.** Do a dry run first:
   `node apps/cron/src/send-cue-now.js <your email> "<routine>" --dry-run`.
   A real send pushes to a real phone, so get the owner's OK and send only to their
   own device. Never run `send-notification.js` or `lifecycle-notifications.js`
   by hand.
6. **The buttons route.** Each lock-screen button opens the app on the same screen as
   the notification button with that id.
7. **Alarms (iOS 26 phone only).** Set a routine to Alarm. Accept the AlarmKit prompt.
   `syncAlarms` schedules it, `registerAlarmDevice` reports it, and it rings at the time
   with Stop and the routine button.
8. **Fallbacks.** On iOS below 17.2, and with Live Activities turned off in Settings,
   the plain notification still arrives.

When the device passes, run the cron, server and web-app jest suites again. Then open a
PR from `app-release-work` to `master` and wait for the owner's go-ahead. Merging to
master publishes to both stores (see `VERSION`).

Actions do run: checked on 2026-12-17, 55 runs since 27 Nov 2026 and 44 of them
green, macos-15 jobs included. An earlier revision of this file said Actions
were billing-blocked from that date; that is no longer true, and was repeated
from it into the notification workflow before being checked. What does still
fail on a pull request is `mobile-build.yml`'s "Send build to TestFlight" step
— every build and smoke-test job passes, and only the upload, which needs App
Store Connect credentials a PR does not get, goes red. TestFlight goes through
Xcode Cloud, which `docs/local-pipeline.md` covers.

---

## Not on this branch (on purpose)

- **Native KeepAwake** (`KeepAwakePlugin.swift` and its `MainViewController`
  registration) is only in an uncommitted working tree on the PC. It belongs to Always
  on Display and isn't a notification, so it was left out. That's why the Profile DISPLAY
  card stays hidden in the native apps.

## Rules that carry over

- The repo is public. Never commit or print secrets, keys, `.env` values or Mongo URIs.
- Commit or push only when the owner asks. No master merges, tags or store publishing
  without their check.
- No force push and no `reset --hard`.
- Never send a real push or email without the owner's OK.
- Fixes must match the design and reuse `packages/ui` and `$notify`.
