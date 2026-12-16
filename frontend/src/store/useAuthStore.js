import { create } from 'zustand'

import {
    loginUser,
    logoutUser,
    getUserProfile
} from '../services/authApi.js'

import {
    setUnauthorizedHandler,
    invalidateApiSession
} from '../services/apiClient.js'

import {
    useDashboardStore
} from './useDashboardStore.js'

let initializationPromise = null
let sessionVersion = 0

export const useAuthStore = create((set, get) => ({
    user: null,

    status: 'checking',

    error: null,

    setSession: (user) => {
        useDashboardStore.getState().setCurrentUser({
            ...user,
            id: user.id || user._id,
            phNumber: user.phone || ''
        })

        set({
            user,
            status: 'authenticated',
            error: null
        })
    },

    clearSession: () => {
        sessionVersion += 1
        
        invalidateApiSession()

        useDashboardStore.getState().resetDashboard()

        set({
            user: null,
            status: 'unauthenticated',
            error: null
        })
    },

    login: async (credentials) => {
        const response = await loginUser(credentials)

        sessionVersion += 1

        invalidateApiSession()

        useDashboardStore.getState().resetDashboard()

        get().setSession(response.user)

        return response
    },

    initializeAuth: () => {
        if (initializationPromise) {
            return initializationPromise
        }

        const version = sessionVersion

        set({
            status: 'checking',
            error: null
        })

        initializationPromise = (async () => {
            try {
                const response = await getUserProfile()

                if (version !== sessionVersion) return

                get().setSession(response.data)

            } catch (error) {
                if (version !== sessionVersion) return

                if (error.status === 401) {
                    get().clearSession()
                } else {
                    set({
                        user: null,
                        status: 'error',
                        error: 'Unable to verify your session'
                    })
                }
            } finally {
                initializationPromise = null
            }
        })()

        return initializationPromise
    },

    logout: async () => {
        await logoutUser()

        get().clearSession()
    }
}))

setUnauthorizedHandler(() => {
    useAuthStore.getState().clearSession()
})