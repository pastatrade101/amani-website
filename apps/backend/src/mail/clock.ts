/** Injectable time source so the worker's schedules are testable. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

export class FixedClock implements Clock {
  constructor(private t: Date) {}
  now() {
    return new Date(this.t);
  }
  set(t: Date) {
    this.t = t;
  }
  advanceMinutes(m: number) {
    this.t = new Date(this.t.getTime() + m * 60_000);
  }
}

/** UTC calendar date (YYYY-MM-DD) of an instant. */
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/** The business's own time zone (East Africa Time). */
export const BUSINESS_TZ = 'Africa/Dar_es_Salaam';

/** Calendar date (YYYY-MM-DD) of an instant in a time zone. */
export const zonedDate = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
