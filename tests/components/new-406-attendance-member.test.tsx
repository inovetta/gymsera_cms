import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AttendancePage from '@/app/(dashboard)/gym/attendance/page'
import apiClient from '@/lib/api/client'

/** API contract A9 N3: attendance rows carry `user`, with checkInAt / checkOutAt (NEW-406 / NEW-409). */
vi.mock('@/components/layout/header', () => ({ Header: () => <div /> }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-auth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'GYM_HOST' }, isGymHost: true, isPlatformAdmin: false }) }))
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const log = {
  id: 'l1', userId: 'u1', branchId: 'b1', checkInAt: '2026-12-02T08:00:00.000Z', checkOutAt: null,
  user: { id: 'u1', fullName: 'Ali Raza', email: 'ali@x.test', phone: null, profileImageUrl: null },
}

afterEach(() => vi.restoreAllMocks())

describe('attendance rows (A9)', () => {
  it('show the member name, initials and the check-in time', async () => {
    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => ({
      data: { success: true, data: url.startsWith('/attendance') && !url.includes('report') ? { logs: [log] } : {} },
    }) as never)
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AttendancePage />
      </QueryClientProvider>
    )
    expect(await screen.findByText('Ali Raza')).toBeInTheDocument()
    expect(screen.getByText('AR')).toBeInTheDocument()
    expect(screen.getByText('Still in')).toBeInTheDocument()
  })
})
