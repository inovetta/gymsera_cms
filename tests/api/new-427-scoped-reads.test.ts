import { afterEach, describe, expect, it } from 'vitest'
import apiClient from '@/lib/api/client'
import { attendanceApi } from '@/lib/api/attendance'
import { reportsApi } from '@/lib/api/reports'

const original = apiClient.defaults.adapter
let urls: string[] = []

const capture = () => {
  urls = []
  apiClient.defaults.adapter = async (config) => {
    urls.push(apiClient.getUri(config))
    return { data: { success: true, data: {} }, status: 200, statusText: 'OK', headers: {}, config }
  }
}

afterEach(() => {
  apiClient.defaults.adapter = original
})

describe('NEW-427 scoped report and attendance reads', () => {
  it('passes the selected branch to every report route that supports scoped reads', async () => {
    capture()
    await reportsApi.getMonthlyReport(2026, 12, 'branch-female')
    await reportsApi.exportMonthlyPdf(2026, 12, 'branch-female')
    await reportsApi.getYearlyRevenue(2026, 'branch-female')
    await reportsApi.getWeeklyAttendance('branch-female')

    expect(urls).toEqual([
      'http://localhost:3000/api/v1/reports/monthly?year=2026&month=12&branchId=branch-female',
      'http://localhost:3000/api/v1/reports/monthly/export?year=2026&month=12&branchId=branch-female',
      'http://localhost:3000/api/v1/reports/yearly?year=2026&branchId=branch-female',
      'http://localhost:3000/api/v1/reports/weekly-attendance?branchId=branch-female',
    ])
  })

  it('passes the selected branch to attendance list and today reads', async () => {
    capture()
    await attendanceApi.getAttendance({ branchId: 'branch-male', date: '2026-12-10', page: 2, limit: 20 })
    await attendanceApi.getTodayAttendance('branch-male')

    expect(urls).toEqual([
      'http://localhost:3000/api/v1/attendance?branchId=branch-male&date=2026-12-10&page=2&limit=20',
      'http://localhost:3000/api/v1/attendance/today?branchId=branch-male',
    ])
  })
})
