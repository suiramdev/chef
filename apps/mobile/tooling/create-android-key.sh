#!/usr/bin/env bash
# Creates the key that signs every Android release and stores it in GitHub.
# docs/releasing.md says when to run it. It runs once: a new key strands every installed app.
set -euo pipefail
umask 077

repository="${CHEF_REPOSITORY:-suiramdev/chef}"
environment=android-signing
keystore="${1:-$HOME/chef-android-signing.p12}"

if [[ -e "$keystore" ]]; then
  echo "$keystore already exists. Move it away only if no release was ever signed with it." >&2
  exit 1
fi
command -v keytool > /dev/null || { echo "keytool is missing: install a JDK." >&2; exit 1; }
gh auth status > /dev/null

if gh secret list --repo "$repository" --env "$environment" 2> /dev/null | grep -q '^ANDROID_KEYSTORE'; then
  echo "$repository already has an Android signing key. Replacing it would strand every installed app." >&2
  exit 1
fi

password="$(openssl rand -hex 32)"
export password
keytool -genkeypair -storetype PKCS12 -keystore "$keystore" -alias chef \
  -keyalg RSA -keysize 4096 -validity 18250 -dname "CN=Chef" \
  -storepass:env password > /dev/null
printf '%s\n' "$password" > "$keystore.password"

gh api --silent --method PUT "repos/$repository/environments/$environment" --input - << 'JSON'
{"deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}
JSON
branches="repos/$repository/environments/$environment/deployment-branch-policies"
if [[ "$(gh api "$branches" --jq '[.branch_policies[].name] | index("main")')" == "" ]]; then
  gh api --silent --method POST "$branches" -f name=main
fi

base64 < "$keystore" | gh secret set ANDROID_KEYSTORE --repo "$repository" --env "$environment"
printf '%s' "$password" | gh secret set ANDROID_KEYSTORE_PASSWORD --repo "$repository" --env "$environment"

echo
echo "Android releases can now be signed. The key's certificate:"
keytool -list -v -keystore "$keystore" -alias chef -storepass:env password | grep SHA256:
echo
echo "Copy these two files to a password manager now, then delete them:"
echo "  $keystore"
echo "  $keystore.password"
echo "GitHub can't give the key back. Without it, no phone can update Chef."
