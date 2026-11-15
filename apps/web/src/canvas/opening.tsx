import { Skeleton } from "@unicron/ui";

/** While a doc opens: row lines where its text will be. The generic loading beat, never the AI-working motion. */
export function DocOpening() {
  return (
    <div role="status" aria-busy="true" aria-label="Opening" className="flex flex-col">
      <Skeleton variant="row" />
      <Skeleton variant="row" />
      <Skeleton variant="row" />
    </div>
  );
}
