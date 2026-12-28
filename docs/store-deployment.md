# Store Deployment — Google Play + App Store

Automated release of `Routine Notes` (`com.routine.note`) to Google Play and to
App Store Connect for **iPhone and iPad**.

There is no separate Mac build. The iPad binary is offered on Apple Silicon Macs
through the **"Designed for iPad"** availability option in App Store Connect —
one binary, one upload, zero extra build work.

---

## How it runs

| Trigger | What happens |
|---|---|
| Merge a `develop` → `master` PR | `release-mobile.yml` with the version from the root `VERSION` file, then tags `v<VERSION>` once both stores have the build. Bump `VERSION` on develop before each merge; an already-tagged version fails before anything builds. Same store behaviour as a tag push. |
| Push a `v*.*.*` tag | `release-mobile.yml` — signed AAB to Play production (10% staged rollout), signed IPA to the App Store (iPhone + iPad). Both auto-submitted for review. |
| PR to `master`/`develop` | `mobile-build.yml` — after the smoke tests, the debug APK goes to Firebase App Distribution and a signed build goes to TestFlight. |
| `workflow_dispatch` | Same as a tag, but you pick the version and the Play track (`internal` or `production`). |

```
git tag v1.3.0 && git push origin v1.3.0
```

The tag (or, for a merge, the `VERSION` file) is the single source of truth for the marketing version.
`scripts/stamp-version.mjs` writes it into `apps/android/app/build.gradle`,
`project.pbxproj` and `apps/web-app/package.json` at build time — nothing
version-related is committed.

Build numbers differ per platform on purpose:

> **Toolchain floors, both enforced by the stores.** Google Play requires
> `targetSdk` **36** for new uploads (since 2026-08-31), and App Store Connect
> requires builds made with **Xcode 26 / the iOS 26 SDK** (since 2026-04-28).
> The project is on AGP 8.13.0 / Gradle 8.14.3 / SDK 36 and `XCODE_VERSION: 26.2`.
> Both are annual ratchets — expect to raise them again.

- **Android** — `github.run_number + VERSION_CODE_OFFSET` (offset `100`, set in
  `release-mobile.yml`). The offset exists because Play production is already at
  **versionCode 3** while this workflow's `run_number` starts at 1 — without it
  the first automated release would be rejected as non-increasing. Play rejects
  duplicate or decreasing `versionCode` permanently, so this must never go
  backwards; renaming the workflow file resets `run_number`, so raise the offset
  if that ever happens.
- **iOS** — queried from App Store Connect
  (`latest_testflight_build_number + 1`). Two workflows upload iOS builds and
  `github.run_number` is scoped per workflow file, so those counters would
  collide.

---

## Credentials

### GitHub secrets

**Android / Play**

| Secret | What it is |
|---|---|
| `ANDROID_KEYSTORE_B64` | base64 of the upload keystore `.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | key alias (e.g. `upload`) |
| `ANDROID_KEY_PASSWORD` | key password |
| `PLAY_SERVICE_ACCOUNT_JSON_B64` | base64 of the GCP service-account JSON for the Play Developer API |

**Apple**

| Secret | What it is |
|---|---|
| `ASC_KEY_ID` | App Store Connect API key ID |
| `ASC_ISSUER_ID` | App Store Connect issuer ID (UUID) |
| `ASC_KEY_P8_B64` | base64 of `AuthKey_<KEYID>.p8` |
| `MATCH_GIT_URL` | SSH URL of the private certificates repo — `git@github.com:familywealth/certificates.git` |
| `MATCH_PASSWORD` | passphrase encrypting that repo |
| `MATCH_DEPLOY_KEY` | SSH private key with read access to it |

**PR distribution**

| Secret | What it is |
|---|---|
| `FIREBASE_SA_JSON_B64` | base64 of a GCP service-account JSON with *Firebase App Distribution Admin* |
| `FIREBASE_ANDROID_APP_ID` | Firebase Android app ID, `1:350952942983:android:…` (read it off `google-services.json`) |

**Firebase / app runtime config — referenced by the workflows but NOT currently set**

Verified 2026-08-18 against run `32206446725`, which emitted
`ANDROID_GOOGLE_SERVICES_JSON_B64 not set` and
`IOS_GOOGLE_SERVICE_INFO_PLIST_B64 not set; using placeholder`. Every mobile
build to date has shipped a placeholder Firebase config, so push notifications
and Google sign-in cannot work in those artifacts. These must be created before
the first real release:

| Secret | Source |
|---|---|
| `ANDROID_GOOGLE_SERVICES_JSON_B64` | Firebase Console → Project settings → Android app → `google-services.json` |
| `IOS_GOOGLE_SERVICE_INFO_PLIST_B64` | same, iOS app → `GoogleService-Info.plist` |
| `FCM_API_KEY`, `FCM_AUTH_DOMAIN`, `FCM_DATABASE_URL`, `FCM_PROJECT_ID`, `FCM_STORAGE_BUCKET`, `FCM_MESSAGING_SENDER_ID`, `FCM_APP_ID`, `FCM_MEASUREMENT_ID` | Firebase Console → Project settings → Web app config object |
| `GA_PUBLIC_KEY` | Firebase Console → Cloud Messaging → Web Push certificates (VAPID key) |
| `GA_CLIENT_ID`, `GA_SERVER_CLIENT_ID`, `GA_ANDROID_CLIENT_ID`, `GA_IOS_CLIENT_ID` | Google Cloud Console → APIs & Services → Credentials. The server/android/ios values are already hardcoded in `apps/web-app/capacitor.config.json` |
| `GQL_URL` | optional — the workflows fall back to `https://api.routine.familywealth.in/graphql` |

