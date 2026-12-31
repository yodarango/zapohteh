import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Debounced auto-save for a small set of editable fields. `change` merges the
 * given changes into a draft and schedules a save; repeated changes reset the
 * debounce. `save` runs the supplied async persist function with the latest
 * snapshot and only clears fields whose values have not changed since. A
 * validation function can reject a snapshot before it is persisted.
 *
 * Pending changes are flushed on unmount so closing the editor does not lose
 * work, and `beforeunload` warns while changes are unsaved or in flight.
 */
export function useAutosave({ value, save, delay = 3000, validate }) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("Saved");
  const [saving, setSaving] = useState(false);

  const draftRef = useRef(value);
  const dirty = useRef(new Set());
  const timer = useRef(null);
  const inFlight = useRef(false);
  const unmounted = useRef(false);
  const saveRef = useRef(null);
  const saveFnRef = useRef(save);
  const validateRef = useRef(validate);

  saveFnRef.current = save;
  validateRef.current = validate;

  const persist = useCallback(async () => {
    clearTimeout(timer.current);
    if (inFlight.current || !dirty.current.size) return;
    const snapshot = { ...draftRef.current };
    const keys = [...dirty.current];
    const invalid = validateRef.current?.(snapshot, keys);
    if (invalid) {
      setError(invalid);
      setStatus("Unsaved changes");
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError("");
    setStatus("Saving…");
    let failed = false;
    try {
      await saveFnRef.current(snapshot, keys);
      keys.forEach((key) => {
        if (draftRef.current[key] === snapshot[key]) dirty.current.delete(key);
      });
      setStatus(dirty.current.size ? "Unsaved changes" : "Saved");
    } catch (err) {
      failed = true;
      setError(`${err.message} Changes have not been saved.`);
      setStatus("Unsaved changes");
    } finally {
      inFlight.current = false;
      setSaving(false);
      if (
        dirty.current.size &&
        (!failed || [...dirty.current].some((key) => draftRef.current[key] !== snapshot[key]))
      ) {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => saveRef.current(), unmounted.current ? 0 : delay);
      }
    }
  }, [delay]);

  saveRef.current = persist;

  const change = useCallback(
    (changes, immediate = false) => {
      draftRef.current = { ...draftRef.current, ...changes };
      setDraft(draftRef.current);
      Object.keys(changes).forEach((key) => dirty.current.add(key));
      setError("");
      setStatus("Unsaved changes");
      clearTimeout(timer.current);
      const wait = immediate ? 0 : delay;
      timer.current = setTimeout(() => saveRef.current(), wait);
    },
    [delay],
  );

  const flush = useCallback(() => saveRef.current(), []);

  useEffect(() => {
    unmounted.current = false;
    const dirtyFields = dirty.current;
    const warn = (event) => {
      if (dirty.current.size || inFlight.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      unmounted.current = true;
      window.removeEventListener("beforeunload", warn);
      clearTimeout(timer.current);
      if (dirtyFields.size && !inFlight.current) saveRef.current();
    };
  }, []);

  return { draft, change, flush, error, status, saving };
}
