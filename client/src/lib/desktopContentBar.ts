/**
 * Keeps a fixed bottom bar aligned with the desktop content column:
 * 240px sidebar, then a centered column at most 1060px wide with at least a
 * 44px gutter (see DesktopLayout and the `main > div` width rule in index.css).
 */
const gutter = "max(44px, (100vw - 1300px) / 2)";

export const DESKTOP_CONTENT_BAR = {
  left: `calc(240px + ${gutter})`,
  right: `calc(${gutter})`,
  bottom: 0,
};
