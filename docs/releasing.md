# Releasing

How a maintainer releases Chef, and what a release publishes.

## Release a version

1. [Add the thumbnail and the release notes](#thumbnail-and-release-notes) to `dev`. The workflow refuses a version without them.

2. Merge `dev` into `main` with a pull request, as a merge commit. Both branches refuse direct pushes.

   ```bash
   gh pr create --base main --head dev --title "Release 0.2.0" --body "Merge dev into main for 0.2.0."
   ```

3. Run the Release workflow from `main`. The version has no `v`: `0.2.0`, or `0.3.0-rc.1` for a pre-release.

   ```bash
   gh workflow run release.yml --ref main -f version=0.2.0
   ```

There is no version bump commit: the workflow stamps the version into the daemon, the desktop app and the phone app as it builds them.

The first release with the Android app also needs [its signing key](#sign-the-android-app).

## Thumbnail and release notes

Every release, pre-releases included, has a folder named after its version, without the `v`. A person or an agent can write it.

```text
releases/0.3.0/
  notes.md
  thumbnail.png
```

After an update, Chef shows the thumbnail in a notification that links to the GitHub release, which opens with the notes. [`releases/0.1.0`](../releases/0.1.0/notes.md) and [`releases/0.2.0`](../releases/0.2.0/notes.md) are examples.

**The thumbnail** follows the **Design system · Announcements** page of the Chef canvas in Doop. Read its `marketing` guide first.

1. Duplicate the frame that fits the release: **01 Launch**, **02 Feature** when one change leads, or **03 Release notes** for a list of changes. Name it `Release · 0.3.0`.
2. Keep the landscape format, 1600 × 900, and change the title and the module. Titles have six words or fewer.
3. Export it as PNG at 1x to `releases/0.3.0/thumbnail.png`.

**The notes** are for the people who use Chef. Start with the thumbnail and its alt text, then say in a sentence or two what the release brings, then list what people can now do. Leave out refactors, CI and commit titles: the workflow adds the list of pull requests and the downloads below the notes.

```markdown
![What’s new in 0.3: one line on what the picture says.](thumbnail.png)

One or two sentences on the release.

## New

- **Find text in a conversation.** Press Ctrl+F, or Cmd+F on macOS.
```

Check the folder before you open the pull request. `bun run lint` checks every release too.

```bash
node tooling/release/check.mjs 0.3.0
```

## What the workflow does

`.github/workflows/release.yml`:

1. `prepare` refuses any branch but `main`, a version that is not `X.Y.Z` or `X.Y.Z-pre`, a tag that already exists, and a version without a [valid thumbnail and notes](#thumbnail-and-release-notes).
2. `desktop` packages the desktop app with its own Node.js, [signs the macOS app](#sign-and-notarize-the-macos-app), starts it with `bootstrap.e2e.ts`, runs the update and Windows tests on Windows, and packages the macOS daemon.
3. `daemon` builds the Linux tarballs, installs one on each architecture and checks that it answers, then pushes the image by digest.
4. `android` builds the phone app from `apps/mobile`, checks its version and permissions, and starts it on an emulator.
5. `android-sign` signs that build with [our key](#sign-the-android-app). It is the only job that can read the key, and it runs no code from our dependencies.
6. `publish` tags the image and the commit, then creates the GitHub release.

Nothing is tagged until every build has passed. If a job fails, re-run the failed jobs from the run page. If the fix needs a commit, merge it into `main` and run the workflow again with the same version, provided the tag does not exist yet: the `Release tags` ruleset does not let anyone delete or move a `v*` tag.

A pull request that changes the packaging runs the same builds and publishes nothing. It never receives the Apple secrets, so it signs the macOS app ad hoc, then signs it again with the hardened runtime and the release's entitlements to check that it still starts. It doesn't receive the Android key either: its APK, in the run's `android-debug-signed` artifact, has the debug key every Expo project shares. Use it to try a change on a phone, never as a release: it can't be updated to one.

## What a release contains

| Artifact                                                  | For                                           |
| --------------------------------------------------------- | --------------------------------------------- |
| `Chef-darwin-arm64.zip`                                   | Desktop app, macOS on Apple silicon           |
| `Chef-win32-x64.zip`                                      | Desktop app, Windows on x86-64                |
| `Chef-linux-x64.tar.gz`                                   | Desktop app, Linux on x86-64                  |
| `Chef-android.apk`                                        | Phone app, Android 7 or later on ARM          |
| `chef-daemon-{linux-x64,linux-arm64,darwin-arm64}.tar.gz` | [Daemon](../apps/daemon/README.md)            |
| `install.sh`                                              | Installs or updates the daemon                |
| `thumbnail.png`                                           | The picture at the top of the release         |
| `override-points.json`                                    | What plug-ins can override in this version    |
| `SHA256SUMS`                                              | Checksums of the files above                  |
| `release.json`                                            | Tells installed apps about the release        |
| `ghcr.io/suiramdev/chef-daemon`                           | Daemon image, `linux/amd64` and `linux/arm64` |

The newest stable release gets the image tags `X.Y.Z`, `X.Y`, `X` and `latest`. A pre-release, or a patch to an older version, gets only its own.

`override-points.json` lists every address a plug-in can override, in the interface and the daemon, each with its fingerprint. The Linux desktop build makes it, and ships the same file in the app. `chef-plugin check` downloads it to say [what a release breaks](plugins.md#check-it).

## Publish the plug-in SDK

`@chef/plugin-sdk` isn't on npm yet. No workflow publishes it: a maintainer does, from the commit of a Chef release. Three things come first:

1. **Decide the licence for plug-ins**, the open question in [#529](https://github.com/suiramdev/chef/issues/529). The prepared package keeps this repository's licence and `"private": true`, so `npm publish` refuses it.
2. **Choose the npm name.** Someone already holds the `@chef` scope on npm. If it isn't ours, publish under another name with `--name`: plug-ins keep importing `@chef/plugin-sdk`, and `chef-plugin new` writes the alias (`"@chef/plugin-sdk": "npm:<name>@^0.1.1"`).
3. In `packages/plugin-sdk/build/package.mjs`, set `license` to that decision and remove `private: true`. Replace the `LICENSE` file it copies if the licence differs.

Then, for each version of the SDK:

```bash
git switch --detach v0.4.0
bun install --frozen-lockfile
bun run --cwd packages/plugin-sdk package           # or: package --name <name>
cd packages/plugin-sdk/out/package
npm pack --dry-run                                  # read the list of files
npm publish --access public
```

Raise `version` in `packages/plugin-sdk/package.json` and `src/version.ts` together, in the pull request that changes the API. Don't pass `--chef`: a published SDK has no list of its own, so `chef-plugin check` uses the latest release.

After the first publication, update "Get the command" in [the plug-in guide](plugins.md), and replace `types/chef.d.ts` in Kitchen with the package.

## How installed apps update

Every four hours, the desktop app reads `release.json` from the newest stable release. Pre-releases and patches to older versions are not offered. When the user accepts, it downloads the archive, checks it against `release.json`, replaces itself and restarts. On Windows, a script replaces the files once Chef has exited, and puts them back if it fails. An app signed with a Developer ID only accepts an update signed by the same team.

The Android app doesn't look for updates. People install the new APK over the old one, which keeps their paired servers.

An app that can't replace itself, for example because its folder is read-only, links to the GitHub release instead.

## The Windows app

The Windows app is not signed, so SmartScreen can stop its first launch; the release notes say how to open it. It is a portable folder, not an installer: Chef adds its own Start menu shortcut when it starts.

## Sign the Android app

Android only updates an app when the new version has the same signature. One key signs every release, for as long as Chef exists: without it, people have to uninstall Chef and pair their servers again.

Create it once, before the first release with the Android app. You need a JDK, for `keytool`, and `gh` signed in as an admin of the repository.

```bash
apps/mobile/tooling/create-android-key.sh
```

The script creates the key and its password, then the `android-signing` environment, which only `main` can use, with two secrets:

| Secret                      | Value                            |
| --------------------------- | -------------------------------- |
| `ANDROID_KEYSTORE`          | The PKCS #12 keystore, in base64 |
| `ANDROID_KEYSTORE_PASSWORD` | Its password                     |

It refuses to replace a key that is already there. Copy the two files it leaves in your home folder to a password manager, then delete them: GitHub can't give a secret back.

Without the key, `android-sign` fails and nothing is published. Create it, then re-run the failed jobs: the other builds are kept.

Android compares version codes, not names. `apps/mobile/tooling/version-code.mjs` derives one from the version, so `0.3.0-rc.1` updates to `0.3.0`, then to `0.3.1`. It stops at 99 for the minor and the patch, and at 98 for a pre-release.

## Sign and notarize the macOS app

With the five secrets below, the workflow signs every executable in the app with the Developer ID and the hardened runtime, has Apple notarize the app, and staples the ticket to it. With none of them, it signs the app ad hoc and says so in a notice on the run, and the release notes explain the first launch. With only some of them, the run fails.

The secrets go in a GitHub environment that only `main` can use, not in the repository's secrets, which any workflow run from a branch of this repository can read.

### Create the environment

In the repository's Settings > Environments, create `macos-signing`. Under **Deployment branches and tags**, choose **Selected branches and tags** and add `main`. Add no required reviewers unless each release should wait for one.

### Create the certificate

You need a paid [Apple Developer Program](https://developer.apple.com/programs/enroll/) membership, and to be its Account Holder.

1. In Keychain Access, choose Certificate Assistant > Request a Certificate From a Certificate Authority, and save the request to disk.
2. In [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/certificates/list), add a **Developer ID Application** certificate from that request. Download it and open it to install it.
3. In Keychain Access > My Certificates, export the certificate with its private key as `certificate.p12`, with a password.

### Create the API key

In [App Store Connect](https://appstoreconnect.apple.com/access/integrations/api), under Users and Access > Integrations > Team Keys, generate a key with the **Developer** access. Request access to the API first if the page asks for it. The key downloads once, as `AuthKey_<key ID>.p8`; the page shows its key ID and the issuer ID.

### Add the secrets

| Secret                       | Value                                 |
| ---------------------------- | ------------------------------------- |
| `MACOS_CERTIFICATE`          | `certificate.p12`, in base64          |
| `MACOS_CERTIFICATE_PASSWORD` | The password of `certificate.p12`     |
| `APPLE_API_KEY`              | The contents of `AuthKey_<ID>.p8`     |
| `APPLE_API_KEY_ID`           | The key ID                            |
| `APPLE_API_ISSUER_ID`        | The issuer ID, above the list of keys |

```bash
base64 -i certificate.p12 | gh secret set MACOS_CERTIFICATE --env macos-signing
gh secret set MACOS_CERTIFICATE_PASSWORD --env macos-signing
gh secret set APPLE_API_KEY --env macos-signing < AuthKey_<ID>.p8
gh secret set APPLE_API_KEY_ID --env macos-signing
gh secret set APPLE_API_ISSUER_ID --env macos-signing
```

`gh` asks for the values that are not piped in. Keep a copy of the `.p12` and the `.p8` in a password manager, then delete the files.

The certificate expires: create a new one and replace the two `MACOS_CERTIFICATE` secrets before then. Released apps keep working.
