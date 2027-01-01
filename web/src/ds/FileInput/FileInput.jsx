/* eslint-disable react/prop-types */
import { forwardRef, useState } from "react";

// Shared file upload card: gray text, blue dashed border. Every upload input in
// the content create pages must use this component so the look and feel stays
// cohesive regardless of the accepted file type.
export const FileInput = forwardRef(function FileInput(
  {
    id,
    accept,
    multiple = false,
    required = false,
    disabled = false,
    onChange,
    onDrop,
    label = "Click or drop a file",
    hint,
    icon = "cloud-upload-outline",
    className = "",
    ...rest
  },
  ref,
) {
  const [dragging, setDragging] = useState(false);

  return (
    <div
      onDragEnter={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (disabled) return;
        const files = Array.from(event.dataTransfer?.files || []);
        if (files.length) onDrop?.(files);
      }}
      className={`rounded-xl border-2 border-dashed border-dr-accent transition-colors focus-within:ring-2 focus-within:ring-dr-accent/25 ${
        dragging ? "bg-dr-accent-light" : "bg-dr-surface"
      } ${
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-dr-accent-light/50"
      } ${className}`}
    >
      <label
        className={`flex min-h-28 w-full flex-col items-center justify-center gap-1.5 px-4 py-5 text-center ${
          disabled ? "cursor-not-allowed" : "cursor-pointer"
        }`}
      >
        <ion-icon name={icon} className='text-2xl text-dr-text-muted' aria-hidden='true' />
        <span className='text-sm text-dr-text-muted'>{label}</span>
        {hint && <span className='text-xs text-dr-text-muted'>{hint}</span>}
        <input
          ref={ref}
          id={id}
          type='file'
          accept={accept}
          multiple={multiple}
          required={required}
          disabled={disabled}
          className='sr-only'
          onChange={onChange}
          {...rest}
        />
      </label>
    </div>
  );
});
