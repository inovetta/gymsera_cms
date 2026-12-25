'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Skeleton } from '@/components/ui/skeleton'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { ScrollDialog, ScrollDialogBody, ScrollDialogFooter, ScrollDialogHeader, ScrollDialogTitle, ScrollDialogDescription } from '@/components/ui/scroll-dialog'
import { PriceLines } from '@/components/features/pricing/price-lines'
import { pricingApi } from '@/lib/api/pricing'
import { describeRequestError } from '@/lib/api/request-errors'
import { knownPricingError } from '@/lib/pricing/errors'
import { formatCurrency, formatDate } from '@/lib/utils'
import { optionTitle } from '@/lib/pricing/options'
import type { PricingOption } from '@/lib/pricing/types'

/**
 * NEW-432: "what would a member pay" for one option, straight from
 * GET /membership-plans/host/:planId/pricing-preview. The same lines a purchase uses; the CMS works
 * out nothing. A gym-wide plan asks which branch, because the fees and the currency are the branch's.
 */
export function PreviewDialog({ open, onOpenChange, planId, planBranchId, option, branches }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  planId: string
  planBranchId?: string | null
  option: PricingOption | null
  branches: { id: string; branchName: string }[]
}) {
  const [pickedBranch, setPickedBranch] = useState('')
  const branchId = planBranchId || pickedBranch || (branches.length === 1 ? branches[0].id : '')
  const needsBranch = !planBranchId && branches.length > 1

  const query = useQuery({
    queryKey: ['pricing-preview', planId, option?.id, branchId],
    queryFn: () => pricingApi.preview(planId, { pricingOptionId: option!.id, membershipType: option!.membershipType, ...(branchId ? { branchId } : {}) }),
    enabled: open && !!option && (!needsBranch || !!branchId),
  })
  const preview = query.data?.data
  const currency = preview?.currency ?? undefined

  return (
    <ScrollDialog open={open} onOpenChange={onOpenChange} size="md">
      <ScrollDialogHeader>
        <ScrollDialogTitle>Price preview</ScrollDialogTitle>
        <ScrollDialogDescription>{option ? optionTitle(option) : ''}. This is what the server charges a new member.</ScrollDialogDescription>
      </ScrollDialogHeader>
      <ScrollDialogBody className="space-y-4">
        {needsBranch && (
          <div className="space-y-1.5">
            <Label htmlFor="preview-branch">Branch</Label>
            <Select value={pickedBranch} onValueChange={setPickedBranch}>
              <SelectTrigger id="preview-branch" aria-label="Branch"><SelectValue placeholder="Choose a branch" /></SelectTrigger>
              <SelectContent>{branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.branchName}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        )}
        {query.isLoading && <Skeleton className="h-28 w-full" />}
        {query.error && <p role="alert" className="text-sm text-destructive">{knownPricingError(query.error) ?? describeRequestError(query.error, 'The preview could not be loaded.')}</p>}
        {preview && (
          <div className="space-y-3" data-testid="pricing-preview">
            <PriceLines lines={preview.lines ?? []} taxLine={preview.taxLine} total={preview.total} currency={currency} testIdPrefix="preview-line" />
            {preview.effectiveMonthly != null && (
              <p className="text-xs text-muted-foreground" data-testid="preview-monthly">Works out to {formatCurrency(Number(preview.effectiveMonthly), currency)} a month.</p>
            )}
            {preview.joiningFeeIncluded === false && <p className="text-xs text-muted-foreground">No joining fee: it is charged on a first membership only.</p>}
            {preview.period?.startDate && preview.period?.endDate && (
              <p className="text-xs text-muted-foreground">If bought today: {formatDate(preview.period.startDate)} to {formatDate(preview.period.endDate)}.</p>
            )}
          </div>
        )}
      </ScrollDialogBody>
      <ScrollDialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
      </ScrollDialogFooter>
    </ScrollDialog>
  )
}
