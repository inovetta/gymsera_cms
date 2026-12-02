import { describe, it, expect, vi } from 'vitest'

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('@/lib/api/client', () => ({ default: http }))

import { attendanceApi } from '@/lib/api/attendance'

/** NEW-409: GET /attendance and /attendance/today answer checkInAt / checkOutAt (AttendanceLog rows). */
const reply = {
  data: {
    success: true,
    data: { logs: [{ id: 'l1', userId: 'u1', branchId: 'b1', checkInAt: '2026-12-02T08:00:00.000Z', checkOutAt: null }] },
    pagination: { total: 1 },
  },
}

describe('NEW-409: attendance times', () => {
  it('the list and today rows carry the times the screens read', async () => {
    http.get.mockResolvedValue(reply)
    for (const res of [await attendanceApi.getAttendance(), await attendanceApi.getTodayAttendance()]) {
      expect(res.data!.logs[0].checkInTime).toBe('2026-12-02T08:00:00.000Z')
      expect(res.data!.logs[0].checkOutTime).toBeUndefined()
      expect(res.pagination?.total).toBe(1)
    }
  })
})
