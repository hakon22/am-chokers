import { describe, expect, it } from 'vitest';

import { DateFormatEnum } from '@/utilities/enums/date.format.enum';
import { formatMoscowTime } from '@shared/moscow-time';

const PICKUP_UTC_ISO = '2026-12-28T12:00:00.000Z';
const PICKUP_MOSCOW_DATE_TIME = '28.12.2026 15:00';

describe('formatMoscowTime', () => {
  it('показывает 12:00 UTC как 15:00 по Москве', () => {
    expect(formatMoscowTime(PICKUP_UTC_ISO, DateFormatEnum.DD_MM_YYYY_HH_MM)).toBe(PICKUP_MOSCOW_DATE_TIME);
  });

  it('не зависит от локального пояса процесса', () => {
    const previousTimezone = process.env.TZ;
    process.env.TZ = 'UTC';

    try {
      expect(formatMoscowTime(PICKUP_UTC_ISO, DateFormatEnum.DD_MM_YYYY_HH_MM)).toBe(PICKUP_MOSCOW_DATE_TIME);
    } finally {
      if (previousTimezone) {
        process.env.TZ = previousTimezone;
      } else {
        delete process.env.TZ;
      }
    }
  });
});
