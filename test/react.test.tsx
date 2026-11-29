// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CheckoutButton, CustomerPortalButton, PricingTable, ScaffoldProvider, SignedIn, SignedOut, SignIn, SignUp, useAuth, UserButton, type AppSession, type Auth } from "../src/react/index.js";

const PROJECT = "prj_01jbz6b3d5f7h9k1m3n5q7s9t1";
const KEY = `scaffold.auth.${PROJECT}`;
const AUTH = `https://scaffold.llc/v1/projects/${PROJECT}/auth`;

interface Sent {
  method: string;
  url: string;
  authorization: string | null;
  body: unknown;
}

let sent: Sent[];
let answers: (Response | Error)[];
let auth: Auth;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const refused = (status: number, type: string) => json({ error: { type, message: `${type} happened` } }, status);

/** A session whose access token expires `expiresIn` seconds from now. */
function session(accessToken: string, expiresIn = 3600): AppSession {
  return {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: expiresIn,
    expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    refresh_token: `sar_${accessToken}`,
    session_id: "ase_01jbz6c4e6g8j0k2m4n6p8r0s2",
    user: { id: "usr_01jbz6d5f7h9k1m3n5q7s9t1v3", project_id: PROJECT, email: "ada@pinecrest.example", name: "Ada", email_confirmed_at: "2026-11-04T09:30:00Z", created_at: "2026-11-04T09:30:00Z" },
  };
}

function Who() {
  auth = useAuth();
  if (!auth.isLoaded) return <p>loading</p>;
  return <p>{auth.user?.email ?? "signed out"}</p>;
}

const open = () =>
  render(
    <ScaffoldProvider projectId={PROJECT}>
      <Who />
    </ScaffoldProvider>,
  );

const page = (children: ReactNode) => render(<ScaffoldProvider projectId={PROJECT}>{children}</ScaffoldProvider>);
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  sent = [];
  answers = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    sent.push({ method: init.method!, url, authorization: new Headers(init.headers).get("Authorization"), body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    const answer = answers.shift() ?? json({});
    if (answer instanceof Error) throw answer;
    return answer;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

test("signing in shows the user, and the next visit still does without asking Scaffold", async () => {
  open();
  await screen.findByText("signed out");
  answers.push(json(session("first")));
  await act(() => auth.signIn({ email: "ada@pinecrest.example", password: "correct horse battery" }));
  expect(sent).toEqual([{ method: "POST", url: `${AUTH}/sign-in`, authorization: null, body: { email: "ada@pinecrest.example", password: "correct horse battery" } }]);
  await screen.findByText("ada@pinecrest.example");

  cleanup();
  open();
  await screen.findByText("ada@pinecrest.example");
  expect(sent).toHaveLength(1);
});

test("an access token about to expire is renewed once, however many ask for it together", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  localStorage.setItem(KEY, JSON.stringify(session("old", 90)));
  open();
  await screen.findByText("ada@pinecrest.example");
  vi.setSystemTime(Date.now() + 45_000);
  answers.push(json(session("new")));
  const tokens = await act(() => Promise.all([auth.getToken(), auth.getToken()]));
  expect(tokens).toEqual(["new", "new"]);
  expect(sent).toEqual([{ method: "POST", url: `${AUTH}/token`, authorization: null, body: { refresh_token: "sar_old" } }]);
  expect(JSON.parse(localStorage.getItem(KEY)!).refresh_token).toBe("sar_new");
});

test("two tabs whose token expires at the same moment renew it once", async () => {
  let turn = Promise.resolve();
  const request = (_name: string, _options: LockOptions, task: () => Promise<unknown>) => {
    const result = turn.then(task);
    turn = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
  vi.stubGlobal("navigator", { locks: { request } });
  vi.useFakeTimers({ toFake: ["Date"] });
  localStorage.setItem(KEY, JSON.stringify(session("old", 90)));
  open();
  const here = auth;
  open();
  await waitFor(() => expect(screen.getAllByText("ada@pinecrest.example")).toHaveLength(2));
  vi.setSystemTime(Date.now() + 45_000);
  answers.push(json(session("new")));
  const tokens = await act(() => Promise.all([here.getToken(), auth.getToken()]));
  expect(tokens).toEqual(["new", "new"]);
  expect(sent).toHaveLength(1);
});

test("a session Scaffold ended signs the user out", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("old", -10)));
  answers.push(refused(403, "forbidden"));
  open();
  await screen.findByText("signed out");
  expect(localStorage.getItem(KEY)).toBeNull();
});

test("a session stays while Scaffold cannot be reached", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("old", -10)));
  answers.push(new TypeError("fetch failed"));
  open();
  await screen.findByText("ada@pinecrest.example");
  expect(JSON.parse(localStorage.getItem(KEY)!).refresh_token).toBe("sar_old");
});

