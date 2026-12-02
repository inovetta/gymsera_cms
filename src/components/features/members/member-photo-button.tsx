'use client'

import { useRef } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { usersApi } from '@/lib/api/users'
import { describeRequestError } from '@/lib/api/request-errors'
import { useToast } from '@/hooks/use-toast'

/**
 * The permission for setting a member's photo. The owner holds every key; the API decides
 * (POST /users/:id/profile-image).
 */
export const MEMBER_PHOTO_PERMISSION = 'members.photo.update'

const MAX_MB = 5

export function MemberPhotoButton({ userId, hasPhoto }: { userId: string; hasPhoto: boolean }) {
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const failed = (description: string) => toast({ title: 'The photo was not saved', description, variant: 'destructive' })

  const upload = useMutation({
    mutationFn: (file: File) => usersApi.uploadProfileImage(userId, file),
    onSuccess: () => {
      for (const key of [['user', userId], ['gym-members'], ['staff-subscriptions'], ['subscription-detail']]) {
        queryClient.invalidateQueries({ queryKey: key })
      }
      toast({ title: 'Member photo saved' })
    },
    onError: (error) => failed(describeRequestError(error, 'Check the image and try again.')),
  })

  const onFile = (file: File | undefined) => {
    if (!file) return
    if (!file.type.startsWith('image/')) return failed('Please choose an image file.')
    if (file.size > MAX_MB * 1024 * 1024) return failed(`The image must be smaller than ${MAX_MB} MB.`)
    upload.mutate(file)
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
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
