#!/bin/sh
# Installs or updates the Chef daemon from a release tarball.
#
#   sh install.sh [tarball-path-or-url]
#
# Without an argument it downloads chef-daemon-<target>.tar.gz from $CHEF_DAEMON_DOWNLOAD_URL.
# Re-running it with a newer tarball updates the install in place and restarts the service.
#
#   CHEF_DAEMON_HOME     install root (default: ${XDG_DATA_HOME:-~/.local/share}/chef-daemon)
#   CHEF_DAEMON_BIN_DIR  where the chef-daemon command goes (default: ~/.local/bin)
set -eu

fail() {
  printf 'chef-daemon install: %s\n' "$1" >&2
  exit 1
}

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64 | Linux-amd64) target=linux-x64 ;;
  Linux-aarch64 | Linux-arm64) target=linux-arm64 ;;
  Darwin-arm64) target=darwin-arm64 ;;
  *) fail "unsupported platform $(uname -s) $(uname -m); Chef daemon ships for linux-x64, linux-arm64 and darwin-arm64." ;;
esac

[ -n "${HOME:-}" ] || fail "HOME isn't set."
install_home=${CHEF_DAEMON_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/chef-daemon}
bin_dir=${CHEF_DAEMON_BIN_DIR:-$HOME/.local/bin}
source=${1:-}

if [ -z "$source" ]; then
  [ -n "${CHEF_DAEMON_DOWNLOAD_URL:-}" ] ||
    fail "pass a tarball path or URL, or set CHEF_DAEMON_DOWNLOAD_URL to the directory that holds chef-daemon-$target.tar.gz."
  source=${CHEF_DAEMON_DOWNLOAD_URL%/}/chef-daemon-$target.tar.gz
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/chef-daemon-install.XXXXXX")
trap 'rm -rf "$work"' EXIT INT TERM

case $source in
  http://* | https://*)
    printf 'Downloading %s\n' "$source"
    if command -v curl >/dev/null 2>&1; then
      curl -fsSL "$source" -o "$work/chef-daemon.tar.gz"
    elif command -v wget >/dev/null 2>&1; then
      wget -qO "$work/chef-daemon.tar.gz" "$source"
    else
      fail "curl or wget is needed to download $source."
    fi
    archive=$work/chef-daemon.tar.gz
    ;;
  *)
    [ -f "$source" ] || fail "$source isn't a file."
    archive=$source
    ;;
esac

mkdir -p "$work/extract"
tar -xzf "$archive" -C "$work/extract"
set -- "$work"/extract/chef-daemon-*
[ "$#" -eq 1 ] && [ -d "$1" ] || fail "$source isn't a Chef daemon tarball."
name=$(basename "$1")

case $name in
  *-"$target") ;;
  *) fail "$name is built for another platform; this host needs $target." ;;
esac

version=${name#chef-daemon-}
version=${version%-"$target"}
[ -x "$1/runtime/bin/node" ] && [ -x "$1/bin/chef-daemon" ] || fail "$name is missing its runtime."

mkdir -p "$install_home/versions" "$bin_dir"
previous=
[ -L "$install_home/current" ] && previous=$(basename "$(readlink "$install_home/current")")

rm -rf "$install_home/versions/$version.new"
mv "$1" "$install_home/versions/$version.new"
"$install_home/versions/$version.new/runtime/bin/node" --version >/dev/null ||
  fail "the bundled Node doesn't run on this host."
rm -rf "$install_home/versions/$version"
mv "$install_home/versions/$version.new" "$install_home/versions/$version"

ln -sfn "versions/$version" "$install_home/current"

ln -sfn "$install_home/current/bin/chef-daemon" "$bin_dir/chef-daemon"

for entry in "$install_home"/versions/*; do
  kept=$(basename "$entry")
  [ "$kept" = "$version" ] || [ "$kept" = "$previous" ] || rm -rf "$entry"
done

if [ -n "$previous" ] && [ "$previous" != "$version" ]; then
  printf 'Updated the Chef daemon from %s to %s in %s\n' "$previous" "$version" "$install_home"
else
  printf 'Installed the Chef daemon %s in %s\n' "$version" "$install_home"
fi

if [ "$target" = darwin-arm64 ]; then
  plist=$HOME/Library/LaunchAgents/dev.chef.daemon.plist
  if [ -f "$plist" ]; then
    launchctl kickstart -k "gui/$(id -u)/dev.chef.daemon" >/dev/null 2>&1 &&
      printf 'Restarted the launchd agent dev.chef.daemon\n'
  fi
elif [ -f "$HOME/.config/systemd/user/chef-daemon.service" ]; then
  systemctl --user restart chef-daemon.service >/dev/null 2>&1 &&
    printf 'Restarted the systemd user unit chef-daemon.service\n'
fi

case ":$PATH:" in
  *":$bin_dir:"*) printf 'Run: chef-daemon serve\n' ;;
  *) printf 'Add %s to your PATH, then run: chef-daemon serve\n' "$bin_dir" ;;
esac
