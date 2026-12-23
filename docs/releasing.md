# Releasing

How a maintainer releases Chef, and what a release publishes.

## Release a version

1. Merge `dev` into `main` with a pull request, as a merge commit. Both branches refuse direct pushes.

   ```bash
   gh pr create --base main --head dev --title "Release 0.2.0" --body "Merge dev into main for 0.2.0."
   ```

2. Run the Release workflow from `main`. The version has no `v`: `0.2.0`, or `0.3.0-rc.1` for a pre-release.

   ```bash
   gh workflow run release.yml --ref main -f version=0.2.0
   ```

There is no version bump commit: the workflow stamps the version into the daemon and the desktop app as it builds them.

## What the workflow does

`.github/workflows/release.yml`:

1. `prepare` refuses any branch but `main`, a version that is not `X.Y.Z` or `X.Y.Z-pre`, and a tag that already exists.
2. `desktop` packages the desktop app with its own Node.js, [signs the macOS app](#sign-and-notarize-the-macos-app), starts it with `bootstrap.e2e.ts`, and packages the macOS daemon.
3. `daemon` builds the Linux tarballs, installs one on each architecture and checks that it answers, then pushes the image by digest.
4. `publish` tags the image and the commit, then creates the GitHub release.

Nothing is tagged until every build has passed. If a job fails, re-run the failed jobs from the run page. If the fix needs a commit, merge it into `main` and run the workflow again with the same version, provided the tag does not exist yet: the `Release tags` ruleset does not let anyone delete or move a `v*` tag.

A pull request that changes the packaging runs the same builds and publishes nothing. It never receives the Apple secrets, so it signs the macOS app ad hoc, then signs it again with the hardened runtime and the release's entitlements to check that it still starts.

## What a release contains

| Artifact                                                  | For                                           |
| --------------------------------------------------------- | --------------------------------------------- |
| `Chef-darwin-arm64.zip`                                   | Desktop app, macOS on Apple silicon           |
| `Chef-linux-x64.tar.gz`                                   | Desktop app, Linux on x86-64                  |
| `chef-daemon-{linux-x64,linux-arm64,darwin-arm64}.tar.gz` | [Daemon](../apps/daemon/README.md)            |
| `install.sh`                                              | Installs or updates the daemon                |
| `SHA256SUMS`                                              | Checksums of the files above                  |
| `ghcr.io/suiramdev/chef-daemon`                           | Daemon image, `linux/amd64` and `linux/arm64` |

The newest stable release gets the image tags `X.Y.Z`, `X.Y`, `X` and `latest`. A pre-release, or a patch to an older version, gets only its own.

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
