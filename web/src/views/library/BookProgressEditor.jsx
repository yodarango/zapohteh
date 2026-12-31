/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { Input } from "@ds";

const MAX_PAGE = 1000000;

// A string input keeps the custom ds/Input component in play while `inputMode`
// brings up the numeric keypad on mobile instead of the full keyboard.
export function BookProgressEditor({ currentPage, totalPages, onChange }) {
  const total = Number(totalPages) > 0 ? Math.min(Number(totalPages), MAX_PAGE) : null;
  const [value, setValue] = useState(() => String(currentPage ?? 0));
  const [error, setError] = useState("");

  const current = Number(currentPage) || 0;
  const percent =
    total != null && total > 0
      ? Math.max(0, Math.min(100, Math.round((current / total) * 100)))
      : 0;

  // Keep the field in sync when the surrounding draft or server record changes.
  useEffect(() => {
    setValue(String(currentPage ?? 0));
    setError("");
  }, [currentPage, total]);

  const commit = () => {
    const trimmed = value.trim();
    if (trimmed === "") {
      setValue(String(currentPage ?? 0));
      setError("");
      return;
    }
    if (!/^\d+$/.test(trimmed)) {
      setError("Enter the page number using digits only.");
      return;
    }
    let page = Number(trimmed);
    if (page > MAX_PAGE) page = total != null ? Math.min(total, MAX_PAGE) : MAX_PAGE;
    if (total != null && page > total) page = total;
    setValue(String(page));
    setError("");
    if (page === (Number(currentPage) || 0)) return;
    onChange({ currentPage: page, totalPages: total });
  };

  const handleChange = (event) => {
    setValue(event.target.value.replace(/\D/g, "").slice(0, 7));
    setError("");
  };

  return (
    <div className='mt-2 w-full max-w-md'>
      <div className='flex items-center gap-3'>
        <div
          role='progressbar'
          aria-label='Reading progress'
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className='h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-dr-border'
        >
          <div
            className={`h-full rounded-full ${percent === 100 ? "bg-dr-success" : "bg-dr-accent"}`}
            style={{ width: `${percent}%` }}
          />
        </div>
        <div className='w-32 shrink-0'>
          <Input
            type='text'
            inputMode='numeric'
            pattern='[0-9]*'
            autoComplete='off'
            maxLength={7}
            value={value}
            onChange={handleChange}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commit();
              }
            }}
            aria-label='Current page'
            className='text-center'
          />
        </div>
      </div>
      {error && (
        <p role='alert' className='mt-1 text-xs text-dr-danger'>
          {error}
        </p>
      )}
    </div>
  );
}