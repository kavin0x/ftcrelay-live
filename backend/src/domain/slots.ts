export type Window = { weekday: number; startMinute: number; endMinute: number };
export type ExceptionDay = {
  day: string;
  available: boolean;
  startMinute: number | null;
  endMinute: number | null;
};
export type Interval = { start: Date; end: Date };

export function zonedParts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday ?? "");
  return {
    weekday,
    minute: Number(parts.hour) * 60 + Number(parts.minute),
    day: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

/** Open starts inside weekly rules, skipping exceptions and existing bookings. */
export function openSlots(input: {
  rules: Window[];
  exceptions: ExceptionDay[];
  busy: Interval[];
  timeZone: string;
  rangeStart: Date;
  rangeEnd: Date;
  durationMinutes: number;
  minNoticeMs: number;
  now: Date;
  stepMinutes?: number;
}): Date[] {
  const step = (input.stepMinutes ?? 30) * 60_000;
  const duration = input.durationMinutes * 60_000;
  if (duration <= 0 || step <= 0) return [];
  const earliest = input.now.getTime() + input.minNoticeMs;
  const out: Date[] = [];
  for (let t = input.rangeStart.getTime(); t + duration <= input.rangeEnd.getTime(); t += step) {
    if (t < earliest) continue;
    const start = new Date(t);
    const end = new Date(t + duration);
    const open = zonedParts(start, input.timeZone);
    const close = zonedParts(new Date(end.getTime() - 60_000), input.timeZone);
    if (open.day !== close.day || open.weekday < 0) continue;
    const dayOff = input.exceptions.find((row) => row.day === open.day);
    if (dayOff && !dayOff.available) continue;
    const windows =
      dayOff?.available && dayOff.startMinute != null && dayOff.endMinute != null
        ? [{ startMinute: dayOff.startMinute, endMinute: dayOff.endMinute }]
        : input.rules.filter((rule) => rule.weekday === open.weekday);
    const fits = windows.some((rule) => open.minute >= rule.startMinute && close.minute < rule.endMinute);
    if (!fits) continue;
    const clash = input.busy.some((row) => row.start.getTime() < end.getTime() && row.end.getTime() > start.getTime());
    if (clash) continue;
    out.push(start);
  }
  return out;
}
