/* eslint-disable react/prop-types */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Input } from "../Input/Input";
import { Portal } from "../Portal/Portal";
import { getLayerZIndex } from "@constants";

const OptionMarker = ({ option }) => {
  if (option?.color) {
    return (
      <span
        aria-hidden='true'
        className='h-3.5 w-3.5 shrink-0 rounded-full border border-black/10'
        style={{ backgroundColor: option.color }}
      />
    );
  }
  if (option?.icon) {
    return <ion-icon name={option.icon} aria-hidden='true' className='shrink-0 text-base' />;
  }
  return null;
};

export const Autocomplete = ({
  label,
  options = [],
  value,
  onChange,
  placeholder = "Search…",
  disabled = false,
  className = "",
  "aria-label": ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState({});
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const id = useId();

  const selected = options.find((option) => option.value === value);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filtered = normalizedQuery
    ? options.filter((option) =>
        option.label?.toLocaleLowerCase().includes(normalizedQuery),
      )
    : options;

  const inputValue = open
    ? query
    : value === "" || value == null
      ? ""
      : (selected?.label ?? "");

  const openList = () => {
    if (disabled) return;
    setQuery("");
    setActive(0);
    setOpen(true);
  };

  const updatePosition = useCallback(() => {
    const rect = inputRef.current?.getBoundingClientRect();
    if (!rect) return;
    const below = window.innerHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const flip = below < 240 && above > below;
    setPosition({
      top: flip ? rect.top - 4 : rect.bottom + 4,
      left: rect.left,
      width: rect.width,
      maxHeight: Math.max(0, Math.min(280, flip ? above : below)),
      transform: flip ? "translateY(-100%)" : undefined,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onScroll = () => updatePosition();
    const onOutside = (event) => {
      if (
        !inputRef.current?.contains(event.target) &&
        !listRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", updatePosition);
    document.addEventListener("mousedown", onOutside);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", updatePosition);
      document.removeEventListener("mousedown", onOutside);
    };
  }, [open, updatePosition]);

  const select = (option) => {
    onChange?.(option.value);
    setOpen(false);
    setQuery("");
    inputRef.current?.focus();
  };

  const handleKeyDown = (event) => {
    if (!open) {
      if (event.key === "ArrowDown" || event.key === "Enter") {
        event.preventDefault();
        openList();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(index + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (filtered[active]) select(filtered[active]);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div className={`relative ${className}`}>
      {label && (
        <label
          id={`${id}-label`}
          htmlFor={`${id}-input`}
          className='mb-1 block text-sm font-medium text-dr-text'
        >
          {label}
        </label>
      )}
      <Input
        ref={inputRef}
        id={`${id}-input`}
        value={inputValue}
        autoComplete='off'
        role='combobox'
        aria-label={ariaLabel}
        aria-labelledby={!ariaLabel && label ? `${id}-label` : undefined}
        aria-autocomplete='list'
        aria-expanded={open}
        aria-controls={open ? `${id}-listbox` : undefined}
        aria-activedescendant={
          open && filtered[active] ? `${id}-option-${active}` : undefined
        }
        placeholder={placeholder}
        disabled={disabled}
        onFocus={() => { setQuery(""); setOpen(true); }}
        onClick={() => { setQuery(""); setOpen(true); }}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          if (!open) setOpen(true);
        }}
        onKeyDown={handleKeyDown}
      />
      {open && (
        <Portal container={inputRef.current?.closest("dialog[open]") || undefined}>
          <div
            id={`${id}-listbox`}
            ref={listRef}
            role='listbox'
            aria-label={ariaLabel || (!label ? placeholder : undefined)}
            aria-labelledby={!ariaLabel && label ? `${id}-label` : undefined}
            className='fixed overflow-y-auto rounded-xl border border-dr-border bg-dr-surface py-1 shadow-lg'
            style={{ ...position, zIndex: getLayerZIndex("overlay") }}
          >
            {filtered.length === 0 ? (
              <div className='px-4 py-3 text-sm text-dr-text-muted'>No matches</div>
            ) : (
              filtered.map((option, index) => (
                <div
                  key={option.value}
                  id={`${id}-option-${index}`}
                  role='option'
                  aria-selected={option.value === value}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => select(option)}
                  onMouseEnter={() => setActive(index)}
                  className={`flex cursor-pointer items-center gap-2 px-4 py-2.5 text-sm ${
                    option.value === value
                      ? "bg-dr-accent-light text-dr-accent"
                      : index === active
                        ? "bg-dr-surface-light text-dr-text"
                        : "text-dr-text"
                  }`}
                >
                  <OptionMarker option={option} />
                  <span className='min-w-0 break-words'>{option.label}</span>
                </div>
              ))
            )}
          </div>
        </Portal>
      )}
    </div>
  );
};
