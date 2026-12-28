import moment from 'moment-timezone';
import type { Moment } from 'moment-timezone';

/** Часовой пояс, в котором магазин считает календарные сутки */
export const MOSCOW_TIMEZONE_NAME = 'Europe/Moscow';

/**
 * Возвращает текущий момент в часовом поясе Москвы
 * @returns момент Europe/Moscow
 */
export const getMoscowNow = (): Moment => moment.tz(MOSCOW_TIMEZONE_NAME);

/**
 * Переводит момент в часовой пояс Москвы
 * @param value - дата, ISO-строка или календарная дата
 * @returns тот же момент в Europe/Moscow
 */
export const toMoscowTime = (value: Date | string): Moment => moment(value).tz(MOSCOW_TIMEZONE_NAME);

/**
 * Проверяет, что сегодняшний календарный день Москвы входит в интервал включительно
 * @param start - начало интервала
 * @param end - конец интервала
 * @returns true, если сегодня по Москве внутри интервала
 */
export const isMoscowCalendarDayBetween = (start: Date | string, end: Date | string): boolean => {
  return getMoscowNow().isBetween(toMoscowTime(start), toMoscowTime(end), 'day', '[]');
};

/**
 * Возвращает полночь календарных суток Москвы
 * @param value - момент, ISO или строка даты
 * @param format - шаблон, если value нужно разобрать строго, например YYYY-MM-DD
 * @returns начало этих суток в Europe/Moscow
 */
export const getMoscowDayStart = (value: Date | string, format?: string): Moment => {
  if (format && typeof value === 'string') {
    return moment.tz(value, format, true, MOSCOW_TIMEZONE_NAME).startOf('day');
  }
  return toMoscowTime(value).startOf('day');
};

/**
 * Возвращает начало календарных суток Москвы в ISO
 * @param value - дата или момент
 * @returns ISO полуночи этих суток по Москве
 */
export const getMoscowDayStartIso = (value: Date | string): string => getMoscowDayStart(value).toISOString();

/**
 * Возвращает конец календарных суток Москвы в ISO
 * @param value - дата или момент
 * @returns ISO конца этих суток по Москве
 */
export const getMoscowDayEndIso = (value: Date | string): string => toMoscowTime(value).endOf('day').toISOString();

/**
 * Возвращает полночь завтрашнего дня по Москве
 * @returns начало следующих календарных суток Europe/Moscow
 */
export const getMoscowTomorrowStart = (): Moment => getMoscowNow().add(1, 'day').startOf('day');

/**
 * Форматирует момент календарём Москвы
 * @param value - дата или момент
 * @param format - шаблон moment
 * @returns строка в Europe/Moscow
 */
export const formatMoscowTime = (value: Date | string, format: string): string => toMoscowTime(value).format(format);
