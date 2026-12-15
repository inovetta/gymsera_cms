import type { DurationUnit } from './types'

/**
 * NEW-432 §2: the presets are ordinary durations; the server owns the calendar arithmetic. "Custom"
 * is any whole number of days, weeks, months or years.
 */
export const DURATION_PRESETS = [
  { key: 'daily', label: 'Daily', unit: 'DAY', value: 1 },
  { key: 'weekly', label: 'Weekly', unit: 'WEEK', value: 1 },
  { key: 'monthly', label: 'Monthly', unit: 'MONTH', value: 1 },
  { key: 'quarterly', label: 'Quarterly (3 months)', unit: 'MONTH', value: 3 },
  { key: 'half_yearly', label: 'Half-yearly (6 months)', unit: 'MONTH', value: 6 },
  { key: 'annual', label: 'Annual (12 months)', unit: 'MONTH', value: 12 },
] as const satisfies readonly { key: string; label: string; unit: DurationUnit; value: number }[]

export const CUSTOM_PRESET = 'custom'

export const UNIT_LABEL: Record<DurationUnit, string> = { DAY: 'Days', WEEK: 'Weeks', MONTH: 'Months', YEAR: 'Years' }

/** The preset that matches a unit and value, else custom. */
export function presetFor(unit: DurationUnit, value: number): string {
  return DURATION_PRESETS.find((p) => p.unit === unit && p.value === value)?.key ?? CUSTOM_PRESET
}
