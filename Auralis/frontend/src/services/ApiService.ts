const API_BASE_URL = import.meta.env.VITE_API_URL;

function getCookieValue(name: string): string | null {
    const match = document.cookie
        .split('; ')
        .find((row) => row.startsWith(`${name}=`));
    return match ? decodeURIComponent(match.split('=').slice(1).join('=')) : null;
}

class ApiService {
    private refreshPromise: Promise<boolean> | null = null;

    clearSessionAndRedirect() {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        window.dispatchEvent(new Event('auralis:auth-expired'));
        if (!window.location.pathname.startsWith('/auth/login') &&
            !window.location.pathname.startsWith('/auth/signup')) {
            window.location.replace('/auth/login');
        }
    }

    async request<T = any>(endpoint: string, options: RequestInit = {}, isRetry = false): Promise<T> {
        try {
            const token = localStorage.getItem('token');

            const headers: Record<string, string> = { ...options.headers as Record<string, string> };

            if (!(options.body instanceof FormData)) {
                headers['Content-Type'] = 'application/json';
            }

            if (token) {
                headers['Authorization'] = `Bearer ${token}`;
            }

            const response = await fetch(`${API_BASE_URL}${endpoint}`, {
                ...options,
                headers,
                credentials: 'include',
            });

            if (response.status === 401 && !isRetry && endpoint !== '/api/auth/refresh') {
                const refreshed = await this.refreshToken();

                if (refreshed) {
                    return this.request<T>(endpoint, options, true);
                }

                this.clearSessionAndRedirect();
                throw new Error('Session expired. Please log in again.');
            }

            if (response.status === 401 && isRetry) {
                this.clearSessionAndRedirect();
                throw new Error('Session expired. Please log in again.');
            }

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error || errorData.message || `HTTP error! status: ${response.status}`);
            }

            return await response.json();
        }
        catch (error) {
            console.error(`API request failed for ${endpoint}:`, error);
            throw error;
        }
    }

    async requestBlob(endpoint: string, isRetry = false): Promise<Blob> {
        const token = localStorage.getItem('token');
        const headers: Record<string, string> = {};
        if (token) {
            headers['Authorization'] = `Bearer ${token}`;
        }

        const response = await fetch(`${API_BASE_URL}${endpoint}`, {
            method: 'GET',
            headers,
            credentials: 'include',
        });

        if (response.status === 401 && !isRetry) {
            const refreshed = await this.refreshToken();
            if (refreshed) {
                return this.requestBlob(endpoint, true);
            }
            this.clearSessionAndRedirect();
            throw new Error('Session expired. Please log in again.');
        }

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(errorData.error || `Failed to load resource (${response.status})`);
        }
        return await response.blob();
    }

    async refreshToken(): Promise<boolean> {
        if (this.refreshPromise) {
            return this.refreshPromise;
        }

        this.refreshPromise = (async () => {
            try {
                const csrfToken = getCookieValue('csrf_refresh_token');
                const headers: Record<string, string> = {};
                if (csrfToken) {
                    headers['X-CSRF-TOKEN'] = csrfToken;
                }

                const response = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
                    method: 'POST',
                    headers,
                    credentials: 'include',
                });

                if (!response.ok) return false;

                const data = await response.json();
                if (!data?.token) return false;
                localStorage.setItem('token', data.token);
                return true;
            }
            catch (error) {
                console.error('Token refresh failed:', error);
                return false;
            }
            finally {
                this.refreshPromise = null;
            }
        })();

        return this.refreshPromise;
    }

}

export default new ApiService();
