/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { API_BASE } from "@constants";
import { authHeaders } from "@utils";
import { ContentProgress } from "./ContentProgress";

function formatContentDuration(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  if (minutes < 60) return `${Math.min(59, Math.max(1, Math.round(minutes)))} min`;
  return `${Number((minutes / 60).toFixed(1))}h`;
}

// Cache duration per audible so the card's progress bar and duration label share
// a single probe request instead of issuing duplicate ones.
const audibleDurationCache = new Map();
const audibleDurationPending = new Map();

export function useAudibleDuration(id) {
  const [seconds, setSeconds] = useState(() => (id == null ? null : audibleDurationCache.get(String(id)) ?? null));
  useEffect(() => {
    if (id == null) { setSeconds(null); return undefined; }
    const key = String(id);
    if (audibleDurationCache.has(key)) { setSeconds(audibleDurationCache.get(key)); return undefined; }
    let active = true;
    let request = audibleDurationPending.get(key);
    if (!request) {
      request = fetch(`${API_BASE}/audibles/${id}/duration`, { headers: authHeaders() })
        .then(async (response) => {
          const result = await response.json();
          if (response.ok && result.success && Number.isFinite(result.data?.durationSeconds)) {
            audibleDurationCache.set(key, result.data.durationSeconds);
            return result.data.durationSeconds;
          }
          return null;
        })
        .catch(() => null)
        .finally(() => { audibleDurationPending.delete(key); });
      audibleDurationPending.set(key, request);
    }
    request.then((value) => { if (active && value !== null) setSeconds(value); });
    return () => { active = false; };
  }, [id]);
  return seconds;
}

export function ContentDuration({ minutes, estimated = false }) {
  const duration = formatContentDuration(minutes);
  return <span className='ml-auto shrink-0 text-xs tabular-nums text-dr-text opacity-70' title={duration ? `${estimated ? "Estimated reading time" : "Audio duration"}: ${duration}` : "Duration unavailable"} aria-label={duration ? `${estimated ? "Estimated reading time" : "Audio duration"}: ${duration}` : "Duration unavailable"}>{duration || "—"}</span>;
}

export function AudibleDuration({ id }) {
  const seconds = useAudibleDuration(id);
  return <ContentDuration minutes={seconds === null ? null : seconds / 60} />;
}

export function AudibleProgress({ id, positionSeconds = 0, completed = false }) {
  const duration = useAudibleDuration(id);
  const percent = completed
    ? 100
    : duration > 0
      ? Math.round((Math.max(0, Math.min(positionSeconds, duration)) * 100) / duration)
      : 0;
  return <ContentProgress label='Listening progress' percent={percent} />;
}