import { Button } from "@chef/ui/components/button";
import { LoadingText } from "@chef/ui/components/spinner";

export function ChangedFilesLoadView({ error, onRetry }: { error?: string; onRetry(): void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-body">
      <p role="status" className={error ? "text-destructive" : ""}>
        {error ? (
          `Couldn’t load the changed files. ${error}`
        ) : (
          <LoadingText>Loading the changed files…</LoadingText>
        )}
      </p>
      {error && (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
