import { useEffect, useMemo, useState } from "react";
import { providerApi } from "../api/provider";
import type { Availability, ProviderProfile } from "../types/api";
import { messageForError } from "../utils/errors";
import {
  availabilityTimezone,
  deviceTimezone,
  formatTimeRangeInZone,
  providerTimezoneOptions,
} from "../utils/timezone";
const days = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
type Row = { enabled: boolean; start: string; end: string; id?: string };

const toDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const formatDate = (dateKey: string) =>
  new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${dateKey}T12:00:00`));

export function ProviderAvailabilityPage({ embedded = false }: { embedded?: boolean }) {
  const [provider, setProvider] = useState<ProviderProfile | null>(null),
    [rows, setRows] = useState<Row[]>(
      days.map(() => ({ enabled: false, start: "09:00", end: "17:00" })),
    ),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [savedRows, setSavedRows] = useState<Row[]>(
    days.map(() => ({ enabled: false, start: "09:00", end: "17:00" })),
  );
  const [scheduleTimezone, setScheduleTimezone] = useState(deviceTimezone);
  const [savedTimezone, setSavedTimezone] = useState(deviceTimezone);
  const [exceptions, setExceptions] = useState<Availability[]>([]);
  const [exceptionForm, setExceptionForm] = useState({
    date: "",
    start: "09:00",
    end: "17:00",
    isAvailable: "false",
  });
  const today = useMemo(() => new Date(), []);
  const viewingTimezone = useMemo(deviceTimezone, []);
  const [calendarMonth, setCalendarMonth] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  );
  const [selectedDate, setSelectedDate] = useState(() => toDateKey(today));

  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstMondayOffset = (new Date(year, month, 1).getDay() + 6) % 7;
    const start = new Date(year, month, 1 - firstMondayOffset);
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return date;
    });
  }, [calendarMonth]);

  const selectedSchedule = useMemo(() => {
    const dayOfWeek = new Date(`${selectedDate}T12:00:00`).getDay();
    const dateExceptions = exceptions.filter(
      (item) =>
        (!item.validFrom || item.validFrom <= selectedDate) &&
        (!item.validUntil || item.validUntil >= selectedDate) &&
        item.dayOfWeek === dayOfWeek,
    );
    if (dateExceptions.length) {
      return dateExceptions.map((item) => ({
        id: item.id,
        start: item.startTime.slice(0, 5),
        end: item.endTime.slice(0, 5),
        available: item.isAvailable,
        exception: true,
      }));
    }
    const regular = rows[dayOfWeek];
    return regular?.enabled
      ? [
          {
            id: `weekly-${dayOfWeek}`,
            start: regular.start,
            end: regular.end,
            available: true,
            exception: false,
          },
        ]
      : [];
  }, [exceptions, rows, selectedDate]);

  const statusForDate = (date: Date) => {
    const key = toDateKey(date);
    const dayOfWeek = date.getDay();
    const dateExceptions = exceptions.filter(
      (item) =>
        (!item.validFrom || item.validFrom <= key) &&
        (!item.validUntil || item.validUntil >= key) &&
        item.dayOfWeek === dayOfWeek,
    );
    if (dateExceptions.length) {
      return dateExceptions.some((item) => item.isAvailable)
        ? "available"
        : "unavailable";
    }
    return rows[dayOfWeek]?.enabled ? "available" : "unavailable";
  };
  const load = () =>
    providerApi
      .getCurrent()
      .then(async ({ provider: p }) => {
        setProvider(p);
        const r = await providerApi.listAvailability(p.id);
        const loadedTimezone = availabilityTimezone(r.availability);
        const weekly = r.availability.filter(
          (item) => !item.validFrom && !item.validUntil,
        );
        setExceptions(
          r.availability
            .filter((item) => item.validFrom || item.validUntil)
            .sort((a, b) =>
              (a.validFrom || "").localeCompare(b.validFrom || ""),
            ),
        );
        const nextRows = days.map((_, i) => {
            const a = weekly.find((x) => x.dayOfWeek === i);
            return a
              ? {
                  enabled: a.isAvailable,
                  start: a.startTime.slice(0, 5),
                  end: a.endTime.slice(0, 5),
                  id: a.id,
                }
              : { enabled: false, start: "09:00", end: "17:00" };
          });
        setRows(nextRows);
        setSavedRows(nextRows);
        setScheduleTimezone(loadedTimezone);
        setSavedTimezone(loadedTimezone);
      })
      .catch((e) => setError(messageForError(e)));
  useEffect(() => {
    void load();
  }, []);
  const save = async () => {
    if (!provider) return;
    setBusy(true);
    setError("");
    try {
      const timezoneChanged = scheduleTimezone !== savedTimezone;
      const changedRows = rows
        .map((row, index) => ({ row, index }))
        .filter(({ row, index }) => {
          const saved = savedRows[index];
          return !saved || row.enabled !== saved.enabled || row.start !== saved.start || row.end !== saved.end || (timezoneChanged && !!row.id);
        });
      if (!changedRows.length && !timezoneChanged) {
        setMessage("Working hours are already up to date.");
        return;
      }
      const saved = await Promise.all(
        changedRows.map(({ row, index }) =>
          row.id
            ? providerApi.updateAvailability(row.id, {
                dayOfWeek: index,
                startTime: row.start,
                endTime: row.end,
                timezone: scheduleTimezone,
                isAvailable: row.enabled,
              })
            : row.enabled
              ? providerApi.createAvailability(provider.id, {
                  dayOfWeek: index,
                  startTime: row.start,
                  endTime: row.end,
                  timezone: scheduleTimezone,
                  isAvailable: true,
                })
              : Promise.resolve(null),
        ),
      );
      if (timezoneChanged) {
        await Promise.all(
          exceptions.map((item) =>
            providerApi.updateAvailability(item.id, {
              timezone: scheduleTimezone,
            }),
          ),
        );
      }
      const nextRows = rows.map((row) => ({ ...row }));
      changedRows.forEach(({ index }, resultIndex) => {
        const result = saved[resultIndex];
        if (result) nextRows[index].id = result.availability.id;
      });
      setRows(nextRows);
      setSavedRows(nextRows);
      setExceptions((current) =>
        current.map((item) => ({ ...item, timezone: scheduleTimezone })),
      );
      setSavedTimezone(scheduleTimezone);
      setMessage("Working hours and time zone saved.");
    } catch (e) {
      setError(messageForError(e));
    } finally {
      setBusy(false);
    }
  };
  const update = (i: number, p: Partial<Row>) =>
    setRows(rows.map((r, x) => (x === i ? { ...r, ...p } : r)));
  const addException = async () => {
    if (!provider || !exceptionForm.date) {
      setError("Choose a date for this availability exception.");
      return;
    }
    if (scheduleTimezone !== savedTimezone) {
      setError("Save the schedule time zone before adding a date-specific rule.");
      return;
    }
    if (exceptionForm.end <= exceptionForm.start) {
      setError("End time must be later than start time.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { availability } = await providerApi.createAvailability(provider.id, {
        dayOfWeek: new Date(`${exceptionForm.date}T12:00:00`).getDay(),
        startTime: exceptionForm.start,
        endTime: exceptionForm.end,
        timezone: scheduleTimezone,
        validFrom: exceptionForm.date,
        validUntil: exceptionForm.date,
        isAvailable: exceptionForm.isAvailable === "true",
      });
      setExceptions((current) => [...current, availability].sort((a, b) =>
        (a.validFrom || "").localeCompare(b.validFrom || ""),
      ));
      setMessage("Date-specific availability added.");
      setExceptionForm({
        date: "",
        start: "09:00",
        end: "17:00",
        isAvailable: "false",
      });
    } catch (e) {
      setError(messageForError(e));
    } finally {
      setBusy(false);
    }
  };
  const removeException = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      await providerApi.deleteAvailability(id);
      setExceptions((current) => current.filter((item) => item.id !== id));
      setMessage("Availability exception removed.");
    } catch (e) {
      setError(messageForError(e));
    } finally {
      setBusy(false);
    }
  };
  const selectableTimezones = providerTimezoneOptions.includes(scheduleTimezone)
    ? providerTimezoneOptions
    : [scheduleTimezone, ...providerTimezoneOptions];
  return (
    <section id={embedded ? 'availability' : undefined} className={embedded ? 'provider-account-section' : 'business-page'}>
      <div className="business-shell">
        <section className="page-title-row">
          <div>
            <p className="business-kicker">Schedule</p>
            <h1>Working hours &amp; availability</h1>
            <p>
              Set your regular weekly hours and show customers when you are
              available.
            </p>
          </div>
          <button className="primary" onClick={save} disabled={busy}>
            {busy ? "Saving…" : "Save schedule"}
          </button>
        </section>
        {error && <p className="error">{error}</p>}
        {message && <p className="success">{message}</p>}
        <section className="business-card">
          <div className="card-heading">
            <div>
              <h2>Regular working hours</h2>
              <p>These repeat every week in {scheduleTimezone} time.</p>
            </div>
            <label className="timezone-field">
              <span>Schedule time zone</span>
              <select
                aria-label="Schedule time zone"
                value={scheduleTimezone}
                disabled={busy}
                onChange={(event) => setScheduleTimezone(event.target.value)}
              >
                {selectableTimezones.map((timezone) => (
                  <option key={timezone} value={timezone}>{timezone}</option>
                ))}
              </select>
              <small>Existing weekly hours and date-specific rules use this zone.</small>
            </label>
          </div>
          <div className="hours-list">
            {rows.map((r, i) => (
              <div key={days[i]} className={!r.enabled ? "disabled-row" : ""}>
                <label className="switch-line">
                  <input
                    type="checkbox"
                    checked={r.enabled}
                    onChange={(e) => update(i, { enabled: e.target.checked })}
                  />
                  <strong>{days[i]}</strong>
                </label>
                {r.enabled ? (
                  <div className="time-range">
                    <input
                      aria-label={`${days[i]} start`}
                      type="time"
                      value={r.start}
                      onChange={(e) => update(i, { start: e.target.value })}
                    />
                    <span>to</span>
                    <input
                      aria-label={`${days[i]} end`}
                      type="time"
                      value={r.end}
                      onChange={(e) => update(i, { end: e.target.value })}
                    />
                  </div>
                ) : (
                  <span className="unavailable">Unavailable</span>
                )}
              </div>
            ))}
          </div>
        </section>
        <section className="business-card">
          <div className="card-heading availability-heading">
            <div>
              <p className="business-kicker">Calendar</p>
              <h2>Availability by date</h2>
              <p>
                Select a date to see whether customers can request a booking.
              </p>
            </div>
            <div className="calendar-legend" aria-label="Calendar legend">
              <span><i className="available" />Available</span>
              <span><i className="unavailable" />Unavailable</span>
            </div>
          </div>
          <div className="availability-calendar-layout">
            <div className="availability-calendar">
              <div className="calendar-toolbar">
                <button
                  type="button"
                  className="calendar-arrow"
                  aria-label="Previous month"
                  onClick={() =>
                    setCalendarMonth(
                      new Date(
                        calendarMonth.getFullYear(),
                        calendarMonth.getMonth() - 1,
                        1,
                      ),
                    )
                  }
                >
                  ←
                </button>
                <strong>
                  {calendarMonth.toLocaleDateString("en-GB", {
                    month: "long",
                    year: "numeric",
                  })}
                </strong>
                <button
                  type="button"
                  className="calendar-arrow"
                  aria-label="Next month"
                  onClick={() =>
                    setCalendarMonth(
                      new Date(
                        calendarMonth.getFullYear(),
                        calendarMonth.getMonth() + 1,
                        1,
                      ),
                    )
                  }
                >
                  →
                </button>
              </div>
              <div className="calendar-weekdays" aria-hidden="true">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => (
                  <span key={day}>{day}</span>
                ))}
              </div>
              <div className="calendar-grid">
                {calendarDays.map((date) => {
                  const key = toDateKey(date);
                  const status = statusForDate(date);
                  return (
                    <button
                      type="button"
                      key={key}
                      className={`${date.getMonth() !== calendarMonth.getMonth() ? "outside-month" : ""} ${key === selectedDate ? "selected" : ""}`}
                      onClick={() => setSelectedDate(key)}
                      aria-label={`${formatDate(key)}, ${status}`}
                      aria-pressed={key === selectedDate}
                    >
                      <span>{date.getDate()}</span>
                      <i className={status} />
                    </button>
                  );
                })}
              </div>
            </div>
            <aside className="selected-day-panel">
              <p className="business-kicker">Selected date</p>
              <h3>{formatDate(selectedDate)}</h3>
              {selectedSchedule.length ? (
                <ul>
                  {selectedSchedule.map((slot) => (
                    <li key={slot.id}>
                      <div>
                        <strong>{slot.start}–{slot.end}</strong>
                        <span>{slot.exception ? "Date-specific rule" : "Regular hours"} · {scheduleTimezone}</span>
                        {viewingTimezone !== scheduleTimezone && (
                          <span className="device-time">
                            Your device time · {formatTimeRangeInZone(
                              selectedDate,
                              slot.start,
                              slot.end,
                              scheduleTimezone,
                              viewingTimezone,
                            )} · {viewingTimezone}
                          </span>
                        )}
                      </div>
                      <b className={slot.available ? "available" : "unavailable"}>
                        {slot.available ? "Available" : "Unavailable"}
                      </b>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="selected-day-empty">
                  <strong>Unavailable</strong>
                  <span>No working hours are set for this date.</span>
                </div>
              )}
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setExceptionForm({ ...exceptionForm, date: selectedDate });
                  document.getElementById("availability-exceptions")?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                Edit this date
              </button>
              <p className="booking-note">
                Confirmed bookings will appear as Booked after the booking
                system is connected.
              </p>
            </aside>
          </div>
        </section>
        <section className="business-card" id="availability-exceptions">
          <div className="card-heading">
            <div>
              <p className="business-kicker">Specific dates</p>
              <h2>Availability exceptions</h2>
              <p>Override your regular hours for a specific date.</p>
            </div>
          </div>
          <div className="exception-form">
            <label>
              Date
              <input
                type="date"
                value={exceptionForm.date}
                onChange={(e) =>
                  setExceptionForm({
                    ...exceptionForm,
                    date: e.target.value,
                  })
                }
              />
            </label>
            <label>
              Start
              <input
                type="time"
                value={exceptionForm.start}
                onChange={(e) =>
                  setExceptionForm({
                    ...exceptionForm,
                    start: e.target.value,
                  })
                }
              />
            </label>
            <label>
              End
              <input
                type="time"
                value={exceptionForm.end}
                onChange={(e) =>
                  setExceptionForm({ ...exceptionForm, end: e.target.value })
                }
              />
            </label>
            <label>
              Status
              <select
                value={exceptionForm.isAvailable}
                onChange={(e) =>
                  setExceptionForm({
                    ...exceptionForm,
                    isAvailable: e.target.value,
                  })
                }
              >
                <option value="false">Unavailable</option>
                <option value="true">Available</option>
              </select>
            </label>
            <button
              type="button"
              className="secondary"
              onClick={addException}
              disabled={busy}
            >
              ＋ Add exception
            </button>
          </div>
          {exceptions.length ? (
            <ul className="exception-list">
              {exceptions.map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>
                      {item.validFrom} · {item.startTime.slice(0, 5)}–
                      {item.endTime.slice(0, 5)}
                    </strong>
                    <span>
                      {item.isAvailable ? "Available" : "Unavailable"}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="text-danger"
                    onClick={() => removeException(item.id)}
                    disabled={busy}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-copy">No date-specific exceptions added.</p>
          )}
        </section>
      </div>
    </section>
  );
}
