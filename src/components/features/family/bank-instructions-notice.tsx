import { Landmark } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import type { BankInstructions } from '@/lib/family/outcome'

const FIELDS: [string, string][] = [['bankName', 'Bank'], ['accountTitle', 'Account title'], ['accountNumber', 'Account number'], ['iban', 'IBAN'], ['swiftCode', 'SWIFT'], ['currency', 'Currency']]

/** The bank details the server returned for a transfer payment, exactly as sent. Nothing is applied until the payment is verified. */
export function BankInstructionsNotice({ instructions }: { instructions: BankInstructions }) {
  return (
    <Alert role="status" data-testid="bank-instructions">
      <Landmark className="h-4 w-4" />
      <AlertTitle>Pay by bank transfer</AlertTitle>
      <AlertDescription>
        <dl className="mt-1 grid grid-cols-[auto,1fr] gap-x-3 gap-y-0.5">
          {FIELDS.filter(([k]) => instructions[k]).map(([k, label]) => <div key={k} className="contents"><dt className="text-muted-foreground">{label}</dt><dd>{instructions[k]}</dd></div>)}
        </dl>
        {instructions.instructions && <p className="mt-2">{instructions.instructions}</p>}
        <p className="mt-2">Members are only extended or added once this payment is verified.</p>
      </AlertDescription>
    </Alert>
  )
}
