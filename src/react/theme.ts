/**
 * The kit's design tokens as CSS variables, light and dark in one value each. `:where` gives them no
 * specificity, so any rule of the app's own that sets one wins, on `:root` or on any element.
 */
export const THEME_CSS = `
:where(:root) {
  --scaffold-surface-page: light-dark(#f6f5f1, #0b0c0e);
  --scaffold-surface-card: light-dark(#ffffff, #16171b);
  --scaffold-surface-raised: light-dark(#ffffff, #22242a);
  --scaffold-surface-sunken: light-dark(#efede7, #070809);
  --scaffold-surface-hover: light-dark(#f1efe9, #1c1d22);
  --scaffold-surface-control: light-dark(#ffffff, rgb(255 255 255 / 0.04));
  --scaffold-surface-control-hover: light-dark(#f3f2ee, rgb(255 255 255 / 0.08));

  --scaffold-ink: light-dark(#242321, #e6e7ea);
  --scaffold-ink-2: light-dark(color-mix(in oklab, #242321 78%, #6b6963), #c9ccd3);
  --scaffold-ink-muted: light-dark(#6b6963, #a2a6b0);

  --scaffold-line: light-dark(#e8e6df, rgb(255 255 255 / 0.1));
  --scaffold-line-strong: light-dark(#d9d6cc, rgb(255 255 255 / 0.15));
  --scaffold-line-field: color-mix(in oklab, var(--scaffold-ink-muted) 65%, var(--scaffold-surface-card));

  --scaffold-accent: #4568e8;
  --scaffold-accent-ink: light-dark(#3a5bd9, #9eb1ff);
  --scaffold-accent-soft: light-dark(#e8edfd, rgb(69 104 232 / 0.18));
  --scaffold-on-accent: #ffffff;
  --scaffold-focus-ring: light-dark(#4568e8, #5b7cfa);
  --scaffold-avatar: light-dark(#d9d6cc, #262931);
  --scaffold-avatar-ink: light-dark(#44403c, #e4e7ee);

  --scaffold-success: #32998a;
  --scaffold-success-ink: light-dark(#227366, #6fcbbb);
  --scaffold-success-soft: light-dark(#e1f1ed, rgb(50 153 138 / 0.18));
  --scaffold-warning: #e9b64e;
  --scaffold-warning-ink: light-dark(#8a6414, #f1d08f);
  --scaffold-warning-soft: light-dark(#fbf0d7, rgb(233 182 78 / 0.16));
  --scaffold-danger: #e98770;
  --scaffold-danger-ink: light-dark(#a8432b, #f2a591);
  --scaffold-danger-soft: light-dark(#fbe8e2, rgb(233 135 112 / 0.16));

  --scaffold-font: inherit;
  --scaffold-font-mono: ui-monospace, "Cascadia Mono", "SF Mono", Menlo, monospace;
  --scaffold-text-xs: 12px;
  --scaffold-text-sm: 13px;
  --scaffold-text-md: 14px;
  --scaffold-text-lg: 16px;
  --scaffold-text-xl: 20px;
  --scaffold-weight-regular: 400;
  --scaffold-weight-medium: 500;
  --scaffold-weight-semibold: 600;

  --scaffold-space-1: 4px;
  --scaffold-space-2: 8px;
  --scaffold-space-3: 12px;
  --scaffold-space-4: 16px;
  --scaffold-space-6: 24px;
  --scaffold-space-8: 32px;

  --scaffold-radius-sm: 6px;
  --scaffold-radius-md: 8px;
  --scaffold-radius-lg: 12px;
  --scaffold-radius-pill: 999px;
  --scaffold-field-height: 40px;

  --scaffold-shadow-card: 0 1px 2px light-dark(rgb(36 35 33 / 0.05), rgb(0 0 0 / 0.3));
  --scaffold-shadow-pop: 0 0 0 1px light-dark(rgb(36 35 33 / 0.05), rgb(255 255 255 / 0.1)), 0 10px 28px light-dark(rgb(36 35 33 / 0.12), rgb(0 0 0 / 0.45));

  --scaffold-duration: 150ms;
  --scaffold-ease: cubic-bezier(0.23, 1, 0.32, 1);
}
`;
