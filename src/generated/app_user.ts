// Generated from crates/server/openapi.json and web/src/site/docs/catalog.json by npm run generate. Do not edit.
import type { Route } from "../client.js";

/** Each route an app's pages call for its own users, by command. */
export const APP_USER_ROUTES = {
  "storage.file_put": { method: "PUT", path: "/v1/storage/{project_id}/{name}" },
  "storage.file_get": { method: "GET", path: "/v1/storage/{project_id}/{name}" },
  "app_auth.sign_up": { method: "POST", path: "/v1/projects/{project_id}/auth/sign-up" },
  "app_auth.sign_in": { method: "POST", path: "/v1/projects/{project_id}/auth/sign-in" },
  "app_auth.token_refresh": { method: "POST", path: "/v1/projects/{project_id}/auth/token" },
  "app_auth.sign_out": { method: "POST", path: "/v1/projects/{project_id}/auth/sign-out" },
  "app_auth.session_list": { method: "GET", path: "/v1/projects/{project_id}/auth/sessions" },
  "app_auth.session_revoke": { method: "DELETE", path: "/v1/projects/{project_id}/auth/sessions/{session_id}" },
  "app_auth.user_get": { method: "GET", path: "/v1/projects/{project_id}/auth/user" },
  "app_auth.jwks_get": { method: "GET", path: "/v1/projects/{project_id}/auth/.well-known/jwks.json" },
  "app_auth.server_roles_set": { method: "PUT", path: "/v1/projects/{project_id}/auth/server/users/{user_id}/roles" },
  "app_auth.google_start": { method: "POST", path: "/v1/projects/{project_id}/auth/google/start" },
  "app_auth.google_finish": { method: "POST", path: "/v1/projects/{project_id}/auth/google/finish" },
  "app_auth.email_send": { method: "POST", path: "/v1/projects/{project_id}/auth/email" },
  "app_auth.verify": { method: "POST", path: "/v1/projects/{project_id}/auth/verify" },
  "app_auth.password_reset": { method: "POST", path: "/v1/projects/{project_id}/auth/password-reset" },
  "app_auth.password_change": { method: "POST", path: "/v1/projects/{project_id}/auth/password" },
  "app_auth.account_update": { method: "PATCH", path: "/v1/projects/{project_id}/auth/user" },
  "app_auth.account_delete": { method: "POST", path: "/v1/projects/{project_id}/auth/user/delete" },
  "app_auth.totp_setup": { method: "POST", path: "/v1/projects/{project_id}/auth/user/totp" },
  "app_auth.totp_confirm": { method: "POST", path: "/v1/projects/{project_id}/auth/user/totp/confirm" },
  "app_auth.totp_remove": { method: "POST", path: "/v1/projects/{project_id}/auth/user/totp/remove" },
  "app_auth.recovery_codes_regenerate": { method: "POST", path: "/v1/projects/{project_id}/auth/user/recovery-codes" },
  "app_auth.sign_in_verify": { method: "POST", path: "/v1/projects/{project_id}/auth/sign-in/verify" },
  "realtime.subscribe": { method: "GET", path: "/v1/projects/{project_id}/realtime/channels/{channel}" },
  "form.submit": { method: "POST", path: "/v1/projects/{project_id}/forms/{form}" },
} as const satisfies Record<string, Route>;
