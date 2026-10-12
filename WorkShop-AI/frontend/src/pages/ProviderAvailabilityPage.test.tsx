import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { providerApi } from "../api/provider";
import i18n from "../i18n";
import type { Availability } from "../types/api";
import { ProviderAvailabilityPage } from "./ProviderAvailabilityPage";

vi.mock("../api/provider", () => ({
  providerApi: {
    getCurrent: vi.fn(),
    listAvailability: vi.fn(),
    createAvailability: vi.fn(),
    updateAvailability: vi.fn(),
    deleteAvailability: vi.fn(),
  },
}));

const weekly: Availability = {
  id: "weekly-tuesday",
  providerId: "provider-1",
  dayOfWeek: 2,
  startTime: "09:00:00",
  endTime: "17:00:00",
  timezone: "Australia/Sydney",
  validFrom: null,
  validUntil: null,
  isAvailable: true,
};

const exception: Availability = {
  ...weekly,
  id: "exception-tuesday",
  validFrom: "2026-09-29",
  validUntil: "2026-09-29",
  isAvailable: false,
};

beforeEach(() => {
  vi.mocked(providerApi.getCurrent).mockResolvedValue({
    provider: { id: "provider-1" },
  } as never);
  vi.mocked(providerApi.updateAvailability).mockImplementation(
    async (id, payload) => ({ availability: { ...weekly, id, ...payload } }),
  );
});

afterEach(async () => {
  await i18n.changeLanguage("en");
  cleanup();
  vi.clearAllMocks();
});

it("loads the provider zone and applies a changed zone to weekly hours and exceptions", async () => {
  vi.mocked(providerApi.listAvailability).mockResolvedValue({
    availability: [weekly, exception],
    pagination: { page: 1, limit: 50, total: 2, totalPages: 1 },
  });
  render(<ProviderAvailabilityPage />);

  const timezone = await screen.findByRole("combobox", {
    name: "Schedule time zone",
  });
  expect(timezone).toHaveValue("Australia/Sydney");

  await userEvent.selectOptions(timezone, "Europe/Istanbul");
  await userEvent.click(screen.getByRole("button", { name: "Save schedule" }));

  await waitFor(() => {
    expect(providerApi.updateAvailability).toHaveBeenCalledWith(
      "weekly-tuesday",
      expect.objectContaining({ timezone: "Europe/Istanbul" }),
    );
    expect(providerApi.updateAvailability).toHaveBeenCalledWith(
      "exception-tuesday",
      { timezone: "Europe/Istanbul" },
    );
  });
});

it("shows the schedule and weekday names in Turkish", async () => {
  await i18n.changeLanguage("tr");
  vi.mocked(providerApi.listAvailability).mockResolvedValue({
    availability: [weekly],
    pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
  });
  render(<ProviderAvailabilityPage />);

  expect(
    await screen.findByRole("heading", { name: "Çalışma saatleri ve müsaitlik" }),
  ).toBeInTheDocument();
  expect(await screen.findByLabelText("Salı başlangıç")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Programı kaydet" })).toBeInTheDocument();
});

it("shows a validation message in the new language after switching, keeping typed values", async () => {
  vi.mocked(providerApi.listAvailability).mockResolvedValue({
    availability: [weekly],
    pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
  });
  render(<ProviderAvailabilityPage />);

  const date = await screen.findByLabelText("Date");
  fireEvent.change(date, { target: { value: "2026-10-20" } });
  fireEvent.change(screen.getByLabelText("Start"), { target: { value: "18:00" } });
  await userEvent.click(screen.getByRole("button", { name: "＋ Add exception" }));

  expect(screen.getByText("End time must be later than start time.")).toBeInTheDocument();

  await act(() => i18n.changeLanguage("tr"));

  expect(screen.getByText("Bitiş saati başlangıç saatinden sonra olmalıdır.")).toBeInTheDocument();
  expect(screen.queryByText("End time must be later than start time.")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Tarih")).toHaveValue("2026-10-20");
  expect(screen.getByLabelText("Başlangıç")).toHaveValue("18:00");
  expect(providerApi.createAvailability).not.toHaveBeenCalled();
});
