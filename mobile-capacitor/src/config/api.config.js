/**
 * API Configuration
 * Central configuration for API base URL and settings
 */

export const API_CONFIG = {
  // Base URL from environment variable with fallback
  BASE_URL: import.meta.env.VITE_API_BASE_URL || 'https://spheriva-backend.onrender.com/api',

  // Timeout for requests (ms)
  // 90s to accommodate Render cold-start wake-ups
  TIMEOUT: 90000,

  // API endpoints
  ENDPOINTS: {
    AUTH: {
      REGISTER: '/auth/register',
      LOGIN: '/auth/login',
      ME: '/auth/me',
      UPDATE_PROFILE: '/auth/profile',
    },

    SESSION: {
      CREATE: '/sessions',
      ACTIVE: '/sessions/active',
      GET_ALL: '/sessions',
      GET_ONE: '/sessions/:id',
      UPDATE: '/sessions/:id',
      LOCATION: '/sessions/:id/location',
      END: '/sessions/:id/end',
    },

    CALLING: {
      TOKEN: '/calls/token',
      RESOLVE: '/calls/resolve',
      CREATE: '/calls',
      END: '/calls/end',
    },

    EMERGENCY: {
      // SOS alert endpoint (POST /api/sos)
      ALERT: '/sos',
      CONTACTS: '/emergency/contacts',
    },
  },
};

export default API_CONFIG;
