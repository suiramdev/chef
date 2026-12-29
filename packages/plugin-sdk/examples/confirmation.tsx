import { type ComponentOverrideProps, definePlugin } from "@usechef/plugin-sdk/app";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@usechef/ui/components/alert-dialog";
import { useEffect, useState } from "react";

type Continue = () => void;

let ask: (stop: Continue) => void = (stop) => stop();

function WithConfirmation({ Original, props }: ComponentOverrideProps<object>) {
  const [stop, setStop] = useState<Continue>();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    ask = (next) => {
      setStop(() => next);
      setOpen(true);
    };
  }, []);

  return (
    <>
      <Original {...props} />
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Stop the agent?</AlertDialogTitle>
            <AlertDialogDescription>
              It keeps the changes it made so far, and stops before it finishes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep working</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setOpen(false);
                stop?.();
              }}
            >
              Stop
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default definePlugin((chef) => {
  chef.component("desktop:app/Layout#Layout@e3b0c4", WithConfirmation);

  chef.press(
    "desktop:pages/mission/ui/MissionThread#MissionThread/PromptSubmit[Stop agent]@a6f8ca",
    (next) => ask(next),
  );
});
