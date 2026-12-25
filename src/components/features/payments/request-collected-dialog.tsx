'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { approvalsApi } from '@/lib/api/approvals'
import { describeRequestError } from '@/lib/api/request-errors'
import { knownPricingError } from '@/lib/pricing/errors'
import { useToast } from '@/hooks/use-toast'
import { COLLECTION_METHODS } from './record-collection-dialog'

interface Props {
  /** The request just sent for approval; null keeps the dialog closed. */
  request: { requestId: string; name: string } | null
  onClose: () => void
}

/**
 * NEW-423b: asked after Add Member is sent for approval, as the app does. The member does not exist
 * yet; the money is noted on the request, in the name of whoever took it.
 */
export function RequestCollectedDialog({ request, onClose }: Props) {
  return (
    <Dialog open={!!request} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Payment already collected?</DialogTitle>
          <DialogDescription>
            {request ? `Have you already received the payment from ${request.name}? ` : ''}
            If not, choose “Not yet”.
          </DialogDescription>
        </DialogHeader>
        {request && <Body key={request.requestId} requestId={request.requestId} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function Body({ requestId, onClose }: { requestId: string; onClose: () => void }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const [method, setMethod] = useState<string>('CASH')

  const mutation = useMutation({
    mutationFn: () => approvalsApi.collect(requestId, method),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['approvals'] })
      toast({ title: 'Marked as collected', description: 'It awaits verification once the request is approved.' })
      onClose()
    },
  })

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="request-collection-method">Method received</Label>
        <select
          id="request-collection-method"
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          value={method}
          onChange={(e) => { setMethod(e.target.value); mutation.reset() }}
        >
          {COLLECTION_METHODS.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      </div>
      {mutation.isError && (
        <p className="text-sm font-medium text-destructive" role="alert">
          {knownPricingError(mutation.error) ?? describeRequestError(mutation.error, 'It was not marked as collected. Try again.')}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Not yet</Button>
        <Button type="button" loading={mutation.isPending} onClick={() => mutation.mutate()}>Yes, mark as collected</Button>
      </DialogFooter>
    </>
  )
}
