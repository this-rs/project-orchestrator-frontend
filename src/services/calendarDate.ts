/** HTML calendar inputs emit YYYY-MM-DD. Persist that day at midnight UTC;
 * never reinterpret it in the local timezone. Preserve existing timestamps. */
export const calendarInstant = (value: string | undefined) =>
  value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value
