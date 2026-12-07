import { apiRequest } from './apiClient.js'

export function registerUser(payload) {
    return apiRequest('/auth/register', {
        method: 'POST',
        payload
    })
}

export function verifyEmail(payload) {
    return apiRequest('/auth/verify-otp', {
        method: 'POST',
        payload
    })
}

export function resendOtp(payload){
  return apiRequest('/auth/resend-otp',{
    method:'POST',
    payload
  })
}

export function loginUser(payload) {
    return apiRequest('/auth/login', {
        method: 'POST',
        payload
    })
}

export function forgotPassword(payload) {
    return apiRequest('/auth/forgot-password', {
        method: 'POST',
        payload
    })
}

export function resetPassword(payload) {
    return apiRequest('/auth/reset-password', {
        method: 'POST',
        payload
    })
}

export function logoutUser() {
    return apiRequest('/auth/logout', {
        method: 'POST'
    })
}

export function getUserProfile() {
    return apiRequest('/users/profile', {
        protectedRequest: true
    })
}

export function updateTheme(payload) {
    return apiRequest('/users/theme', {
        method: 'PATCH',
        payload,
        protectedRequest: true
    })
}

export const updateUserProfile = (payload) => {

    return apiRequest('/users/profile', {
        method: 'PUT',
        payload,
        protectedRequest: true
    });

};

// const API_BASE_URL=import.meta.env.VITE_BACKEND_API||'http://localhost:3000/api'

// const request=async(endpoint,method,payload)=>{
//     const response=await fetch(`${API_BASE_URL}${endpoint}`,{
//         method,
//         headers:{
//             "content-type":"application/json"
//         },
//         body:JSON.stringify(payload)

//     })
//     const data=await response.json()

//     if(!response.ok){
//         const error=new Error(data.message||"Something Went Wrong")
//         error.status=response.status
//         error.data=data
//         throw error
//     }

//     return data
// }

// export function registerUser(payload){
//     return request("/auth/register","POST",payload)
// }

// export function verifyEmail(payload) {
//   return request("/auth/verify-otp", "POST", payload);
// }

// export function loginUser(payload) {
//   return request("/auth/login", "POST", payload);
// }

// export function forgotPassword(payload) {
//   return request("/auth/forgot-password", "POST", payload);
// }

// export function resetPassword(payload) {
//   return request("/auth/reset-password", "POST", payload);
// }

// export function updateTheme(payload) {
//     return request("/api/users/theme","POST",payload)
// }

