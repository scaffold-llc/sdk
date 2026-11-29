import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { uploadFile } from "../client.js";
import type { StoredFile } from "../generated/types.js";
import { askAppServer, explain } from "./app_server.js";
import { Button, Notice, TextLink } from "./parts.js";
import { useAuth, useRoot } from "./provider.js";

export interface FileUploadOptions {
  /** Your server's route that answers `{ url }`, an upload URL it signed with `storage.upload_sign` for the file in the body: `{ name, content_type, size }`. Defaults to `/api/upload-url`. */
  endpoint?: string;
  /** The file types to take, as a file input's `accept`: `image/*,.pdf`. */
  accept?: string;
  /** Takes several files at once. */
  multiple?: boolean;
  /** The largest file to take, in bytes. Defaults to 50 MB, the most an upload URL takes. */
  maxSize?: number;
  /** Called with each file once Scaffold has stored it. `stored.name` is the name your server gave it. */
  onUpload?: (stored: StoredFile, file: File) => void;
}

export interface FileUploadProps extends FileUploadOptions {
  /** The words above the button. */
  children?: ReactNode;
  className?: string;
}

/** One file taken for upload. */
export interface Upload {
  id: number;
  file: File;
  /** How much of it is sent, from 0 to 1. */
  sent: number;
  state: "sending" | "stored" | "failed";
  /** Why it failed, in words for the person. */
  failure?: string;
}

export interface FileUploads {
  /** Each file taken, in the order it came. */
  uploads: Upload[];
  /** Why each file of the last choice or drop that was not taken was refused. */
  refused: string[];
  /** Takes the files of a file input or a drop, and starts sending each one it accepts. */
  add: (files: FileList | File[] | null) => void;
  retry: (upload: Upload) => void;
  /** Stops sending it and forgets it. */
  cancel: (upload: Upload) => void;
}

const MAX_BYTES = 50 * 1024 * 1024;
const NOT_STORED = "The file could not be uploaded. Try again.";

const sizeOf = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${Math.round(bytes / 1024 / 102.4) / 10} MB`);

/** Whether `accept` takes the file, read as a file input reads it: `.pdf`, `image/*` or `image/png`. A drop is not checked by the browser. */
function takes(accept: string | undefined, file: File): boolean {
  if (!accept) return true;
  return accept.split(",").some((entry) => {
    const type = entry.trim().toLowerCase();
    if (type.startsWith(".")) return file.name.toLowerCase().endsWith(type);
    return type.endsWith("/*") ? file.type.startsWith(type.slice(0, -1)) : file.type === type;
  });
}

/** Files sent to your project's storage, each with its progress, for your own upload UI. Your server signs each upload for the signed-in user, so no token of yours is in the page. */
export function useFileUpload({ endpoint = "/api/upload-url", accept, multiple, maxSize = MAX_BYTES, onUpload }: FileUploadOptions = {}): FileUploads {
  const { getToken } = useAuth();
  const lastId = useRef(0);
  const sending = useRef(new Map<number, AbortController>());
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [refused, setRefused] = useState<string[]>([]);

  const change = (id: number, changes: Partial<Upload>) => setUploads((all) => all.map((upload) => (upload.id === id ? { ...upload, ...changes } : upload)));

  const send = async ({ id, file }: Upload) => {
    const cancel = new AbortController();
    sending.current.set(id, cancel);
    try {
      const answer = (await askAppServer(endpoint, await getToken(), NOT_STORED, { name: file.name, content_type: file.type, size: file.size })) as { url?: unknown } | null;
      if (typeof answer?.url !== "string") throw new Error(NOT_STORED);
      const stored = await uploadFile(answer.url, file, { signal: cancel.signal, onProgress: ({ sent, total }) => change(id, { sent: total > 0 ? sent / total : 1 }) });
      change(id, { state: "stored" });
      onUpload?.(stored, file);
    } catch (error) {
      if (!cancel.signal.aborted) change(id, { state: "failed", failure: explain(error, NOT_STORED) });
    } finally {
      if (sending.current.get(id) === cancel) sending.current.delete(id);
    }
  };

  const add = (files: FileList | File[] | null) => {
    const taken: Upload[] = [];
    const reasons: string[] = [];
    for (const file of Array.from(files ?? []).slice(0, multiple ? undefined : 1)) {
      if (!takes(accept, file)) reasons.push(`${file.name} is not a kind of file this takes.`);
      else if (file.size > maxSize) reasons.push(`${file.name} is larger than ${sizeOf(maxSize)}.`);
      else taken.push({ id: ++lastId.current, file, sent: 0, state: "sending" });
    }
    setRefused(reasons);
    // Taking one file at a time, the last one chosen replaces any still on its way.
    const replaced = !multiple && taken.length > 0;
    if (replaced) for (const cancel of sending.current.values()) cancel.abort();
    setUploads((all) => (multiple ? [...all, ...taken] : replaced ? taken : all));
    for (const upload of taken) void send(upload);
  };

  const retry = (failed: Upload) => {
    const upload: Upload = { ...failed, sent: 0, state: "sending", failure: undefined };
    setUploads((all) => all.map((one) => (one.id === upload.id ? upload : one)));
    void send(upload);
  };

  const cancel = (upload: Upload) => {
    sending.current.get(upload.id)?.abort();
    setUploads((all) => all.filter((one) => one.id !== upload.id));
  };

  return { uploads, refused, add, retry, cancel };
}

/** A place to drop or choose files, each stored in your project's storage with its progress shown. Your server signs each upload for the signed-in user, so no token of yours is in the page. */
export function FileUpload({ children, className, ...options }: FileUploadProps) {
  const root = useRoot("FileUpload", "scaffold-upload", className);
  const { uploads, refused, add, retry, cancel } = useFileUpload(options);
  const { accept, multiple } = options;
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    add(event.dataTransfer.files);
  };

  return (
    <div {...root}>
      <div
        className="scaffold-drop"
        data-over={over ? "" : undefined}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={drop}
      >
        <div className="scaffold-text">{children ?? (multiple ? "Drop files here, or" : "Drop a file here, or")}</div>
        <Button variant="secondary" onClick={() => input.current?.click()}>
          {multiple ? "Choose files" : "Choose a file"}
        </Button>
        <input
          ref={input}
          type="file"
          hidden
          accept={accept}
          multiple={multiple}
          onChange={(event) => {
            add(event.target.files);
            // So choosing the same file again is a change too.
            event.target.value = "";
          }}
        />
      </div>
      {refused.map((reason) => (
        <Notice key={reason} tone="danger">
          {reason}
        </Notice>
      ))}
      {uploads.length > 0 && (
        <ul className="scaffold-files">
          {uploads.map((upload) => (
            <li key={upload.id} className="scaffold-file">
              <span className="scaffold-file-name">{upload.file.name}</span>
              {upload.state === "sending" && <TextLink onClick={() => cancel(upload)}>Cancel</TextLink>}
              {upload.state === "failed" && <TextLink onClick={() => retry(upload)}>Try again</TextLink>}
              <span className="scaffold-file-state" data-state={upload.state} role={upload.state === "failed" ? "alert" : undefined}>
                {upload.state === "sending" ? `${Math.round(upload.sent * 100)}%` : upload.state === "stored" ? `Uploaded, ${sizeOf(upload.file.size)}` : upload.failure}
              </span>
              {upload.state === "sending" && <progress className="scaffold-progress" value={upload.sent} max={1} aria-label={`Uploading ${upload.file.name}`} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
