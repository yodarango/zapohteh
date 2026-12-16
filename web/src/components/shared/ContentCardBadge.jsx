/* eslint-disable react/prop-types */
export function ContentCardBadge({ label, className = "" }) {
  return <span className={`absolute z-10 rounded-full bg-white px-3 py-0.5 text-xs font-medium capitalize text-black shadow-sm ${className}`}>{label || "Unclassified"}</span>;
}