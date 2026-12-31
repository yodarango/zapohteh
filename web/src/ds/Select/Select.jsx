import { Portal } from "../Portal/Portal";
import { getLayerZIndex } from "@constants";
import { useCallback, useEffect, useId, useRef, useState } from "react";

const OptionMarker = ({ option }) => {
  if (option?.color) {
    return <span aria-hidden='true' className='h-3.5 w-3.5 shrink-0 rounded-full border border-black/10' style={{ backgroundColor: option.color }} />;
  }
  if (option?.icon) {
    return <ion-icon name={option.icon} aria-hidden='true' className='shrink-0 text-base' />;
  }
  return null;
};

export const Select = ({
  label,
  options = [],
  value,
  onChange,
  placeholder = "Select an option",
  className = "",
  disabled = false,
  multiple = false,
  "aria-label": ariaLabel,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 0, flip: false });
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const listRef = useRef(null);
  const id = useId();

  const selectedValues = multiple && Array.isArray(value) ? value : [];
  const isSelected = (option) =>
    multiple ? selectedValues.includes(option.value) : option.value === value;
  const selectedOption = options.find(isSelected);
  const displayLabel =
    multiple && selectedValues.length > 1
      ? `${placeholder} (${selectedValues.length})`
      : multiple && selectedOption
        ? `${placeholder}: ${selectedOption.label}`
        : selectedOption ? selectedOption.label : placeholder;

  const openDropdown = () => {
    const index = options.findIndex(isSelected);
    setHighlightedIndex(index >= 0 ? index : 0);
    setIsOpen(true);
  };

  const toggle = () => {
    if (disabled) return;
    if (isOpen) setIsOpen(false);
    else openDropdown();
  };

  const handleSelect = (option) => {
    if (!option || option.disabled) return;
    if (multiple) {
      onChange?.(
        isSelected(option)
          ? selectedValues.filter(
              (selectedValue) => selectedValue !== option.value,
            )
          : [...selectedValues, option.value],
      );
    } else {
      onChange?.(option.value);
      setIsOpen(false);
    }
  };

  const calculatePosition = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const listHeight = Math.min(options.length * 40 + 8, 16 * 16); // approximate max height
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const flip = spaceBelow < listHeight && spaceAbove > spaceBelow;

    setPosition({
      top: flip ? rect.top : rect.bottom,
      left: rect.left,
      width: rect.width,
      flip,
    });
  }, [options.length]);

  useEffect(() => {
    if (isOpen) {
      calculatePosition();
      const handleScroll = () => {
        calculatePosition();
      };
      const handleResize = () => {
        calculatePosition();
      };
      window.addEventListener("scroll", handleScroll, true);
      window.addEventListener("resize", handleResize);
      return () => {
        window.removeEventListener("scroll", handleScroll, true);
        window.removeEventListener("resize", handleResize);
      };
    }
  }, [isOpen, calculatePosition]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      const insideTrigger =
        containerRef.current && containerRef.current.contains(e.target);
      const insideDropdown =
        listRef.current && listRef.current.contains(e.target);
      if (!insideTrigger && !insideDropdown) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && listRef.current && highlightedIndex >= 0) {
      const item = listRef.current.children[highlightedIndex];
      if (item) item.scrollIntoView({ block: "nearest" });
    }
  }, [highlightedIndex, isOpen]);

  const handleKeyDown = (e) => {
    if (!isOpen) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        openDropdown();
      }
      return;
    }

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setHighlightedIndex((prev) =>
          prev < options.length - 1 ? prev + 1 : prev,
        );
        break;
      case "ArrowUp":
        e.preventDefault();
        setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : prev));
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        if (highlightedIndex >= 0) {
          handleSelect(options[highlightedIndex]);
        }
        break;
      case "Escape":
        e.preventDefault();
        setIsOpen(false);
        break;
      case "Tab":
        setIsOpen(false);
        break;
      default:
        break;
    }
  };

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      {label && (
        <label
          id={`${id}-label`}
          htmlFor={`${id}-trigger`}
          className='mb-1 block text-sm font-medium text-dr-text'
        >
          {label}
        </label>
      )}
      <button
        id={`${id}-trigger`}
        ref={triggerRef}
        type='button'
        role='combobox'
        onClick={toggle}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup='listbox'
        aria-expanded={isOpen}
        aria-controls={isOpen ? `${id}-listbox` : undefined}
        aria-activedescendant={
          isOpen && options[highlightedIndex]
            ? `${id}-option-${highlightedIndex}`
            : undefined
        }
        className={`flex w-full items-center justify-between rounded-xl border bg-dr-surface px-4 py-3 text-left text-sm outline-none transition-colors focus:border-dr-accent focus:ring-2 focus:ring-dr-accent/25 ${
          disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
        } ${
          (multiple ? selectedValues.length > 0 : selectedOption)
            ? "border-dr-border text-dr-text"
            : "border-dr-border text-dr-text-muted"
        }`}
      >
        <span className='flex min-w-0 items-center gap-2'>
          {(!multiple || selectedValues.length === 1) && <OptionMarker option={selectedOption} />}
          <span className='truncate'>{displayLabel}</span>
        </span>
        <ion-icon
          name='chevron-down-outline'
          className={`ml-2 shrink-0 text-dr-text-muted transition-transform duration-200 ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>
      {isOpen && (
        // Modal <dialog> elements render in the browser top layer, above anything portaled
        // to document.body. Keep the list inside an enclosing dialog so it stays visible
        // and interactive above the dialog's own content.
        <Portal container={containerRef.current?.closest("dialog[open]") || undefined}>
          <div
            id={`${id}-listbox`}
            ref={listRef}
            role='listbox'
            aria-label={ariaLabel || (!label ? placeholder : undefined)}
            aria-labelledby={!ariaLabel && label ? `${id}-label` : undefined}
            aria-multiselectable={multiple || undefined}
            className='fixed max-h-[16rem] overflow-auto rounded-xl border border-dr-border bg-dr-surface shadow-lg'
            style={{
              zIndex: getLayerZIndex("overlay"),
              top: position.flip
                ? position.top - (listRef.current?.offsetHeight || 0)
                : position.top + 4,
              left: position.left,
              width: position.width,
              maxHeight: position.flip
                ? position.top - 8
                : window.innerHeight - position.top - 8,
            }}
          >
            {options.length === 0 ? (
              <div className='px-4 py-3 text-sm text-dr-text-muted'>
                No options
              </div>
            ) : (
              options.map((option, index) => (
                <div
                  key={option.value}
                  id={`${id}-option-${index}`}
                  role='option'
                  aria-selected={isSelected(option)}
                  aria-disabled={option.disabled || undefined}
                  onMouseDown={(e) => {
                    if (multiple) e.preventDefault();
                  }}
                  onClick={() => {
                    if (multiple && !option.disabled) {
                      setHighlightedIndex(index);
                      triggerRef.current?.focus();
                    }
                    handleSelect(option);
                  }}
                  className={`${multiple ? "flex items-center justify-between gap-2" : ""} cursor-pointer px-4 py-2.5 text-sm transition-colors ${
                    isSelected(option)
                      ? "bg-dr-accent-light text-dr-accent"
                      : "text-dr-text hover:bg-dr-surface-light"
                  } ${option.disabled ? "cursor-not-allowed opacity-50" : ""} ${
                    index === highlightedIndex ? "bg-dr-surface-light" : ""
                  }`}
                >
                  <span className='flex min-w-0 items-center gap-2'>
                    <OptionMarker option={option} />
                    <span className='min-w-0 break-words'>{option.label}</span>
                  </span>
                  {multiple && isSelected(option) && (
                    <ion-icon
                      name='checkmark-outline'
                      aria-hidden='true'
                      className='shrink-0 text-lg'
                    />
                  )}
                </div>
              ))
            )}
          </div>
        </Portal>
      )}
    </div>
  );
};
