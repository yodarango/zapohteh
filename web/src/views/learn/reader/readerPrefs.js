// Reader preference persistence and theme/typography presets for the Virtual
// (Kindle / Apple Books style) reading surface.

const STORAGE_KEY = "zapohteh-virtual-reader";

export const READER_DEFAULTS = {
  theme: "paper",
  font: "serif",
  size: 18,
  lineHeight: 1.7,
  margins: "comfortable",
};

export const READER_THEMES = {
  paper: {
    label: "Paper",
    bg: "#f7f4ec",
    surface: "#fdfcf7",
    text: "#2a2723",
    muted: "#8b8579",
    border: "#e5dfd0",
    accent: "#9a6a2e",
    shadow: "rgba(40, 32, 20, 0.20)",
  },
  sepia: {
    label: "Sepia",
    bg: "#f3e8cd",
    surface: "#faf3df",
    text: "#4f4231",
    muted: "#8d7f6a",
    border: "#e2d3ad",
    accent: "#a06a2b",
    shadow: "rgba(60, 45, 20, 0.18)",
  },
  dark: {
    label: "Dark",
    bg: "#0f1216",
    surface: "#161a20",
    text: "#d7dce3",
    muted: "#8b94a1",
    border: "#262c35",
    accent: "#8fb0ff",
    shadow: "rgba(0, 0, 0, 0.55)",
  },
};

export const READER_FONTS = {
  serif: {
    label: "Serif",
    stack: `Georgia, "Iowan Old Style", "Times New Roman", serif`,
  },
  sans: {
    label: "Sans",
    stack: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`,
  },
};

export const READER_MARGINS = {
  narrow: { label: "Narrow", pad: "clamp(1rem, 7vw, 3rem)" },
  comfortable: { label: "Comfortable", pad: "clamp(1.5rem, 9vw, 5rem)" },
  wide: { label: "Wide", pad: "clamp(2rem, 13vw, 8rem)" },
};

export const READER_SIZES = [14, 16, 18, 20, 22, 24, 26, 28];
export const READER_LINE_HEIGHTS = [1.4, 1.6, 1.7, 1.9, 2.1];

export function loadReaderSettings() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    if (parsed && typeof parsed === "object") return { ...READER_DEFAULTS, ...parsed };
  } catch {
    // ignore malformed stored settings
  }
  return { ...READER_DEFAULTS };
}

export function saveReaderSettings(patch) {
  const next = { ...loadReaderSettings(), ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage failures
  }
  return next;
}

// Maps reader settings to CSS custom properties consumed by the scoped
// `.virtual-reader` styles in index.css.
export const readerThemeVars = (settings) => {
  const theme = READER_THEMES[settings.theme] || READER_THEMES.paper;
  const font = READER_FONTS[settings.font] || READER_FONTS.serif;
  const margins = READER_MARGINS[settings.margins] || READER_MARGINS.comfortable;
  return {
    "--vr-bg": theme.bg,
    "--vr-surface": theme.surface,
    "--vr-text": theme.text,
    "--vr-muted": theme.muted,
    "--vr-border": theme.border,
    "--vr-accent": theme.accent,
    "--vr-shadow": theme.shadow,
    "--vr-font": font.stack,
    "--vr-size": `${settings.size || READER_DEFAULTS.size}px`,
    "--vr-line": String(settings.lineHeight || READER_DEFAULTS.lineHeight),
    "--vr-pad": margins.pad,
  };
};
