"use client";

import { useAuth } from "@scaffold-llc/sdk/react";
import type { ReactNode } from "react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export interface UserButtonProps {
  /** The edge of the button its menu lines up with. */
  align?: "start" | "end";
  /** The page with the user's `<UserProfile />`, which an Account row opens. */
  profileUrl?: string;
  /** Your own rows above Sign out, each a `DropdownMenuItem`. */
  children?: ReactNode;
  className?: string;
}

/** The signed-in user as a round button, which opens a menu with who they are and Sign out. It renders nothing for anyone else. */
export function UserButton({ align = "end", profileUrl, children, className }: UserButtonProps) {
  const { user, signOut } = useAuth();
  if (!user) return null;
  const known = user.name ?? user.email;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={`Account: ${known}`} className={cn("focus-visible:ring-ring/50 rounded-full outline-none focus-visible:ring-[3px]", className)}>
        <Avatar>
          <AvatarFallback>{known.trim().charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="grid font-normal">
            {user.name && <span className="font-medium">{user.name}</span>}
            <span className={user.name ? "text-muted-foreground text-xs" : "font-medium"}>{user.email}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {(profileUrl !== undefined || children) && (
          <>
            <DropdownMenuGroup>
              {profileUrl !== undefined && <DropdownMenuItem onClick={() => window.location.assign(profileUrl)}>Account</DropdownMenuItem>}
              {children}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onClick={() => void signOut()}>Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
