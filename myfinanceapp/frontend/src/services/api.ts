// API Service with Axios
import axios, {
  AxiosError,
  InternalAxiosRequestConfig,
  AxiosResponse,
} from "axios";

// If VITE_API_URL is not set, default to same-origin requests.
// This works with:
// - Vite dev proxy (/api -> :8000)
// - nginx reverse proxy in the unified Docker image
const API_BASE_URL = import.meta.env.VITE_API_URL ?? "";

// Helper to check if debug logging is enabled
const isDebugEnabled = () => {
  try {
    const debugSettings = localStorage.getItem("debug_settings");
    if (debugSettings) {
      const settings = JSON.parse(debugSettings);
      return (
        settings.debug_show_logs === true ||
        settings.debug_log_api_calls === true
      );
    }
  } catch (e) {
    // Ignore parse errors
  }
  return false;
};

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

// Request interceptor to add auth token and debug logging
api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    // Security note: storing JWT in localStorage is vulnerable to XSS attacks.
    // A more secure alternative is httpOnly cookies, but that requires server-side changes.
    const token = localStorage.getItem("access_token");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    // Debug logging
    if (isDebugEnabled()) {
      console.log(
        `[DEBUG API] → ${config.method?.toUpperCase()} ${config.url}`,
        {
          params: config.params,
          data: config.data,
        },
      );
    }

    return config;
  },
  (error: AxiosError) => {
    if (isDebugEnabled()) {
      console.error("[DEBUG API] Request error:", error);
    }
    return Promise.reject(error);
  },
);

// Track whether a token refresh is already in progress
let isRefreshing = false;
let refreshSubscribers: ((token: string) => void)[] = [];

function onTokenRefreshed(token: string) {
  refreshSubscribers.forEach((cb) => cb(token));
  refreshSubscribers = [];
}

function addRefreshSubscriber(cb: (token: string) => void) {
  refreshSubscribers.push(cb);
}

