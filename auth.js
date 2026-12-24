(function (global) {
  const TOKEN_KEY = "thayyiba_api_token";
  const ROLE_KEY = "thayyiba_api_role";
  const LEGACY_ROLE_KEY = "thayyiba_auth_role";
  const LEGACY_SANTRI_ROLE_KEY = "thayyiba_santri_auth_role";
  localStorage.removeItem("thayyiba_gs_url");
  const MUTATING_ACTIONS = [
    "add_transaction", "update_transaction", "delete_transaction", "delete_transactions",
    "add_saving", "delete_saving", "save_student", "delete_student", "import_students",
    "save_staff", "delete_staff"
  ];

  function createRequestId() {
    if (global.crypto && typeof global.crypto.randomUUID === "function") {
      return global.crypto.randomUUID();
    }
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  }

  function tokenExpiresAt(token) {
    try {
      const encodedPayload = token.split(".")[0];
      const base64Payload = encodedPayload.replace(/-/g, "+").replace(/_/g, "/");
      const paddedPayload = base64Payload + "=".repeat((4 - base64Payload.length % 4) % 4);
      const payload = JSON.parse(global.atob(paddedPayload));
      return Number(payload.expiresAt) || 0;
    } catch (error) {
      return 0;
    }
  }

  function getToken() {
    let token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      const legacyToken = sessionStorage.getItem(TOKEN_KEY);
      if (legacyToken && tokenExpiresAt(legacyToken) > Date.now()) {
        token = legacyToken;
        localStorage.setItem(TOKEN_KEY, token);
        const legacyRole = sessionStorage.getItem(ROLE_KEY);
        if (legacyRole) localStorage.setItem(ROLE_KEY, legacyRole);
      }
    }
    if (token && tokenExpiresAt(token) > Date.now()) return token;
    if (token) clear();
    return "";
  }

  function storeSession(data) {
    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(ROLE_KEY, data.role);
    sessionStorage.setItem(TOKEN_KEY, data.token);
    sessionStorage.setItem(ROLE_KEY, data.role);
  }

  async function send(payload) {
    let response;
    try {
      response = await fetch("/.netlify/functions/sheets-proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
    } catch (error) {
      if (error instanceof TypeError) {
        throw new Error("Layanan login situs belum tersedia. Pastikan pembaruan Netlify sudah dipublikasikan dan periksa koneksi internet.");
      }
      throw error;
    }
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch (error) {
      throw new Error("Balasan backend bukan JSON. Periksa deployment Apps Script dan URL di pengaturan Netlify.");
    }
    if (!response.ok || data.status !== "ok") {
      if (data.code === "AUTH_REQUIRED") clear();
      if (payload.action === "auth_login" && /^Action tidak dikenal:\s*auth_login$/i.test(data.message || "")) {
        throw new Error("Backend Apps Script masih versi lama. Perbarui deployment Web App ke versi terbaru, lalu coba login lagi.");
      }
      throw new Error(data.message || "Permintaan ke Google Sheets gagal.");
    }
    return data;
  }

  async function login(_url, role, password) {
    const data = await send({
      action: "auth_login",
      role: role,
      password: password
    });
    if (!data.token || data.role !== role) {
      throw new Error("Respon login tidak valid.");
    }
    storeSession(data);
    return data;
  }

  async function request(_url, payload) {
    const token = getToken();
    if (!token) throw new Error("Sesi Google Sheets berakhir. Silakan login kembali.");
    if (MUTATING_ACTIONS.indexOf(payload.action) >= 0 && !payload.idempotencyKey) {
      payload.idempotencyKey = createRequestId();
    }
    return send(Object.assign({}, payload, { token: token }));
  }

  function clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(ROLE_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(ROLE_KEY);
    sessionStorage.removeItem(LEGACY_ROLE_KEY);
    sessionStorage.removeItem(LEGACY_SANTRI_ROLE_KEY);
  }

  function acceptSession(data) {
    if (!data || !data.token || !data.role) throw new Error("Respon autentikasi tidak valid.");
    storeSession(data);
  }

  global.ThayyibaAuth = {
    login: login,
    request: request,
    clear: clear,
    acceptSession: acceptSession,
    role: function () {
      return getToken() ? localStorage.getItem(ROLE_KEY) || "" : "";
    },
    isOnlineSession: function () {
      return Boolean(getToken());
    }
  };
})(window);
