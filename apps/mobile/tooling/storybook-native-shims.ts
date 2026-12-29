import type { Plugin } from "vite";

const shims = [
  { imported: /[\\/]ts-declarations[\\/]global(\.js)?$/, code: "export {};" },
  { imported: /[\\/]NativeSvg\w+Module(\.js)?$/, code: "export default null;" },
];

const shimOf = (imported: string) => shims.find((shim) => shim.imported.test(imported))?.code;

const prefix = "\0chef-native-shim:";

export const nativeShims: Plugin = {
  name: "chef:native-shims",
  enforce: "pre",
  config: () => ({
    optimizeDeps: {
      esbuildOptions: {
        plugins: [
          {
            name: "chef:native-shims",
            setup(build) {
              build.onResolve({ filter: /ts-declarations|NativeSvg/ }, ({ path }) => {
                const code = shimOf(path);

                return code ? { path: code, namespace: "chef-native-shim" } : undefined;
              });

              build.onLoad({ filter: /.*/, namespace: "chef-native-shim" }, ({ path }) => ({
                contents: path,
              }));
            },
          },
        ],
      },
    },
  }),
  resolveId(imported) {
    const code = shimOf(imported);

    return code ? `${prefix}${code}` : undefined;
  },
  load: (id) => (id.startsWith(prefix) ? id.slice(prefix.length) : undefined),
};