> Org-level secrets could not be enumerated (the CLI token is not an org admin),
> but the two `not set` warnings above prove these are not reaching the runner
> by any route.

### One-time setup outside the repo

**Google** — status as of 2026-08-23

1. ✅ **Play Console app already exists and is live.** `com.routine.note`
   ("Routine notes", app id `4975952012930727444`) is in **Production** at
   **versionCode 3 / v0.0.3**, 177 countries. So the "upload one AAB manually
   first" prerequisite is already satisfied — `supply` can publish immediately.
2. ✅ **Play App Signing is already enrolled.** Google holds the app signing key;
   it is unchanged by anything below.
3. ✅ **Upload key reset approved** (requested 2026-08-19, live 2026-08-23).
   The old registered upload key (`49:03:2C:CD:…`) was replaced — its private
   keystore was nowhere on the dev machine. Play now accepts only
   `D:/keys/routine-notes/upload-keystore.jks` (alias `upload`), SHA-1
   `AE:4F:14:C1:B9:8C:66:75:A8:C7:D2:10:7D:9F:19:FB:B7:2A:A1:E7` — verified
   matching Play's registered certificate on both SHA-1 and SHA-256.
   **Back this keystore up.** Losing it again means another reset request.
4. ✅ **Service accounts created** (see below) and the Google Play Android
   Developer API is enabled on project `groutine-21c1b`.
5. ✅ `play-publisher@groutine-21c1b.iam.gserviceaccount.com` invited to Play
   Console and Active, with: view app information, release to production +
   Play App Signing, release to testing tracks.
   *Not* granted **Manage store presence** — unnecessary while `supply` runs
   binary-only, but it must be added manually before setting
   `SYNC_STORE_METADATA=true`. Permission propagation can take up to 24h.

> **Google Sign-In is not affected by the upload key reset.** Resetting the
> upload key does not change the *app signing* key, so the certificate on
> installed apps stays the same and its SHA-1 remains valid in Firebase.

**Apple**

1. ✅ API key `AC3C3Y55D5` created with the **App Manager** role. The `.p8` is at
   `/Users/encors/Documents/keys/routine-notes/AuthKey_AC3C3Y55D5.p8` on the Mac
   and `D:/keys/routine-notes/` on the Windows box. It cannot be re-downloaded.
2. ✅ Private repo `familywealth/certificates` created and seeded (2026-09-06).
   ⛔ Its **read-only deploy key is still not installed** — see
   *"Seeding fastlane match"* below. This is the last blocker on the iOS job.
3. ✅ Developer Portal App ID `com.routine.note` exists (`WV4ZX53BS5`, UNIVERSAL),
   alongside `com.routine.note.service` (`265233QTYX`) for Sign in with Apple.
