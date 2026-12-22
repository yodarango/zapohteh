/* eslint-disable react/prop-types */
// Shared progress bar used by content cards so courses, virtuals, books and
// audibles present their progress consistently.
export function ContentProgress({ label = "Reading progress", percent = 0 }) {
  const value = Math.max(0, Math.min(100, Math.round(Number.isFinite(percent) ? percent : 0)));
  return (
    <div className='mt-2'>
      <div className='mb-1 flex items-center justify-between text-xs text-dr-text-muted'>
        <span>{label}</span>
        <span className='font-semibold tabular-nums'>{value}%</span>
      </div>
      <div role='progressbar' aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}
        className='h-1.5 w-full overflow-hidden rounded-full bg-dr-border'>
        <div className={`h-full rounded-full ${value === 100 ? "bg-dr-success" : "bg-dr-accent"}`} style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}