import axios, { AxiosInstance, AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios'
import { useSelectedOrgStore } from '@/stores/selected-org.store'
import { newRequestId } from './request-id'
import { apiUrl } from '../api-url'
import { validationFieldNames } from './validation-fields'

const API_BASE_URL = apiUrl()

const apiClient: AxiosInstance = axios.create({
  baseURL: `${API_BASE_URL}/api/v1`,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
})

// Calls that must not carry an organization: /me/context is what lists them, and /auth/* is
// about the account, not an organization.
const isOrganizationFree = (url?: string) => !!url && (url.startsWith('/me/context') || url.startsWith('/auth/'))

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  // OBS-01: one id per call. Set only when absent, so a caller's own id and the replay of the same
  // request after a token refresh keep theirs.
  if (!config.headers.has('X-Request-Id')) config.headers.set('X-Request-Id', newRequestId())
  // The organization chosen in the switcher (contract v2 §1 rule 2: X-Organization-Id).
  const organizationId = useSelectedOrgStore.getState().organizationId
  if (organizationId && !isOrganizationFree(config.url)) {
    config.headers.set('X-Organization-Id', organizationId)
  }
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('gymsera_access_token')
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
  }
  return config
})

interface RefreshSubscriber {
  resolve: (token: string) => void
  reject: (error: any) => void
}

let isRefreshing = false
let refreshSubscribers: RefreshSubscriber[] = []

const subscribeTokenRefresh = (sub: RefreshSubscriber) => {
  refreshSubscribers.push(sub)
}

const onTokenRefreshed = (token: string) => {
  refreshSubscribers.forEach((sub) => sub.resolve(token))
  refreshSubscribers = []
}

const onTokenRefreshFailed = (error: any) => {
  refreshSubscribers.forEach((sub) => sub.reject(error))
  refreshSubscribers = []
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config as AxiosRequestConfig & { _retry?: boolean }

    const isReauthError =
      error.response?.data?.code === 'invalid_credentials' ||
      error.response?.data?.code === 'reauth_required'

    if (error.response?.status === 401 && !originalRequest._retry && !isReauthError) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          subscribeTokenRefresh({
            resolve: (token: string) => {
              if (originalRequest.headers) {
                originalRequest.headers.Authorization = `Bearer ${token}`
              }
              resolve(apiClient(originalRequest))
            },
            reject: (err: any) => {
              reject(err)
            },
          })
        })
      }

      originalRequest._retry = true
      isRefreshing = true

      const refreshToken = localStorage.getItem('gymsera_refresh_token')
      if (!refreshToken) {
        onTokenRefreshFailed(error)
        isRefreshing = false
        localStorage.clear()
        document.cookie = 'gymsera_session=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
        window.location.href = '/login'
        return Promise.reject(error)
      }

      try {
        const { data } = await axios.post(`${API_BASE_URL}/api/v1/auth/refresh`, { refreshToken })
        const newAccessToken = data.data.accessToken
        const newRefreshToken = data.data.refreshToken

        localStorage.setItem('gymsera_access_token', newAccessToken)
        localStorage.setItem('gymsera_refresh_token', newRefreshToken)

        onTokenRefreshed(newAccessToken)
        isRefreshing = false

        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${newAccessToken}`
        }
        return apiClient(originalRequest)
      } catch (refreshError) {
        onTokenRefreshFailed(refreshError)
        isRefreshing = false
        localStorage.clear()
        document.cookie = 'gymsera_session=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
        window.location.href = '/login'
        return Promise.reject(refreshError)
      }
    }

    // NEW-401: many pages print `data.message` as it is. The validator's generic one names no field.
    const body = error.response?.data
    if (body?.message === 'Validation failed') {
      const fields = validationFieldNames(body)
      if (fields) body.message = `Validation failed: ${fields}.`
    }

    return Promise.reject(error)
  }
)

export default apiClient
