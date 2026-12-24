const API_URL = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? '/api' : 'https://exam-saarthi-7f8w.onrender.com/api')
).replace(/\/+$/, '');

let authToken = null;

export const setAuthToken = (token) => {
  authToken = token || null;
};

const getAuthHeaders = () => {
  return {
    'Content-Type': 'application/json',
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  };
};

// ⭐ Safe JSON parser — empty ya HTML response handle karta hai
const safeJson = async (res) => {
  const text = await res.text();

  if (!text || text.trim() === '') {
    throw new Error(
      `Server returned empty response (status: ${res.status}). Please try again.`
    );
  }

  try {
    return JSON.parse(text);
  } catch (err) {
    if (text.trim().startsWith('<')) {
      throw new Error(
        `Server returned HTML instead of JSON. Check backend URL. (status: ${res.status})`
      );
    }
    throw new Error(
      `Invalid JSON response (status: ${res.status}): ${text.substring(0, 200)}`
    );
  }
};

// ⭐ Cookies clear karne ka helper (431 fix)
const clearAllCookies = () => {
  if (typeof document === 'undefined') return;

  document.cookie.split(';').forEach((c) => {
    const name = c.split('=')[0].trim();
    if (!name) return;

    const expire = 'expires=Thu, 01 Jan 1970 00:00:00 GMT';
    const paths = ['/', ''];
    const domains = [
      '',
      `;domain=${window.location.hostname}`,
      `;domain=.${window.location.hostname}`,
      ';domain=.examsaarthi.com',
      ';domain=examsaarthi.com',
    ];

    paths.forEach((path) => {
      domains.forEach((domain) => {
        document.cookie = `${name}=;${expire};path=${path}${domain}`;
      });
    });
  });
};

