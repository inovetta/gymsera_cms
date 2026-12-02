'use client'

import { useRef } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { hostApi } from '@/lib/api/host'
import { describeRequestError } from '@/lib/api/request-errors'
import { useToast } from '@/hooks/use-toast'

/** A9 N3: the branch permission for replacing a member's photo. The API decides. */
export const MEMBER_PHOTO_PERMISSION = 'members.update'

// The API's own limits (middleware/upload.js).
const TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_MB = 10

interface Props {
  userId: string
  /** A branch the member has a subscription at, where the permission is held. */
  branchId: string
  hasPhoto: boolean
}

export function MemberPhotoButton({ userId, branchId, hasPhoto }: Props) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const failed = (description: string) => toast({ title: 'The photo was not saved', description, variant: 'destructive' })

  const upload = useMutation({
    mutationFn: (file: File) => hostApi.updateMemberPhoto(branchId, userId, file),
    onSuccess: () => {
      for (const key of [['user', userId], ['gym-members'], ['staff-subscriptions'], ['subscription-detail'], ['attendance']]) {
        queryClient.invalidateQueries({ queryKey: key })
      }
      toast({ title: 'Member photo saved' })
    },
    onError: (error) => failed(describeRequestError(error, 'Check the image and try again.')),
  })

  const onFile = (file: File | undefined) => {
    if (!file) return
    if (!TYPES.includes(file.type)) return failed('Please choose a JPEG, PNG or WebP image.')
    if (file.size > MAX_MB * 1024 * 1024) return failed(`The image must be smaller than ${MAX_MB} MB.`)
    upload.mutate(file)
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept={TYPES.join(',')}
        className="hidden"
        data-testid="member-photo-input"
        onChange={(e) => {
          onFile(e.target.files?.[0])
          e.target.value = '' // the same file can be chosen again after a failure
        }}
      />
      <Button type="button" variant="outline" size="sm" loading={upload.isPending} onClick={() => input.current?.click()}>
        <Camera className="h-4 w-4 mr-2" />
        {hasPhoto ? 'Change photo' : 'Add photo'}
      </Button>
    </>
  )
}
