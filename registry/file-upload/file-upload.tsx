"use client";

import { useFileUpload, type FileUploadOptions } from "@scaffold-llc/sdk/react";
import { useRef, useState, type DragEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

export interface FileUploadProps extends FileUploadOptions {
  /** The words above the button. */
  children?: ReactNode;
  className?: string;
}

const sizeOf = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${Math.round(bytes / 1024 / 102.4) / 10} MB`);

/** A place to drop or choose files, each stored in your project's storage with its progress shown. Your server signs each upload for the signed-in user, so no token of yours is in the page. */
export function FileUpload({ children, className, ...options }: FileUploadProps) {
  const { uploads, refused, add, retry, cancel } = useFileUpload(options);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    add(event.dataTransfer.files);
  };

  return (
    <div className={cn("grid w-full max-w-md gap-3", className)}>
      <div
        className={cn("grid justify-items-center gap-3 rounded-lg border border-dashed p-6 text-center", over && "border-primary bg-accent")}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={drop}
      >
        <p className="text-muted-foreground text-sm">{children ?? (options.multiple ? "Drop files here, or" : "Drop a file here, or")}</p>
        <Button variant="outline" onClick={() => input.current?.click()}>
          {options.multiple ? "Choose files" : "Choose a file"}
        </Button>
        <input
          ref={input}
          type="file"
          hidden
          accept={options.accept}
          multiple={options.multiple}
          onChange={(event) => {
            add(event.target.files);
            // So choosing the same file again is a change too.
            event.target.value = "";
          }}
        />
      </div>
      {refused.map((reason) => (
        <p key={reason} role="alert" className="text-destructive text-sm">
          {reason}
        </p>
      ))}
      {uploads.length > 0 && (
        <ul className="grid gap-2">
          {uploads.map((upload) => (
            <li key={upload.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2">
              <span className="truncate text-sm font-medium">{upload.file.name}</span>
              {upload.state === "sending" && (
                <Button variant="ghost" size="sm" onClick={() => cancel(upload)}>
                  Cancel
                </Button>
              )}
              {upload.state === "failed" && (
                <Button variant="ghost" size="sm" onClick={() => retry(upload)}>
                  Try again
                </Button>
              )}
              <span className={cn("col-start-1 text-xs tabular-nums", upload.state === "failed" ? "text-destructive" : "text-muted-foreground")} role={upload.state === "failed" ? "alert" : undefined}>
                {upload.state === "sending" ? `${Math.round(upload.sent * 100)}%` : upload.state === "stored" ? `Uploaded, ${sizeOf(upload.file.size)}` : upload.failure}
              </span>
              {upload.state === "sending" && <Progress className="col-span-2" value={Math.round(upload.sent * 100)} aria-label={`Uploading ${upload.file.name}`} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
