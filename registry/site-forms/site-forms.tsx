"use client";

import { useFormSubmit, type FormSubmitted } from "@scaffold-llc/sdk/react";
import { useId, useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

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
    <SiteForm {...rest} form={form} title={title} submitLabel={submitLabel} sentMessage={sentMessage} check={({ email = "" }) => emailProblem(email)}>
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
    <SiteForm {...rest} form={form} title={title} submitLabel={submitLabel} sentMessage={sentMessage} check={check}>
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
  form: string;
  /** Why each value would be refused, by field name, in the order of the fields. */
  check: (values: Record<string, string>) => Record<string, string>;
  children: (wrong: Record<string, string>) => ReactNode;
}

function SiteForm({ form, title, submitLabel, sentMessage, check, onSent, className, children }: SiteFormShape) {
  const { state, error, submit } = useFormSubmit(form, { onSent });
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const card = (content: ReactNode) => (
    <Card className={cn("w-full max-w-sm", className)}>
      {title !== null && (
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
      )}
      <CardContent>{content}</CardContent>
    </Card>
  );

  if (state === "sent") {
    return card(
      <p role="status" className="text-sm">
        {sentMessage}
      </p>,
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
  return card(
    <form className="grid gap-4" noValidate aria-busy={sending} onSubmit={send}>
      {children(wrong)}
      {/* The field a bot fills and a person never sees: off the page rather than hidden, which bots skip. */}
      <div className="absolute -left-[10000px] size-px overflow-hidden" aria-hidden="true">
        <input type="text" name="_gotcha" tabIndex={-1} autoComplete="off" />
      </div>
      {error !== null && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={sending}>
        {sending ? "Sending..." : submitLabel}
      </Button>
    </form>,
  );
}

interface FieldProps {
  label: string;
  name: string;
  type?: string;
  autoComplete?: string;
  required?: boolean;
  maxLength?: number;
  hint?: string;
  /** What is wrong with the value, shown under it and read out with it. */
  error?: string;
  /** A box for a few lines, like a message. */
  multiline?: boolean;
}

function Field({ label, hint, error, multiline, ...control }: FieldProps) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  const shared = { id, "aria-describedby": described, "aria-invalid": error ? true : undefined };
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      {multiline ? <Textarea rows={5} {...control} {...shared} /> : <Input {...control} {...shared} />}
      {hint && (
        <p id={`${id}-hint`} className="text-muted-foreground text-xs">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-destructive text-xs">
          {error}
        </p>
      )}
    </div>
  );
}