test("a magic link in the address signs its user in and leaves the address without its token", async () => {
  window.history.replaceState(null, "", "/welcome?token=one-time&type=magic_link&plan=pro");
  answers.push(json(session("linked")));
  open();
  await screen.findByText("ada@pinecrest.example");
  expect(sent).toEqual([{ method: "POST", url: `${AUTH}/verify`, authorization: null, body: { purpose: "magic_link", token: "one-time" } }]);
  expect(window.location.pathname + window.location.search).toBe("/welcome?plan=pro");
});

test("a password reset link's token waits for the new password", async () => {
  window.history.replaceState(null, "", "/?token=one-time&type=recovery");
  open();
  await screen.findByText("signed out");
  expect(auth.recoveryToken).toBe("one-time");
  expect(sent).toEqual([]);
  expect(window.location.search).toBe("");
});

test("signing out in another tab signs out here", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("shared")));
  open();
  await screen.findByText("ada@pinecrest.example");
  localStorage.removeItem(KEY);
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key: KEY })));
  await screen.findByText("signed out");
});

test("signing out ends the session at Scaffold with the user's token, and here", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  open();
  await screen.findByText("ada@pinecrest.example");
  await act(() => auth.signOut());
  expect(sent).toEqual([{ method: "POST", url: `${AUTH}/sign-out`, authorization: "Bearer mine", body: undefined }]);
  await waitFor(() => expect(localStorage.getItem(KEY)).toBeNull());
  await screen.findByText("signed out");
});

test("signing up asks for the emailed code, which signs the user in", async () => {
  page(
    <>
      <SignedOut>
        <SignUp />
      </SignedOut>
      <SignedIn>
        <p>welcome</p>
      </SignedIn>
    </>,
  );
  await screen.findByRole("heading", { name: "Create your account" });
  fill("Name", "Ada");
  fill("Email", "ada@pinecrest.example");
  fill("Password", "correct horse battery");
  answers.push(json(session("unused").user));
  press("Sign up");
  await screen.findByRole("heading", { name: "Check your email" });
  fill("Code", "123456");
  answers.push(json(session("confirmed")));
  press("Continue");
  await screen.findByText("welcome");
  expect(sent).toEqual([
    { method: "POST", url: `${AUTH}/sign-up`, authorization: null, body: { email: "ada@pinecrest.example", password: "correct horse battery", name: "Ada" } },
    { method: "POST", url: `${AUTH}/verify`, authorization: null, body: { purpose: "confirmation", email: "ada@pinecrest.example", code: "123456" } },
  ]);
  expect(screen.queryByRole("heading")).toBeNull();
});

test("a refused sign-in says why in Scaffold's words", async () => {
  page(<SignIn />);
  await screen.findByRole("heading", { name: "Sign in" });
  fill("Email", "ada@pinecrest.example");
  fill("Password", "wrong horse battery");
  answers.push(json({ error: { type: "forbidden", message: "forbidden: the email or password is wrong" } }, 403));
  press("Sign in");
  expect((await screen.findByRole("alert")).textContent).toBe("The email or password is wrong.");
});

test("an emailed code signs in without a password, and its link opens the page the app names", async () => {
  const onSignIn = vi.fn();
  page(<SignIn redirectTo="https://pinecrest.example/welcome" onSignIn={onSignIn} />);
  await screen.findByRole("heading", { name: "Sign in" });
  press("Email me a code instead");
  fill("Email", "ada@pinecrest.example");
  press("Email me a code");
  await screen.findByRole("heading", { name: "Check your email" });
  fill("Code", "654321");
  answers.push(json(session("by-code")));
  press("Continue");
  await waitFor(() => expect(onSignIn).toHaveBeenCalledWith(expect.objectContaining({ access_token: "by-code" })));
  expect(sent).toEqual([
    { method: "POST", url: `${AUTH}/email`, authorization: null, body: { email: "ada@pinecrest.example", purpose: "magic_link", redirect_to: "https://pinecrest.example/welcome" } },
    { method: "POST", url: `${AUTH}/verify`, authorization: null, body: { purpose: "magic_link", email: "ada@pinecrest.example", code: "654321" } },
  ]);
});

test("a forgotten password is reset with the emailed code", async () => {
  page(<SignIn />);
  await screen.findByRole("heading", { name: "Sign in" });
  press("Forgot password?");
  fill("Email", "ada@pinecrest.example");
  press("Email me a reset code");
  await screen.findByRole("heading", { name: "Set a new password" });
  expect(screen.getByLabelText("Code")).toHaveProperty("value", "");
  fill("Code", "246810");
  fill("New password", "another horse battery");
  answers.push(json(session("reset")));
  press("Set password and sign in");
  await waitFor(() => expect(screen.queryByRole("heading")).toBeNull());
  expect(sent).toEqual([
    { method: "POST", url: `${AUTH}/email`, authorization: null, body: { email: "ada@pinecrest.example", purpose: "recovery" } },
    { method: "POST", url: `${AUTH}/password-reset`, authorization: null, body: { email: "ada@pinecrest.example", code: "246810", password: "another horse battery" } },
  ]);
});

