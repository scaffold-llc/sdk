import { useState, type FormEvent, type ReactNode } from "react";
import type { FormSubmitted } from "../generated/types.js";
import { Button, Field, Notice, readable } from "./parts.js";
import { useKit, useRoot } from "./provider.js";

export type FormSubmitState = "idle" | "sending" | "sent" | "failed";

export interface FormSubmitOptions {
  /** Called with the submission once Scaffold has kept it. */
  onSent?: (submitted: FormSubmitted) => void;
}

export interface FormSubmit {
  state: FormSubmitState;
  /** Why the last send failed, in Scaffold's words for the person, or null. */
  error: string | null;
  /** Sends what the visitor filled in, by field name. It never throws: `state` and `error` say how it went. */
  submit: (fields: Record<string, string>) => Promise<void>;
  /** Back to idle, to send another. */
  reset: () => void;
}

/**
 * Sends a form of your site to the project's form address, which keeps it for the project's Forms tab and emails the workspace's owners.
 * It needs no signed-in user and no server of yours. `form` names the form, like `waitlist`: lowercase letters, digits and dashes.
 */
export function useFormSubmit(form: string, { onSent }: FormSubmitOptions = {}): FormSubmit {
  const { auth } = useKit("useFormSubmit");
  const [state, setState] = useState<FormSubmitState>("idle");
  const [error, setError] = useState<string | null>(null);
  const submit = async (fields: Record<string, string>) => {
    setState("sending");
    setError(null);
    let submitted: FormSubmitted;
    try {
      submitted = await auth.formSubmit({ form, fields });
    } catch (caught) {
      setError(readable(caught));
      setState("failed");
      return;
    }
    setState("sent");
    onSent?.(submitted);
  };
  const reset = () => {
    setState("idle");
    setError(null);
  };
  return { state, error, submit, reset };
}

interface SiteFormProps {
  /** The form's name, which files its submissions on the project's Forms tab. Lowercase letters, digits and dashes. */
  form?: string;
  /** The card's heading, or null for none. */
  title?: ReactNode;
  submitLabel?: string;
  /** What the person reads once it is sent. */
  sentMessage?: ReactNode;
  /** Called with the submission once Scaffold has kept it. */
  onSent?: (submitted: FormSubmitted) => void;
  className?: string;
}

export interface WaitlistFormProps extends SiteFormProps {
  /** Also asks for the person's name, which they may leave empty. */
  askName?: boolean;
}

export type ContactFormProps = SiteFormProps;

/** Takes an email, and a name with `askName`, for the project's `waitlist` form. It needs no server code. */
export function WaitlistForm({ form = "waitlist", title = "Join the waitlist", submitLabel = "Join", sentMessage = "Thanks, you are on the list.", askName = false, ...rest }: WaitlistFormProps) {
  return (
    <SiteForm {...rest} component="WaitlistForm" form={form} title={title} submitLabel={submitLabel} sentMessage={sentMessage} check={({ email = "" }) => emailProblem(email)}>
      {(wrong) => (
        <>
          {askName && <Field label="Name" name="name" autoComplete="name" maxLength={100} hint="Optional." />}
          <Field label="Email" name="email" type="email" autoComplete="email" required error={wrong.email} />
        </>
      )}
    </SiteForm>
  );
}

/** Takes an email and a message for the project's `contact` form. It needs no server code. */
export function ContactForm({ form = "contact", title = "Contact us", submitLabel = "Send message", sentMessage = "Thanks, your message is on its way.", ...rest }: ContactFormProps) {
  const check = ({ email = "", message = "" }: Record<string, string>) => ({ ...emailProblem(email), ...(message === "" && { message: "Write your message." }) });
  return (
    <SiteForm {...rest} component="ContactForm" form={form} title={title} submitLabel={submitLabel} sentMessage={sentMessage} check={check}>
      {(wrong) => (
        <>
          <Field label="Email" name="email" type="email" autoComplete="email" required error={wrong.email} />
          <Field multiline label="Message" name="message" required maxLength={5000} error={wrong.message} />
        </>
      )}
    </SiteForm>
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function emailProblem(email: string): Record<string, string> {
  if (email === "") return { email: "Enter your email." };
  return EMAIL.test(email) ? {} : { email: "Enter an email like you@example.com." };
}

interface SiteFormShape extends Omit<SiteFormProps, "form"> {
  component: string;
  form: string;
  /** Why each value would be refused, by field name, in the order of the fields. */
  check: (values: Record<string, string>) => Record<string, string>;
  children: (wrong: Record<string, string>) => ReactNode;
}

function SiteForm({ component, form, title, submitLabel, sentMessage, check, onSent, className, children }: SiteFormShape) {
  const root = useRoot(component, "scaffold-card", className);
  const { state, error, submit } = useFormSubmit(form, { onSent });
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const heading = title !== null && <h2 className="scaffold-title">{title}</h2>;

  if (state === "sent") {
    return (
      <div {...root}>
        {heading}
        <Notice tone="success">{sentMessage}</Notice>
      </div>
    );
  }

  const send = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const element = event.currentTarget;
    const values: Record<string, string> = {};
    new FormData(element).forEach((value, name) => (values[name] = String(value).trim()));
    const found = check(values);
    setWrong(found);
    const first = Object.keys(found)[0];
    if (first !== undefined) return (element.elements.namedItem(first) as HTMLElement | null)?.focus();
    // Empty fields are not kept, and `_gotcha` goes only when a bot filled it.
    void submit(Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "")));
  };
  const sending = state === "sending";
  return (
    <div {...root}>
      {heading}
      <form className="scaffold-form" noValidate aria-busy={sending} onSubmit={send}>
        {children(wrong)}
        <div className="scaffold-trap" aria-hidden="true">
          <input type="text" name="_gotcha" tabIndex={-1} autoComplete="off" />
        </div>
        {error !== null && <Notice tone="danger">{error}</Notice>}
        <Button type="submit" block disabled={sending}>
          {sending ? "Sending..." : submitLabel}
        </Button>
      </form>
    </div>
  );
}
