'use client'

import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SELECT_CLASS } from '@/components/features/family/select-class'
import { DURATION_UNITS } from '@/lib/family/view'
import type { FamilyPricingMethod, FamilyPricingRule } from '@/lib/api/family'

/** A rule while it is being typed: every number is text until the form is sent. */
export type RuleDraft = Record<string, string>

const FIELDS: Record<FamilyPricingMethod, { key: string; label: string; unit?: boolean; money?: boolean }[]> = {
  PERCENT_BY_SIZE: [
    { key: 'minMembers', label: 'From members' }, { key: 'maxMembers', label: 'To members' }, { key: 'percent', label: 'Percent of the option price' },
  ],
  FIXED_PACKAGE_BY_SIZE_AND_DURATION: [
    { key: 'memberCount', label: 'Members' }, { key: 'durationValue', label: 'Duration' }, { key: 'durationUnit', label: 'Unit', unit: true }, { key: 'amount', label: 'Amount', money: true },
  ],
  PRIMARY_PLUS_PER_ADDITIONAL: [
    { key: 'durationValue', label: 'Duration' }, { key: 'durationUnit', label: 'Unit', unit: true }, { key: 'primaryAmount', label: 'Payer amount', money: true }, { key: 'perAdditionalAmount', label: 'Each additional member', money: true },
  ],
}

export const emptyRule = (method: FamilyPricingMethod): RuleDraft =>
  Object.fromEntries(FIELDS[method].map((f) => [f.key, f.unit ? 'MONTH' : '']))

export const ruleToDraft = (rule: FamilyPricingRule): RuleDraft =>
  Object.fromEntries(Object.entries(rule).map(([k, v]) => [k, String(v)]))

const isNumeric = (v: string) => v.trim() !== '' && Number.isFinite(Number(v))

/** Every field of every rule filled with a number (a unit with a value). Whether the rules are valid is the server's call. */
export const rulesFilled = (method: FamilyPricingMethod, rules: RuleDraft[]): boolean =>
  rules.length > 0 && rules.every((r) => FIELDS[method].every((f) => (f.unit ? !!r[f.key] : isNumeric(r[f.key] ?? ''))))

/** Text to the numbers the contract sends. No arithmetic. */
export const draftsToRules = (method: FamilyPricingMethod, rules: RuleDraft[]): FamilyPricingRule[] =>
  rules.map((r) => Object.fromEntries(FIELDS[method].map((f) => [f.key, f.unit ? r[f.key] : Number(r[f.key])])) as unknown as FamilyPricingRule)

/**
 * Rows of pricing rules for the chosen method. The server checks gaps, overlaps, duplicates, sizes and amounts and
 * names the field: `errors` is keyed `pricingRules[i].field` and shown under the input it is about.
 */
export function PricingRulesEditor({ method, rules, onChange, errors }: {
  method: FamilyPricingMethod
  rules: RuleDraft[]
  onChange: (rules: RuleDraft[]) => void
  errors: Record<string, string>
}) {
  const fields = FIELDS[method]
  const set = (i: number, key: string, value: string) => onChange(rules.map((r, j) => (j === i ? { ...r, [key]: value } : r)))
  return (
    <div className="space-y-3" data-testid="rules-editor">
      {errors.pricingRules && <p role="alert" className="text-sm text-destructive" data-testid="rules-error">{errors.pricingRules}</p>}
      {rules.map((rule, i) => (
        <div key={i} className="rounded-md border p-3" data-testid={`rule-row-${i}`}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {fields.map((f) => {
              const id = `rule-${i}-${f.key}`
              const err = errors[`pricingRules[${i}].${f.key}`] ?? errors[`pricingRules.${i}.${f.key}`]
              return (
                <div key={f.key} className="space-y-1.5">
                  <Label htmlFor={id}>{f.label} <span className="sr-only">(rule {i + 1})</span></Label>
                  {f.unit ? (
                    <select id={id} className={SELECT_CLASS} value={rule[f.key] ?? ''} onChange={(e) => set(i, f.key, e.target.value)}>
                      {DURATION_UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                    </select>
                  ) : (
                    <Input id={id} inputMode="decimal" value={rule[f.key] ?? ''} aria-invalid={!!err} onChange={(e) => set(i, f.key, e.target.value)} />
                  )}
                  {err && <p role="alert" className="text-xs text-destructive" data-testid={`rule-error-${i}-${f.key}`}>{err}</p>}
                </div>
              )
            })}
          </div>
          {errors[`pricingRules[${i}]`] && <p role="alert" className="mt-2 text-xs text-destructive">{errors[`pricingRules[${i}]`]}</p>}
          <div className="mt-2 flex justify-end">
            <Button type="button" variant="ghost" size="sm" disabled={rules.length <= 1} onClick={() => onChange(rules.filter((_, j) => j !== i))} aria-label={`Remove rule ${i + 1}`}>
              <Trash2 className="mr-1 h-4 w-4" />Remove
            </Button>
          </div>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rules, emptyRule(method)])}><Plus className="mr-1 h-4 w-4" />Add a rule</Button>
    </div>
  )
}
