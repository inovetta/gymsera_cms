'use client'
import { QueryClientProvider } from '@tanstack/react-query'
import { ThemeProvider } from 'next-themes'
import { useEffect, useState } from 'react'
import { Toaster } from '@/components/ui/toaster'
import { AuthProvider } from './auth-provider'
import { clearQueryCacheOnSignOut } from './clear-cache-on-sign-out'
import { createAppQueryClient } from '@/lib/plans/plan-unavailable'

export function Providers({ children, nonce }: { children: React.ReactNode; nonce?: string }) {
  const [queryClient] = useState(createAppQueryClient)
  useEffect(() => clearQueryCacheOnSignOut(queryClient), [queryClient])

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem nonce={nonce}>
        <AuthProvider>
          {children}
          <Toaster />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
