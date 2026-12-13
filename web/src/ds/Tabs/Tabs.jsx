import React, { useRef, useState } from "react";

export const Tabs = ({ children, activeIndex: controlledIndex, onChange, className = "", compact = false, vertical = false, "aria-label": ariaLabel }) => {
  const tabTitles = React.Children.toArray(children).filter(
    (child) => child.type.displayName === "TabItem",
  );
  const tabContents = React.Children.toArray(children).filter(
    (child) => child.type.displayName === "TabContent",
  );
  const [internalIndex, setInternalIndex] = useState(0);
  const tabRefs = useRef([]);
  const activeIndex = controlledIndex ?? internalIndex;
  const selectTab = (index) => { if (controlledIndex == null) setInternalIndex(index); onChange?.(index); };

  return (
    <div className={`flex w-full flex-col ${className}`}>
      <div role='tablist' aria-label={ariaLabel} aria-orientation={vertical ? 'vertical' : undefined} className={`${compact ? 'flex flex-wrap gap-1 rounded-xl bg-dr-surface-light p-1' : 'mb-4 flex border-b border-dr-accent'} ${vertical ? 'flex-col' : ''}`}>
        {tabTitles.map((tab, idx) => (
          <button
            key={idx}
            type='button'
            role='tab'
            ref={(element) => { tabRefs.current[idx] = element; }}
            aria-selected={activeIndex === idx}
            tabIndex={activeIndex === idx ? 0 : -1}
            className={compact ? `flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${activeIndex === idx ? 'bg-dr-surface text-dr-accent shadow-sm' : 'text-dr-text-muted hover:text-dr-text'}` : `cursor-pointer border-none bg-transparent px-6 py-3 text-base text-dr-text-muted transition-colors hover:bg-dr-surface-light/10 ${
              activeIndex === idx
                ? "rounded-t-lg border border-b-0 border-dr-accent bg-dr-surface text-dr-text"
                : ""
            }`}
            onClick={() => selectTab(idx)}
            onKeyDown={(event) => {
              const index = event.key === (vertical ? "ArrowDown" : "ArrowRight") ? (idx + 1) % tabTitles.length : event.key === (vertical ? "ArrowUp" : "ArrowLeft") ? (idx - 1 + tabTitles.length) % tabTitles.length : event.key === "Home" ? 0 : event.key === "End" ? tabTitles.length - 1 : null;
              if (index != null) { event.preventDefault(); selectTab(index); tabRefs.current[index]?.focus(); }
            }}
          >
            {tab.props.children}
          </button>
        ))}
      </div>
      {tabContents.length > 0 && <div className='px-0 py-4'>{tabContents[activeIndex]}</div>}
    </div>
  );
};

export const TabItem = ({ children }) => children;
TabItem.displayName = "TabItem";

export const TabContent = ({ children }) => <div>{children}</div>;
TabContent.displayName = "TabContent";
