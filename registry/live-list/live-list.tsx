"use client";

import { useLive } from "@scaffold-llc/sdk/react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const NOT_LOADED = "The list could not be loaded. Try again.";

export interface LiveListProps<Row> {
  /** Your server's route that answers the rows for the signed-in user: a JSON array, or `{ data: [...] }`. */
  endpoint: string;
  /** The realtime channel your server publishes to when the rows change. */
  channel?: string;
  /** What one row shows. */
  children: (row: Row) => ReactNode;
  /** What tells rows apart. Defaults to a row's `id`, then its place in the list. */
  rowKey?: (row: Row) => string | number;
  /** Shown in place of the list while it has no rows. */
  empty?: ReactNode;
  className?: string;
}

/** A list of rows from your own server that loads again when your server publishes to `channel`, so everyone looking at it sees a change as it happens. */
export function LiveList<Row = Record<string, unknown>>({ endpoint, channel, children, rowKey, empty = "Nothing here yet.", className }: LiveListProps<Row>) {
  const { data, isLoading, error, reload } = useLive<Row[] | { data?: Row[] }>(endpoint, { channel });
  const rows = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : undefined;
  const failure = error ?? (isLoading || rows ? null : NOT_LOADED);
  const keyOf = (row: Row, place: number) => {
    const id = rowKey ? rowKey(row) : (row as { id?: unknown } | null)?.id;
    return typeof id === "string" || typeof id === "number" ? id : place;
  };
  return (
    <div className={cn("grid gap-3", className)} aria-busy={isLoading}>
      {failure !== null && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-destructive text-sm">
            {failure}
          </p>
          <Button variant="outline" size="sm" onClick={reload}>
            Try again
          </Button>
        </div>
      )}
      {isLoading && <p className="text-muted-foreground text-sm">Loading...</p>}
      {rows?.length === 0 && <div className="text-muted-foreground text-sm">{empty}</div>}
      {rows !== undefined && rows.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {rows.map((row, place) => (
            <li key={keyOf(row, place)} className="px-4 py-3 text-sm">
              {children(row)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
