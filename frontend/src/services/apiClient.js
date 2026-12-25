const API_BASE_URL =
    import.meta.env.VITE_BACKEND_API ||
    'http://localhost:3000/api'

let unauthorizedHandler = null
let requestSessionVersion = 0;

export function invalidateApiSession() {
    requestSessionVersion += 1;
}

export function setUnauthorizedHandler(handler) {
    unauthorizedHandler = handler
}

export async function apiRequest(
    endpoint,
    {
        method = 'GET',
        payload,
        rawBody,
        protectedRequest = false,
        signal,
        timeoutMs: customTimeout
    } = {}
) {
    if (rawBody !== undefined && payload !== undefined) {
        throw new Error("Provide either JSON payload or rawBody, not both.")
    }
    if (rawBody !== undefined && !(rawBody instanceof Blob)) {
        throw new Error("rawBody must be a File or Blob.")
    }
    const timeoutMs = customTimeout ?? (rawBody !== undefined ? 60000 : 15000)
    const sessionVersion = requestSessionVersion;
    const response = await fetch(
        `${API_BASE_URL}${endpoint}`,
        {
            method,
            credentials: 'include',
            headers: {
                ...(rawBody !== undefined
                    ? { 'Content-Type': 'application/octet-stream' }
                    : payload !== undefined
                    ? { 'Content-Type': 'application/json' }
                    : {})
            },
            body: rawBody !== undefined
                ? rawBody
                : payload !== undefined
                ? JSON.stringify(payload)
                : undefined,
            signal:signal
            ? AbortSignal.any([
                signal,
                AbortSignal.timeout(timeoutMs)
            ])
            : AbortSignal.timeout(timeoutMs)
        }
    )

    const data = await response.json().catch(() => null)

    if (!response.ok) {
        if (
            response.status === 401 &&
            protectedRequest &&
            sessionVersion === requestSessionVersion
        ) {
            unauthorizedHandler?.()
        }

        const error = new Error(
            data?.message ||
            `Request failed (${response.status})`
        )

        error.status = response.status
        error.data = data

        throw error
    }

    return data
}
