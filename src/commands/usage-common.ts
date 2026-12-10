// What the GPU, AI models and balance commands share: reading the answers of
// the API (money in micros, in the currency of the balance), finding a thing
// by its ID, the start of it or its name, and the options with amounts.

import { isRecord, type Json } from '../api.js';
import type { OptionName, OptionValues } from '../args.js';
import type { Ctx } from '../context.js';
import { ApiError } from '../errors.js';
import { formatMicros, type MoneyKind, parseAmountMicros } from '../format.js';
import type { MessageKey } from '../i18n/index.js';
import { resolveId } from '../ids.js';
import { optString, usageError } from './common.js';

/** A non-empty string of the answer, or undefined. */
export function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** A finite number of the answer, or undefined. */
export function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** A list of objects of the answer (anything else is an empty list). */
export function records(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/** A sub-object of the answer, or an empty one. */
export function record(value: unknown): Json {
  return isRecord(value) ? value : {};
}

/** An amount in micros in the language of the person and the currency of the balance. */
export function money(
  ctx: Ctx,
  micros: unknown,
  currency: unknown,
  kind: MoneyKind = 'amount',
): string {
  return formatMicros(ctx.lang, num(micros), text(currency), kind);
}

/** A whole number in the language of the person ("131,072"). */
export function count(ctx: Ctx, value: unknown): string {
  const n = num(value);
  return n === undefined ? '-' : new Intl.NumberFormat(ctx.lang).format(n);
}

/**
 * One thing of a list by what the person typed: its whole ID, its name, or
 * the first characters of the ID (at least 4) when only one starts with them.
 * Anything else answers "not found", like the API.
 */
export async function findByIdOrName<T extends { uuid: string; name?: string | undefined }>(
  value: string,
  items: T[],
): Promise<T> {
  const wanted = value.trim();
  const byName = items.filter((item) => item.name === wanted);
  if (byName.length === 1) return byName[0]!;
  const byNameAnyCase = items.filter(
    (item) => item.name !== undefined && item.name.toLowerCase() === wanted.toLowerCase(),
  );
  if (byNameAnyCase.length === 1) return byNameAnyCase[0]!;
  const uuid = await resolveId(wanted, async () => items);
  const found = items.find((item) => item.uuid.toLowerCase() === uuid.toLowerCase());
  if (!found) throw new ApiError(404, 'not_found', undefined);
  return found;
}

/**
 * An option with an amount in the currency of the balance ("20", "20.50"),
 * in micros; `none` is null (no limit). Undefined when not given.
 */
export function amountOption(
  values: OptionValues,
  name: OptionName,
  allowNone: boolean,
): number | null | undefined {
  const raw = optString(values, name);
  if (raw === undefined) return undefined;
  if (allowNone && raw.trim().toLowerCase() === 'none') return null;
  const micros = parseAmountMicros(raw);
  if (micros === null) {
    throw usageError(allowNone ? 'usageCommon.error.amountOrNone' : 'usageCommon.error.amount', {
      option: `--${name}`,
      value: raw,
    });
  }
  return micros;
}

/** A whole number option within a range, or a usage error that says the range. */
export function rangeOption(
  values: OptionValues,
  name: OptionName,
  min: number,
  max: number,
): number | undefined {
  const raw = optString(values, name);
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  const value = /^\d{1,6}$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  if (!(value >= min && value <= max)) {
    throw usageError('usageCommon.error.range', { option: `--${name}`, value: raw, min, max });
  }
  return value;
}

/** A word of the API in the catalog (a state, a type), or the word as it came. */
export function word(keys: Record<string, MessageKey>, ctx: Ctx, value: unknown): string {
  const raw = text(value);
  if (!raw) return '-';
  const key = keys[raw];
  return key ? ctx.out.t(key) : raw;
}

/** A time span in minutes as "3 h 20 min" (or "45 min"). */
export function minutesText(ctx: Ctx, minutes: unknown): string {
  const total = num(minutes);
  if (total === undefined) return '-';
  const rounded = Math.max(0, Math.round(total));
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  if (hours === 0) return ctx.out.t('usageCommon.minutes', { minutes: rest });
  if (hours >= 48) return ctx.out.t('usageCommon.days', { days: Math.floor(hours / 24) });
  return rest === 0
    ? ctx.out.t('usageCommon.hours', { hours })
    : ctx.out.t('usageCommon.hoursMinutes', { hours, minutes: rest });
}

/** A day of the answer ("2026-12-09T18:00:00Z") in the language of the person. */
export function dayText(ctx: Ctx, value: unknown): string {
  const raw = text(value);
  if (!raw) return '-';
  const date = new Date(raw.length === 10 ? `${raw}T12:00:00Z` : raw);
  if (Number.isNaN(date.getTime())) return raw;
  return new Intl.DateTimeFormat(ctx.lang, { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}
