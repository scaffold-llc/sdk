import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useAuth, useRoot } from "./provider.js";

export interface UserButtonProps {
  /** The edge of the button its menu lines up with. */
  align?: "start" | "end";
  /** The page with the user's `<UserProfile />`, which an Account row links to. */
  profileUrl?: string;
  /** Your own rows above Sign out, each with the class `scaffold-menu-item`. */
  children?: ReactNode;
  className?: string;
}

/** The signed-in user as a round button, which opens a menu with who they are and Sign out. It renders nothing for anyone else. */
export function UserButton({ align = "end", profileUrl, children, className }: UserButtonProps) {
  const root = useRoot("UserButton", "scaffold-user", className);
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const menu = useId();
  const element = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!element.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!user) return null;
  const known = user.name ?? user.email;
  return (
    <div {...root} ref={element}>
      <button ref={button} type="button" className="scaffold-avatar" aria-label={`Account: ${known}`} aria-expanded={open} aria-controls={menu} onClick={() => setOpen(!open)}>
        <span aria-hidden="true">{known.trim().charAt(0).toUpperCase()}</span>
      </button>
      {open && (
        // Choosing any row closes the menu, the app's own rows included.
        <div
          id={menu}
          className="scaffold-menu"
          data-align={align}
          onClick={(event) => {
            if ((event.target as Element).closest("a, button")) setOpen(false);
          }}
        >
          <div className="scaffold-menu-who">
            {user.name && <span className="scaffold-menu-name">{user.name}</span>}
            <span className={user.name ? "scaffold-menu-email" : "scaffold-menu-name"}>{user.email}</span>
          </div>
          {profileUrl !== undefined && (
            <a className="scaffold-menu-item" href={profileUrl}>
              Account
            </a>
          )}
          {children}
          <button type="button" className="scaffold-menu-item" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