export const api = {
  askPaperAssistant: async ({ question, file, consent }) => {
    const formData = new FormData();
    formData.set('question', question || '');
    formData.set('consent', consent ? 'true' : 'false');
    if (file) formData.set('file', file);

    const res = await fetch(`${API_URL}/assistant/ask`, {
      method: 'POST',
      credentials: 'omit',
      body: formData,
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'The Exam Saarthi Paper Assistant could not respond.');
    return data;
  },

  sendRegistrationOtp: async (email) => {
    const res = await fetch(`${API_URL}/auth/register/send-otp`, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Unable to send verification code');
    return data;
  },

  // ===== REGISTER =====
  register: async (userData) => {
    let res;
    try {
      res = await fetch(`${API_URL}/auth/register`, {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(userData),
      });
    } catch (error) {
      throw new Error('Unable to connect to the server. Please try again.');
    }
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Registration failed');
    return data;
  },

  // ===== LOGIN =====
  login: async (email, password) => {
    let res;
    try {
      res = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
    } catch (error) {
      throw new Error('Unable to connect to the server. Please try again.');
    }
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Login failed');
    return data;
  },

  // ===== GOOGLE - Get OAuth URL =====
  getGoogleUrl: async () => {
    const res = await fetch(`${API_URL}/auth/google`, {
      credentials: 'omit',
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Google login failed');
    return data;
  },

  // ===== GOOGLE - OAuth callback sync =====
  oauthCallback: async (accessToken, signupProfile = null) => {
    const res = await fetch(`${API_URL}/auth/oauth-callback`, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token: accessToken, signup_profile: signupProfile }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'OAuth failed');
    return data;
  },

  // ===== LOGOUT (431 fix ke saath) =====
  logout: async () => {
    try {
      await fetch(`${API_URL}/auth/logout`, {
        method: 'POST',
        credentials: 'omit',
        headers: authToken
          ? { Authorization: `Bearer ${authToken}` }
          : {},
      });
    } catch (err) {
      // Silent fail — cookies fir bhi clear karni hain
    }

    // ⭐⭐⭐ SAB cookies clear karein (431 error ka asli fix) ⭐⭐⭐
    clearAllCookies();

    // LocalStorage aur SessionStorage clear karein
    if (typeof localStorage !== 'undefined') localStorage.clear();
    if (typeof sessionStorage !== 'undefined') sessionStorage.clear();

    // Token reset
    authToken = null;
  },

  // ===== GET ME =====
  getMe: async () => {
    const res = await fetch(`${API_URL}/auth/me`, {
      credentials: 'omit',
      headers: authToken
        ? { Authorization: `Bearer ${authToken}` }
        : {},
    });
    return safeJson(res);
  },

  recordSiteVisit: async () => {
    const res = await fetch(`${API_URL}/auth/visit`, {
      method: 'POST',
      credentials: 'omit',
      headers: getAuthHeaders(),
      body: JSON.stringify({ access_token: authToken }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to update site visit activity');
    return data;
  },

  getNotifications: async ({ all = false } = {}) => {
    const params = new URLSearchParams();
    if (all) params.set('all', 'true');
    const query = params.toString();
    const res = await fetch(`${API_URL}/auth/notifications${query ? `?${query}` : ''}`, {
      credentials: 'omit',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to load notifications');
    return data;
  },

  markNotificationRead: async (notificationId) => {
    const res = await fetch(`${API_URL}/auth/notifications/read`, {
      method: 'POST',
      credentials: 'omit',
      headers: getAuthHeaders(),
      body: JSON.stringify({ notificationId, access_token: authToken }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to update notification');
    return data;
  },

  markAllNotificationsRead: async () => {
    const res = await fetch(`${API_URL}/auth/notifications/read-all`, {
      method: 'POST',
      credentials: 'omit',
      headers: getAuthHeaders(),
      body: JSON.stringify({ access_token: authToken }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to update notifications');
    return data;
  },

  submitContact: async (contactData) => {
    const res = await fetch(`${API_URL}/auth/contacts`, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(contactData),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to send contact message');
    return data;
  },

  // ===== UPDATE PROFILE =====
  updateProfile: async (profileData) => {
    const res = await fetch(`${API_URL}/auth/profile`, {
      method: 'PATCH',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...profileData,
        access_token: authToken,
      }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Profile update failed');
    return data;
  },

  // ===== ADMIN: GET USERS =====
  getAdminUsers: async () => {
    const res = await fetch(`${API_URL}/auth/admin/users`, {
      method: 'POST',
      credentials: 'omit',
      headers: getAuthHeaders(),
      body: JSON.stringify({ access_token: authToken }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to load users');
    return data;
  },

  // ===== ADMIN: GET CONTACT QUERIES =====
  getAdminContacts: async () => {
    const res = await fetch(`${API_URL}/auth/admin/contacts/list`, {
      method: 'POST',
      credentials: 'omit',
      headers: getAuthHeaders(),
      body: JSON.stringify({ access_token: authToken }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to load contact queries');
    return data;
  },

  getAdminAssistantQuestions: async () => {
    const res = await fetch(`${API_URL}/auth/admin/assistant-questions/list`, {
      method: 'POST',
      credentials: 'omit',
      headers: getAuthHeaders(),
      body: JSON.stringify({ access_token: authToken }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to load Paper Assistant questions');
    return data;
  },

  deleteAdminAssistantQuestion: async (questionId) => {
    const res = await fetch(`${API_URL}/auth/admin/assistant-questions/delete`, {
      method: 'POST',
      credentials: 'omit',
      headers: getAuthHeaders(),
      body: JSON.stringify({ questionId, access_token: authToken }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to delete Paper Assistant question');
    return data;
  },

  // ===== ADMIN: EMAIL A CONTACT QUERY REPLY =====
  replyToContact: async (contactId, response) => {
    const res = await fetch(`${API_URL}/auth/admin/contacts/reply`, {
      method: 'POST',
      credentials: 'omit',
      headers: getAuthHeaders(),
      body: JSON.stringify({ contactId, response, access_token: authToken }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to send reply');
    return data;
  },

  // ===== ADMIN: SEND IN-APP AND EMAIL NOTIFICATIONS =====
  sendAdminNotification: async (notification) => {
    const res = await fetch(`${API_URL}/auth/admin/notifications`, {
      method: 'POST',
      credentials: 'omit',
      headers: getAuthHeaders(),
      body: JSON.stringify({ ...notification, access_token: authToken }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to send notifications');
    return data;
  },

  // ===== ADMIN: CREATE PAPER =====
  createPaper: async (paperData) => {
    const res = await fetch(`${API_URL}/auth/admin/papers`, {
      method: 'POST',
      credentials: 'omit',
      headers: getAuthHeaders(),
      body: JSON.stringify({ ...paperData, access_token: authToken }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to save paper');
    return data;
  },

  // ===== ADMIN: GET ALL PAPERS =====
  getAdminPapers: async () => {
    const res = await fetch(`${API_URL}/auth/admin/papers/list`, {
      method: 'POST',
      credentials: 'omit',
      headers: getAuthHeaders(),
      body: JSON.stringify({ access_token: authToken }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to load papers');
    return data;
  },

  // ===== GET PAPERS FOR A COURSE =====
  getPapers: async (courseName) => {
    const params = new URLSearchParams({ course: courseName });
    const res = await fetch(`${API_URL}/auth/papers?${params.toString()}`, {
      credentials: 'omit',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to load papers');
    return data;
  },

  // ===== ADMIN: RESET USER PASSWORD =====
  resetUserPassword: async (userId, newPassword) => {
    const res = await fetch(`${API_URL}/auth/admin/reset-password`, {
      method: 'POST',
      credentials: 'omit',
      headers: getAuthHeaders(),
      body: JSON.stringify({ userId, newPassword, access_token: authToken }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to reset password');
    return data;
  },

  // ===== ADMIN: GET USER LOGS =====
  getAdminLogs: async () => {
    const res = await fetch(`${API_URL}/auth/admin/logs`, {
      method: 'POST',
      credentials: 'omit',
      headers: getAuthHeaders(),
      body: JSON.stringify({ access_token: authToken }),
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.message || 'Failed to load logs');
    return data;
  },
};