4. ✅ APNs Auth Key `54M9U84DJT` uploaded to Firebase.
5. ✅ App Store Connect app record exists — "Routine Notes", id `6744820484` —
   **and the app is already live**, at 1.2 (READY_FOR_SALE), with 1.1 and 1.0
   before it and 23+ manually uploaded builds. Any new upload must use a
   `CFBundleShortVersionString` **strictly greater than 1.2**; Apple rejects the
   binary otherwise. See `docs/mobile-release-handoff.md` → *"The version floor"*.
6. ✅ Certificates seeded from the Mac (2026-09-06). Distribution certificate
   `FXF8T465ZP` and profile `match AppStore com.routine.note`, both expiring
   **2027-09-06**. Full detail in *"Seeding fastlane match"* below.
7. Once the first build is live, tick **Pricing and Availability → Make this app
   available on Mac**. Apple Silicon Macs only — Intel Macs are excluded — and
   Apple re-reviews the app for Mac suitability.
8. Invite the tester in *Users and Access* (role: Developer) and add them to
   **Internal Testers**. Internal testers must be App Store Connect users, but
   they skip Beta App Review — external groups would need Apple to review the
   first build, defeating per-PR turnaround.

**Firebase** (project `350952942983`, already exists)

1. Create a service account with *Firebase App Distribution Admin* and download
   its JSON key.
2. Firebase Console → App Distribution → *Testers & Groups* → create the group
   **`pr-testers`** and add the tester's email.

---

## Assets

### Fix in the repo first

`apps/web-app/assets/icon-only.png`, `icon-foreground.png` and
`icon-background.png` are **byte-identical** (all 1024×1024, md5 `7b6068bd`).
The Android adaptive icon composites the full square icon over itself and will
render wrong under the 16.7% inset mask. Produce a genuine transparent
foreground and a solid or gradient background, then:

```
yarn workspace web-app assets:generate
```

`splash.png` and `splash-dark.png` are also identical — cosmetic, low priority.

The iOS 1024×1024 icon is RGB with no alpha, which is what Apple requires.
No Mac idiom icons are needed — a "Designed for iPad" app reuses the iOS icon.

### Google Play listing

| Asset | Spec |
|---|---|
| App icon | 512×512 PNG, ≤1MB |
| Feature graphic | 1024×500 PNG/JPG, **no alpha** |
| Phone screenshots | 2–8, 16:9 or 9:16, 320–3840px per side |
| 7" tablet screenshots | up to 8 — required for the "tablet optimised" badge |
| 10" tablet screenshots | up to 8 |
| App name | ≤30 chars |
| Short description | ≤80 chars |
| Full description | ≤4000 chars |
| Privacy policy URL | required |

Console forms, one-time: Data Safety (declare the FCM token, Google/Apple
sign-in, analytics), content rating questionnaire, target audience, ads
declaration (none), and **test account credentials for review**.

Tablets and laptops: `AndroidManifest.xml` declares
`android.hardware.touchscreen` with `required="false"`. Every Android app
implicitly requires a touchscreen, and Play hides such apps from laptops without
one (Googlebooks, most Chromebooks). The full description and changelog say it
runs on tablets and laptops.

### App Store — two screenshot sets

| Platform | Required |
|---|---|
| iPhone | 6.9" — 1290×2796 or 1320×2868, up to 10 |
| iPad | 13" — 2064×2752 or 2048×2732, up to 10 |

Plus: 1024×1024 icon (present), name ≤30, subtitle ≤30, promotional text ≤170,
keywords ≤100, description ≤4000, support URL, marketing URL, privacy policy
URL, App Privacy questionnaire, age rating questionnaire, and a **demo account
for App Review** — mandatory for a login-gated app and the most common
rejection cause.

Already satisfied: Sign in with Apple alongside Google sign-in (guideline 4.8),
and in-app account deletion (5.1.1(v)).

### Syncing listing text from the repo

Both `supply` and `deliver` default to **binary-only** uploads. Store text and
screenshots are pushed only when `SYNC_STORE_METADATA=true`, so an accidental
run against an empty `fastlane/metadata` tree cannot blank a live listing.

All four trees are populated now:

