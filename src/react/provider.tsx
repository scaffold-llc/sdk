import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import type { AppSession, AppUser } from "../generated/types.js";
import { AppAuth, type AppAuthOptions, type AuthSnapshot } from "./auth.js";
import { STYLES_CSS } from "./styles.js";
import { THEME_CSS, themeStyle } from "./theme.js";
import { createToasts, type Toasts } from "./toasts.js";

/** `system` follows the device. Left out, components follow the page's own `color-scheme`, which is light unless the page sets one. */
export type Theme = "light" | "dark" | "system";

/** The kit's look in brand terms, as the theme builder on the UI kit docs page writes it. What is left out keeps the kit's own. */
export interface ThemeOptions {
  mode?: Theme;
  /** Buttons, links, focus rings and the featured plan, as `#rrggbb`. The kit derives its shades for light and dark, and dark or white text on it. */
  accent?: string;
  /** Fields and buttons round their corners by this many px, cards by one and a half times it. 0 is square. */
  radius?: number;
  /** A CSS font list, like `"Inter, sans-serif"`, which your page loads. Left out, the page's own font. */
  font?: string;
}

interface Kit {
  auth: AppAuth;
  mode: Theme | undefined;
  style: CSSProperties | undefined;
  toasts: Toasts;
  projectId: string;
  baseUrl: string | undefined;
}

const KitContext = createContext<Kit | null>(null);

export interface ScaffoldProviderProps extends AppAuthOptions {
  /** `light`, `dark` or `system`, or an object that also sets the brand colour, radius and font. */
  theme?: Theme | ThemeOptions;
  children?: ReactNode;
}

/** Put it once around your app: it holds the signed-in user's session for every hook and component below it, and their styles. */
export function ScaffoldProvider({ projectId, baseUrl, storage, theme, children }: ScaffoldProviderProps) {
  const auth = useMemo(() => new AppAuth({ projectId, baseUrl, storage }), [projectId, baseUrl, storage]);
  useEffect(() => auth.start(), [auth]);
  const { mode, accent, radius, font } = typeof theme === "object" ? theme : { mode: theme };
  const style = useMemo(() => themeStyle({ accent, radius, font }), [accent, radius, font]);
  const [toasts] = useState(createToasts);
  const kit = useMemo(() => ({ auth, mode, style, toasts, projectId, baseUrl }), [auth, mode, style, toasts, projectId, baseUrl]);
  return (
    <KitContext.Provider value={kit}>
      {/* React 19 moves it to the head and keeps one copy; React 18 leaves it here, which works the same. */}
      <style href="scaffold-ui" precedence="low">
        {THEME_CSS + STYLES_CSS}
      </style>
      {children}
    </KitContext.Provider>
  );
}

export function useKit(user: string): Kit {
  const kit = useContext(KitContext);
  if (!kit) throw new Error(`${user} needs a <ScaffoldProvider> above it`);
  return kit;
}

/** What every component's outermost element carries: the kit's class, then the component's and the app's, and the theme. */
export function useRoot(component: string, ...classes: (string | undefined)[]) {
  const { mode, style } = useKit(component);
  return { className: ["scaffold-ui", ...classes].filter(Boolean).join(" "), "data-scaffold-theme": mode, style };
}

function useAppAuth(hook: string): [AppAuth, AuthSnapshot] {
  const { auth } = useKit(hook);
  return [auth, useSyncExternalStore(auth.subscribe, auth.getSnapshot, auth.getSnapshot)];
}

export interface Auth extends AuthSnapshot, Pick<AppAuth, "signUp" | "signIn" | "signInWithGoogle" | "signOut" | "emailSend" | "verify" | "passwordReset" | "passwordChange" | "accountUpdate" | "accountDelete" | "sessionList" | "sessionRevoke" | "signInVerify" | "signInCancel" | "totpSetup" | "totpConfirm" | "totpRemove" | "recoveryCodesRegenerate" | "getToken"> {
  isSignedIn: boolean;
  user: AppUser | null;
}

/** Who is signed in and everything that changes it: sign up, in (also with Google) and out, auth emails, passwords, the user's sessions, and their own name and account. */
export function useAuth(): Auth {
  const [auth, snapshot] = useAppAuth("useAuth");
  return useMemo(() => {
    const { signUp, signIn, signInWithGoogle, signOut, emailSend, verify, passwordReset, passwordChange, accountUpdate, accountDelete, sessionList, sessionRevoke, signInVerify, signInCancel, totpSetup, totpConfirm, totpRemove, recoveryCodesRegenerate, getToken } = auth;
    return { ...snapshot, isSignedIn: snapshot.session !== null, user: snapshot.session?.user ?? null, signUp, signIn, signInWithGoogle, signOut, emailSend, verify, passwordReset, passwordChange, accountUpdate, accountDelete, sessionList, sessionRevoke, signInVerify, signInCancel, totpSetup, totpConfirm, totpRemove, recoveryCodesRegenerate, getToken };
  }, [auth, snapshot]);
}

/** Narrows on `isSignedIn`: once it is true, `user` is not null. `isLoaded` is false on the server and until the browser has read its stored session. */
export type UserState = { isLoaded: boolean; isSignedIn: false; user: null } | { isLoaded: true; isSignedIn: true; user: AppUser };

export function useUser(): UserState {
  const [, { isLoaded, session }] = useAppAuth("useUser");
  return session ? { isLoaded: true, isSignedIn: true, user: session.user } : { isLoaded, isSignedIn: false, user: null };
}

type GetToken = { getToken: AppAuth["getToken"] };
export type SessionState = ({ isLoaded: boolean; isSignedIn: false; session: null } | { isLoaded: true; isSignedIn: true; session: AppSession }) & GetToken;

/** The signed-in user's session, and `getToken` for the access token your own server checks. */
export function useSession(): SessionState {
  const [auth, { isLoaded, session }] = useAppAuth("useSession");
  return session ? { isLoaded: true, isSignedIn: true, session, getToken: auth.getToken } : { isLoaded, isSignedIn: false, session: null, getToken: auth.getToken };
}

/** Renders its children only for a signed-in user. */
export function SignedIn({ children }: { children?: ReactNode }) {
  return useUser().isSignedIn ? children : null;
}

/** Renders its children only once the browser knows nobody is signed in. */
export function SignedOut({ children }: { children?: ReactNode }) {
  const { isLoaded, isSignedIn } = useUser();
  return isLoaded && !isSignedIn ? children : null;
}

/**
 * Whether the signed-in user has `role`, like `admin`, which the project's owners give with `app_auth.user_roles_set`: `undefined` until the browser knows who is signed in, `false` for a visitor.
 * A new role reaches the page with the next token, within the hour. It only shapes the page: your server checks the token's `roles`.
 */
export function useRole(role: string): boolean | undefined {
  const { isLoaded, user } = useUser();
  if (!isLoaded) return undefined;
  // A session kept from before roles existed has no list.
  return user?.roles?.includes(role) ?? false;
}

export interface ProtectProps {
  /** The role the signed-in user needs. */
  role: string;
  /** What anyone else sees, once the browser knows who is signed in. Nothing when left out. */
  fallback?: ReactNode;
  children?: ReactNode;
}

/** Renders its children only for a signed-in user with `role`, and `fallback` for anyone else. */
export function Protect({ role, fallback = null, children }: ProtectProps) {
  const allowed = useRole(role);
  if (allowed === undefined) return null;
  return allowed ? children : fallback;
}
