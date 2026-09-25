import { describe, expect, it } from "vitest";
import { zonedDateTime } from "./timezone";

describe("zonedDateTime", () => {
  it("converts Sydney wall-clock time using the date's daylight-saving offset", () => {
    expect(
      zonedDateTime("2026-09-29", "14:20", "Australia/Sydney").toISOString(),
    ).toBe("2026-09-29T04:20:00.000Z");
  });

  it("converts Istanbul wall-clock time without applying the device zone", () => {
    expect(
      zonedDateTime("2026-09-29", "14:20", "Europe/Istanbul").toISOString(),
    ).toBe("2026-09-29T11:20:00.000Z");
  });
});