| Path | Holds | Committed? |
|---|---|---|
| `fastlane/metadata/en-GB/` | App Store (English U.K., the listing's primary language) name, subtitle, keywords, promo text, description, URLs, release notes | yes |
| `fastlane/metadata/android/en-US/` | Play title, short + full description, changelog | yes |
| `fastlane/metadata/android/en-US/images/` | `icon.png`, `featureGraphic.png` | yes — authored, built by `make-store-images.js` |
| `fastlane/metadata/android/en-US/images/*Screenshots/`, `fastlane/screenshots/` | the slide set | **no** — staged from `store-assets/final/` |

The staged screenshots are gitignored so the same 12MB of PNG is not committed
twice. That means an empty folder on a fresh checkout — and an empty folder is
not a no-op: `supply` and `deliver` read it as "this listing has no screenshots"
and strip the live ones. So `release-mobile.yml` stages and verifies before each
upload, both gated on the same resolved flag:

```yaml
- name: Stage listing assets      # pure file copy, no browser, no yarn install
  if: needs.prepare.outputs.sync_metadata == 'true'
  run: node store-assets/tools/stage-fastlane.js

- name: Verify the listing        # non-zero exit fails the job here
  if: needs.prepare.outputs.sync_metadata == 'true'
  run: node store-assets/tools/verify-listing.js
```

**Turning the sync on.** The `prepare` job resolves one `sync_metadata` output
that both publish jobs read, so they can never disagree:

| Trigger | Where the answer comes from |
|---|---|
| `workflow_dispatch` | the **"Also push listing text + screenshots"** checkbox (default off) |
| `v*.*.*` tag push | the repository variable `SYNC_STORE_METADATA` (absent = off) |

A tag push has nowhere to answer a prompt, which is why the variable exists.
Anything that is not exactly the string `true` normalises to `false`, so a
`True` or a `1` means binary-only rather than failing open.

`verify-listing.js` asserts every cap in the two tables above — name, subtitle,
keyword, description and changelog lengths; screenshot count, exact canvas size
and the 3840px side limit per set; the feature graphic's 1024x500-with-no-alpha
rule and the App Store icon's no-alpha rule; https-only URLs; and that the
staged folders hold the file counts the upload expects. It needs no
`yarn install` — only Node built-ins — and exits non-zero on any failure, so a
violation costs nothing. Failing at the upload instead would burn a build number
that can never be reused. It ends by printing the six things it cannot check from
the repo, the App Review demo account among them.

The screenshots themselves come from `packages/design`, not from a capture of
the running app; `store-assets/README.md` has the chain and the one standing
caveat (the shipped app must keep matching the design the slides are cut from).

---

## Mac support — "Designed for iPad"

There is **no Mac build target**. The single iOS binary that ships to iPhone and
iPad is also offered on Apple Silicon Macs by ticking *Make this app available
on Mac* in App Store Connect. Nothing in CI changes; it is a store setting.

Relevant build settings in `project.pbxproj`:

```
TARGETED_DEVICE_FAMILY              = "1,2"   # iPhone + iPad
SUPPORTS_MACCATALYST                = NO
SUPPORTS_MAC_DESIGNED_FOR_IPHONE_IPAD = YES   # allows the Mac availability tick
SUPPORTED_PLATFORMS                 = "iphoneos iphonesimulator"
```

What this buys and costs:

- **Buys** — zero extra build work, one binary, one review, one screenshot set
  per device class, and push notifications keep working (an iOS app on Apple
  Silicon still receives APNs, so Firebase Messaging is untouched).
- **Costs** — Apple Silicon only, so Intel Macs are excluded. The app runs in an
  iPad-shaped window with iPad idioms rather than Mac-native menus, window
  chrome or keyboard conventions.

**If a real Mac app is wanted later**, the Catalyst route needs: a Catalyst
target (`SUPPORTS_MACCATALYST = YES`, `TARGETED_DEVICE_FAMILY = "1,2,6"`,
`SUPPORTED_PLATFORMS` gaining `macosx`), a sandboxed `AppMac.entitlements` with
a `keychain-access-groups` entry (GoogleSignIn cannot persist credentials on
macOS without it), a `Podfile` `post_install` marking pod targets
Catalyst-capable, `#if !targetEnvironment(macCatalyst)` guards around Firebase
(Messaging does not support Catalyst), a `mac` idiom icon set, and a second
`match` certificate type (`mac_installer_distribution`). Capacitor has no
official Catalyst support, so budget real time for it.

---

## Seeding fastlane match — done 2026-09-06

**Seeded and verified.** `match` created the Apple distribution certificate and
the App Store provisioning profile, encrypted them, and pushed them to
`familywealth/certificates`. All three `MATCH_*` secrets are set on
`familywealthIN/family-routine`, so the pipeline now has 31 secrets and none
missing.

| Thing | Value |
|---|---|
| Certificates repo | `familywealth/certificates` (private, branch `master`) |
| Distribution certificate | `FXF8T465ZP`, `Apple Distribution: Gaurav Panchal (NJ3L9A8F3R)`, expires **2027-09-06** |
| Provisioning profile | `match AppStore com.routine.note`, `IOS_APP_STORE`, ACTIVE, expires **2027-09-06** |
| Profile UUID | `4b249ecf-69fd-4470-abc1-7b66ab2bb3a0` |
| Passphrase | `/Users/encors/Documents/keys/routine-notes/match-password.txt` (mode 600) — **also only in the `MATCH_PASSWORD` secret. Not backed up.** |

The profile name matches `IOS_PROFILE` in `fastlane/Fastfile`
(`"match AppStore #{APP_IDENTIFIER}"`) exactly — that string is referenced
directly by `gym`'s `export_options`, so it must not drift.

> **The repo is `familywealth/certificates`, not `familywealthIN/certificates`.**
> Earlier drafts of this doc assumed the latter. `familywealthIN` denies repo
> creation to non-owners (`grvpanchal does not have the correct permissions to
> execute CreateRepository`), so the repo was created in the `familywealth` org
> instead. Deploy keys are per-repo, so nothing about CI cares — but
> `MATCH_GIT_URL` must point at `familywealth`.

### ⛔ One step still outstanding: the CI deploy key

`MATCH_DEPLOY_KEY` is set, but its **public** half has not been added to the
certificates repo, because `grvpanchal` has push but **not admin** on
`familywealth/certificates` (the deploy-key API returns 404). Until an admin
adds it, the `ios` job will fail at `Configure match SSH access` → the clone.

Add this key at
`https://github.com/familywealth/certificates/settings/keys/new` —
title `routine-notes-ci-readonly`, **leave write access unchecked**:

```
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOQJrlBVjmRxsRd8+pDtPTUhQuXEhczN0oECv64Bi/il routine-notes-ci-readonly
```

It is also saved at `/Users/encors/Documents/keys/routine-notes/match_deploy_key.pub`.
The private half exists **only** in the `MATCH_DEPLOY_KEY` secret; the local copy
was deleted. If it is ever lost, generate a new pair and replace both.

### How it was seeded, for the record

Seeding ran over **HTTPS** using the `gh` credential helper, not SSH — no SSH key
is registered on the `grvpanchal` account and the token lacks `admin:public_key`.
The encrypted contents are identical either way; only CI needs the SSH URL.

```bash
export PATH="$HOME/.rbenv/shims:$PATH"          # rbenv Ruby 3.3.3; system Ruby is 2.6.10 and too old
gem install bundler:2.4.22 && bundle install

# match authenticates to Apple with the ASC API key, passed as a JSON file:
#   { "key_id", "issuer_id", "key": <contents of the .p8>, "in_house": false }
export MATCH_GIT_URL="https://github.com/familywealth/certificates.git"
export MATCH_PASSWORD="$(grep '^MATCH_PASSWORD=' ~/Documents/keys/routine-notes/match-password.txt | cut -d= -f2-)"

bundle exec fastlane match appstore --readonly false --api_key_path ./asc_api_key.json
```

`--readonly false` is required: `fastlane/Matchfile` sets `readonly(true)` so a
failing CI job can never mint certificates. Only the `appstore` type is needed —
there is no Mac Catalyst target, so no `mac_installer_distribution` certificate.

Re-running `--readonly true` afterwards confirmed the stored passphrase decrypts
the repo and installs the profile — the exact path CI takes.

### Verified in CI

Run [`34060741146`](https://github.com/familywealthIN/family-routine/actions/runs/34060741146)
(2026-09-06) exercised the deploy key for the first time and match worked:

```
Enabling match readonly mode.
Cloning remote git repo...
Installing certificate...
Installing provisioning profile...
Certificate Name: Apple Distribution: Gaurav Panchal (NJ3L9A8F3R)
Profile Name:     match AppStore com.routine.note
All required keys, certificates and provisioning profiles are installed 🙌
```

Note that the `Configure match SSH access` step only loads the key into
`ssh-agent` — it passes even with a bad key. The real proof is the `Cloning
remote git repo` line above, inside `Build and submit to the App Store`.

That run then failed further on for two reasons unrelated to signing — Play's
API 36 requirement and a missing iOS platform SDK on the runner. Both are
described in `docs/mobile-release-handoff.md`.

### Re-verify after a change

```bash
gh workflow run release-mobile.yml --repo familywealthIN/family-routine \
  --ref app-release-work -f version=0.1.1 -f track=internal
```

Watch the `ios` job. It should now get past `Configure match SSH access` and
reach `Build and submit to the App Store`.

> **App Store review submission is now opt-in.** `fastlane/Fastfile` gates it on
> `SUBMIT_FOR_REVIEW=true` (see `submit_for_review?`), so by default `ios release`
> uploads the build to App Store Connect and TestFlight and stops there. A human
> submits it. Set the variable on the job only once the listing is complete —
> screenshots, privacy answers, and the demo account App Review needs for a
> login-gated app. This replaces the old hardcoded `submit_for_review: true`.

> **Pick a version above 1.2.** The App Store is at 1.2 while Play production is
> at 0.0.3 — the stores have diverged, and one tag feeds both. `0.1.0` and `0.1.1`
> are both consumed on the Play internal track. Play only requires `versionCode`
> to increase, which happens independently.

### If you ever need to re-seed

Losing `MATCH_PASSWORD` means the repo cannot be decrypted. Recovery is
`bundle exec fastlane match nuke appstore` (revokes the certificate on Apple's
side — any build signed with it stops being uploadable) followed by a fresh
seed. The account holds **1 of 20** distribution certificates today, so there is
ample headroom, but `nuke` is the only way back from a lost passphrase.

### The widget extension's profile (added 2026-10-30, fetched from Apple since 2026-12-22)

The iOS app embeds `RoutineWidget` (`com.routine.note.RoutineWidget`), the
extension that draws routine Live Activities and alarm cards. It needs its own
App ID and App Store profile in match. Every lane takes match read-only, so the
profile has to be minted by `setup_widget_signing`, which takes it read-write.

**Status as of 2026-12-22.** The App ID is registered with App Store Connect and
the profile `match AppStore com.routine.note.RoutineWidget` exists and is ACTIVE
on Apple's side. It is **not** in the certificates repo, and both iOS lanes now
work around that by fetching it from App Store Connect directly rather than from
match — see *How the lanes handle it today* below.

Before that change they stopped at:

```
No matching provisioning profiles found for 'AppStore_com.routine.note.RoutineWidget.mobileprovision'
Provisioning profiles in your repo for type `appstore`:
- 'AppStore_com.routine.note.mobileprovision'
[!] No matching provisioning profiles found and cannot create a new one because you enabled `readonly`.
```

#### Why CI cannot finish it

`MATCH_DEPLOY_KEY` is `routine-notes-ci-readonly`, a read-only deploy key, which
is the right posture for a lane that only ever needs to read. Running
`setup_widget_signing` on a runner therefore gets as far as creating the profile
at Apple and then fails to store it:

```
Pushing changes to remote git repo...
ERROR: The key you are authenticating with has been marked as read only.
Couldn't commit or push changes back to git...
```

**match does not fail the lane on that.** It prints the error and exits 0, so the
job reports success having stored nothing. The `setup-widget-signing` job in
`mobile-build.yml` now greps for that line and fails on it, so this cannot be
mistaken for success again — but the job still cannot succeed until it is given a
credential that can write to the certificates repo.

#### How the lanes handle it today

`release` and `pr_testflight` both run match for `com.routine.note` only, then
call the `fetch_widget_profile` private lane, which is `sigh` in readonly mode:

```ruby
get_provisioning_profile(
  app_identifier: WIDGET_IDENTIFIER,
  provisioning_name: WIDGET_PROFILE,
  ignore_profiles_with_different_name: true,
  readonly: true,
  output_path: File.join(BUILD_DIR, 'profiles')
)
```

It authenticates with the same App Store Connect API key `before_all` already
sets up, downloads the ACTIVE profile and installs it, so `gym` can resolve the
name the RoutineWidget Release config asks for. Verified against Apple on
2026-12-22: `Found 1 matching profile(s)`, installing
`match AppStore com.routine.note.RoutineWidget`
(`NJ3L9A8F3R.com.routine.note.RoutineWidget`, expires 2027-09-06).

`readonly: true` is deliberate — the lane must only ever fetch. Minting a
replacement would produce a profile under a name nothing references and fail
later, in the export, where the cause is much harder to read.
`ignore_profiles_with_different_name: true` stops sigh falling back to any other
profile for the identifier.

**Both lanes do this, deliberately.** A PR lane that signs differently from the
release lane can go green on a build the release lane cannot produce.

The trade-off is that the widget's profile is no longer reproducible from the
match repo: it lives only at Apple. Seeding it into match (below) and reverting
these two lanes to `app_identifier: [APP_IDENTIFIER, WIDGET_IDENTIFIER]` is the
cleaner end state, and the profile name is unchanged precisely so that is a
drop-in swap.

#### How to put it in match properly

Not required for TestFlight any more, but it is the cleaner end state. Either
route works; both need something only the owner has.

1. **From a Mac** (what the original procedure assumed). Needs `MATCH_PASSWORD`,
   which is in the repo secrets and in no keychain on the build Mac. The repo is
   reachable over https and `grvpanchalus` has `push` on
   `familywealth/certificates`, so no new key is needed:

   ```bash
   export MATCH_GIT_URL="https://github.com/familywealth/certificates.git"
   export MATCH_PASSWORD=…  ASC_KEY_ID=…  ASC_ISSUER_ID=…  ASC_KEY_P8_B64=…
   bundle exec fastlane ios setup_widget_signing
   ```

2. **From CI**, by giving the bootstrap job a write credential — a second deploy
   key with write access stored as its own secret, or a PAT with `contents:write`
   on the certificates repo via `MATCH_GIT_BASIC_AUTHORIZATION`. Note that adding
   a deploy key needs **admin** on `familywealth/certificates`, and
   `grvpanchalus` has only `push` there.

Either way it is idempotent: it registers the App ID if missing and runs match for
that identifier only, reusing the distribution certificate already in the repo
(the account is at 1 of 20). The unsigned simulator build and the smoke test
never need it.


## Verifying before you trust it

1. **Android** — `npx cap sync android && ./gradlew bundleRelease`, then
   `jarsigner -verify app-release.aab`. The release workflow does this check
   itself and fails loudly on an unsigned AAB.
2. **iOS** — run `fastlane ios release` once with `submit_for_review: false`.
   Confirm the build reaches TestFlight and installs on a physical iPhone *and*
   iPad before enabling auto-submit.
3. **Mac** — after the first release is live, tick the Mac availability option,
   then install from the Mac App Store on an Apple Silicon Mac and confirm the
   app launches, Google sign-in completes, and notifications arrive.
4. **PR distribution** — open a throwaway PR against `develop` and confirm the
   Firebase install link works on a device and the TestFlight build arrives.
   Push a second commit and confirm the build number increments.

---

## Known risks

1. **Auto-submit burns review cycles.** A rejected Apple submission blocks the
   queue until you respond. Consider `submit_for_review: false` for the first
   few releases.
2. **Every-PR TestFlight uploads are not free.** Each runs a signed `macos-15`
   archive (~10–15 min on the more expensive runner) and permanently occupies a
   build number — TestFlight builds cannot be deleted, only expired. To gate
   them behind a label instead, change the `if:` on `distribute-ios` to
   `contains(github.event.pull_request.labels.*.name, 'distribute')`.
3. **Minimum OS versions.** iOS 15.0 everywhere (`capacitor.config.json`,
   pbxproj, Podfile) since 12 Oct 2026: App Store Connect warns (ITMS-90068)
   that iOS 14 targets are refused from April 2027. Android `minSdkVersion` is
   24, because Play's automatic protection refuses a bundle below it.
4. **Root `.gitignore` used to contain bare `android` / `ios`**, which silently
   ignored every new file under `apps/android` and `apps/ios`. They are now
   rooted (`/android`, `/ios`). If you ever see a new native file refuse to
   stage, check there first.