test("a password reset link asks only for the new password", async () => {
  window.history.replaceState(null, "", "/sign-in?token=one-time&type=recovery");
  page(<SignIn />);
  await screen.findByRole("heading", { name: "Set a new password" });
  expect(screen.queryByLabelText("Code")).toBeNull();
  fill("New password", "another horse battery");
  answers.push(json(session("reset")));
  press("Set password and sign in");
  await waitFor(() => expect(screen.queryByRole("heading")).toBeNull());
  expect(sent).toEqual([{ method: "POST", url: `${AUTH}/password-reset`, authorization: null, body: { token: "one-time", password: "another horse battery" } }]);
});

test("the user button shows who is signed in and signs them out", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  page(
    <>
      <UserButton />
      <SignedOut>
        <p>signed out</p>
      </SignedOut>
    </>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Account: Ada" }));
  screen.getByText("ada@pinecrest.example");
  press("Sign out");
  await screen.findByText("signed out");
  expect(sent).toEqual([{ method: "POST", url: `${AUTH}/sign-out`, authorization: "Bearer mine", body: undefined }]);
  expect(screen.queryByRole("button")).toBeNull();
});

test("the checkout button asks the app's server for the price's page as the user, and goes there", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  page(<CheckoutButton priceId="price_pro" />);
  answers.push(json({ url: "/#stripe-checkout" }));
  fireEvent.click(await screen.findByRole("button", { name: "Subscribe" }));
  await waitFor(() => expect(window.location.hash).toBe("#stripe-checkout"));
  expect(sent).toEqual([{ method: "POST", url: "/api/checkout", authorization: "Bearer mine", body: { price_id: "price_pro" } }]);
});

test("the checkout button sends a signed-out visitor to sign in instead", async () => {
  page(<CheckoutButton priceId="price_pro" signInUrl="/#sign-in" />);
  fireEvent.click(await screen.findByRole("button", { name: "Subscribe" }));
  await waitFor(() => expect(window.location.hash).toBe("#sign-in"));
  expect(sent).toEqual([]);
});

test("a checkout the app's server refuses says why and can be tried again", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  page(<CheckoutButton priceId="price_gone" />);
  answers.push(json({ error: { message: "That plan is no longer sold." } }, 400));
  fireEvent.click(await screen.findByRole("button", { name: "Subscribe" }));
  expect((await screen.findByRole("alert")).textContent).toBe("That plan is no longer sold.");
  expect(screen.getByRole("button", { name: "Subscribe" })).toHaveProperty("disabled", false);
  expect(window.location.hash).toBe("");
});

test("an answer that is no web address is not followed", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  page(<CheckoutButton priceId="price_pro" />);
  answers.push(json({ url: "javascript:document.title='run'" }));
  fireEvent.click(await screen.findByRole("button", { name: "Subscribe" }));
  await screen.findByRole("alert");
  expect(document.title).not.toBe("run");
});

test("the billing portal button asks the app's server for the user's portal", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  page(<CustomerPortalButton />);
  answers.push(json({ url: "/#stripe-portal" }));
  fireEvent.click(await screen.findByRole("button", { name: "Manage billing" }));
  await waitFor(() => expect(window.location.hash).toBe("#stripe-portal"));
  expect(sent).toEqual([{ method: "POST", url: "/api/billing-portal", authorization: "Bearer mine", body: {} }]);
});

test("the pricing table checks out the plan whose button is pressed, and links a plan with nothing to pay", async () => {
  localStorage.setItem(KEY, JSON.stringify(session("mine")));
  page(
    <PricingTable
      endpoint="/api/pay"
      plans={[
        { name: "Free", price: "$0", features: ["1 project"], href: "/sign-up", action: "Start free" },
        { name: "Pro", price: "$12", period: "per month", features: ["Unlimited projects"], priceId: "price_pro", featured: true },
        { name: "Team", price: "$40", period: "per month", priceId: "price_team", action: "Choose Team" },
      ]}
    />,
  );
  expect((await screen.findByRole("link", { name: "Start free" })).getAttribute("href")).toBe("/sign-up");
  answers.push(json({ url: "/#stripe-team" }));
  press("Choose Team");
  await waitFor(() => expect(window.location.hash).toBe("#stripe-team"));
  expect(sent).toEqual([{ method: "POST", url: "/api/pay", authorization: "Bearer mine", body: { price_id: "price_team" } }]);
});
