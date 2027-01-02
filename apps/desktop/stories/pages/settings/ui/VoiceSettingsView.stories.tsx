import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  ServerModelView,
  SpeechModelsView,
  SpeechModelView,
  SpeechServerView,
  SpokenLanguagesView,
  VoiceChoiceView,
  VoiceOptionView,
  VoiceSettingsView,
} from "../../../../src/renderer/pages/settings/ui/VoiceSettingsView";

const download = fn();
const cancel = fn();
const chooseModel = fn();
const chooseLanguage = fn();
const saveServer = fn();
const chooseSpoken = fn();

const meta = {
  title: "Settings/Voice settings",
  component: VoiceSettingsView,
  args: {
    engine: "local",
    language: (
      <VoiceChoiceView
        label="Language"
        value="automatic"
        chosen="Automatic"
        disabled={false}
        onChoose={chooseLanguage}
      >
        <VoiceOptionView value="automatic">Automatic</VoiceOptionView>
        <VoiceOptionView value="fr">French</VoiceOptionView>
      </VoiceChoiceView>
    ),
    onEngineChange: fn(),
    onConversationChange: fn(),
  },
} satisfies Meta<typeof VoiceSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

const parakeet = {
  name: "Parakeet TDT v3",
  summary: "Fastest. Best for English and other European languages.",
  details: "25 languages · 641.1 MB",
  languages: "English, French, German, Spanish",
  percent: 0,
  disabled: false,
  onChoose: chooseModel,
  onDownload: download,
  onCancel: cancel,
  onRemove: fn(),
};

const listening = (model: ReactNode) => (
  <SpeechModelsView title="Listening" description="The model that turns your voice into text.">
    {model}
  </SpeechModelsView>
);

export const NotDownloaded: Story = {
  args: { children: listening(<SpeechModelView {...parakeet} state="missing" chosen />) },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Download Parakeet TDT v3" }));
    await expect(download).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Speech server" }));
    await expect(args.onEngineChange).toHaveBeenCalledWith("server");
  },
};

export const LiveConversations: Story = {
  args: { conversation: "live" },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByText(/What you dictate stays on this computer/)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Same as dictation" }));
    await expect(args.onConversationChange).toHaveBeenCalledWith("speech");
  },
};

export const Downloading: Story = {
  args: {
    children: listening(
      <SpeechModelView
        {...parakeet}
        state="downloading"
        details="256.4 MB of 641.1 MB"
        percent={40}
        chosen
      />,
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "Cancel the download of Parakeet TDT v3" }),
    );

    await expect(cancel).toHaveBeenCalledOnce();
  },
};

export const CheckingAddedModel: Story = {
  args: {
    children: listening(
      <SpeechModelView
        {...parakeet}
        name="onnx-community/whisper-base"
        summary="Added from Hugging Face."
        details="Checking that it runs on this computer"
        languages=""
        added
        state="checking"
        chosen={false}
      />,
    ),
  },
};

export const SpokenLanguages: Story = {
  args: {
    children: listening(
      <SpokenLanguagesView
        languages={["English", "French", "German"]}
        chosen={["English"]}
        disabled={false}
        nameOf={String}
        onChange={chooseSpoken}
      />,
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Languages you speak: English" }));
    await userEvent.click(await screen.findByRole("option", { name: "French" }));
    await expect(chooseSpoken).toHaveBeenCalledWith(["English", "French"]);
  },
};

export const DownloadFailed: Story = {
  args: {
    children: listening(
      <SpeechModelView
        {...parakeet}
        state="missing"
        chosen
        problem="The download stopped. Check your connection and disk space, then try again."
      />,
    ),
  },
};

export const SeveralModels: Story = {
  args: {
    children: listening(
      <>
        <SpeechModelView
          {...parakeet}
          state="ready"
          chosen
          warning="Parakeet TDT v3 doesn't know Japanese. Choose another model."
        />
        <SpeechModelView
          {...parakeet}
          name="SenseVoice"
          summary="Small and fast. Best for Chinese, Cantonese, Japanese and Korean."
          details="5 languages · 228.4 MB"
          languages="Chinese, Cantonese, Japanese, Korean, English"
          state="ready"
          chosen={false}
        />
      </>,
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button", { name: "Use Parakeet TDT v3" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Use SenseVoice" }));
    await expect(chooseModel).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("combobox", { name: "Language" }));
    await userEvent.click(await screen.findByRole("option", { name: "French" }));
    await expect(chooseLanguage).toHaveBeenCalledWith("fr");
  },
};

export const SpeechServer: Story = {
  args: {
    engine: "server",
    children: (
      <SpeechServerView
        id="speech"
        models={<ServerModelView name="whisper" />}
        url="http://localhost:8000/v1"
        transcriptionModel="whisper"
        speechModel="kokoro"
        voice="af_heart"
        hasApiKey
        saving={false}
        onSave={async (entered) => {
          saveServer(entered);

          return true;
        }}
        onRemoveKey={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.type(canvas.getByLabelText("API key"), "secret");
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(saveServer).toHaveBeenCalledWith({
      url: "http://localhost:8000/v1",
      transcriptionModel: "whisper",
      speechModel: "kokoro",
      voice: "af_heart",
      apiKey: "secret",
    });
  },
};

export const Unavailable: Story = {
  args: { engine: undefined, error: "The local service isn't responding" },
};
