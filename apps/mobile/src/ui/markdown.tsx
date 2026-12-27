import { embedPlaceholder } from "@chef/client-runtime/embed-placeholder";
import * as Clipboard from "expo-clipboard";
import { openBrowserAsync } from "expo-web-browser";
import { lexer, type Token, type Tokens } from "marked";
import { Fragment, memo, type ReactNode, useMemo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { fonts, themed } from "../lib/theme";
import { IconButton } from "./controls";
import { Icon } from "./icon";
import { childTokens, leafText } from "./markdown-tokens";
import { Txt } from "./text";
import { toast } from "./toast";

const isWeb = (href: string) => /^https?:\/\//i.test(href);

const entities: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};

const plain = (text: string) =>
  text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => entities[entity] ?? entity);

export function CodeBlock({
  text,
  language,
}: {
  readonly text: string;
  readonly language?: string;
}) {
  const styles = useStyles();

  return (
    <View style={styles.code}>
      <View style={styles.codeHead}>
        <Txt variant="caption" tone="mutedForeground" style={styles.fill}>
          {language || "text"}
        </Txt>
        <IconButton
          icon="clipboard"
          label="Copy code"
          ink="mutedForeground"
          onPress={() => void Clipboard.setStringAsync(text).then(() => toast("Copied"))}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scroll}>
        <Txt variant="mono" selectable style={styles.codeText}>
          {text}
        </Txt>
      </ScrollView>
    </View>
  );
}

function Inline({ tokens }: { readonly tokens: ReadonlyArray<Token> | undefined }) {
  const styles = useStyles();

  return (tokens ?? []).map((token, index): ReactNode => {
    switch (token.type) {
      case "strong":
        return (
          <Text key={index} style={styles.strong}>
            <Inline tokens={token.tokens} />
          </Text>
        );
      case "em":
        return (
          <Text key={index} style={styles.em}>
            <Inline tokens={token.tokens} />
          </Text>
        );
      case "del":
        return (
          <Text key={index} style={styles.del}>
            <Inline tokens={token.tokens} />
          </Text>
        );
      case "codespan":
        return (
          <Text key={index} style={styles.codespan}>
            {plain(token["text"])}
          </Text>
        );
      case "br":
        return <Fragment key={index}>{"\n"}</Fragment>;
      case "link": {
        const href = String(token["href"]);

        return (
          <Text
            key={index}
            accessibilityRole="link"
            style={styles.link}
            onPress={isWeb(href) ? () => void openBrowserAsync(href) : undefined}
          >
            <Inline tokens={token.tokens} />
          </Text>
        );
      }
      case "image":
        return (
          <Text key={index} style={styles.muted}>
            {embedPlaceholder(String(token["href"] ?? ""), token["text"])}
          </Text>
        );
      default:
        return childTokens(token) ? (
          <Inline key={index} tokens={childTokens(token) ?? []} />
        ) : (
          <Fragment key={index}>{plain(leafText(token))}</Fragment>
        );
    }
  });
}

// SAFETY: marked's Token union ends with a catch-all generic, so narrowing on `type` alone leaves the generic; each cast below follows its own `type` check.
const as = <Known extends Token>(token: Token) => token as Known;

