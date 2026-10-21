import { describe, expect, it } from 'vitest';
import { assistantSchedule } from './assistantSchedule';
import { assistantSchedule as mobileSchedule } from '../../../mobile/src/utils/assistantSchedule';
for (const [name, schedule] of [['Web', assistantSchedule], ['Mobile', mobileSchedule]] as const) {
  describe(`${name} structured schedule contract`, () => {
    it('does not generate context without explicit input', () => expect(schedule('', '', '', '')).toBeNull());
    it('uses the service timezone offset rather than the device timezone', () => {
      expect(schedule('2026-10-18', '10:00', '12:00', 'Europe/Istanbul')).toEqual({ starts_at: '2026-10-18T10:00:00+03:00', ends_at: '2026-10-18T12:00:00+03:00', timezone: 'Europe/Istanbul' });
    });
    it('rejects incomplete changes to an existing interval and ambiguous DST times', () => {
      expect(() => schedule('', '', '', 'Europe/Istanbul', true)).toThrow(/complete/);
      expect(() => schedule('2026-11-01', '01:15', '02:30', 'America/New_York')).toThrow(/twice/);
    });
  });
}
