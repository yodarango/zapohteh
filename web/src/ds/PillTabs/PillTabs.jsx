/* eslint-disable react/prop-types */
// Horizontally scrollable pill-style tabs shared across the main content pages
// (courses, virtuals, books, audibles and the creation queue). Tabs never wrap;
// the row scrolls instead. Below 800px only the active tab shows its label, the
// rest collapse to icons.
export const PillTabs = ({ label, options, value, onChange, className = "", disabled = false }) => {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`flex items-center gap-1 overflow-x-auto rounded-xl bg-dr-surface-light p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
    >
      {options.map((option) => {
        const active = value === option.value;
        const color = option.color;
        const colored = !!color;
        const style = colored
          ? active
            ? { backgroundColor: `${color}26`, color }
            : { backgroundColor: `${color}0d`, color }
          : undefined;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            style={style}
            className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${
              colored
                ? ""
                : active
                  ? "bg-dr-surface text-dr-accent shadow-sm"
                  : "text-dr-text-muted hover:text-dr-text"
            }`}
          >
            {option.icon && (
              <ion-icon
                name={option.icon}
                className="shrink-0 text-xl"
                aria-hidden="true"
              />
            )}
            <span className={active ? "" : "max-[800px]:hidden"}>
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
};
