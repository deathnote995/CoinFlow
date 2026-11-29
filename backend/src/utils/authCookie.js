export const AUTH_COOKIE_NAME='coinflow_session'

export const authCookieOptions={
    httpOnly:true,
    secure:process.env.NODE_ENV==='production',
    sameSite:'lax',
    path:'/api'
}

export const AUTH_COOKIE_MAX_AGE=60*60*1000