import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { AppSession, AppUser } from "../generated/types.js";
import { AppAuth, type AppAuthOptions, type AuthSnapshot } from "./auth.js";
import { THEME_CSS } from "./theme.js";

const AuthContext = createContext<AppAuth | null>(null);

export interface ScaffoldProviderProps extends AppAuthOptions {
  children?: ReactNode;
}

/** Put it once around your app: it holds the signed-in user's session for every hook below it and defines the theme tokens. */
export function ScaffoldProvider({ projectId, baseUrl, storage, children }: ScaffoldProviderProps) {
  const auth = useMemo(() => new AppAuth({ projectId, baseUrl, storage }), [projectId, baseUrl, storage]);
  useEffect(() => auth.start(), [auth]);
  return (
    <AuthContext.Provider value={auth}>
      {/* React 19 moves it to the head and keeps one copy; React 18 leaves it here, which works the same. */}
      <style href="scaffold-ui" precedence="low">
        {THEME_CSS}
      </style>
      {children}
    </AuthContext.Provider>
  );
}

function useAppAuth(hook: string): [AppAuth, AuthSnapshot] {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error(`${hook} needs a <ScaffoldProvider> above it`);
  return [auth, useSyncExternalStore(auth.subscribe, auth.getSnapshot, auth.getSnapshot)];
}

export interface Auth extends AuthSnapshot, Pick<AppAuth, "signUp" | "signIn" | "signOut" | "emailSend" | "verify" | "passwordReset" | "passwordChange" | "getToken"> {
  isSignedIn: boolean;
  user: AppUser | null;
}

/** Who is signed in and everything that changes it: sign up, in and out, auth emails and passwords. */
export function useAuth(): Auth {
  const [auth, snapshot] = useAppAuth("useAuth");
  return useMemo(() => {
    const { signUp, signIn, signOut, emailSend, verify, passwordReset, passwordChange, getToken } = auth;
    return { ...snapshot, isSignedIn: snapshot.session !== null, user: snapshot.session?.user ?? null, signUp, signIn, signOut, emailSend, verify, passwordReset, passwordChange, getToken };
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
