/* eslint-disable react/prop-types */
import { useCallback, useEffect, useRef, useState } from "react";
import { Input } from "@ds";
import { useAppContext } from "@views/context/appContextProvider";

const MAX_PAGE = 1000000;
const SAVE_DEBOUNCE_MS = 3000;

// A string input keeps the custom ds/Input component in play while `inputMode`
// brings up the numeric keypad on mobile instead of the full keyboard. The page
// is shown as a read-only plain-text "a / b" label until it is clicked, then
// edited inline. Editing closes when the field loses focus or when the value is
// saved automatically after a short debounce.
export function BookProgressEditor({ currentPage, totalPages, onChange }) {
  const { showToast } = useAppContext();
  const total = Number(totalPages) > 0 ? Math.min(Number(totalPages), MAX_PAGE) : null;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(() => String(currentPage ?? 0));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const timer = useRef(null);
  const commitRef = useRef(null);

  const current = Number(currentPage) || 0;
  const percent =
    total != null && total > 0
      ? Math.max(0, Math.min(100, Math.round((current / total) * 100)))
      : 0;
  const label = total != null ? `${current} / ${total}` : String(current);

  // Keep the field in sync when the surrounding draft or server record changes.
  useEffect(() => {
    setValue(String(currentPage ?? 0));
    setError("");
  }, [currentPage, total]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const commit = useCallback(
    async (raw) => {
      clearTimeout(timer.current);
      const trimmed = String(raw ?? "").trim();
      if (trimmed === "") {
        setValue(String(currentPage ?? 0));
        setError("");
        setEditing(false);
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
      if (page === (Number(currentPage) || 0)) {
        setEditing(false);
        return;
      }
      setSaving(true);
      try {
        const result = await onChange({ currentPage: page, totalPages: total });
        if (result?.ok) {
          showToast({ type: "success", message: "Reading progress saved." });
        } else {
          setValue(String(currentPage ?? 0));
          showToast({
            type: "danger",
            message: result?.message || "Could not save reading progress.",
          });
        }
      } catch (err) {
        setValue(String(currentPage ?? 0));
        showToast({
          type: "danger",
          message: err?.message || "Could not save reading progress.",
        });
      } finally {
        setSaving(false);
        setEditing(false);
      }
    },
    [currentPage, total, onChange, showToast],
  );

  commitRef.current = commit;

  const handleChange = (event) => {
    const next = event.target.value.replace(/\D/g, "").slice(0, 7);
    setValue(next);
    setError("");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => commitRef.current(next), SAVE_DEBOUNCE_MS);
  };

  // Leaving the field closes it back to the read-only label, saving the value
  // immediately instead of waiting out the debounce.
  const handleBlur = () => {
    if (saving) return;
    clearTimeout(timer.current);
    commitRef.current(value);
  };

  const startEdit = () => {
    if (editing || saving) return;
    setEditing(true);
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
        <div className='flex shrink-0 items-center gap-1'>
          {saving && (
            <ion-icon
              name='sync-outline'
              className='animate-spin text-lg text-dr-accent'
              aria-hidden='true'
            />
          )}
          <div className='w-32'>
            {editing ? (
              <Input
                type='text'
                inputMode='numeric'
                pattern='[0-9]*'
                autoComplete='off'
                autoFocus
                maxLength={7}
                value={value}
                onChange={handleChange}
                onBlur={handleBlur}
                disabled={saving}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    clearTimeout(timer.current);
                    commitRef.current(value);
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    clearTimeout(timer.current);
                    setValue(String(currentPage ?? 0));
                    setError("");
                    setEditing(false);
                  }
                }}
                aria-label='Current page'
                className='text-center'
              />
            ) : (
              <button
                type='button'
                onClick={startEdit}
                aria-label={`Reading progress ${current} of ${total ?? "unknown"} pages. Click to edit`}
                title='Edit current page'
                className='w-full text-center tabular-nums text-dr-text opacity-60 outline-none transition-colors hover:text-dr-accent hover:opacity-100 focus-visible:underline focus-visible:underline-offset-4 focus-visible:text-dr-accent focus-visible:opacity-100'
              >
                {label}
              </button>
            )}
          </div>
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