// Response interceptor to handle auth errors and debug logging
api.interceptors.response.use(
  (response: AxiosResponse) => {
    // Debug logging
    if (isDebugEnabled()) {
      console.log(
        `[DEBUG API] ← ${response.status} ${response.config.method?.toUpperCase()} ${response.config.url}`,
        {
          data: response.data,
        },
      );
    }
    return response;
  },
  async (error: AxiosError) => {
    // Debug logging
    if (isDebugEnabled()) {
      console.error(
        `[DEBUG API] ← ${error.response?.status || "ERROR"} ${error.config?.method?.toUpperCase()} ${error.config?.url}`,
        {
          error: error.response?.data || error.message,
        },
      );
    }

    const originalRequest = error.config as InternalAxiosRequestConfig & {
      _retry?: boolean;
    };

    if (error.response?.status === 401 && !originalRequest._retry) {
      // Don't try to refresh if the failing request is the refresh endpoint itself
      if (originalRequest.url === "/api/auth/refresh") {
        localStorage.removeItem("access_token");
        localStorage.removeItem("refresh_token");
        localStorage.removeItem("user");
        window.location.href = "/login";
        return Promise.reject(error);
      }

      const refreshToken = localStorage.getItem("refresh_token");
      if (!refreshToken) {
        // No refresh token — logout immediately
        localStorage.removeItem("access_token");
        localStorage.removeItem("user");
        window.location.href = "/login";
        return Promise.reject(error);
      }

      if (isRefreshing) {
        // Another refresh is already in progress — queue this request
        return new Promise((resolve) => {
          addRefreshSubscriber((newToken: string) => {
            originalRequest.headers.Authorization = `Bearer ${newToken}`;
            resolve(api(originalRequest));
          });
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const response = await axios.post(
          `${API_BASE_URL}/api/auth/refresh`,
          { refresh_token: refreshToken },
          { headers: { "Content-Type": "application/json" } },
        );

        const {
          access_token,
          refresh_token: newRefreshToken,
          user,
        } = response.data;
        localStorage.setItem("access_token", access_token);
        if (newRefreshToken) {
          localStorage.setItem("refresh_token", newRefreshToken);
        }
        if (user) {
          localStorage.setItem("user", JSON.stringify(user));
        }

        isRefreshing = false;
        onTokenRefreshed(access_token);

        // Retry the original request with the new token
        originalRequest.headers.Authorization = `Bearer ${access_token}`;
        return api(originalRequest);
      } catch (refreshError) {
        isRefreshing = false;
        refreshSubscribers = [];
        localStorage.removeItem("access_token");
        localStorage.removeItem("refresh_token");
        localStorage.removeItem("user");
        window.location.href = "/login";
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  },
);

export default api;

// Auth API
export const authAPI = {
  // Each person's look: { look: 'classic' | 'new', theme: 'device' | 'light' | 'dark' }
  getAppearance: () => api.get("/api/auth/appearance"),
  setAppearance: (data: { look: string; theme: string }) =>
    api.put("/api/auth/appearance", data),
  login: (username: string, password: string) =>
    api.post("/api/auth/token", new URLSearchParams({ username, password }), {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    }),
  refresh: (refreshToken: string) =>
    api.post("/api/auth/refresh", { refresh_token: refreshToken }),
  verifyMFA: (token: string, mfaToken: string) =>
    api.post(
      "/api/auth/mfa/verify",
      { token: mfaToken },
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    ),
  getCurrentUser: () => api.get("/api/auth/me"),
  changePassword: (
    oldPassword: string,
    newPassword: string,
    revokeDeviceKeys: boolean = false,
  ) =>
    api.post("/api/auth/change-password", {
      old_password: oldPassword,
      new_password: newPassword,
      revoke_device_keys: revokeDeviceKeys,
    }),
  /** Ends every session, this one included; optionally the phone keys too. */
  logoutEverywhere: (revokeDeviceKeys: boolean) =>
    api.post("/api/auth/logout-all", { revoke_device_keys: revokeDeviceKeys }),
  listDeviceKeys: () => api.get("/api/auth/device-keys"),
  revokeDeviceKey: (id: number) => api.delete(`/api/auth/device-keys/${id}`),
  setupMFA: () => api.post("/api/auth/mfa/setup"),
  enableMFA: (token: string) => api.post("/api/auth/mfa/enable", { token }),
  disableMFA: () => api.post("/api/auth/mfa/disable"),
  listUsers: () => api.get("/api/auth/users"),
  registerUser: (data: Record<string, unknown>) =>
    api.post("/api/auth/register", data),
  updateUser: (userId: number, data: Record<string, unknown>) =>
    api.put(`/api/auth/users/${userId}`, data),
  deleteUser: (userId: number) => api.delete(`/api/auth/users/${userId}`),
  resetUserPassword: (
    userId: number,
    newPassword: string,
    requireChangeOnLogin: boolean = true,
  ) =>
    api.post(`/api/auth/users/${userId}/reset-password`, {
      new_password: newPassword,
      require_change_on_login: requireChangeOnLogin,
    }),
  getLoginHistory: (userId?: number, limit: number = 50) =>
    api.get("/api/auth/login-history", { params: { user_id: userId, limit } }),
};

// Currencies API
export const currenciesAPI = {
  getAll: (activeOnly: boolean = true) =>
    api.get(`/api/currencies/?active_only=${activeOnly}`),
  getByCode: (code: string) => api.get(`/api/currencies/${code}`),
  create: (data: Record<string, unknown>) => api.post("/api/currencies/", data),
  update: (code: string, data: Record<string, unknown>) =>
    api.put(`/api/currencies/${code}`, data),
  delete: (code: string) => api.delete(`/api/currencies/${code}`),
  getAccountTypes: () => api.get("/api/currencies/account-types/list"),
  getRateHistory: (code: string) =>
    api.get(`/api/currencies/${code}/rate-history`),
  recordRate: (code: string, rateToEur: number, effectiveDate?: string) =>
    api.post(`/api/currencies/${code}/rate-history`, {
      rate_to_eur: rateToEur,
      effective_date: effectiveDate,
    }),
  // The daily rates from the European Central Bank
  getRateStatus: () => api.get("/api/currencies/rates/status"),
  refreshRates: () => api.post("/api/currencies/rates/refresh"),
};

// Accounts API
export const accountsAPI = {
  /** What a savings plan without holdings (gold) is worth on its statement. */
  setStatement: (id: number, value: number | null, date: string | null) =>
    api.put(`/api/accounts/${id}/statement`, { value, date }),
  getAll: () => api.get("/api/accounts/"),
  getById: (id: number) => api.get(`/api/accounts/${id}`),
  create: (data: Record<string, unknown>) => api.post("/api/accounts/", data),
  update: (id: number, data: Record<string, unknown>) =>
    api.put(`/api/accounts/${id}`, data),
  delete: (id: number) => api.delete(`/api/accounts/${id}`),
  // Banks
  getBanks: () => api.get("/api/accounts/banks/all"),
  createBank: (data: Record<string, unknown>) =>
    api.post("/api/accounts/banks/", data),
  updateBank: (id: number, data: Record<string, unknown>) =>
    api.put(`/api/accounts/banks/${id}`, data),
  deleteBank: (id: number) => api.delete(`/api/accounts/banks/${id}`),
  // Owners
  getOwners: () => api.get("/api/accounts/owners/all"),
  createOwner: (data: Record<string, unknown>) =>
    api.post("/api/accounts/owners/", data),
  updateOwner: (id: number, data: Record<string, unknown>) =>
    api.put(`/api/accounts/owners/${id}`, data),
  deleteOwner: (id: number) => api.delete(`/api/accounts/owners/${id}`),
  // Summary
  getSummary: () => api.get("/api/accounts/summary/balances"),
  // Validations
  createValidation: (data: Record<string, unknown>) =>
    api.post("/api/accounts/validations/", data),
  getValidations: (accountId: number, limit: number = 10) =>
    api.get(`/api/accounts/${accountId}/validations?limit=${limit}`),
  getLatestValidation: (accountId: number) =>
    api.get(`/api/accounts/${accountId}/validations/latest`),
  // Investigation & debugging
  investigate: (accountId: number) =>
    api.get(`/api/accounts/${accountId}/investigate`),
  searchByBank: (bankName: string) =>
    api.get(`/api/accounts/search/${bankName}`),
  // Balance recalculation
  recalculateBalances: () => api.post("/api/accounts/recalculate-balances"),
};

// Transactions API
export const transactionsAPI = {
  getAll: (params?: Record<string, unknown>) =>
    api.get("/api/transactions/", { params }),
  getById: (id: number) => api.get(`/api/transactions/${id}`),
  create: (data: Record<string, unknown>) =>
    api.post("/api/transactions/", data),
  update: (id: number, data: Record<string, unknown>) =>
    api.put(`/api/transactions/${id}`, data),
  delete: (id: number) => api.delete(`/api/transactions/${id}`),
  search: (filters: Record<string, unknown>) =>
    api.post("/api/transactions/search", filters),
  getSummary: (params?: Record<string, unknown>) =>
    api.get("/api/transactions/stats/summary", { params }),
  getSummaryByOwner: (params?: Record<string, unknown>) =>
    api.get("/api/transactions/stats/summary-by-owner", { params }),
  autoCategorize: (recipient: string, description?: string) =>
    api.post("/api/transactions/auto-categorize", { recipient, description }),
  getAllTags: () => api.get("/api/transactions/tags/all"),
  getAllRecipients: () => api.get("/api/transactions/recipients/all"),
  /** Record a refund or reimbursement of an expense (positive, same category). */
  /** Turn money that came in (filed as income) into a refund of an expense. */
  makeRefund: (
    transactionId: number,
    body: { expense_id?: number; parts?: { expense_id: number; amount: number }[] },
  ) => api.post(`/api/transactions/${transactionId}/make-refund`, body),
  /** Give the ticked lines another category and subcategory. */
  recategorize: (transactionIds: number[], subtypeId: number) =>
    api.post("/api/transactions/recategorize", {
      transaction_ids: transactionIds,
      subtype_id: subtypeId,
    }),
  /** Mark the ticked lines as holiday, friends & family, or usual (null). */
  setOccasion: (transactionIds: number[], occasion: string | null) =>
    api.post("/api/transactions/occasion", { transaction_ids: transactionIds, occasion }),
  createRefund: (expenseId: number, data: Record<string, unknown>) =>
    api.post(`/api/transactions/${expenseId}/refunds`, data),
  /** Recent expenses that can still take a refund, searched by text or amount. */
  getRefundable: (recipient: string, limit: number = 20) =>
    api.get("/api/transactions/refundable", { params: { recipient, limit } }),
  getRefundRecipients: () => api.get("/api/transactions/refundable/recipients"),
  getCategorizerStatus: () => api.get("/api/transactions/categorizer/status"),
  exportCsv: (params?: Record<string, unknown>) =>
    api.get("/api/transactions/export/csv", { params, responseType: "blob" }),
  trainCategorizer: () => api.post("/api/transactions/train-categorizer"),
};

// Recipients API
export const recipientsAPI = {
  getAll: () => api.get("/api/recipients/"),
  create: (name: string) => api.post("/api/recipients/", { name }),
  /** Without confirm this only reports what would change. */
  rename: (id: number, newName: string, confirm = false) =>
    api.post(`/api/recipients/${id}/rename`, { new_name: newName, confirm }),
  delete: (id: number) => api.delete(`/api/recipients/${id}`),
  getDuplicates: () => api.get("/api/recipients/duplicates"),
  unifyDuplicates: () => api.post("/api/recipients/duplicates/unify"),
};

// Categories API
export const categoriesAPI = {
  // Rules: "lines whose shop or description contains REWE go to Groceries".
  getRules: () => api.get("/api/categories/rules"),
  saveRule: (data: { match_text: string; subtype_id: number }) =>
    api.post("/api/categories/rules", data),
  deleteRule: (id: number) => api.delete(`/api/categories/rules/${id}`),
  matchRule: (recipient?: string, description?: string) =>
    api.get("/api/categories/rules/match", { params: { recipient, description } }),
  getTypes: () => api.get("/api/categories/types"),
  getSubtypes: (typeId?: number) =>
    api.get("/api/categories/subtypes", { params: { type_id: typeId } }),
  getHierarchy: () => api.get("/api/categories/hierarchy"),
  createType: (data: Record<string, unknown>) =>
    api.post("/api/categories/types", data),
  createSubtype: (data: Record<string, unknown>) =>
    api.post("/api/categories/subtypes", data),
  updateType: (id: number, data: Record<string, unknown>) =>
    api.put(`/api/categories/types/${id}`, data),
  deleteType: (id: number) => api.delete(`/api/categories/types/${id}`),
  updateSubtype: (id: number, data: Record<string, unknown>) =>
    api.put(`/api/categories/subtypes/${id}`, data),
  deleteSubtype: (id: number) => api.delete(`/api/categories/subtypes/${id}`),
  /** Move the lines entered by hand under a subcategory to another one. */
  moveRows: (id: number, toSubtypeId: number) =>
    api.post(`/api/categories/subtypes/${id}/move-rows`, {
      to_subtype_id: toSubtypeId,
    }),
};

// Envelopes API
export const envelopesAPI = {
  getAll: (includeInactive: boolean = false) =>
    api.get(`/api/envelopes/?include_inactive=${includeInactive}`),
  create: (data: Record<string, unknown>) => api.post("/api/envelopes/", data),
  update: (id: number, data: Record<string, unknown>) =>
    api.put(`/api/envelopes/${id}`, data),
  delete: (id: number) => api.delete(`/api/envelopes/${id}`),
  permanentDelete: (id: number) =>
    api.delete(`/api/envelopes/${id}?permanent=true`),
  reactivate: (id: number) => api.put(`/api/envelopes/${id}/reactivate`),
  getTransactions: (id: number) => api.get(`/api/envelopes/${id}/transactions`),
  addTransaction: (data: Record<string, unknown>) =>
    api.post("/api/envelopes/transactions", data),
  /** Correct or remove one entry of a goal (2.42.0). */
  updateTransaction: (entryId: number, data: Record<string, unknown>) =>
    api.put(`/api/envelopes/transactions/${entryId}`, data),
  deleteTransaction: (entryId: number) =>
    api.delete(`/api/envelopes/transactions/${entryId}`),
  /** Move some of a goal's money to another account: its total stays. */
  move: (goalId: number, data: Record<string, unknown>) =>
    api.post(`/api/envelopes/${goalId}/move`, data),
  /** Per account: its balance, what goals have set aside, what is free. */
  getAllocationsByAccount: () => api.get("/api/envelopes/allocations/by-account"),
  /** What the goals that keep going could be worth, year by year (2.45.0). */
  getProjection: (years: number = 20) =>
    api.get(`/api/envelopes/projection?years=${years}`),
};

// Payments read from the phone, for review (2.44.0)
export const phoneAPI = {
  getProposals: (status?: string) =>
    api.get("/api/phone/proposals", { params: status ? { status } : {} }),
  waiting: () => api.get("/api/phone/proposals/count"),
  /** add | done | skip | already | reopen */
  act: (id: number, action: string, body?: Record<string, unknown>) =>
    api.post(`/api/phone/proposals/${id}/${action}`, body ?? {}),
  getLinks: () => api.get("/api/phone/links"),
  forgetLink: (id: number) => api.delete(`/api/phone/links/${id}`),
};

// Debts API
export const debtsAPI = {
  getAll: (includeInactive: boolean = false) =>
    api.get(`/api/debts/?include_inactive=${includeInactive}`),
  create: (data: Record<string, unknown>) => api.post("/api/debts/", data),
  update: (id: number, data: Record<string, unknown>) =>
    api.put(`/api/debts/${id}`, data),
  delete: (id: number) => api.delete(`/api/debts/${id}`),
  getSummary: () => api.get("/api/debts/summary"),
  /** Money received from a loan, in one go or in parts. */
  addLoanReceived: (debtId: number, data: Record<string, unknown>) =>
    api.post(`/api/debts/${debtId}/received`, data),
  /** A line of money coming in becomes money received from a loan. */
  makeLoanReceived: (debtId: number, transactionId: number) =>
    api.post(`/api/debts/${debtId}/received/from/${transactionId}`),
  getPayments: (id: number) => api.get(`/api/debts/${id}/payments`),
  addPayment: (data: Record<string, unknown>) =>
    api.post("/api/debts/payments", data),
  /** Removes both ledger rows and gives the debt its balance back. */
  deletePayment: (paymentId: number) =>
    api.delete(`/api/debts/payments/${paymentId}`),
  /** Corrects a payment: its ledger rows and the loan balance change together. */
  updatePayment: (paymentId: number, data: Record<string, unknown>) =>
    api.put(`/api/debts/payments/${paymentId}`, data),
  getSchedule: (id: number) => api.get(`/api/debts/${id}/schedule`),
};

// Investments API
export const investmentsAPI = {
  // Securities (master list)
  getSecurities: (params: Record<string, unknown> = {}) =>
    api.get("/api/investments/securities", { params }),
  createSecurity: (data: Record<string, unknown>) =>
    api.post("/api/investments/securities", data),
  updateSecurity: (id: number, data: Record<string, unknown>) =>
    api.put(`/api/investments/securities/${id}`, data),
  deleteSecurity: (id: number) =>
    api.delete(`/api/investments/securities/${id}`),

  // Holdings
  getHoldings: () => api.get("/api/investments/holdings"),
  createHolding: (data: Record<string, unknown>) =>
    api.post("/api/investments/holdings", data),
  updateHolding: (id: number, data: Record<string, unknown>) =>
    api.put(`/api/investments/holdings/${id}`, data),
  deleteHolding: (id: number) => api.delete(`/api/investments/holdings/${id}`),
  getMonthly: (
    params: { start_date?: string; end_date?: string; owner_id?: number } = {},
  ) =>
    api.get("/api/investments/monthly", { params }),
  getSummary: (params: { owner_id?: number; account_id?: number } = {}) =>
    api.get("/api/investments/summary", { params }),
  getTransactions: () => api.get("/api/investments/transactions"),
  addTransaction: (data: Record<string, unknown>) =>
    api.post("/api/investments/transactions", data),
  createTransaction: (data: Record<string, unknown>) =>
    api.post("/api/investments/transactions", data),
  /** A fee the investment account charges outside any trade. */
  addAccountFee: (data: Record<string, unknown>) =>
    api.post("/api/investments/account-fee", data),
  updateTransaction: (id: number, data: Record<string, unknown>) =>
    api.put(`/api/investments/transactions/${id}`, data),
  deleteTransaction: (id: number) =>
    api.delete(`/api/investments/transactions/${id}`),
  lookupISIN: (isin: string) => api.get(`/api/investments/lookup/isin/${isin}`),
  /** What a fonds euros is worth on its statement; null value clears it. */
  setHoldingStatement: (id: number, value: number | null, date: string | null) =>
    api.put(`/api/investments/holdings/${id}/statement`, { value, date }),
  updateHoldingPrice: (holdingId: number) =>
    api.post(`/api/investments/holdings/${holdingId}/update-price`),
  updateAllPrices: () =>
    api.post("/api/investments/holdings/update-all-prices"),
  getPriceUpdateStatus: () =>
    api.get("/api/investments/holdings/price-update-status"),
};

// Work Profiles API
export const workProfilesAPI = {
  getAll: (displayCurrency?: string) =>
    api.get("/api/work-profiles/", {
      params: displayCurrency
        ? { display_currency: displayCurrency }
        : undefined,
    }),
  getByOwner: (ownerId: number) => api.get(`/api/work-profiles/${ownerId}`),
  create: (data: Record<string, unknown>) =>
    api.post("/api/work-profiles/", data),
  update: (ownerId: number, data: Record<string, unknown>) =>
    api.put(`/api/work-profiles/${ownerId}`, data),
  delete: (ownerId: number) => api.delete(`/api/work-profiles/${ownerId}`),
  calculate: (amount: number, ownerId: number, amountCurrency?: string) =>
    api.post("/api/work-profiles/calculate", null, {
      params: {
        amount,
        owner_id: ownerId,
        ...(amountCurrency && { amount_currency: amountCurrency }),
      },
    }),
};

// Backups API
export const backupsAPI = {
  getAll: () => api.get("/api/backups/"),
  create: (data: Record<string, unknown>) => api.post("/api/backups/", data),
  restore: (id: string) => api.post(`/api/backups/${id}/restore`),
  delete: (id: string) => api.delete(`/api/backups/${id}`),
  download: (id: string) =>
    api.get(`/api/backups/${id}/download`, { responseType: "blob" }),
  // Everything entered in the app, as a zip of spreadsheet (CSV) files.
  exportAll: () => api.get("/api/backups/export", { responseType: "blob" }),
  upload: (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return api.post("/api/backups/upload", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  getSettings: () => api.get("/api/backups/settings"),
  updateSettings: (data: Record<string, unknown>) =>
    api.put("/api/backups/settings", data),
  cleanup: () => api.post("/api/backups/cleanup"),
  // Cloud backup APIs
  getCloudConfig: () => api.get("/api/backups/cloud/config"),
  updateCloudConfig: (data: Record<string, unknown>) =>
    api.put("/api/backups/cloud/config", data),
  listCloudBackups: () => api.get("/api/backups/cloud/backups"),
  syncToCloud: (backupId: string) =>
    api.post(`/api/backups/cloud/${backupId}/sync`),
};

// Settings API
export const settingsAPI = {
  getAll: () => api.get("/api/settings/"),
  get: (key: string) => api.get(`/api/settings/${key}`),
  update: (key: string, value: unknown) =>
    api.put(`/api/settings/${key}`, { value }),
  getDataCheck: () => api.get("/api/settings/data-check"),
  /** Takes a backup, then runs one repair from the Data check. */
  runDataRepair: (repair: string) =>
    api.post("/api/settings/data-check/repair", { repair }),
};

// Budgets API
export const budgetsAPI = {
  getAll: (includeInactive: boolean = false) =>
    api.get(`/api/budgets/?include_inactive=${includeInactive}`),
  getById: (id: number) => api.get(`/api/budgets/${id}`),
  create: (data: Record<string, unknown>) => api.post("/api/budgets/", data),
  update: (id: number, data: Record<string, unknown>) =>
    api.put(`/api/budgets/${id}`, data),
  delete: (id: number) => api.delete(`/api/budgets/${id}`),
  getVsActual: (year: number, month: number) =>
    api.get(`/api/budgets/vs-actual/${year}/${month}`),
};

// Reports API
// Period-based reports accept either a duration (months / year+month) or an
// explicit start_date+end_date range — the "Custom Range" option on the
// Reports page. Undefined entries are dropped by axios, so callers can pass
// whichever half applies.
export interface ReportPeriodParams {
  months?: number;
  year?: number;
  month?: number;
  start_date?: string;
  end_date?: string;
  owner_id?: number;
}

export const reportsAPI = {
  /** Reports › Review: a month (or a year, without `month`) on one page. */
  getReview: (params: { year: number; month?: number; owner_id?: number }) =>
    api.get("/api/reports/review", { params }),
  /** What the portfolio did in a period. */
  // Dividends expected over the next 12 months, from the last 12.
  getDividendsAhead: (ownerId?: number) =>
    api.get("/api/reports/investments/dividends-ahead", { params: { owner_id: ownerId } }),
  // Money-weighted return since the first investment.
  getInvestmentsYearlyReturn: (ownerId?: number) =>
    api.get("/api/reports/investments/yearly-return", { params: { owner_id: ownerId } }),
  getInvestments: (params: {
    start_date: string;
    end_date: string;
    owner_id?: number;
    account_id?: number;
  }) => api.get("/api/reports/investments", { params }),
  /** A period's income and where it went: spent, invested, repaid or kept. */
  getWhereMoneyWent: (params: {
    start_date?: string;
    end_date?: string;
    owner_id?: number;
  }) => api.get("/api/reports/where-money-went", { params }),
  getNetWorth: (params?: { owner_id?: number }) =>
    api.get("/api/reports/net-worth", { params }),
  getNetWorthTrend: (params: ReportPeriodParams = { months: 12 }) =>
    api.get("/api/reports/net-worth/trend", { params }),
  /** Net worth at the end of each date and the change between (change_percent
   *  is null when the start is 0). */
  getNetWorthChange: (params: {
    start_date: string;
    end_date: string;
    owner_id?: number;
  }) => api.get("/api/reports/net-worth/change", { params }),
  getSpendingByCategory: (params?: Record<string, unknown>) =>
    api.get("/api/reports/spending-by-category", { params }),
  getIncomeVsExpenses: (params?: Record<string, unknown>) =>
    api.get("/api/reports/income-vs-expenses", { params }),
  /** reviewMonth (YYYY-MM, a past month) adds its forecast vs what was spent. */
  // Bills still to come, found from past payments (nothing is written).
  getUpcomingBills: (days: number = 30) =>
    api.get("/api/reports/upcoming-bills", { params: { days } }),
  // "Not a bill" (hidden) and Restore.
  setBillHidden: (payee: string, category: string, hidden: boolean) =>
    api.post("/api/reports/upcoming-bills/hidden", { payee, category, hidden }),
  getSpendingPrediction: (monthsAhead: number = 1, reviewMonth?: string) =>
    api.get("/api/reports/spending-prediction", {
      params: { months_ahead: monthsAhead, review_month: reviewMonth },
    }),
  getMonthlySummary: (params: ReportPeriodParams) =>
    api.get("/api/reports/monthly-summary", { params }),
  getTagReport: (tag: string, params?: Record<string, unknown>) =>
    api.get(`/api/reports/tags/${tag}`, { params }),
  getSpendingTrends: (
    params: ReportPeriodParams & { category?: string } = { months: 6 },
  ) => api.get("/api/reports/spending-trends", { params }),
  getCategoryBreakdown: (params: ReportPeriodParams & { type_id: number }) =>
    api.get("/api/reports/category-breakdown", { params }),
  getYearByYear: (params: ReportPeriodParams) =>
    api.get("/api/reports/year-by-year", { params }),
};

// Alerts API
export const alertsAPI = {
  getConfig: () => api.get("/api/alerts/config"),
  updateEmailSettings: (data: Record<string, unknown>) =>
    api.put("/api/alerts/email", data),
  updateThresholds: (data: Record<string, unknown>) =>
    api.put("/api/alerts/thresholds", data),
  sendTestEmail: (email: string) =>
    api.post("/api/alerts/test-email", { to_email: email }),
  getHistory: (limit: number = 20) =>
    api.get(`/api/alerts/history?limit=${limit}`),
  disableEmail: () => api.post("/api/alerts/disable-email"),
};

// Month close (2.48.0): last month's checklist on the dashboard, each person's
// "I've added all my lines" tick, and its settings (Notifications page).
export const monthCloseAPI = {
  status: () => api.get("/api/month-close/"),
  tick: (month: string, done: boolean) =>
    api.post("/api/month-close/tick", { month, done }),
  // An account checked by hand (a credit card): "I've checked it".
  checkAccount: (month: string, account_id: number, done: boolean) =>
    api.post("/api/month-close/account-check", { month, account_id, done }),
  getSettings: () => api.get("/api/month-close/settings"),
  saveSettings: (data: Record<string, unknown>) =>
    api.put("/api/month-close/settings", data),
};

// In-app notifications (the bell). Reading the list runs the budget check.
export const notificationsAPI = {
  list: (limit: number = 20) => api.get(`/api/notifications/?limit=${limit}`),
  markRead: (ids?: number[]) =>
    api.post("/api/notifications/read", ids ? { ids } : {}),
  getSignal: () => api.get("/api/notifications/signal"),
  saveSignal: (data: Record<string, unknown>) =>
    api.put("/api/notifications/signal", data),
  testSignal: (data: Record<string, unknown>) =>
    api.post("/api/notifications/signal/test", data),
};

// Payment-app notifications collected by the phone app (admin)
export const captureAPI = {
  list: () => api.get("/api/capture/notifications"),
  remove: (id: number) => api.delete(`/api/capture/notifications/${id}`),
  clear: () => api.delete("/api/capture/notifications"),
};

// The Android phone app served by this server
export const phoneAppAPI = {
  latest: () => api.get("/api/phone-app/latest"),
  download: () => api.get("/api/phone-app/download", { responseType: "blob" }),
  upload: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.post("/api/phone-app/upload", form, {
      headers: { "Content-Type": "multipart/form-data" },
      timeout: 300000,
    });
  },
};

// Reconciliation API
export const reconciliationAPI = {
  /** Compare a statement (CSV, or the PDF of Trade Republic or Caisse d'Épargne) with an account.
   * Empty dates: from the day after the last good check to the statement's end. */
  upload: (
    accountId: number,
    startDate: string,
    endDate: string,
    file: File,
    profileId?: number,
  ) => {
    const formData = new FormData();
    formData.append("file", file);
    const params = new URLSearchParams({ account_id: String(accountId) });
    if (startDate) params.set("start_date", startDate);
    if (endDate) params.set("end_date", endDate);
    if (profileId) params.set("profile_id", String(profileId));
    return api.post(`/api/reconciliation/upload?${params}`, formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  /** The last day the account was found right, and the next day to compare. */
  lastCheck: (accountId: number) =>
    api.get(`/api/reconciliation/last-check/${accountId}`),
  /** Read a CSV's columns without importing, and find the profile that fits. */
  inspect: (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return api.post("/api/reconciliation/inspect", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  getProfiles: () => api.get("/api/reconciliation/profiles"),
  saveProfile: (data: {
    name: string;
    headers: string[];
    column_map: Record<string, string>;
    amount_format?: string;
    date_format?: string | null;
    invert_amount?: boolean;
    row_filter?: Record<string, string[]> | null;
  }) => api.post("/api/reconciliation/profiles", data),
  deleteProfile: (id: number) =>
    api.delete(`/api/reconciliation/profiles/${id}`),

  flagTransaction: (transactionId: number) =>
    api.post(`/api/reconciliation/flag/${transactionId}`),
  /** Add to a purchase the tax or fees it was entered without. */
  addTradeCost: (data: { trade_id: number; amount: number; add_as: "fees" | "tax" }) =>
    api.post("/api/reconciliation/trade-cost", data),
  complete: (data: {
    account_id: number;
    validation_date: string;
    actual_balance: number;
    matched_count?: number;
    added_count?: number;
    flagged_count?: number;
    /** Checked from the balance in the statement's summary of all accounts. */
    from_summary?: boolean;
  }) => api.post("/api/reconciliation/complete", data),
  /** What a statement covers (bank, first and last day, days compared),
   * read as soon as the file is chosen. */
  preview: (accountId: number, file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return api.post(`/api/reconciliation/preview?account_id=${accountId}`, formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },
  /** Remember which app account a bank account number is (null: forget it). */
  saveStatementAccount: (number: string, accountId: number | null) =>
    api.post("/api/reconciliation/statement-accounts", { number, account_id: accountId }),
};
