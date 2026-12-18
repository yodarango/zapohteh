/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { API_BASE } from "@constants";
import { authHeaders } from "@utils";

function formatContentDuration(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  if (minutes < 60) return `${Math.min(59, Math.max(1, Math.round(minutes)))} min`;
  return `${Number((minutes / 60).toFixed(1))}h`;
}

export function ContentDuration({ minutes, estimated = false }) {
  const duration = formatContentDuration(minutes);
  return <span className='ml-auto shrink-0 text-xs tabular-nums text-dr-text opacity-70' title={duration ? `${estimated ? "Estimated reading time" : "Audio duration"}: ${duration}` : "Duration unavailable"} aria-label={duration ? `${estimated ? "Estimated reading time" : "Audio duration"}: ${duration}` : "Duration unavailable"}>{duration || "—"}</span>;
}

export function AudibleDuration({ id }) {
  const [seconds, setSeconds] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    setSeconds(null);
    fetch(`${API_BASE}/audibles/${id}/duration`, { headers: authHeaders(), signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (response.ok && result.success && Number.isFinite(result.data?.durationSeconds)) setSeconds(result.data.durationSeconds);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [id]);
  return <ContentDuration minutes={seconds === null ? null : seconds / 60} />;
}