/** The components' styles. Every rule is one class deep, so a class of the app's own on a component wins when its rule comes later. */
export const STYLES_CSS = `
.scaffold-ui {
  box-sizing: border-box;
  color: var(--scaffold-ink);
  font-family: var(--scaffold-font);
  font-size: var(--scaffold-text-md);
  line-height: 1.45;
  text-align: start;
}
.scaffold-ui *, .scaffold-ui *::before, .scaffold-ui *::after { box-sizing: border-box; }
.scaffold-ui[data-scaffold-theme="light"] { color-scheme: light; }
.scaffold-ui[data-scaffold-theme="dark"] { color-scheme: dark; }
.scaffold-ui[data-scaffold-theme="system"] { color-scheme: light dark; }
.scaffold-ui :focus-visible { outline: 2px solid var(--scaffold-focus-ring); outline-offset: 2px; }

.scaffold-card {
  display: grid;
  gap: var(--scaffold-space-4);
  width: 100%;
  max-width: 380px;
  padding: var(--scaffold-space-6);
  border: 1px solid var(--scaffold-line);
  border-radius: var(--scaffold-radius-lg);
  background: var(--scaffold-surface-card);
  box-shadow: var(--scaffold-shadow-card);
}
.scaffold-card[data-wide] { max-width: 520px; }
.scaffold-title { margin: 0; font-size: var(--scaffold-text-xl); font-weight: var(--scaffold-weight-semibold); line-height: 1.25; }
.scaffold-subtitle { margin: 0; font-size: var(--scaffold-text-md); font-weight: var(--scaffold-weight-semibold); line-height: 1.3; }
.scaffold-section { display: grid; gap: var(--scaffold-space-3); padding-top: var(--scaffold-space-4); border-top: 1px solid var(--scaffold-line); }
.scaffold-text { margin: 0; color: var(--scaffold-ink-muted); font-size: var(--scaffold-text-sm); overflow-wrap: anywhere; }
.scaffold-text strong { color: var(--scaffold-ink); font-weight: var(--scaffold-weight-medium); }
.scaffold-form { display: grid; gap: var(--scaffold-space-4); margin: 0; }
.scaffold-or { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: var(--scaffold-space-3); margin: 0; color: var(--scaffold-ink-muted); font-size: var(--scaffold-text-xs); }
.scaffold-or::before, .scaffold-or::after { content: ""; border-top: 1px solid var(--scaffold-line); }
.scaffold-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--scaffold-space-2) var(--scaffold-space-4); }

.scaffold-field { display: grid; gap: 6px; }
.scaffold-label { font-size: var(--scaffold-text-sm); font-weight: var(--scaffold-weight-medium); }
.scaffold-hint { color: var(--scaffold-ink-muted); font-size: var(--scaffold-text-xs); }
.scaffold-input {
  width: 100%;
  height: var(--scaffold-field-height);
  margin: 0;
  padding: 0 12px;
  border: 1px solid var(--scaffold-line-field);
  border-radius: var(--scaffold-radius-md);
  background: var(--scaffold-surface-card);
  color: var(--scaffold-ink);
  font: inherit;
  font-size: var(--scaffold-text-lg);
}
.scaffold-input::placeholder { color: var(--scaffold-ink-muted); }
.scaffold-input:focus-visible { outline-offset: -1px; }
.scaffold-input[data-code] { font-family: var(--scaffold-font-mono); letter-spacing: 0.3em; }
.scaffold-input[data-multiline] { height: auto; min-height: calc(var(--scaffold-field-height) * 2.5); padding: 8px 12px; line-height: 1.45; resize: vertical; }
.scaffold-input[aria-invalid="true"] { border-color: var(--scaffold-danger-ink); }
.scaffold-field-error { color: var(--scaffold-danger-ink); font-size: var(--scaffold-text-xs); }
/* The field a bot fills and a person never sees: off the page rather than hidden, which bots skip. */
.scaffold-trap { position: absolute; inset-inline-start: -10000px; width: 1px; height: 1px; overflow: hidden; }
.scaffold-text[data-code], .scaffold-list-row[data-code] { font-family: var(--scaffold-font-mono); }

.scaffold-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--scaffold-space-2);
  height: var(--scaffold-field-height);
  margin: 0;
  padding: 0 var(--scaffold-space-4);
  border: 1px solid transparent;
  border-radius: var(--scaffold-radius-md);
  font: inherit;
  font-weight: var(--scaffold-weight-medium);
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}
.scaffold-button:disabled { cursor: not-allowed; opacity: 0.5; }
.scaffold-button[data-variant="primary"] { background: var(--scaffold-accent); color: var(--scaffold-on-accent); }
.scaffold-button[data-variant="secondary"] { border-color: var(--scaffold-line-strong); background: var(--scaffold-surface-control); color: var(--scaffold-ink); }
.scaffold-button[data-variant="danger"] { background: var(--scaffold-danger-ink); color: var(--scaffold-surface-card); }
.scaffold-button[data-block] { width: 100%; }
@media (hover: hover) {
  .scaffold-button[data-variant="primary"]:hover:not(:disabled) { background: color-mix(in srgb, var(--scaffold-accent) 88%, black); }
  .scaffold-button[data-variant="secondary"]:hover:not(:disabled) { background: var(--scaffold-surface-control-hover); }
  .scaffold-button[data-variant="danger"]:hover:not(:disabled) { background: color-mix(in srgb, var(--scaffold-danger-ink) 88%, black); }
  .scaffold-toast-close:hover { background: var(--scaffold-surface-hover); color: var(--scaffold-ink); }
  .scaffold-link:hover:not(:disabled) { text-decoration: underline; }
  .scaffold-menu-item:hover { background: var(--scaffold-surface-hover); }
}
@media (prefers-reduced-motion: no-preference) {
  .scaffold-button, .scaffold-menu-item { transition: background-color var(--scaffold-duration) var(--scaffold-ease); }
  .scaffold-toast, .scaffold-dialog[open] { animation: scaffold-rise 200ms var(--scaffold-ease); }
}
@keyframes scaffold-rise { from { opacity: 0; transform: translateY(6px); } }

.scaffold-link {
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: var(--scaffold-accent-ink);
  font: inherit;
  font-size: var(--scaffold-text-sm);
  font-weight: var(--scaffold-weight-medium);
  text-decoration: none;
  cursor: pointer;
}
.scaffold-link:disabled { cursor: not-allowed; opacity: 0.5; }

.scaffold-notice { margin: 0; padding: var(--scaffold-space-2) var(--scaffold-space-3); border-radius: var(--scaffold-radius-md); font-size: var(--scaffold-text-sm); overflow-wrap: anywhere; }
.scaffold-notice[data-tone="danger"] { background: var(--scaffold-danger-soft); color: var(--scaffold-danger-ink); }
.scaffold-notice[data-tone="success"] { background: var(--scaffold-success-soft); color: var(--scaffold-success-ink); }

.scaffold-action { display: inline-grid; gap: var(--scaffold-space-2); }
.scaffold-action[data-block] { display: grid; }

.scaffold-plans { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: var(--scaffold-space-4); align-items: stretch; }
.scaffold-plan {
  display: flex;
  flex-direction: column;
  gap: var(--scaffold-space-3);
  padding: var(--scaffold-space-6);
  border: 1px solid var(--scaffold-line);
  border-radius: var(--scaffold-radius-lg);
  background: var(--scaffold-surface-card);
  box-shadow: var(--scaffold-shadow-card);
}
.scaffold-plan[data-featured] { border-color: var(--scaffold-accent); box-shadow: 0 0 0 1px var(--scaffold-accent); }
.scaffold-plan-name { margin: 0; font-size: var(--scaffold-text-lg); font-weight: var(--scaffold-weight-semibold); line-height: 1.25; }
.scaffold-plan-price { margin: 0; color: var(--scaffold-ink-muted); font-size: var(--scaffold-text-sm); }
.scaffold-plan-price strong { color: var(--scaffold-ink); font-size: 28px; font-weight: var(--scaffold-weight-semibold); line-height: 1.1; font-variant-numeric: tabular-nums; }
.scaffold-plan-features { display: grid; flex: 1; align-content: start; gap: var(--scaffold-space-2); margin: 0; padding: 0; list-style: none; color: var(--scaffold-ink-2); font-size: var(--scaffold-text-sm); }
.scaffold-plan-features li { display: grid; grid-template-columns: 16px 1fr; gap: var(--scaffold-space-2); }
.scaffold-plan-features li::before { content: "✓"; color: var(--scaffold-success-ink); font-weight: var(--scaffold-weight-semibold); }

.scaffold-upload { display: grid; gap: var(--scaffold-space-3); width: 100%; max-width: 480px; }
.scaffold-drop {
  display: grid;
  justify-items: center;
  gap: var(--scaffold-space-3);
  padding: var(--scaffold-space-6);
  border: 1px dashed var(--scaffold-line-field);
  border-radius: var(--scaffold-radius-lg);
  background: var(--scaffold-surface-card);
  text-align: center;
}
.scaffold-drop[data-over] { border-color: var(--scaffold-accent); background: var(--scaffold-accent-soft); }
.scaffold-files { display: grid; gap: var(--scaffold-space-2); margin: 0; padding: 0; list-style: none; }
.scaffold-file {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 2px var(--scaffold-space-3);
  padding: var(--scaffold-space-2) var(--scaffold-space-3);
  border: 1px solid var(--scaffold-line);
  border-radius: var(--scaffold-radius-md);
  background: var(--scaffold-surface-card);
}
.scaffold-file-name { overflow: hidden; font-size: var(--scaffold-text-sm); font-weight: var(--scaffold-weight-medium); text-overflow: ellipsis; white-space: nowrap; }
.scaffold-file-state { grid-column: 1; color: var(--scaffold-ink-muted); font-size: var(--scaffold-text-xs); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.scaffold-file-state[data-state="stored"] { color: var(--scaffold-success-ink); }
.scaffold-file-state[data-state="failed"] { color: var(--scaffold-danger-ink); }
.scaffold-progress {
  grid-column: 1 / -1;
  display: block;
  width: 100%;
  height: 4px;
  margin-top: 4px;
  overflow: hidden;
  border: 0;
  border-radius: var(--scaffold-radius-pill);
  background: var(--scaffold-line-strong);
  appearance: none;
}
.scaffold-progress::-webkit-progress-bar { background: transparent; }
.scaffold-progress::-webkit-progress-value { background: var(--scaffold-accent); }
.scaffold-progress::-moz-progress-bar { background: var(--scaffold-accent); }

.scaffold-live { display: grid; gap: var(--scaffold-space-3); }
.scaffold-list {
  display: grid;
  gap: 1px;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--scaffold-line);
  border-radius: var(--scaffold-radius-lg);
  background: var(--scaffold-line);
  list-style: none;
}
.scaffold-list-row { padding: var(--scaffold-space-3) var(--scaffold-space-4); background: var(--scaffold-surface-card); overflow-wrap: anywhere; }

.scaffold-facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: var(--scaffold-space-2) var(--scaffold-space-4); margin: 0; font-size: var(--scaffold-text-sm); }
.scaffold-facts dt { color: var(--scaffold-ink-muted); }
.scaffold-facts dd { margin: 0; overflow-wrap: anywhere; }
.scaffold-session { display: flex; align-items: center; justify-content: space-between; gap: var(--scaffold-space-3); }
.scaffold-session-where { display: block; font-size: var(--scaffold-text-sm); font-weight: var(--scaffold-weight-medium); }
.scaffold-session-at { display: block; color: var(--scaffold-ink-muted); font-size: var(--scaffold-text-xs); font-variant-numeric: tabular-nums; }

.scaffold-user { position: relative; display: inline-block; align-self: center; }
.scaffold-avatar {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--scaffold-radius-pill);
  background: var(--scaffold-avatar);
  color: var(--scaffold-avatar-ink);
  font: inherit;
  font-size: var(--scaffold-text-sm);
  font-weight: var(--scaffold-weight-semibold);
  line-height: 1;
  cursor: pointer;
}
.scaffold-menu {
  position: absolute;
  inset-block-start: calc(100% + 6px);
  z-index: 10;
  display: grid;
  gap: 1px;
  min-width: 220px;
  max-width: min(320px, 90vw);
  padding: 4px;
  border-radius: var(--scaffold-radius-lg);
  background: var(--scaffold-surface-raised);
  box-shadow: var(--scaffold-shadow-pop);
}
.scaffold-menu[data-align="end"] { inset-inline-end: 0; }
.scaffold-menu[data-align="start"] { inset-inline-start: 0; }
.scaffold-menu-who { display: grid; margin-bottom: 3px; padding: 6px 8px 8px; border-bottom: 1px solid var(--scaffold-line); }
.scaffold-menu-name { overflow: hidden; font-size: var(--scaffold-text-sm); font-weight: var(--scaffold-weight-medium); text-overflow: ellipsis; white-space: nowrap; }
.scaffold-menu-email { overflow: hidden; color: var(--scaffold-ink-muted); font-size: var(--scaffold-text-xs); text-overflow: ellipsis; white-space: nowrap; }
.scaffold-menu-item {
  display: flex;
  align-items: center;
  width: 100%;
  height: 32px;
  margin: 0;
  padding: 0 8px;
  border: 0;
  border-radius: var(--scaffold-radius-md);
  background: transparent;
  color: var(--scaffold-ink);
  font: inherit;
  font-size: var(--scaffold-text-sm);
  text-align: start;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}
.scaffold-menu-item:focus-visible { outline-offset: -2px; }

.scaffold-toaster { position: fixed; inset-block-end: var(--scaffold-space-4); inset-inline-end: var(--scaffold-space-4); z-index: 1000; width: min(360px, calc(100vw - 2 * var(--scaffold-space-4))); pointer-events: none; }
.scaffold-toaster[data-position^="top"] { inset-block: var(--scaffold-space-4) auto; }
.scaffold-toaster[data-position$="center"] { inset-inline: 0; margin-inline: auto; }
.scaffold-toasts { display: flex; flex-direction: column; gap: var(--scaffold-space-2); margin: 0; padding: 0; list-style: none; }
.scaffold-toaster[data-position^="top"] .scaffold-toasts { flex-direction: column-reverse; }
.scaffold-toast {
  display: flex;
  align-items: center;
  gap: var(--scaffold-space-3);
  padding: 10px 8px 10px var(--scaffold-space-4);
  border-radius: var(--scaffold-radius-lg);
  background: var(--scaffold-surface-raised);
  box-shadow: var(--scaffold-shadow-pop);
  font-size: var(--scaffold-text-sm);
  pointer-events: auto;
}
.scaffold-toast[data-tone]::before { content: ""; flex: none; width: 8px; height: 8px; border-radius: var(--scaffold-radius-pill); }
.scaffold-toast[data-tone="success"]::before { background: var(--scaffold-success); }
.scaffold-toast[data-tone="danger"]::before { background: var(--scaffold-danger); }
.scaffold-toast-message { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.scaffold-toast-close {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--scaffold-radius-md);
  background: none;
  color: var(--scaffold-ink-muted);
  font: inherit;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.scaffold-dialog {
  width: min(420px, calc(100vw - 2 * var(--scaffold-space-4)));
  padding: var(--scaffold-space-6);
  border: 1px solid var(--scaffold-line);
  border-radius: var(--scaffold-radius-lg);
  background: var(--scaffold-surface-raised);
  box-shadow: var(--scaffold-shadow-pop);
}
.scaffold-dialog[open] { display: grid; gap: var(--scaffold-space-3); }
.scaffold-dialog::backdrop { background: rgb(0 0 0 / 0.45); }
.scaffold-dialog-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--scaffold-space-2); margin-top: var(--scaffold-space-2); }
`;
