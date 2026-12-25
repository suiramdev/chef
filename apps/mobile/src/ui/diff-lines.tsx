import type { PatchLine } from "@chef/client-runtime/patch-lines";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { fonts, themed } from "../lib/theme";
import { Button } from "./controls";
import { Txt } from "./text";

const page = 400;

const signs = { added: "+", removed: "−", context: " " } as const;

export function DiffLines({
  lines,
  onLine,
  under,
}: {
  readonly lines: ReadonlyArray<PatchLine>;
  readonly onLine?: (line: PatchLine) => void;
  readonly under?: (line: PatchLine) => React.ReactNode;
}) {
  const styles = useStyles();
  const [shown, setShown] = useState(page);
  const visible = lines.slice(0, shown);
  const numberOf = (line: PatchLine) => (line.kind === "removed" ? line.oldNumber : line.newNumber);

  const groups: Array<{ readonly lines: Array<PatchLine>; readonly note: React.ReactNode }> = [];
  let group: Array<PatchLine> = [];

  for (const line of visible) {
    group.push(line);
    const note = under?.(line);

    if (!note) continue;
    groups.push({ lines: group, note });
    group = [];
  }

  if (group.length > 0) groups.push({ lines: group, note: null });

  return (
    <View>
      {groups.map(({ lines: part, note }, index) => (
        <View key={index}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.scroll}
          >
            <View style={styles.block}>
              {part.map((line, at) => {
                const before = part[at - 1];
                const gap =
                  before !== undefined &&
                  line.newNumber - before.newNumber > 1 &&
                  line.oldNumber - before.oldNumber > 1;

                return (
                  <View key={`${line.kind}${line.oldNumber}:${line.newNumber}`}>
                    {gap ? <View style={styles.gap} /> : null}
                    <Pressable
                      accessibilityRole={onLine ? "button" : undefined}
                      accessibilityLabel={`${line.kind} line ${numberOf(line)}: ${line.text.slice(1)}`}
                      disabled={!onLine}
                      onPress={() => onLine?.(line)}
                      style={[styles.line, styles[line.kind]]}
                    >
                      <Txt style={styles.number} tone="mutedForeground">
                        {numberOf(line)}
                      </Txt>
                      <Txt
                        style={styles.sign}
                        tone={
                          line.kind === "added"
                            ? "added"
                            : line.kind === "removed"
                              ? "removed"
                              : "mutedForeground"
                        }
                      >
                        {signs[line.kind]}
                      </Txt>
                      <Txt style={styles.text} selectable={!onLine}>
                        {line.text.slice(1) || " "}
                      </Txt>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </ScrollView>
          {note}
        </View>
      ))}
      {lines.length > shown ? (
        <View style={styles.more}>
          <Button
            label={`Show ${Math.min(page, lines.length - shown)} more lines`}
            size="sm"
            tone="secondary"
            onPress={() => setShown((count) => count + page)}
          />
        </View>
      ) : null}
    </View>
  );
}

export function LineCount({
  additions,
  deletions,
}: {
  readonly additions: number;
  readonly deletions: number;
}) {
  const styles = useStyles();

  return (
    <View
      style={styles.counts}
      accessible
      accessibilityLabel={`${additions} added, ${deletions} removed`}
    >
      <Txt style={styles.count} tone="added">
        +{additions}
      </Txt>
      <Txt style={styles.count} tone="removed">
        −{deletions}
      </Txt>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    scroll: { minWidth: "100%" },
    block: { minWidth: "100%" },
    line: { flexDirection: "row", minHeight: 22, paddingRight: 16 },
    added: { backgroundColor: `${colors.added}1f` },
    removed: { backgroundColor: `${colors.removed}1f` },
    context: {},
    gap: { height: 10, backgroundColor: colors.active },
    number: {
      width: 44,
      paddingRight: 8,
      textAlign: "right",
      fontFamily: fonts.mono,
      fontSize: 12,
      lineHeight: 22,
    },
    sign: { width: 16, fontFamily: fonts.mono, fontSize: 13, lineHeight: 22 },
    text: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 22 },
    more: { alignItems: "center", padding: 12 },
    counts: { flexDirection: "row", gap: 7 },
    count: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18 },
  }),
);
