// These are already IST calendar days. Keep them independent of the device timezone.
const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function displayDate(day: string, relativeTo?: string) {
  const label = shortDate.format(new Date(day));
  return day.slice(0, 4) === relativeTo?.slice(0, 4) ? label : `${label} ${day.slice(0, 4)}`;
}

export function displayRange(start: string, end: string) {
  return start === end ? displayDate(start) : `${displayDate(start, end)} – ${displayDate(end)}`;
}
