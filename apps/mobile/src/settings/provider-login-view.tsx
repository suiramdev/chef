import { type ReactNode, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Button, Segmented, Spinner } from "../ui/controls";
import { Banner } from "../ui/feedback";
import { Field, SearchField } from "../ui/field";
import { Group, PlainRows } from "../ui/list";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";

type LoginMethod = "oauth" | "api_key";

export function LoginChoiceView({
  message,
  children,
}: {
  readonly message: string;
  readonly children: ReactNode;
}) {
  return (
    <>
      <Txt variant="label" style={styles.words}>
        {message}
      </Txt>
      <Group>{children}</Group>
    </>
  );
}

export function LoginAnswerView({
  message,
  kind,
  placeholder,
  busy,
  onAnswer,
}: {
  readonly message: string;
  readonly kind: "text" | "secret" | "manual_code";
  readonly placeholder?: string | null;
  readonly busy: boolean;
  readonly onAnswer: (value: string) => void;
}) {
  const [value, setValue] = useState("");

  return (
    <View style={styles.form}>
      <Field
        label={message}
        value={value}
        onChangeText={setValue}
        placeholder={placeholder ?? undefined}
        secureTextEntry={kind === "secret"}
        autoCapitalize="none"
        autoCorrect={false}
        help={
          kind === "manual_code"
            ? "If the page can’t load after you sign in, copy its whole address and paste it here."
            : undefined
        }
      />
      <Button
        label="Continue"
        busy={busy}
        disabled={kind !== "text" && !value.trim()}
        onPress={() => onAnswer(value)}
      />
    </View>
  );
}

export function ProviderSearchView({
  query,
  onQuery,
  children,
}: {
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly children: ReactNode;
}) {
  return (
    <>
      <SearchField value={query} onChangeText={onQuery} placeholder="Search providers" />
      <PlainRows>{children}</PlainRows>
    </>
  );
}

export function SignInAgainView({ provider }: { readonly provider: string }) {
  return (
    <Txt tone="mutedForeground" style={styles.words}>
      {`${provider}. Its name and place in the order stay the same.`}
    </Txt>
  );
}

export function NewAccountView({
  method,
  onMethod,
  name,
  onName,
  placeholder,
}: {
  readonly method: LoginMethod;
  readonly onMethod?: (method: LoginMethod) => void;
  readonly name: string;
  readonly onName: (name: string) => void;
  readonly placeholder: string;
}) {
  return (
    <>
      {onMethod ? (
        <Segmented
          value={method}
          onChange={onMethod}
          options={[
            { id: "oauth", label: "Sign in" },
            { id: "api_key", label: "API key" },
          ]}
        />
      ) : null}
      <View style={styles.form}>
        <Field
          label="Name"
          value={name}
          onChangeText={onName}
          maxLength={64}
          placeholder={placeholder}
          help="It tells this account apart from the others."
        />
      </View>
    </>
  );
}

export function LoginProgressView({
  instructions,
  code,
  progress,
  links,
  onOpen,
  onCopyCode,
  children,
}: {
  readonly instructions?: string | null;
  readonly code?: string;
  readonly progress?: string | null;
  readonly links?: ReactNode;
  readonly onOpen?: () => void;
  readonly onCopyCode: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <>
      {onOpen ? (
        <View style={styles.form}>
          <Button
            label="Open sign-in page"
            icon="arrow-up-right"
            tone="secondary"
            onPress={onOpen}
          />
          {instructions ? (
            <Txt variant="small" tone="mutedForeground">
              {instructions}
            </Txt>
          ) : null}
        </View>
      ) : null}
      {code === undefined ? null : (
        <View style={styles.form}>
          <Txt variant="display" selectable style={styles.code}>
            {code}
          </Txt>
          <Button label="Copy code and open page" tone="secondary" onPress={onCopyCode} />
        </View>
      )}
      {progress === null || progress === undefined ? null : (
        <View style={styles.progress}>
          <Spinner size={16} />
          <Txt variant="small" tone="mutedForeground">
            {progress}
          </Txt>
        </View>
      )}
      {links ? <Group>{links}</Group> : null}
      {children}
    </>
  );
}

export function ProviderLoginView({
  title,
  failure,
  action,
  busy,
  onStart,
  onClose,
  children,
}: {
  readonly title: string;
  readonly failure?: string | null;
  readonly action: "Enter API key" | "Sign in";
  readonly busy?: boolean;
  readonly onStart?: () => void;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Sheet
      open
      title={title}
      onClose={onClose}
      footer={
        onStart ? (
          <Button label={failure ? "Try again" : action} busy={busy} onPress={onStart} />
        ) : undefined
      }
    >
      {failure ? (
        <View style={styles.form}>
          <Banner tone="bad" icon="warning" title="Couldn’t connect" detail={failure} />
        </View>
      ) : null}
      {children}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  form: { paddingHorizontal: 16, paddingVertical: 8, gap: 12 },
  words: { paddingHorizontal: 20, paddingBottom: 10 },
  code: { textAlign: "center" },
  progress: { flexDirection: "row", gap: 10, paddingHorizontal: 20, paddingVertical: 12 },
});
