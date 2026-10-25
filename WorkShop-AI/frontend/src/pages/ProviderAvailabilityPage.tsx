import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatLocale } from "../i18n";
import { providerApi } from "../api/provider";
import type { Availability, ProviderProfile } from "../types/api";
import { userMessageText, type UserMessage } from "../utils/errors";
import {
  availabilityTimezone,
  deviceTimezone,
  formatTimeRangeInZone,
  providerTimezoneOptions,
  weekdayName,
} from "../utils/timezone";
// Index matches Date#getDay and the API's dayOfWeek (0 = Sunday).
const days = [0, 1, 2, 3, 4, 5, 6];
// Calendar columns start on Monday.
const calendarWeekdays = [1, 2, 3, 4, 5, 6, 0];
type Row = { enabled: boolean; start: string; end: string; id?: string };

const toDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const formatDate = (dateKey: string) =>
  new Intl.DateTimeFormat(formatLocale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${dateKey}T12:00:00`));

export function ProviderAvailabilityPage({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation();
  const [provider, setProvider] = useState<ProviderProfile | null>(null),
    [rows, setRows] = useState<Row[]>(
      days.map(() => ({ enabled: false, start: "09:00", end: "17:00" })),
    ),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState<UserMessage | null>(null),
    [error, setError] = useState<UserMessage | null>(null);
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
      .catch((e) => setError({ error: e }));
  useEffect(() => {
    void load();
  }, []);
  const save = async () => {
    if (!provider) return;
    setBusy(true);
    setError(null);
    try {
      const timezoneChanged = scheduleTimezone !== savedTimezone;
      const changedRows = rows
        .map((row, index) => ({ row, index }))
        .filter(({ row, index }) => {
          const saved = savedRows[index];
          return !saved || row.enabled !== saved.enabled || row.start !== saved.start || row.end !== saved.end || (timezoneChanged && !!row.id);
        });
      if (!changedRows.length && !timezoneChanged) {
        setMessage({ key: "providerWorkspace.availability.upToDate" });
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
      setMessage({ key: "providerWorkspace.availability.saved" });
    } catch (e) {
      setError({ error: e });
    } finally {
      setBusy(false);
    }
  };
  const update = (i: number, p: Partial<Row>) =>
    setRows(rows.map((r, x) => (x === i ? { ...r, ...p } : r)));
  const addException = async () => {
    if (!provider || !exceptionForm.date) {
      setError({ key: "providerWorkspace.availability.chooseDate" });
      return;
    }
    if (scheduleTimezone !== savedTimezone) {
      setError({ key: "providerWorkspace.availability.saveTimezoneFirst" });
      return;
    }
    if (exceptionForm.end <= exceptionForm.start) {
      setError({ key: "providerWorkspace.availability.endAfterStart" });
      return;
    }
    setBusy(true);
    setError(null);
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
      setMessage({ key: "providerWorkspace.availability.exceptionAdded" });
      setExceptionForm({
        date: "",
        start: "09:00",
        end: "17:00",
        isAvailable: "false",
      });
    } catch (e) {
      setError({ error: e });
    } finally {
      setBusy(false);
    }
  };
  const removeException = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await providerApi.deleteAvailability(id);
      setExceptions((current) => current.filter((item) => item.id !== id));
      setMessage({ key: "providerWorkspace.availability.exceptionRemoved" });
    } catch (e) {
      setError({ error: e });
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
            <p className="business-kicker">{t("providerWorkspace.availability.kicker")}</p>
            <h1>{t("providerWorkspace.availability.title")}</h1>
            <p>{t("providerWorkspace.availability.intro")}</p>
          </div>
          <button className="primary" onClick={save} disabled={busy}>
            {busy ? t("providerWorkspace.common.saving") : t("providerWorkspace.availability.save")}
          </button>
        </section>
        {error && <p className="error">{userMessageText(error)}</p>}
        {message && <p className="success">{userMessageText(message)}</p>}
        <section className="business-card">
          <div className="card-heading">
            <div>
              <h2>{t("providerWorkspace.availability.regularTitle")}</h2>
              <p>{t("providerWorkspace.availability.regularIntro", { timezone: scheduleTimezone })}</p>
            </div>
            <label className="timezone-field">
              <span>{t("providerWorkspace.availability.timezoneLabel")}</span>
              <select
                aria-label={t("providerWorkspace.availability.timezoneLabel")}
                value={scheduleTimezone}
                disabled={busy}
                onChange={(event) => setScheduleTimezone(event.target.value)}
              >
                {selectableTimezones.map((timezone) => (
                  <option key={timezone} value={timezone}>{timezone}</option>
                ))}
              </select>
              <small>{t("providerWorkspace.availability.timezoneHint")}</small>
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
                  <strong>{weekdayName(days[i], "long")}</strong>
                </label>
                {r.enabled ? (
                  <div className="time-range">
                    <input
                      aria-label={t("providerWorkspace.availability.dayStart", { day: weekdayName(days[i], "long") })}
                      type="time"
                      value={r.start}
                      onChange={(e) => update(i, { start: e.target.value })}
                    />
                    <span>{t("providerWorkspace.availability.to")}</span>
                    <input
                      aria-label={t("providerWorkspace.availability.dayEnd", { day: weekdayName(days[i], "long") })}
                      type="time"
                      value={r.end}
                      onChange={(e) => update(i, { end: e.target.value })}
                    />
                  </div>
                ) : (
                  <span className="unavailable">{t("providerWorkspace.common.unavailable")}</span>
                )}
              </div>
            ))}
          </div>
        </section>
        <section className="business-card">
          <div className="card-heading availability-heading">
            <div>
              <p className="business-kicker">{t("providerWorkspace.availability.calendarKicker")}</p>
              <h2>{t("providerWorkspace.availability.calendarTitle")}</h2>
              <p>{t("providerWorkspace.availability.calendarIntro")}</p>
            </div>
            <div className="calendar-legend" aria-label={t("providerWorkspace.availability.legendLabel")}>
              <span><i className="available" />{t("providerWorkspace.common.available")}</span>
              <span><i className="unavailable" />{t("providerWorkspace.common.unavailable")}</span>
            </div>
          </div>
          <div className="availability-calendar-layout">
            <div className="availability-calendar">
              <div className="calendar-toolbar">
                <button
                  type="button"
                  className="calendar-arrow"
                  aria-label={t("providerWorkspace.availability.previousMonth")}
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
                  {calendarMonth.toLocaleDateString(formatLocale(), {
                    month: "long",
                    year: "numeric",
                  })}
                </strong>
                <button
                  type="button"
                  className="calendar-arrow"
                  aria-label={t("providerWorkspace.availability.nextMonth")}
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
                {calendarWeekdays.map((day) => (
                  <span key={day}>{weekdayName(day, "short")}</span>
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
                      aria-label={t("providerWorkspace.availability.dateStatus", {
                        date: formatDate(key),
                        status: status === "available"
                          ? t("providerWorkspace.availability.statusAvailable")
                          : t("providerWorkspace.availability.statusUnavailable"),
                      })}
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
              <p className="business-kicker">{t("providerWorkspace.availability.selectedDate")}</p>
              <h3>{formatDate(selectedDate)}</h3>
              {selectedSchedule.length ? (
                <ul>
                  {selectedSchedule.map((slot) => (
                    <li key={slot.id}>
                      <div>
                        <strong>{slot.start}–{slot.end}</strong>
                        <span>{slot.exception ? t("providerWorkspace.availability.dateRule") : t("providerWorkspace.availability.regularHours")} · {scheduleTimezone}</span>
                        {viewingTimezone !== scheduleTimezone && (
                          <span className="device-time">
                            {t("providerWorkspace.availability.deviceTime")} · {formatTimeRangeInZone(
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
                        {slot.available ? t("providerWorkspace.common.available") : t("providerWorkspace.common.unavailable")}
                      </b>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="selected-day-empty">
                  <strong>{t("providerWorkspace.common.unavailable")}</strong>
                  <span>{t("providerWorkspace.availability.noHoursForDate")}</span>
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
                {t("providerWorkspace.availability.editDate")}
              </button>
              <p className="booking-note">{t("providerWorkspace.availability.bookingNote")}</p>
            </aside>
          </div>
        </section>
        <section className="business-card" id="availability-exceptions">
          <div className="card-heading">
            <div>
              <p className="business-kicker">{t("providerWorkspace.availability.exceptionsKicker")}</p>
              <h2>{t("providerWorkspace.availability.exceptionsTitle")}</h2>
              <p>{t("providerWorkspace.availability.exceptionsIntro")}</p>
            </div>
          </div>
          <div className="exception-form">
            <label>
              {t("providerWorkspace.availability.date")}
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
              {t("providerWorkspace.availability.start")}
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
              {t("providerWorkspace.availability.end")}
              <input
                type="time"
                value={exceptionForm.end}
                onChange={(e) =>
                  setExceptionForm({ ...exceptionForm, end: e.target.value })
                }
              />
            </label>
            <label>
              {t("providerWorkspace.availability.status")}
              <select
                value={exceptionForm.isAvailable}
                onChange={(e) =>
                  setExceptionForm({
                    ...exceptionForm,
                    isAvailable: e.target.value,
                  })
                }
              >
                <option value="false">{t("providerWorkspace.common.unavailable")}</option>
                <option value="true">{t("providerWorkspace.common.available")}</option>
              </select>
            </label>
            <button
              type="button"
              className="secondary"
              onClick={addException}
              disabled={busy}
            >
              {t("providerWorkspace.availability.addException")}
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
                      {item.isAvailable ? t("providerWorkspace.common.available") : t("providerWorkspace.common.unavailable")}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="text-danger"
                    onClick={() => removeException(item.id)}
                    disabled={busy}
                  >
                    {t("providerWorkspace.common.remove")}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-copy">{t("providerWorkspace.availability.noExceptions")}</p>
          )}
        </section>
      </div>
    </section>
  );
}
