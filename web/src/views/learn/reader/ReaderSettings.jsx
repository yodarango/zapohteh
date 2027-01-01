/* eslint-disable react/prop-types */
import {
  READER_THEMES,
  READER_FONTS,
  READER_MARGINS,
  READER_SIZES,
  READER_LINE_HEIGHTS,
} from "./readerPrefs";

const label = "mb-2 block text-xs font-semibold uppercase tracking-wide";
const segment =
  "flex items-center justify-center rounded-lg border px-3 py-2 text-sm font-medium transition-colors";

export function ReaderSettings({ settings, onChange, onClose }) {
  const set = (patch) => onChange(patch);

  return (
    <div
      className='virtual-reader-sheet virtual-reader-sheet-bottom'
      role='dialog'
      aria-modal='true'
      aria-label='Reading settings'
    >
      <div className='virtual-reader-sheet-backdrop' onClick={onClose} aria-hidden='true' />
      <div className='virtual-reader-sheet-panel'>
        <header
          className='flex items-center justify-between border-b px-5 py-3'
          style={{ borderColor: "var(--vr-border)" }}
        >
          <span className='text-sm font-semibold' style={{ color: "var(--vr-muted)" }}>
            Aa · Reading settings
          </span>
          <button
            type='button'
            onClick={onClose}
            aria-label='Close reading settings'
            className='flex h-9 w-9 items-center justify-center rounded-lg text-2xl'
            style={{ color: "var(--vr-text)" }}
          >
            ×
          </button>
        </header>

        <div className='space-y-6 px-5 py-4'>
          <div>
            <span className={label} style={{ color: "var(--vr-muted)" }}>Theme</span>
            <div className='flex flex-wrap gap-2'>
              {Object.entries(READER_THEMES).map(([id, theme]) => (
                <button
                  key={id}
                  type='button'
                  onClick={() => set({ theme: id })}
                  aria-pressed={settings.theme === id}
                  className={`${segment} h-14 min-w-[5.5rem] flex-1`}
                  style={{
                    background: theme.bg,
                    color: theme.text,
                    borderColor: settings.theme === id ? "var(--vr-accent)" : theme.border,
                    boxShadow: settings.theme === id ? "0 0 0 2px var(--vr-accent)" : "none",
                  }}
                >
                  <span className='flex items-center gap-2'>
                    <span className='inline-block h-3 w-3 rounded-full' style={{ background: theme.accent }} aria-hidden='true' />
                    {theme.label}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className={label} style={{ color: "var(--vr-muted)" }}>Font</span>
            <div className='grid grid-cols-2 gap-2'>
              {Object.entries(READER_FONTS).map(([id, font]) => (
                <button
                  key={id}
                  type='button'
                  onClick={() => set({ font: id })}
                  aria-pressed={settings.font === id}
                  className={segment}
                  style={{
                    fontFamily: font.stack,
                    color: settings.font === id ? "var(--vr-text)" : "var(--vr-muted)",
                    background: settings.font === id ? "var(--vr-bg)" : "transparent",
                    borderColor: settings.font === id ? "var(--vr-accent)" : "var(--vr-border)",
                  }}
                >
                  {font.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className={label} style={{ color: "var(--vr-muted)" }}>Text size</span>
            <div className='flex items-center gap-3'>
              <span className='text-xs' style={{ color: "var(--vr-muted)" }}>A</span>
              <input
                type='range'
                min={READER_SIZES[0]}
                max={READER_SIZES[READER_SIZES.length - 1]}
                step={2}
                value={settings.size}
                onChange={(event) => set({ size: Number(event.target.value) })}
                aria-label='Text size'
                className='min-w-0 flex-1 accent-[var(--vr-accent)]'
              />
              <span className='text-2xl' style={{ color: "var(--vr-text)" }}>A</span>
            </div>
          </div>

          <div>
            <span className={label} style={{ color: "var(--vr-muted)" }}>Line spacing</span>
            <div className='flex gap-2'>
              {READER_LINE_HEIGHTS.map((height) => (
                <button
                  key={height}
                  type='button'
                  onClick={() => set({ lineHeight: height })}
                  aria-pressed={settings.lineHeight === height}
                  className={`${segment} flex-1`}
                  style={{
                    color: settings.lineHeight === height ? "var(--vr-text)" : "var(--vr-muted)",
                    background: settings.lineHeight === height ? "var(--vr-bg)" : "transparent",
                    borderColor: settings.lineHeight === height ? "var(--vr-accent)" : "var(--vr-border)",
                  }}
                >
                  {height}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className={label} style={{ color: "var(--vr-muted)" }}>Margins</span>
            <div className='grid grid-cols-3 gap-2'>
              {Object.entries(READER_MARGINS).map(([id, margins]) => (
                <button
                  key={id}
                  type='button'
                  onClick={() => set({ margins: id })}
                  aria-pressed={settings.margins === id}
                  className={segment}
                  style={{
                    color: settings.margins === id ? "var(--vr-text)" : "var(--vr-muted)",
                    background: settings.margins === id ? "var(--vr-bg)" : "transparent",
                    borderColor: settings.margins === id ? "var(--vr-accent)" : "var(--vr-border)",
                  }}
                >
                  {margins.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
