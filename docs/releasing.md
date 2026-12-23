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
2. `desktop` packages the desktop app with its own Node.js, starts it with `bootstrap.e2e.ts`, and packages the macOS daemon.
3. `daemon` builds the Linux tarballs, installs one on each architecture and checks that it answers, then pushes the image by digest.
4. `publish` tags the image and the commit, then creates the GitHub release.

Nothing is tagged until every build has passed. If a job fails, re-run the failed jobs from the run page. If the fix needs a commit, merge it into `main` and run the workflow again with the same version, provided the tag does not exist yet: the `Release tags` ruleset does not let anyone delete or move a `v*` tag.

A pull request that changes the packaging runs the same builds and publishes nothing.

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

The macOS app has an ad-hoc signature and is not notarized, because that needs an Apple Developer ID.
