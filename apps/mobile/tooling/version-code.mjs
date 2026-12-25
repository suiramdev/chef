const pattern = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/;
const stable = 99;

export function versionCode(version) {
  const [, major, minor, patch, pre] = pattern.exec(version) ?? [];

  if (major === undefined) throw new Error(`Not a version: ${version}`);

  const step = pre === undefined ? stable : Number(/(\d+)$/.exec(pre)?.[1] ?? 0);

  if (Number(minor) > 99 || Number(patch) > 99 || (pre !== undefined && step >= stable))
    throw new Error(
      `Android can't number ${version}: minor and patch stop at 99, pre-releases at 98`,
    );

  return ((Number(major) * 100 + Number(minor)) * 100 + Number(patch)) * 100 + step || 1;
}
