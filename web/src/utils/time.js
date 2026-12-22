/*************************************************************************
 * Convert UTC date to local browser time with custom formatting
 * ***********************************************************************
 */
export function formatLocalTime(utcDateString) {
  if (!utcDateString) return "";

  const date = new Date(utcDateString);
  const year = date.getFullYear();

  // Full month name, e.g. "July"
  const month = date.toLocaleDateString("en-US", { month: "long" });

  // Day without ordinal suffix, e.g. "15"
  const day = date.getDate();

  // Time in 12-hour format with AM/PM, e.g. "8:01PM"
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const period = hours >= 12 ? "PM" : "AM";
  const displayHours = hours % 12 || 12;
  const displayMinutes = minutes.toString().padStart(2, "0");

  // Format: "July 15, 2026 @8:01PM"
  return `${month} ${day}, ${year} @${displayHours}:${displayMinutes}${period}`;
}

const ordinalSuffix = (day) => {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return "th";
  return { 1: "st", 2: "nd", 3: "rd" }[day % 10] || "th";
};

/*************************************************************************
 * Format a UTC task timestamp for the creation queue, e.g.
 * "Dec 22nd, 2026 @ 05:33pm". Backend "YYYY-MM-DD HH:MM:SS[.ffffff]"
 * strings are treated as UTC; strings with an explicit zone keep it.
 * ***********************************************************************/
export function formatTaskDateTime(value) {
  if (!value) return "";

  const iso = String(value).trim().replace(" ", "T").replace(/\.\d+/, "");
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}Z`;
  const date = new Date(zoned);
  if (Number.isNaN(date.getTime())) return "";

  const month = date.toLocaleDateString("en-US", { month: "short" });
  const day = date.getDate();
  const year = date.getFullYear();
  const hours = date.getHours();
  const period = hours >= 12 ? "pm" : "am";
  const displayHours = String(hours % 12 || 12).padStart(2, "0");
  const displayMinutes = String(date.getMinutes()).padStart(2, "0");

  // Format: "Dec 22nd, 2026 @ 05:33pm"
  return `${month} ${day}${ordinalSuffix(day)}, ${year} @ ${displayHours}:${displayMinutes}${period}`;
}
