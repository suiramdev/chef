import composerPhoneStill from "../assets/app/composer-phone-still.webp";
import composerPhone from "../assets/app/composer-phone.gif";
import composerStill from "../assets/app/composer-still.webp";
import composer from "../assets/app/composer.gif";
import { ComposerRecordingView } from "./ComposerRecordingView";

export function ComposerRecording() {
  return (
    <ComposerRecordingView
      recording={composer}
      still={composerStill}
      phone={composerPhone}
      phoneStill={composerPhoneStill}
    />
  );
}
