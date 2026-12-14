import type { ClaimIssued } from '@/lib/members/no-contact'
import apiClient from './client'
import { ApiResponse, User, UserDetail } from '@/types'

export interface GetUsersParams {
  page?: number
  limit?: number
  search?: string
  role?: string
  status?: string
}

export interface CreateUserPayload {
  fullName: string
  email: string
  phone?: string
  role: string
  password: string
}

export interface UpdateUserStatusPayload {
  status: string
  reason?: string
}

export interface AccountStatementParams {
  startDate?: string
  endDate?: string
  page?: number
  limit?: number
}

export const usersApi = {
  getUsers: async (params?: GetUsersParams): Promise<ApiResponse<{ users: User[] }>> => {
    const { data } = await apiClient.get('/users', { params })
    return data
  },

  getUser: async (id: string): Promise<ApiResponse<{ user: UserDetail }>> => {
    const { data } = await apiClient.get(`/users/${id}`)
    return data
  },

  /** NEW-424: staff issue a contact claim; a printed code comes back once, in this response only. */
  addMemberContact: async (id: string, payload: { email: string; delivery: 'EMAIL' | 'PRINTED' }): Promise<ApiResponse<ClaimIssued>> => {
    const { data } = await apiClient.post(`/users/${id}/contact`, payload)
    return data
  },

  createUser: async (payload: CreateUserPayload): Promise<ApiResponse<{ user: User }>> => {
    const { data } = await apiClient.post('/users', payload)
    return data
  },

  updateUserStatus: async (id: string, payload: UpdateUserStatusPayload): Promise<ApiResponse<{ user: User }>> => {
    const { data } = await apiClient.post(`/users/${id}/status`, payload)
    return data
  },

  getAccountStatement: async (id: string, params?: AccountStatementParams): Promise<ApiResponse<unknown>> => {
    const { data } = await apiClient.get(`/users/${id}/account-statement`, { params })
    return data
  },
}
