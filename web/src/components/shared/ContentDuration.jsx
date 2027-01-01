/* eslint-disable react/prop-types */
import { ContentProgress } from "./ContentProgress";

function formatContentDuration(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  if (minutes < 60) return `${Math.min(59, Math.max(1, Math.round(minutes)))} min`;
  return `${Number((minutes / 60).toFixed(1))}h`;
}

export function ContentDuration({ minutes, estimated = false }) {
  const duration = formatContentDuration(minutes);
  return <span className='ml-auto shrink-0 text-xs tabular-nums text-dr-text opacity-70' title={duration ? `${estimated ? "Estimated reading time" : "Audio duration"}: ${duration}` : "Duration unavailable"} aria-label={duration ? `${estimated ? "Estimated reading time" : "Audio duration"}: ${duration}` : "Duration unavailable"}>{duration || "—"}</span>;
}

export function AudibleDuration({ durationSeconds }) {
  return <ContentDuration minutes={Number.isFinite(durationSeconds) ? durationSeconds / 60 : null} />;
}

export function AudibleProgress({ durationSeconds, positionSeconds = 0, completed = false }) {
  const duration = Number.isFinite(durationSeconds) ? durationSeconds : 0;
  const percent = completed
    ? 100
    : duration > 0
      ? Math.round((Math.max(0, Math.min(positionSeconds, duration)) * 100) / duration)
      : 0;
  return <ContentProgress label='Listening progress' percent={percent} />;
}