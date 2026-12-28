# Testing notifications

A routine cue crosses five codebases between the cron deciding to send it and a
user tapping a button on it. This is what is tested at each step, how to run it,
and what is still only checkable on a real phone.

Everything here is a unit test: no device, no simulator app, no FCM, no
secrets. `.github/workflows/notification-tests.yml` runs the same three
commands.

---

## The three commands

```bash
# 1. JavaScript — the cron's routing, the server's records, the web app's taps
(cd apps/cron     && npx jest tests/notificationPersonas.test.js tests/push.test.js tests/cueEngine.test.js tests/aiCue.test.js tests/routineActions.test.js tests/lifecyclePlanner.test.js)
(cd apps/server   && npx jest tests/pushTokenRelease.spec.js tests/notificationPrefs.spec.js tests/routineItemNotifyMode.spec.js src/utils/deviceAlarms.test.js)
(cd apps/web-app  && npx jest src/services/__tests__/notificationRoutes.test.js src/services/__tests__/routineCues.test.js src/services/__tests__/pushSession.test.js src/plugins/__tests__/notifications.test.js src/views/__tests__/notificationsPrefs.test.js)

# 2. Android — the cue the app draws itself, on a JVM Android (Robolectric)
(cd apps/android && ./gradlew :app:testDebugUnitTest --tests 'com.routine.note.*')

# 3. iOS — the cue rules in the app and the widget, in a simulator
(cd apps/ios/App && xcodebuild test -project App.xcodeproj -scheme RoutineCuesTests \
   -destination 'platform=iOS Simulator,name=iPhone 16' CODE_SIGNING_ALLOWED=NO)
```

On this Mac the Android build needs JDK 21 and the SDK path, neither of which
is the shell default:

```bash
export JAVA_HOME=/usr/local/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=$HOME/Library/Android/sdk
```

The iOS suite is a host-less logic-test bundle: it builds from the
`.xcodeproj`, not the workspace, so it needs no `pod install`, no web bundle and
no signing identity.

---

## What each layer covers

### The cron — which device gets what

`apps/cron/src/utils/push.js` turns one cue into up to three different
messages, because the three surfaces are not interchangeable:

| Surface | How it is built | Who draws the buttons |
|---|---|---|
| notification | `notification` + `apns.aps.category` | iOS, on a long-press. Android: nobody |
| app-drawn | data-only, `display=app` | the Android app (`RoutineNotification.java`) |
| live-activity | an ActivityKit push-to-start | the iPhone's lock screen, no long-press |

`tests/notificationPersonas.test.js` sends the same cue to each kind of person
and asserts which surface every one of their devices was reached on:

| Persona | Devices on the account | A routine cue arrives as |
|---|---|---|
| Priya | iPhone, iOS 16 | notification |
| Arjun | iPhone, iOS 18 with a start token | live-activity |
| Meera | iPhone, iOS 26, schedules her own alarms | live-activity (and **no** alarm push) |
| Rohan | Android, current build | app-drawn |
| Sunita | Android, build before the app drew cues | notification |
| Kabir | the web app only | notification, with the click link |
| Dev | iPhone + Android + laptop | one of each, from a single cue |
| Nadia | one device, legacy `notificationId` only | notification |
| Zara | a device FCM reports as gone | nothing, and the device is pruned |

It also covers the three cue kinds across all of them — a routine cue, an alarm
(time-sensitive, alarm channel, never a Live Activity), and a lifecycle
notification (no category, so no app draws buttons for it) — and the button set
each AI level asks for.

`push.test.js` covers the same machinery a piece at a time; `cueEngine`,
`aiCue`, `routineActions` and `lifecyclePlanner` cover when a cue fires and what
it says.

### The server — what a device can draw

`pushTokenRelease.spec.js` covers every registration path: the token list and
the legacy field, a token moving between accounts, the Android buttons flag, the
Live Activity start token, and the window in which a phone rings its own alarms.
`deviceAlarms.test.js` covers the plan sent to that phone, including the
daylight-saving boundary and the cap.

### The web app — where a tap goes

`notificationRoutes.test.js` covers the route for every button id on both
platforms and reads `RoutineNotification.java` to check the Android titles still
match the iOS ones. `routineCues.test.js` covers the alarm sync and token
registration; `pushSession.test.js` covers sign-in and sign-out.

### Android — the cue the user sees

`apps/android/app/src/test/java/com/routine/note/`:

- `RoutineNotificationRuleTest` — which messages the app draws itself
  (`shouldDrawInApp`) and which buttons go on them. Plain JUnit.
- `RoutineNotificationShowTest` — Robolectric: the posted notification's title,
  body, button titles, channel and category; the channel created for a cue that
  arrives before the app was ever opened; the pre-channels path on API 24; the
  extras handed to the web app on a body tap and on each button; a distinct
  `PendingIntent` per button; and that two routines do not replace each other
  while an FCM retry of the same one does.

### iOS — the cue rules in the app and the widget

`apps/ios/App/RoutineCuesTests/RoutineCuesTests.swift` compiles
`Shared/RoutineActivity.swift` — the same file the app and the widget compile —
and covers `RoutineButtons` (the set per category), `RoutineCueLink` (a card tap
URL, and the sign-in callbacks that are not one), `RoutineCueToken` (lowercase
hex, as the server stores and the cron replays it), `RoutineCueCards` (keep the
newest card, end the rest) and `RoutineCueInbox` (a button held until the web
view is listening, handed over exactly once).

---

## Not covered here

These need a real device and are in `docs/ios-notifications-handoff.md`:

- a push actually arriving (APNs, FCM, entitlements, Live Activity permission);
- AlarmKit ringing — it needs an iOS 26 phone, and the iOS 26 SDK to compile at
  all. Below that SDK the alarm code compiles out (`#if canImport(AlarmKit)`)
  and the weak link is dropped (`ALARMKIT_LDFLAGS` in `project.pbxproj`), so a
  green suite on an older Xcode says nothing about the alarm path;
- the Android app being woken by a data-only message while it is closed;
- `RoutineButtonIntent` and the plugin's `status` / `syncAlarms` bridge, which
  need the app's process.