function Block({ token }: { readonly token: Token }) {
  const styles = useStyles();

  switch (token.type) {
    case "space":
    case "def":
      return null;
    case "heading": {
      const { depth, tokens } = as<Tokens.Heading>(token);

      return (
        <Txt
          variant={depth === 1 ? "heading" : depth === 2 ? "title" : "label"}
          accessibilityRole="header"
          selectable
          style={styles.heading}
        >
          <Inline tokens={tokens} />
        </Txt>
      );
    }
    case "code": {
      const { text, lang } = as<Tokens.Code>(token);

      return <CodeBlock text={text} language={lang?.split(/\s/)[0]} />;
    }
    case "blockquote":
      return (
        <View style={styles.quote}>
          <Blocks tokens={as<Tokens.Blockquote>(token).tokens} />
        </View>
      );
    case "hr":
      return <View style={styles.rule} />;
    case "list": {
      const { items, ordered, start } = as<Tokens.List>(token);

      return (
        <View style={styles.list}>
          {items.map((item, index) => (
            <View key={index} style={styles.listItem}>
              {item.task ? (
                <View style={styles.task}>
                  <Icon
                    icon={item.checked ? "checkbox" : "stop"}
                    size={17}
                    tone={item.checked ? "foreground" : "mutedForeground"}
                  />
                </View>
              ) : (
                <Txt tone="mutedForeground" style={ordered ? styles.number : styles.bullet}>
                  {ordered ? `${Number(start || 1) + index}.` : "•"}
                </Txt>
              )}
              <View style={styles.fill}>
                <Blocks tokens={item.tokens.filter(({ type }) => type !== "checkbox")} tight />
              </View>
            </View>
          ))}
        </View>
      );
    }
    case "table": {
      const { header, rows } = as<Tokens.Table>(token);

      return (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={[styles.scroll, styles.table]}
        >
          <View>
            {[header, ...rows].map((cells, row) => (
              <View key={row} style={[styles.tableRow, row > 0 && styles.tableLine]}>
                {cells.map((cell, column) => (
                  <Txt
                    key={column}
                    variant={row === 0 ? "label" : "small"}
                    selectable
                    style={styles.cell}
                  >
                    <Inline tokens={cell.tokens} />
                  </Txt>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      );
    }
    default:
      return (
        <Txt selectable>
          {childTokens(token) ? (
            <Inline tokens={childTokens(token) ?? []} />
          ) : (
            plain(leafText(token)).trim()
          )}
        </Txt>
      );
  }
}

function Blocks({
  tokens,
  tight = false,
}: {
  readonly tokens: ReadonlyArray<Token>;
  readonly tight?: boolean;
}) {
  const styles = useStyles();

  return (
    <View style={tight ? styles.tight : styles.blocks}>
      {tokens.map((token, index) => (
        <Block key={index} token={token} />
      ))}
    </View>
  );
}

export const Markdown = memo(function Markdown({ text }: { readonly text: string }) {
  const tokens = useMemo(() => lexer(text, { gfm: true }), [text]);

  return <Blocks tokens={tokens} />;
});

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
    blocks: { gap: 12 },
    tight: { gap: 4 },
    heading: { marginTop: 4 },
    strong: { fontFamily: fonts.semibold },
    em: { fontStyle: "italic" },
    del: { textDecorationLine: "line-through" },
    muted: { color: colors.mutedForeground },
    codespan: { fontFamily: fonts.mono, fontSize: 14, backgroundColor: colors.active },
    link: { textDecorationLine: "underline", fontFamily: fonts.medium },
    code: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      overflow: "hidden",
    },
    scroll: { flexGrow: 0, flexShrink: 0 },
    codeHead: { flexDirection: "row", alignItems: "center", paddingLeft: 14, height: 40 },
    codeText: { paddingHorizontal: 14, paddingBottom: 14 },
    quote: { paddingLeft: 14, borderLeftWidth: 2, borderLeftColor: colors.border },
    rule: { height: 1, backgroundColor: colors.border },
    list: { gap: 6 },
    listItem: { flexDirection: "row", gap: 8 },
    bullet: { width: 12, textAlign: "center" },
    number: { minWidth: 20, textAlign: "right" },
    task: { width: 18, paddingTop: 3 },
    table: { borderRadius: 14, borderWidth: 1, borderColor: colors.border },
    tableRow: { flexDirection: "row" },
    tableLine: { borderTopWidth: 1, borderTopColor: colors.border },
    cell: { width: 150, paddingHorizontal: 12, paddingVertical: 8 },
  }),
);
