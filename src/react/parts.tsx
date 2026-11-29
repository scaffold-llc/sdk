import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { ScaffoldError } from "../client.js";

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
  variant?: "primary" | "secondary" | "danger";
  /** As wide as what holds it. */
  block?: boolean;
}

export function Button({ variant = "primary", block, type = "button", ...rest }: ButtonProps) {
  return <button {...rest} type={type} className="scaffold-button" data-variant={variant} data-block={block ? "" : undefined} />;
}

/** An action that reads as a link: a button, or an anchor when it has somewhere to go. */
export function TextLink({ href, children, ...button }: { href?: string; disabled?: boolean; onClick?: () => void; "aria-label"?: string; children: ReactNode }) {
  if (href !== undefined) {
    return (
      <a className="scaffold-link" href={href}>
        {children}
      </a>
    );
  }
  return (
    <button {...button} type="button" className="scaffold-link">
      {children}
    </button>
  );
}

type FieldProps = {
  label: string;
  hint?: string;
  /** What is wrong with the value, shown under it and read out with it. */
  error?: string;
} & (({ multiline?: false } & Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "id">) | ({ multiline: true } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className" | "id">));

/** A labelled input, or with `multiline` a box for a few lines, like a message. */
export function Field({ label, hint, error, ...control }: FieldProps) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  const shared = { id, className: "scaffold-input", "aria-describedby": described, "aria-invalid": error ? true : undefined };
  return (
    <div className="scaffold-field">
      <label className="scaffold-label" htmlFor={id}>
        {label}
      </label>
      {control.multiline ? <textarea rows={5} {...withoutVariant(control)} {...shared} data-multiline="" /> : <input {...withoutVariant(control)} {...shared} />}
      {hint && (
        <span className="scaffold-hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {error && (
        <span className="scaffold-field-error" id={`${id}-error`}>
          {error}
        </span>
      )}
    </div>
  );
}

function withoutVariant<Control extends { multiline?: boolean }>({ multiline: _variant, ...control }: Control): Omit<Control, "multiline"> {
  return control;
}

export function Notice({ tone, children }: { tone: "danger" | "success"; children: ReactNode }) {
  return (
    <p className="scaffold-notice" data-tone={tone} role={tone === "danger" ? "alert" : "status"}>
      {children}
    </p>
  );
}

/** A failure in words for the person at the form: Scaffold's own message as a sentence, without the error type it may start with. */
export function readable(error: unknown): string {
  if (!(error instanceof ScaffoldError)) return "Something went wrong. Try again.";
  if (error.status === 0) return "We could not reach the server. Check your connection and try again.";
  const prefix = `${error.type}: `;
  const text = error.message.startsWith(prefix) ? error.message.slice(prefix.length) : error.message;
  return text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? "" : ".");
}
