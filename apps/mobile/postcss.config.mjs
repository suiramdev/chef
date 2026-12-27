const withoutBundledFonts = {
  postcssPlugin: "without-bundled-fonts",
  OnceExit(root) {
    root.walkAtRules("font-face", (rule) => {
      if (rule.toString().includes("allo-font")) rule.remove();
    });
  },
};

export default { plugins: [["@tailwindcss/postcss"], withoutBundledFonts] };
