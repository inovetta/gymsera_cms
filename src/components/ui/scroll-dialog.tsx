import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog'

/**
 * NEW-432: the shared "fixed header and footer, scrolling body" dialog. The dialog is never taller
 * than the window (`100dvh - 2rem`, so 1280x720 and a phone both fit); only the body scrolls, so
 * the title and the action buttons stay on screen. Use it for every new dialog and for any
 * existing one that can grow tall.
 *
 *   <ScrollDialog open onOpenChange size="md">
 *     <ScrollDialogHeader><DialogTitle>…</DialogTitle></ScrollDialogHeader>
 *     <ScrollDialogBody>…</ScrollDialogBody>
 *     <ScrollDialogFooter>…buttons…</ScrollDialogFooter>
 *   </ScrollDialog>
 */
export const SCROLL_DIALOG_SIZES = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-2xl',
} as const

export type ScrollDialogSize = keyof typeof SCROLL_DIALOG_SIZES

interface ScrollDialogProps extends Omit<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>, 'children'> {
  open: boolean
  onOpenChange: (open: boolean) => void
  size?: ScrollDialogSize
  children: React.ReactNode
}

const ScrollDialog = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Content>, ScrollDialogProps>(
  ({ open, onOpenChange, size = 'md', className, children, ...props }, ref) => (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          ref={ref}
          data-testid="scroll-dialog"
          className={cn(
            'fixed left-[50%] top-[50%] z-50 flex w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] translate-x-[-50%] translate-y-[-50%] flex-col overflow-hidden rounded-lg border bg-background shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
            SCROLL_DIALOG_SIZES[size],
            className
          )}
          {...props}
        >
          {children}
          <DialogPrimitive.Close className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none">
            <X className="h-4 w-4" />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </Dialog>
  )
)
ScrollDialog.displayName = 'ScrollDialog'

const ScrollDialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('shrink-0 space-y-1.5 border-b px-6 py-4 pr-12', className)} {...props} />
)
ScrollDialogHeader.displayName = 'ScrollDialogHeader'

const ScrollDialogBody = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div data-testid="scroll-dialog-body" className={cn('min-h-0 flex-1 overflow-y-auto px-6 py-4', className)} {...props} />
)
ScrollDialogBody.displayName = 'ScrollDialogBody'

const ScrollDialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('flex shrink-0 flex-col-reverse gap-2 border-t px-6 py-3 sm:flex-row sm:justify-end', className)} {...props} />
)
ScrollDialogFooter.displayName = 'ScrollDialogFooter'

export { ScrollDialog, ScrollDialogHeader, ScrollDialogBody, ScrollDialogFooter, DialogTitle as ScrollDialogTitle, DialogDescription as ScrollDialogDescription }
