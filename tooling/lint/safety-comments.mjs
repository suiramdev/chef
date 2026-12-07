import path from "node:path";

const SAFETY = /^\s*\*?\s*SAFETY\b/;
const DIRECTIVE = /^\s*(@ts-(expect-error|ignore|nocheck)|(oxlint|eslint)-disable)/;
const REACH_LINES = 5;

const MESSAGE =
  "A `SAFETY:` comment must sit on or right above the unsafe code it justifies: an `as` cast, a `!` non-null assertion, `any`, `dangerouslySetInnerHTML`, or a @ts-/oxlint-disable directive, within 5 lines. Nothing unsafe follows this one, so oxslop/no-comments would reject it without the SAFETY prefix: delete it, move the reasoning to the commit message or PR, or encode it in a name or type.";

const relativeName = (context) =>
  path.relative(context.cwd, context.filename).replaceAll("\\", "/");

const allowance = (context) => {
  if (process.env.SAFETY_COMMENTS_BASELINE === "off") return 0;

  const [options] = context.options;

  return options?.baseline?.[relativeName(context)] ?? 0;
};

const isConstAssertion = (node) =>
  node.typeAnnotation?.type === "TSTypeReference" &&
  node.typeAnnotation.typeName?.type === "Identifier" &&
  node.typeAnnotation.typeName.name === "const";

const outermostStartingAt = (sourceCode, index) => {
  let node = sourceCode.getNodeByRangeIndex(index);

  if (!node || node.range[0] !== index) return null;

  while (node.parent && node.parent.range[0] === index && node.parent.type !== "Program")
    node = node.parent;

  return node;
};

const reachBelow = (sourceCode, commentEnd, lastLine) => {
  const { text } = sourceCode;
  const offset = text.slice(commentEnd).search(/\S/);

  if (offset === -1) return [commentEnd, commentEnd];

  const target = commentEnd + offset;
  const following = outermostStartingAt(sourceCode, target);
  let windowEnd = Math.max(target + 1, following ? following.range[1] : target + 1);

  while (windowEnd > target && sourceCode.getLocFromIndex(windowEnd).line > lastLine)
    windowEnd = text.lastIndexOf("\n", windowEnd - 1);

  return [commentEnd, windowEnd];
};

const safetyNeedsUnsafeCode = {
  create(context) {
    const unsafeStarts = [];
    const mark = (node) => unsafeStarts.push(node.range[0]);

    return {
      TSAsExpression(node) {
        if (!isConstAssertion(node)) unsafeStarts.push(node.typeAnnotation.range[0]);
      },
      TSTypeAssertion: mark,
      TSNonNullExpression(node) {
        unsafeStarts.push(node.range[1] - 1);
      },
      TSAnyKeyword: mark,
      JSXAttribute(node) {
        if (node.name?.name === "dangerouslySetInnerHTML") mark(node);
      },
      "Program:exit"(program) {
        const { sourceCode } = context;
        const text = sourceCode.text;
        const comments = sourceCode.getAllComments();
        const lineOf = (index) => sourceCode.getLocFromIndex(index).line;
        const violations = [];

        for (const [position, comment] of comments.entries()) {
          if (!SAFETY.test(comment.value)) continue;

          const [commentStart, commentEnd] = comment.range;
          const nextComment = comments[position + 1];

          if (
            nextComment &&
            DIRECTIVE.test(nextComment.value) &&
            lineOf(nextComment.range[0]) - lineOf(commentEnd) <= 1
          )
            continue;

          const lineStart = text.lastIndexOf("\n", commentStart - 1) + 1;
          const codeBefore = text.slice(lineStart, commentStart).trim().replace(/^\{$/, "");
          const [windowStart, windowEnd] =
            codeBefore === ""
              ? reachBelow(sourceCode, commentEnd, lineOf(commentStart) + REACH_LINES)
              : [lineStart, commentStart];

          if (!unsafeStarts.some((start) => start >= windowStart && start < windowEnd))
            violations.push(comment);
        }

        const limit = allowance(context);

        if (violations.length > limit) {
          for (const comment of violations) context.report({ message: MESSAGE, loc: comment.loc });

          return;
        }

        if (violations.length < limit)
          context.report({
            message: `Only ${violations.length} SAFETY comment(s) without unsafe code are left in ${relativeName(context)}; lower its entry in tooling/lint/safety-comments-baseline.json to ${violations.length} (delete the entry at 0).`,
            node: program,
          });
      },
    };
  },
  meta: {
    schema: [
      {
        additionalProperties: false,
        properties: {
          baseline: { additionalProperties: { type: "number" }, type: "object" },
        },
        type: "object",
      },
    ],
  },
};

export default {
  meta: { name: "chef-safety" },
  rules: { "safety-needs-unsafe-code": safetyNeedsUnsafeCode },
};
