import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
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

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "id"> {
  label: string;
  hint?: string;
}

export function Field({ label, hint, ...input }: FieldProps) {
  const id = useId();
  return (
    <div className="scaffold-field">
      <label className="scaffold-label" htmlFor={id}>
        {label}
      </label>
      <input {...input} id={id} className="scaffold-input" aria-describedby={hint ? `${id}-hint` : undefined} />
      {hint && (
        <span className="scaffold-hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
    </div>
  );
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
