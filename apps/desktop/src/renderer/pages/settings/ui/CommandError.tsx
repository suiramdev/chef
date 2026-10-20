import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";

export function CommandError({ message }: { message: string }) {
  const [summary, ...output] = message.split("\n");

  return (
    <Alert variant="destructive" role="alert">
      <AlertTitle>{summary}</AlertTitle>
      {output.length > 0 && (
        <AlertDescription>
          {output.map((line, index) => (
            <span key={index} className="block break-words">
              {line}
            </span>
          ))}
        </AlertDescription>
      )}
    </Alert>
  );
}
