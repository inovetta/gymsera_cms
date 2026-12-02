import apiClient from './client'
import { ApiResponse, AttendanceLog } from '@/types'

export interface GetAttendanceParams {
  page?: number
  limit?: number
  branchId?: string
  userId?: string
  date?: string
  startDate?: string
  endDate?: string
}

/** POST /attendance/check-in: the server validator (attendance.validator.js `manual`) requires all three ids. */
export interface ManualCheckInPayload {
  userId: string
  subscriptionId: string
  branchId: string
  notes?: string
}

export interface AttendanceReport {
  date: string
  totalCheckIns: number
  uniqueMembers: number
  peakHour?: string
}

/**
 * Each row also carries `user` { id, fullName, email, phone, profileImageUrl } (API contract A9 N3).
 *
 * NEW-409: the API's rows are `checkInAt` / `checkOutAt` (AttendanceLog.model.js); the CMS screens
 * read `checkInTime` / `checkOutTime`, so every time showed "—". Mapped here, in one place.
 */
type RawAttendanceLog = AttendanceLog & { checkInAt?: string; checkOutAt?: string | null }

const withTimes = (res: ApiResponse<{ logs: AttendanceLog[] }>): ApiResponse<{ logs: AttendanceLog[] }> => {
  const logs = res.data?.logs as RawAttendanceLog[] | undefined
  if (!logs) return res
  return {
    ...res,
    data: {
      ...res.data!,
      logs: logs.map((l) => ({
        ...l,
        checkInTime: l.checkInTime ?? l.checkInAt ?? '',
        checkOutTime: l.checkOutTime ?? l.checkOutAt ?? undefined,
      })),
    },
  }
}

export const attendanceApi = {
  getAttendance: async (params?: GetAttendanceParams): Promise<ApiResponse<{ logs: AttendanceLog[] }>> => {
    const { data } = await apiClient.get('/attendance', { params })
    return withTimes(data)
  },

  manualCheckIn: async (payload: ManualCheckInPayload): Promise<ApiResponse<{ log: AttendanceLog }>> => {
    const { data } = await apiClient.post('/attendance/check-in', payload)
    return data
  },

  manualCheckOut: async (attendanceId: string): Promise<ApiResponse<{ log: AttendanceLog }>> => {
    const { data } = await apiClient.patch(`/attendance/${attendanceId}/check-out`)
    return data
  },

  getTodayAttendance: async (): Promise<ApiResponse<{ logs: AttendanceLog[] }>> => {
    const { data } = await apiClient.get('/attendance/today')
    return withTimes(data)
  },

  getAttendanceReport: async (period: string): Promise<ApiResponse<AttendanceReport[]>> => {
    const { data } = await apiClient.get('/attendance/report', { params: { period } })
    return data
  },
}
