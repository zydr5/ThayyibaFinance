/**
 * Google Apps Script Backend
 * Sistem Pembukuan Keuangan, SPP, Kafalah & Tabungan Santri
 * Yayasan Pesantren Thayyiba Fathurrahman
 *
 * Cara Pasang:
 * 1. Buka Google Sheets baru (atau yang sudah ada).
 * 2. Klik menu: Ekstensi (Extensions) → Apps Script.
 * 3. Hapus isi default di Code.gs, lalu tempel seluruh kode ini dan Simpan (Ctrl+S).
 * 4. Simpan kode, kembali ke spreadsheet, lalu muat ulang. Gunakan menu "Thayyiba Finance"
 *    → "Siapkan data awal" dan "Atur password" agar dijalankan dalam konteks UI spreadsheet.
 * 5. Atur password kuat yang berbeda untuk Bendahara & Kyai melalui dialog tersebut.
 * 6. Jalankan setupDailyBackup() sekali untuk mengaktifkan salinan harian ke Google Drive pemilik.
 * 7. Sebelum setiap deploy, jalankan createPreDeploymentSnapshot() untuk menyalin spreadsheet.
 * 8. Klik Deploy → New deployment (atau Manage deployments → Edit → New version) → pilih jenis "Web app".
 *    - Execute as: Me
 *    - Who has access: Anyone (data tetap dilindungi autentikasi server-side).
 * 9. Klik Deploy, izinkan akses, lalu salin URL yang berakhiran "/exec".
 * 10. Simpan URL itu sebagai Environment Variable THAYYIBA_APPS_SCRIPT_URL di pengaturan situs Netlify.
 * 11. Deploy ulang situs Netlify. URL backend dikelola di server dan tidak perlu dimasukkan pada tiap perangkat.
 */

const SHEET_SANTRI = "Santri";
const SHEET_TRANSAKSI = "Transaksi";
const SHEET_TABUNGAN = "Tabungan";
const SHEET_STAF = "Staf";
const SHEET_AUDIT = "Audit";

const SANTRI_HEADERS = [
  "nis",
  "name",
  "gender",
  "kelas",
  "entryDate",
  "wali",
  "phone",
  "address",
  "spp",
  "status",
  "notes"
];

const TRANSAKSI_HEADERS = [
  "id",
  "date",
  "unit",
  "type",
  "account",
  "nis",
  "studentName",
  "sppMonth",
  "desc",
  "method",
  "amount",
  "staffId",
  "staffName",
  "staffPosition",
  "staffMonth"
];

const STAF_HEADERS = ["id", "name", "position", "monthlyKafalah", "status"];
const AUDIT_HEADERS = ["timestamp", "actorRole", "action", "entity", "entityId", "before", "after"];

const TABUNGAN_HEADERS = [
  "id",
  "date",
  "nis",
  "studentName",
  "type",
  "amount",
  "method",
  "desc"
];

const AUTH_TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
const BACKUP_SPREADSHEET_ID_PROPERTY = "THAYYIBA_BACKUP_SPREADSHEET_ID";
const BACKUP_LAST_DATE_PROPERTY = "THAYYIBA_BACKUP_LAST_DATE";
const SPP_MONTHS = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember"
];
const AUTH_PROPERTY_KEYS = {
  bendaharaSalt: "THAYYIBA_BENDAHARA_SALT",
  bendaharaHash: "THAYYIBA_BENDAHARA_HASH",
  kyaiSalt: "THAYYIBA_KYAI_SALT",
  kyaiHash: "THAYYIBA_KYAI_HASH",
  tokenSecret: "THAYYIBA_TOKEN_SECRET",
  passwordPepper: "THAYYIBA_PASSWORD_PEPPER"
};

/**
 * Jalankan sekali dari editor Apps Script untuk membuat sheet & header rapi otomatis.
 */
function setupAwal() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error("Spreadsheet aktif tidak ditemukan. Buka proyek Apps Script dari Google Sheets Thayyiba Finance, lalu jalankan setupAwal() kembali.");
  }

  const sheets = [
    [SHEET_SANTRI, SANTRI_HEADERS],
    [SHEET_TRANSAKSI, TRANSAKSI_HEADERS],
    [SHEET_TABUNGAN, TABUNGAN_HEADERS],
    [SHEET_STAF, STAF_HEADERS],
    [SHEET_AUDIT, AUDIT_HEADERS]
  ];
  sheets.forEach(function (config) {
    try {
      ensureSheet_(ss, config[0], config[1]);
    } catch (err) {
      throw new Error("Gagal menyiapkan tab " + config[0] + ": " + (err.message || String(err)));
    }
  });
  return "Setup selesai! Tab Santri, Transaksi, Tabungan, Staf & Audit siap digunakan.";
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Thayyiba Finance")
    .addItem("Siapkan data awal", "setupAwal")
    .addItem("Atur password", "setupAccessControl")
    .addToUi();
}

function setupDailyBackup() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error("Buka Apps Script yang terikat ke spreadsheet Thayyiba Finance.");
  }

  const props = PropertiesService.getScriptProperties();
  props.setProperty(BACKUP_SPREADSHEET_ID_PROPERTY, spreadsheet.getId());
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === "createDailyBackup") {
      ScriptApp.deleteTrigger(trigger);
    }
  });
  ScriptApp.newTrigger("createDailyBackup").timeBased().everyDays(1).atHour(2).create();
  return "Backup harian aktif. Salinan disimpan di Google Drive pemilik dan tidak dihapus otomatis.";
}

function createPreDeploymentSnapshot() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error("Buka Apps Script yang terikat ke spreadsheet Thayyiba Finance.");
  }
  const timezone = Session.getScriptTimeZone() || "Asia/Jakarta";
  const timestamp = Utilities.formatDate(new Date(), timezone, "yyyy-MM-dd HHmmss");
  DriveApp.getFileById(spreadsheet.getId()).makeCopy(
    spreadsheet.getName() + " - snapshot sebelum deploy " + timestamp
  );
  return "Snapshot spreadsheet sebelum deploy berhasil dibuat di Google Drive.";
}

function createDailyBackup() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const spreadsheetId = props.getProperty(BACKUP_SPREADSHEET_ID_PROPERTY);
    if (!spreadsheetId) {
      throw new Error("Backup belum disiapkan. Jalankan setupDailyBackup() terlebih dahulu.");
    }

    const timezone = Session.getScriptTimeZone();
    const today = Utilities.formatDate(new Date(), timezone, "yyyy-MM-dd");
    if (props.getProperty(BACKUP_LAST_DATE_PROPERTY) === today) return "Backup hari ini sudah dibuat.";

    const sourceFile = DriveApp.getFileById(spreadsheetId);
    const timestamp = Utilities.formatDate(new Date(), timezone, "yyyy-MM-dd HHmm");
    sourceFile.makeCopy(sourceFile.getName() + " - backup " + timestamp);
    props.setProperty(BACKUP_LAST_DATE_PROPERTY, today);
    return "Backup harian berhasil dibuat.";
  } finally {
    lock.releaseLock();
  }
}

function setupAccessControl() {
  const html = HtmlService.createHtmlOutput(
    '<!doctype html><html><head><base target="_top"><style>' +
    'body{font:14px Arial,sans-serif;padding:18px;color:#24342d}label{display:block;margin:14px 0 5px}' +
    'input{box-sizing:border-box;width:100%;padding:9px;border:1px solid #ccd5cf;border-radius:6px}' +
    'button{margin-top:18px;padding:10px 14px;border:0;border-radius:6px;background:#76131b;color:white;cursor:pointer}' +
    '#status{margin-top:12px;color:#52635a}</style></head><body>' +
    '<h2>Keamanan Thayyiba Finance</h2>' +
    '<p>Gunakan minimal 12 karakter dengan kombinasi huruf besar, huruf kecil, angka, dan simbol. Password tidak disimpan dalam bentuk teks.</p>' +
    '<form id="form"><label>Password Bendahara</label><input id="bendahara" type="password" minlength="12" required autocomplete="new-password">' +
    '<label>Password Pantau Kyai</label><input id="kyai" type="password" minlength="12" required autocomplete="new-password">' +
    '<button id="submit" type="submit">Simpan Password</button><div id="status" role="status"></div></form>' +
    '<script>document.getElementById("form").addEventListener("submit",function(e){e.preventDefault();' +
    'var b=document.getElementById("bendahara").value,k=document.getElementById("kyai").value,s=document.getElementById("status"),btn=document.getElementById("submit");' +
    'btn.disabled=true;s.textContent="Menyimpan...";google.script.run.withSuccessHandler(function(m){s.textContent=m;document.getElementById("form").reset();btn.disabled=false;})' +
    '.withFailureHandler(function(err){s.textContent=err.message||"Gagal menyimpan.";btn.disabled=false;}).saveAccessPasswords({bendahara:b,kyai:k});});</script>' +
    '</body></html>'
  ).setWidth(430).setHeight(420);
  SpreadsheetApp.getUi().showModalDialog(html, "Atur akses aplikasi");
}

function saveAccessPasswords(passwords) {
  const bendaharaPassword = String(passwords && passwords.bendahara || "");
  const kyaiPassword = String(passwords && passwords.kyai || "");
  if (!isStrongPassword_(bendaharaPassword) || !isStrongPassword_(kyaiPassword)) {
    throw new Error("Kedua password perlu minimal 12 karakter dan kombinasi minimal 3 jenis karakter.");
  }
  if (bendaharaPassword === kyaiPassword) {
    throw new Error("Password Bendahara dan Kyai harus berbeda.");
  }

  const props = PropertiesService.getScriptProperties();
  props.setProperty(AUTH_PROPERTY_KEYS.passwordPepper, Utilities.getUuid() + Utilities.getUuid());
  setRolePassword_(props, "bendahara", bendaharaPassword);
  setRolePassword_(props, "kyai", kyaiPassword);
  props.setProperty(AUTH_PROPERTY_KEYS.tokenSecret, Utilities.getUuid() + Utilities.getUuid());
  return "Password tersimpan aman. Deploy ulang Web App agar perlindungan aktif.";
}

function doGet(e) {
  return jsonResponse_({
    status: "error",
    code: "POST_REQUIRED",
    message: "Gunakan aplikasi resmi untuk login dan sinkronisasi."
  });
}

function doPost(e) {
  let payload;
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    payload = JSON.parse(raw);
  } catch (err) {
    return jsonResponse_({ status: "error", message: "Permintaan tidak valid." });
  }

  const action = String(payload.action || "");
  if (action === "auth_login") {
    return login_(payload.role, payload.password);
  }

  const auth = verifyAuthToken_(payload.token);
  if (!auth) {
    return jsonResponse_({
      status: "error",
      code: "AUTH_REQUIRED",
      message: "Sesi berakhir atau belum login. Silakan login kembali."
    });
  }

  if (action === "sync") {
    try {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const data = {
        status: "ok",
        students: readStudents_(ensureSheet_(ss, SHEET_SANTRI, SANTRI_HEADERS)),
        transactions: readTransactions_(ensureSheet_(ss, SHEET_TRANSAKSI, TRANSAKSI_HEADERS)),
        savings: readSavings_(ensureSheet_(ss, SHEET_TABUNGAN, TABUNGAN_HEADERS)),
        staff: readStaff_(ensureSheet_(ss, SHEET_STAF, STAF_HEADERS))
      };
      if (auth.role === "kyai") {
        data.students = data.students.map(maskStudentContacts_);
      }
      return jsonResponse_(data);
    } catch (err) {
      return jsonResponse_({ status: "error", message: err.message || String(err) });
    }
  }

  if (action === "change_password") {
    return changePassword_(payload, auth);
  }

  if (auth.role !== "bendahara") {
    return jsonResponse_({
      status: "error",
      code: "FORBIDDEN",
      message: "Mode Pantau Kyai hanya dapat melihat data."
    });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const action = payload.action;

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const shSantri = ensureSheet_(ss, SHEET_SANTRI, SANTRI_HEADERS);
    const shTx = ensureSheet_(ss, SHEET_TRANSAKSI, TRANSAKSI_HEADERS);
    const shTabungan = ensureSheet_(ss, SHEET_TABUNGAN, TABUNGAN_HEADERS);
    const shStaff = ensureSheet_(ss, SHEET_STAF, STAF_HEADERS);
    const shAudit = ensureSheet_(ss, SHEET_AUDIT, AUDIT_HEADERS);
    const cachedResponse = getIdempotentResponse_(payload);
    if (cachedResponse) return jsonResponse_(cachedResponse);

    if (action === "add_transaction") {
      const date = payload.date ? String(payload.date).trim() : "";
      const amount = Number(payload.amount);
      if (!isValidIsoDate_(date)) {
        return jsonResponse_({ status: "error", message: "Tanggal transaksi wajib berupa tanggal valid berformat YYYY-MM-DD." });
      }
      if (!isFinite(amount) || !(amount > 0)) {
        return jsonResponse_({ status: "error", message: "Nominal transaksi harus lebih dari 0." });
      }
      if (payload.type !== "IN" && payload.type !== "OUT") {
        return jsonResponse_({ status: "error", message: "Jenis transaksi tidak valid." });
      }
      if (String(payload.account || "").toLowerCase().includes("spp") && !String(payload.nis || "").trim()) {
        return jsonResponse_({ status: "error", message: "Santri wajib dipilih untuk transaksi SPP." });
      }
      if (String(payload.account || "").toLowerCase().includes("spp") &&
          SPP_MONTHS.indexOf(String(payload.sppMonth || "").trim()) < 0) {
        return jsonResponse_({ status: "error", message: "Pilih bulan SPP yang ditagihkan." });
      }
      if (String(payload.account || "").includes("Kafalah") &&
          (!String(payload.staffId || "").trim() ||
           !String(payload.staffName || "").trim() ||
           !String(payload.staffPosition || "").trim() ||
           !String(payload.staffMonth || "").trim())) {
        return jsonResponse_({ status: "error", message: "Pilih staf, jabatan, dan bulan kafalah." });
      }
      if (String(payload.account || "").includes("Kafalah") &&
          findRowByIdOrNumber_(shStaff, 0, String(payload.staffId || "").trim()) < 2) {
        return jsonResponse_({ status: "error", message: "Data staf belum tersimpan di Google Sheets. Sinkronkan data staf lalu coba lagi." });
      }
      const id = "TX-" + Utilities.getUuid();
      const nextRow = shTx.getLastRow() + 1;
      const row = [
        id,
        safeSheetText_(date),
        safeSheetText_(payload.unit),
        safeSheetText_(payload.type),
        safeSheetText_(payload.account),
        safeSheetText_(payload.nis ? String(payload.nis).trim() : ""),
        safeSheetText_(payload.studentName),
        safeSheetText_(payload.sppMonth),
        safeSheetText_(payload.desc),
        safeSheetText_(payload.method || "Tunai"),
        amount,
        safeSheetText_(payload.staffId),
        safeSheetText_(payload.staffName),
        safeSheetText_(payload.staffPosition),
        safeSheetText_(payload.staffMonth)
      ];
      shTx.getRange(nextRow, 2).setNumberFormat("@");
      shTx.getRange(nextRow, 6).setNumberFormat("@");
      shTx.getRange(nextRow, 1, 1, TRANSAKSI_HEADERS.length).setValues([row]);
      const after = transactionAuditSnapshot_(Object.assign({}, payload, { id: id, rowNumber: nextRow }));
      appendAuditRecord_(shAudit, auth.role, action, id, null, after);
      return mutationResponse_(payload, { status: "ok", id: id, rowNumber: nextRow });
    }

    if (action === "update_transaction") {
      const amount = Number(payload.amount || 0);
      const date = payload.date ? String(payload.date).trim() : "";
      if (!isValidIsoDate_(date)) {
        return jsonResponse_({ status: "error", message: "Tanggal transaksi wajib berupa tanggal valid berformat YYYY-MM-DD." });
      }
      if (!isFinite(amount) || !(amount > 0)) {
        return jsonResponse_({ status: "error", message: "Nominal transaksi harus lebih dari 0." });
      }
      if (payload.type !== "IN" && payload.type !== "OUT") {
        return jsonResponse_({ status: "error", message: "Jenis transaksi tidak valid." });
      }
      if (String(payload.account || "").toLowerCase().includes("spp") && !String(payload.nis || "").trim()) {
        return jsonResponse_({ status: "error", message: "Santri wajib dipilih untuk transaksi SPP." });
      }
      if (String(payload.account || "").toLowerCase().includes("spp") &&
          SPP_MONTHS.indexOf(String(payload.sppMonth || "").trim()) < 0) {
        return jsonResponse_({ status: "error", message: "Pilih bulan SPP yang ditagihkan." });
      }
      const hasStaffDetails = Boolean(
        String(payload.staffId || "").trim() ||
        String(payload.staffName || "").trim() ||
        String(payload.staffPosition || "").trim() ||
        String(payload.staffMonth || "").trim()
      );
      if (String(payload.account || "").includes("Kafalah") && hasStaffDetails &&
          (!String(payload.staffId || "").trim() ||
           !String(payload.staffName || "").trim() ||
           !String(payload.staffPosition || "").trim() ||
           !String(payload.staffMonth || "").trim())) {
        return jsonResponse_({ status: "error", message: "Pilih staf, jabatan, dan bulan kafalah." });
      }
      if (String(payload.account || "").includes("Kafalah") && hasStaffDetails &&
          findRowByIdOrNumber_(shStaff, 0, String(payload.staffId || "").trim()) < 2) {
        return jsonResponse_({ status: "error", message: "Data staf belum tersimpan di Google Sheets. Sinkronkan data staf lalu coba lagi." });
      }
      const targetRow = findRowByIdOrNumber_(shTx, Number(payload.rowNumber || 0), String(payload.id || "").trim());
      if (targetRow >= 2) {
        const before = readTransactions_(shTx).find(function (item) { return item.rowNumber === targetRow; });
        const row = [
          safeSheetText_(date),
          safeSheetText_(payload.unit),
          safeSheetText_(payload.type),
          safeSheetText_(payload.account),
          safeSheetText_(payload.nis ? String(payload.nis).trim() : ""),
          safeSheetText_(payload.studentName),
          safeSheetText_(payload.sppMonth),
          safeSheetText_(payload.desc),
          safeSheetText_(payload.method || "Tunai"),
          amount,
          safeSheetText_(payload.staffId),
          safeSheetText_(payload.staffName),
          safeSheetText_(payload.staffPosition),
          safeSheetText_(payload.staffMonth)
        ];
        shTx.getRange(targetRow, 2).setNumberFormat("@");
        shTx.getRange(targetRow, 6).setNumberFormat("@");
        shTx.getRange(targetRow, 2, 1, row.length).setValues([row]);
        const after = transactionAuditSnapshot_(Object.assign({}, payload, { rowNumber: targetRow }));
        appendAuditRecord_(shAudit, auth.role, action, payload.id, transactionAuditSnapshot_(before), after);
        return mutationResponse_(payload, { status: "ok", id: payload.id, rowNumber: targetRow });
      }
      return jsonResponse_({ status: "error", message: "Baris transaksi tidak valid atau sudah terhapus." });
    }

    if (action === "save_staff") {
      const staffId = String(payload.id || "").trim();
      const name = String(payload.name || "").trim();
      const position = String(payload.position || "").trim();
      const monthlyKafalah = Number(payload.monthlyKafalah || 0);
      if (!name || !position) {
        return jsonResponse_({ status: "error", message: "Nama dan jabatan staf wajib diisi." });
      }
      if (monthlyKafalah < 0 || !isFinite(monthlyKafalah)) {
        return jsonResponse_({ status: "error", message: "Nominal kafalah tidak valid." });
      }

      const targetRow = staffId && staffId.indexOf("LOC-") !== 0
        ? findRowByIdOrNumber_(shStaff, Number(payload.rowNumber || 0), staffId)
        : -1;
      const beforeStaff = targetRow >= 2 ? readStaff_(shStaff).find(function (item) { return item.rowNumber === targetRow; }) : null;
      const id = targetRow >= 2 ? staffId : (staffId && staffId.indexOf("LOC-") !== 0 ? staffId : "STF-" + Utilities.getUuid());
      const rowNumber = targetRow >= 2 ? targetRow : shStaff.getLastRow() + 1;
      shStaff.getRange(rowNumber, 1, 1, STAF_HEADERS.length).setValues([[
        safeSheetText_(id),
        safeSheetText_(name),
        safeSheetText_(position),
        monthlyKafalah,
        safeSheetText_(payload.status === "Nonaktif" ? "Nonaktif" : "Aktif")
      ]]);
      const afterStaff = readStaff_(shStaff).find(function (item) { return item.rowNumber === rowNumber; });
      appendAuditRecord_(shAudit, auth.role, action, id, staffAuditSnapshot_(beforeStaff), staffAuditSnapshot_(afterStaff));
      return mutationResponse_(payload, { status: "ok", id: id, rowNumber: rowNumber });
    }

    if (action === "delete_staff") {
      const targetRow = findRowByIdOrNumber_(shStaff, Number(payload.rowNumber || 0), String(payload.id || "").trim());
      if (targetRow >= 2) {
        const before = readStaff_(shStaff).find(function (item) { return item.rowNumber === targetRow; });
        shStaff.deleteRow(targetRow);
        appendAuditRecord_(shAudit, auth.role, action, before ? before.id : payload.id, staffAuditSnapshot_(before), null);
        return mutationResponse_(payload, { status: "ok" });
      }
      return jsonResponse_({ status: "error", message: "Data staf tidak ditemukan." });
    }

    if (action === "delete_transactions") {
      const requested = Array.isArray(payload.transactions) ? payload.transactions : [];
      if (!requested.length) {
        return jsonResponse_({ status: "error", message: "Pilih minimal satu transaksi." });
      }

      const rows = [];
      const beforeItems = [];
      const transactionsBefore = readTransactions_(shTx);
      for (let i = 0; i < requested.length; i++) {
        const item = requested[i] || {};
        const row = findRowByIdOrNumber_(
          shTx,
          Number(item.rowNumber || 0),
          String(item.id || "").trim()
        );
        if (row < 2) {
          return jsonResponse_({ status: "error", message: "Sebagian transaksi tidak ditemukan. Tidak ada transaksi yang dihapus." });
        }
        if (rows.indexOf(row) >= 0) {
          return jsonResponse_({ status: "error", message: "Pilihan transaksi duplikat. Tidak ada transaksi yang dihapus." });
        }
        rows.push(row);
        beforeItems.push(transactionsBefore.find(function (item) { return item.rowNumber === row; }));
      }

      rows.sort(function (a, b) { return b - a; });
      rows.forEach(function (row) { shTx.deleteRow(row); });
      beforeItems.forEach(function (item) {
        if (item) appendAuditRecord_(shAudit, auth.role, action, item.id, transactionAuditSnapshot_(item), null);
      });
      return mutationResponse_(payload, { status: "ok", deletedCount: rows.length });
    }

    if (action === "delete_transaction") {
      const targetRow = findRowByIdOrNumber_(shTx, Number(payload.rowNumber || 0), String(payload.id || "").trim());
      if (targetRow >= 2) {
        const before = readTransactions_(shTx).find(function (item) { return item.rowNumber === targetRow; });
        shTx.deleteRow(targetRow);
        appendAuditRecord_(shAudit, auth.role, action, before ? before.id : payload.id, transactionAuditSnapshot_(before), null);
        return mutationResponse_(payload, { status: "ok" });
      }
      return jsonResponse_({ status: "error", message: "Baris transaksi tidak valid atau sudah terhapus." });
    }

    if (action === "add_saving") {
      const nis = String(payload.nis || "").trim();
      const type = payload.type === "WITHDRAW" ? "WITHDRAW" : "DEPOSIT";
      const amount = Number(payload.amount || 0);
      const date = String(payload.date || "").trim();
      if (!nis) {
        return jsonResponse_({ status: "error", message: "Santri wajib dipilih." });
      }
      if (!isValidIsoDate_(date)) {
        return jsonResponse_({ status: "error", message: "Tanggal mutasi tabungan wajib berupa tanggal valid berformat YYYY-MM-DD." });
      }
      if (!(amount > 0)) {
        return jsonResponse_({ status: "error", message: "Nominal tabungan harus lebih dari 0." });
      }

      const existing = readSavings_(shTabungan);
      const balance = existing
        .filter(function (item) { return item.nis === nis; })
        .reduce(function (sum, item) {
          return sum + (item.type === "DEPOSIT" ? item.amount : -item.amount);
        }, 0);

      if (type === "WITHDRAW" && amount > balance) {
        return jsonResponse_({
          status: "error",
          message: "Saldo tabungan santri tidak mencukupi (saldo saat ini: Rp " + balance.toLocaleString("id-ID") + ")."
        });
      }

      const id = "TB-" + Utilities.getUuid();
      const nextRow = shTabungan.getLastRow() + 1;
      const row = [
        id,
        safeSheetText_(date),
        safeSheetText_(nis),
        safeSheetText_(payload.studentName),
        safeSheetText_(type),
        amount,
        safeSheetText_(payload.method || "Tunai"),
        safeSheetText_(payload.desc || (type === "DEPOSIT" ? "Setoran tabungan santri" : "Penarikan tabungan santri"))
      ];
      shTabungan.getRange(nextRow, 2).setNumberFormat("@");
      shTabungan.getRange(nextRow, 3).setNumberFormat("@");
      shTabungan.getRange(nextRow, 1, 1, TABUNGAN_HEADERS.length).setValues([row]);
      const after = savingAuditSnapshot_(Object.assign({}, payload, { id: id, rowNumber: nextRow, type: type, amount: amount }));
      appendAuditRecord_(shAudit, auth.role, action, id, null, after);
      return mutationResponse_(payload, { status: "ok", id: id, rowNumber: nextRow });
    }

    if (action === "delete_saving") {
      const targetRow = findRowByIdOrNumber_(shTabungan, Number(payload.rowNumber || 0), String(payload.id || "").trim());
      if (targetRow >= 2) {
        const before = readSavings_(shTabungan).find(function (item) { return item.rowNumber === targetRow; });
        shTabungan.deleteRow(targetRow);
        appendAuditRecord_(shAudit, auth.role, action, before ? before.id : payload.id, savingAuditSnapshot_(before), null);
        return mutationResponse_(payload, { status: "ok" });
      }
      return jsonResponse_({ status: "error", message: "Baris tabungan tidak valid atau sudah terhapus." });
    }

    if (action === "import_students") {
      const requested = Array.isArray(payload.students) ? payload.students : [];
      if (!requested.length || requested.length > 500) {
        return jsonResponse_({ status: "error", message: "Import harus berisi 1 sampai 500 santri." });
      }

      const existingNis = Object.create(null);
      readStudents_(shSantri).forEach(function (student) {
        existingNis[String(student.nis || "").trim()] = true;
      });
      const seenNis = Object.create(null);
      const rows = [];
      for (let i = 0; i < requested.length; i++) {
        const student = requested[i] || {};
        const nis = String(student.nis || "").trim();
        const name = String(student.name || "").trim();
        const gender = String(student.gender || "Putra").trim();
        const status = String(student.status || "Aktif").trim();
        const spp = student.spp === "" || student.spp === null || student.spp === undefined
          ? 350000
          : Number(student.spp);
        const entryDate = String(student.entryDate || "").trim();
        if (!nis || !name) {
          return jsonResponse_({ status: "error", message: "Import ditolak: NIS dan nama wajib diisi pada setiap baris." });
        }
        if (existingNis[nis] || seenNis[nis]) {
          return jsonResponse_({ status: "error", message: "Import ditolak: NIS " + nis + " sudah terdaftar atau duplikat." });
        }
        if (gender !== "Putra" && gender !== "Putri") {
          return jsonResponse_({ status: "error", message: "Import ditolak: jenis kelamin tidak valid untuk NIS " + nis + "." });
        }
        if (["Aktif", "Cuti", "Lulus", "Non-Aktif"].indexOf(status) < 0) {
          return jsonResponse_({ status: "error", message: "Import ditolak: status tidak valid untuk NIS " + nis + "." });
        }
        if (!isFinite(spp) || spp < 0) {
          return jsonResponse_({ status: "error", message: "Import ditolak: tarif SPP tidak valid untuk NIS " + nis + "." });
        }
        if (entryDate && !isValidIsoDate_(entryDate)) {
          return jsonResponse_({ status: "error", message: "Import ditolak: tanggal masuk harus tanggal nyata berformat YYYY-MM-DD untuk NIS " + nis + "." });
        }

        seenNis[nis] = true;
        rows.push([
          safeSheetText_(nis),
          safeSheetText_(name),
          safeSheetText_(gender),
          safeSheetText_(student.kelas),
          safeSheetText_(entryDate),
          safeSheetText_(student.wali),
          safeSheetText_(student.phone),
          safeSheetText_(student.address),
          spp,
          safeSheetText_(status),
          safeSheetText_(student.notes)
        ]);
      }

      const firstRow = shSantri.getLastRow() + 1;
      shSantri.getRange(firstRow, 1, rows.length, 1).setNumberFormat("@");
      shSantri.getRange(firstRow, 5, rows.length, 1).setNumberFormat("@");
      shSantri.getRange(firstRow, 7, rows.length, 1).setNumberFormat("@");
      shSantri.getRange(firstRow, 1, rows.length, SANTRI_HEADERS.length).setValues(rows);
      appendAuditRecord_(shAudit, auth.role, action, "batch:" + rows.length, null, {
        importedCount: rows.length,
        nis: requested.map(function (student) { return String(student.nis || "").trim(); })
      });
      return mutationResponse_(payload, { status: "ok", importedCount: rows.length });
    }

    if (action === "save_student") {
      const nis = String(payload.nis || "").trim();
      const name = String(payload.name || "").trim();
      if (!nis || !name) {
        return jsonResponse_({ status: "error", message: "NIS dan Nama wajib diisi." });
      }

      const oldNis = payload.oldNis ? String(payload.oldNis).trim() : "";
      const spp = payload.spp === "" || payload.spp === null || payload.spp === undefined
        ? 350000
        : Number(payload.spp);
      const entryDate = payload.entryDate ? String(payload.entryDate).trim() : "";
      const gender = String(payload.gender || "Putra");
      const studentStatus = String(payload.status || "Aktif");
      if (!isFinite(spp) || spp < 0) {
        return jsonResponse_({ status: "error", message: "Tarif SPP harus bernilai nol atau lebih." });
      }
      if (gender !== "Putra" && gender !== "Putri") {
        return jsonResponse_({ status: "error", message: "Jenis kelamin santri tidak valid." });
      }
      if (["Aktif", "Cuti", "Lulus", "Non-Aktif"].indexOf(studentStatus) < 0) {
        return jsonResponse_({ status: "error", message: "Status santri tidak valid." });
      }
      if (entryDate && !isValidIsoDate_(entryDate)) {
        return jsonResponse_({ status: "error", message: "Tanggal masuk harus tanggal nyata berformat YYYY-MM-DD." });
      }
      const rowValues = [
        safeSheetText_(nis),
        safeSheetText_(name),
        safeSheetText_(gender),
        safeSheetText_(payload.kelas),
        safeSheetText_(entryDate),
        safeSheetText_(payload.wali),
        safeSheetText_(payload.phone ? String(payload.phone).trim() : ""),
        safeSheetText_(payload.address),
        spp,
        safeSheetText_(studentStatus),
        safeSheetText_(payload.notes)
      ];

      const targetRow = findStudentRow_(shSantri, Number(payload.rowNumber || 0), oldNis || nis);
      const existingNisRow = findStudentRow_(shSantri, 0, nis);
      if (existingNisRow >= 2 && existingNisRow !== targetRow) {
        return jsonResponse_({ status: "error", message: "NIS tersebut sudah digunakan oleh santri lain." });
      }
      const beforeStudent = targetRow >= 2 ? readStudents_(shSantri).find(function (student) { return student.rowNumber === targetRow; }) : null;
      const prevName = targetRow >= 2 ? cleanText_(shSantri.getRange(targetRow, 2).getValue()) : "";
      const writeRow = targetRow >= 2 ? targetRow : shSantri.getLastRow() + 1;
      shSantri.getRange(writeRow, 1).setNumberFormat("@");
      shSantri.getRange(writeRow, 5).setNumberFormat("@");
      shSantri.getRange(writeRow, 7).setNumberFormat("@");
      shSantri.getRange(writeRow, 1, 1, SANTRI_HEADERS.length).setValues([rowValues]);

      if (targetRow >= 2) {
        if (oldNis && (oldNis !== nis || name !== prevName)) {
          updateStudentInTransactions_(shTx, oldNis, nis, name);
          updateStudentInSavings_(shTabungan, oldNis, nis, name);
        }
        const afterStudent = readStudents_(shSantri).find(function (student) { return student.rowNumber === targetRow; });
        appendAuditRecord_(shAudit, auth.role, action, nis, studentAuditSnapshot_(beforeStudent), studentAuditSnapshot_(afterStudent));
        return mutationResponse_(payload, { status: "ok", mode: "updated", rowNumber: targetRow });
      }

      const createdStudent = readStudents_(shSantri).find(function (student) { return student.rowNumber === writeRow; });
      appendAuditRecord_(shAudit, auth.role, action, nis, null, studentAuditSnapshot_(createdStudent));
      return mutationResponse_(payload, { status: "ok", mode: "created", rowNumber: writeRow });
    }

    if (action === "delete_student") {
      const nis = String(payload.nis || "").trim();
      const targetRow = findStudentRow_(shSantri, Number(payload.rowNumber || 0), nis);
      if (targetRow >= 2) {
        const before = readStudents_(shSantri).find(function (student) { return student.rowNumber === targetRow; });
        const hasFinancialHistory = readTransactions_(shTx).some(function (transaction) { return transaction.nis === nis; }) ||
          readSavings_(shTabungan).some(function (saving) { return saving.nis === nis; });
        if (hasFinancialHistory) {
          return jsonResponse_({ status: "error", message: "Santri memiliki riwayat keuangan. Ubah status menjadi Non-Aktif agar riwayat tetap utuh." });
        }
        shSantri.deleteRow(targetRow);
        appendAuditRecord_(shAudit, auth.role, action, nis, studentAuditSnapshot_(before), null);
        return mutationResponse_(payload, { status: "ok" });
      }
      return jsonResponse_({ status: "error", message: "Data santri tidak ditemukan." });
    }

    return jsonResponse_({ status: "error", message: "Action tidak dikenal: " + action });
  } catch (err) {
    return jsonResponse_({ status: "error", message: err.message || String(err) });
  } finally {
    lock.releaseLock();
  }
}

function login_(role, password) {
  const cleanRole = String(role || "");
  const cleanPassword = String(password || "");
  if (cleanRole !== "bendahara" && cleanRole !== "kyai") {
    return jsonResponse_({ status: "error", message: "Peran login tidak valid." });
  }
  const props = PropertiesService.getScriptProperties();
  const prefix = cleanRole === "bendahara" ? "bendahara" : "kyai";
  if (!props.getProperty(AUTH_PROPERTY_KEYS[prefix + "Salt"]) ||
      !props.getProperty(AUTH_PROPERTY_KEYS[prefix + "Hash"]) ||
      !props.getProperty(AUTH_PROPERTY_KEYS.passwordPepper) ||
      !props.getProperty(AUTH_PROPERTY_KEYS.tokenSecret)) {
    return jsonResponse_({
      status: "error",
      code: "AUTH_NOT_CONFIGURED",
      message: "Akses belum disiapkan. Pemilik Google Sheets perlu menjalankan setupAccessControl() di Apps Script."
    });
  }
  if (!verifyRolePassword_(cleanRole, cleanPassword)) {
    return jsonResponse_({
      status: "error",
      code: "INVALID_CREDENTIALS",
      message: "Password tidak sesuai."
    });
  }
  return jsonResponse_({
    status: "ok",
    role: cleanRole,
    token: createAuthToken_(cleanRole)
  });
}

function changePassword_(payload, auth) {
  if (auth.role !== "bendahara") {
    return jsonResponse_({ status: "error", code: "FORBIDDEN", message: "Hanya Bendahara yang dapat mengubah password." });
  }
  const targetRole = String(payload.targetRole || "");
  const currentPassword = String(payload.currentPassword || "");
  const newPassword = String(payload.newPassword || "");
  if (targetRole !== "bendahara" && targetRole !== "kyai") {
    return jsonResponse_({ status: "error", message: "Peran password tidak valid." });
  }
  if (!verifyRolePassword_("bendahara", currentPassword)) {
    return jsonResponse_({ status: "error", code: "INVALID_CREDENTIALS", message: "Password Bendahara saat ini salah." });
  }
  if (!isStrongPassword_(newPassword)) {
    return jsonResponse_({ status: "error", message: "Password baru perlu minimal 12 karakter dan kombinasi minimal 3 jenis karakter." });
  }

  const props = PropertiesService.getScriptProperties();
  setRolePassword_(props, targetRole, newPassword);
  props.setProperty(AUTH_PROPERTY_KEYS.tokenSecret, Utilities.getUuid() + Utilities.getUuid());
  return jsonResponse_({
    status: "ok",
    token: createAuthToken_(auth.role),
    role: auth.role
  });
}

function isStrongPassword_(password) {
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/];
  return password.length >= 12 && classes.filter(function (pattern) {
    return pattern.test(password);
  }).length >= 3;
}

function verifyRolePassword_(role, password) {
  const props = PropertiesService.getScriptProperties();
  const prefix = role === "bendahara" ? "bendahara" : "kyai";
  const salt = props.getProperty(AUTH_PROPERTY_KEYS[prefix + "Salt"]);
  const expected = props.getProperty(AUTH_PROPERTY_KEYS[prefix + "Hash"]);
  if (!salt || !expected || !password) return false;
  return constantTimeEquals_(passwordHash_(salt, password), expected);
}

function setRolePassword_(props, role, password) {
  const prefix = role === "bendahara" ? "bendahara" : "kyai";
  const salt = Utilities.getUuid() + Utilities.getUuid();
  props.setProperty(AUTH_PROPERTY_KEYS[prefix + "Salt"], salt);
  props.setProperty(AUTH_PROPERTY_KEYS[prefix + "Hash"], passwordHash_(salt, password));
}

function passwordHash_(salt, password) {
  const pepper = PropertiesService.getScriptProperties().getProperty(AUTH_PROPERTY_KEYS.passwordPepper);
  if (!pepper) return "";
  const bytes = Utilities.computeHmacSha256Signature(salt + ":" + password, pepper);
  return bytes.map(function (byte) {
    return ("0" + ((byte + 256) % 256).toString(16)).slice(-2);
  }).join("");
}

function createAuthToken_(role) {
  const secret = PropertiesService.getScriptProperties().getProperty(AUTH_PROPERTY_KEYS.tokenSecret);
  if (!secret) throw new Error("Akses belum dikonfigurasi. Jalankan setupAccessControl() terlebih dahulu.");
  const encoded = Utilities.base64EncodeWebSafe(JSON.stringify({
    role: role,
    expiresAt: Date.now() + AUTH_TOKEN_TTL_MS,
    nonce: Utilities.getUuid()
  })).replace(/=+$/g, "");
  const signature = Utilities.base64EncodeWebSafe(
    Utilities.computeHmacSha256Signature(encoded, secret)
  ).replace(/=+$/g, "");
  return encoded + "." + signature;
}

function verifyAuthToken_(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 2) return null;
  const secret = PropertiesService.getScriptProperties().getProperty(AUTH_PROPERTY_KEYS.tokenSecret);
  if (!secret) return null;
  const expected = Utilities.base64EncodeWebSafe(
    Utilities.computeHmacSha256Signature(parts[0], secret)
  ).replace(/=+$/g, "");
  if (!constantTimeEquals_(parts[1], expected)) return null;
  try {
    const payload = JSON.parse(
      Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString()
    );
    if (payload.expiresAt <= Date.now()) return null;
    if (payload.role !== "bendahara" && payload.role !== "kyai") return null;
    return { role: payload.role };
  } catch (err) {
    return null;
  }
}

function constantTimeEquals_(left, right) {
  const a = String(left || "");
  const b = String(right || "");
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    diff |= (a.charCodeAt(i % (a.length || 1)) || 0) ^ (b.charCodeAt(i % (b.length || 1)) || 0);
  }
  return diff === 0;
}

function maskStudentContacts_(student) {
  const safe = Object.assign({}, student);
  safe.wali = "";
  safe.phone = "";
  safe.address = "";
  safe.notes = "";
  safe.entryDate = "";
  return safe;
}

/* ==================== HELPER FUNCTIONS ==================== */

function ensureSheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
  }
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    const hdr = sh.getRange(1, 1, 1, headers.length);
    hdr.setBackground("#76131B")
       .setFontColor("#FFFFFF")
       .setFontWeight("bold");
    sh.setFrozenRows(1);

    if (name === SHEET_SANTRI) {
      sh.getRange("A:A").setNumberFormat("@");
      sh.getRange("E:E").setNumberFormat("@");
      sh.getRange("G:G").setNumberFormat("@");
    } else if (name === SHEET_TRANSAKSI) {
      sh.getRange("B:B").setNumberFormat("@");
      sh.getRange("F:F").setNumberFormat("@");
    } else if (name === SHEET_TABUNGAN) {
      sh.getRange("B:B").setNumberFormat("@");
      sh.getRange("C:C").setNumberFormat("@");
    }
  } else {
    const existingLen = Math.max(1, sh.getLastColumn());
    const existing = sh.getRange(1, 1, 1, existingLen).getValues()[0].map(String);
    headers.forEach(function (h, idx) {
      if (idx >= existing.length || !existing[idx]) {
        sh.getRange(1, idx + 1).setValue(h)
          .setBackground("#76131B")
          .setFontColor("#FFFFFF")
          .setFontWeight("bold");
      }
    });
  }
  return sh;
}

function readStudents_(sh) {
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  const tz = Session.getScriptTimeZone() || "Asia/Jakarta";
  const values = sh.getRange(2, 1, lastRow - 1, SANTRI_HEADERS.length).getValues();
  const out = [];
  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    const nis = cleanText_(r[0]);
    const name = cleanText_(r[1]);
    if (!nis && !name) continue;
    out.push({
      rowNumber: i + 2,
      nis: nis,
      name: name,
      gender: cleanText_(r[2]) || "Putra",
      kelas: cleanText_(r[3]),
      entryDate: formatDateCell_(r[4], tz),
      wali: cleanText_(r[5]),
      phone: cleanText_(r[6]),
      address: cleanText_(r[7]),
      spp: r[8] === "" || r[8] === null || r[8] === undefined ? 350000 : Number(r[8]),
      status: cleanText_(r[9]) || "Aktif",
      notes: cleanText_(r[10])
    });
  }
  return out;
}

function readTransactions_(sh) {
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  const tz = Session.getScriptTimeZone() || "Asia/Jakarta";
  const values = sh.getRange(2, 1, lastRow - 1, TRANSAKSI_HEADERS.length).getValues();
  const out = [];
  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    if (!r[0] && !r[1] && !r[10]) continue;
    out.push({
      rowNumber: i + 2,
      id: cleanText_(r[0]),
      date: formatDateCell_(r[1], tz),
      unit: cleanText_(r[2]),
      type: cleanText_(r[3]) || "IN",
      account: cleanText_(r[4]),
      nis: cleanText_(r[5]),
      studentName: cleanText_(r[6]),
      sppMonth: cleanText_(r[7]),
      desc: cleanText_(r[8]),
      method: cleanText_(r[9]),
      amount: Number(r[10] || 0),
      staffId: cleanText_(r[11]),
      staffName: cleanText_(r[12]),
      staffPosition: cleanText_(r[13]),
      staffMonth: cleanText_(r[14])
    });
  }
  return out;
}

function readStaff_(sh) {
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  const values = sh.getRange(2, 1, lastRow - 1, STAF_HEADERS.length).getValues();
  const out = [];
  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    if (!r[0] && !r[1]) continue;
    out.push({
      rowNumber: i + 2,
      id: cleanText_(r[0]),
      name: cleanText_(r[1]),
      position: cleanText_(r[2]),
      monthlyKafalah: Number(r[3] || 0),
      status: cleanText_(r[4]) || "Aktif"
    });
  }
  return out;
}

function readSavings_(sh) {
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  const tz = Session.getScriptTimeZone() || "Asia/Jakarta";
  const values = sh.getRange(2, 1, lastRow - 1, TABUNGAN_HEADERS.length).getValues();
  const out = [];
  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    if (!r[0] && !r[2] && !r[5]) continue;
    out.push({
      rowNumber: i + 2,
      id: cleanText_(r[0]),
      date: formatDateCell_(r[1], tz),
      nis: cleanText_(r[2]),
      studentName: cleanText_(r[3]),
      type: cleanText_(r[4]) === "WITHDRAW" ? "WITHDRAW" : "DEPOSIT",
      amount: Number(r[5] || 0),
      method: cleanText_(r[6]) || "Tunai",
      desc: cleanText_(r[7])
    });
  }
  return out;
}

function findRowByIdOrNumber_(sh, rowNumber, id) {
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return -1;
  if (rowNumber >= 2 && rowNumber <= lastRow) {
    const rowId = cleanText_(sh.getRange(rowNumber, 1).getValue());
    if (!id || rowId === id) return rowNumber;
  }
  if (id) {
    const colA = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < colA.length; i++) {
      if (cleanText_(colA[i][0]) === id) return i + 2;
    }
  }
  return -1;
}

function findStudentRow_(sh, rowNumber, nis) {
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return -1;
  if (rowNumber >= 2 && rowNumber <= lastRow) {
    const rowNis = cleanText_(sh.getRange(rowNumber, 1).getValue());
    if (!nis || rowNis === nis) return rowNumber;
  }
  if (nis) {
    const colA = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < colA.length; i++) {
      if (cleanText_(colA[i][0]) === nis) return i + 2;
    }
  }
  return -1;
}

function updateStudentInTransactions_(shTx, oldNis, newNis, newName) {
  const lastRow = shTx.getLastRow();
  if (lastRow < 2) return;
  const range = shTx.getRange(2, 6, lastRow - 1, 2);
  const vals = range.getValues();
  let changed = false;
  for (let i = 0; i < vals.length; i++) {
    if (cleanText_(vals[i][0]) === oldNis) {
      vals[i][0] = safeSheetText_(newNis);
      vals[i][1] = safeSheetText_(newName);
      changed = true;
    }
  }
  if (changed) {
    shTx.getRange(2, 6, lastRow - 1, 1).setNumberFormat("@");
    range.setValues(vals);
  }
}

function updateStudentInSavings_(shTab, oldNis, newNis, newName) {
  const lastRow = shTab.getLastRow();
  if (lastRow < 2) return;
  const range = shTab.getRange(2, 3, lastRow - 1, 2);
  const vals = range.getValues();
  let changed = false;
  for (let i = 0; i < vals.length; i++) {
    if (cleanText_(vals[i][0]) === oldNis) {
      vals[i][0] = safeSheetText_(newNis);
      vals[i][1] = safeSheetText_(newName);
      changed = true;
    }
  }
  if (changed) {
    shTab.getRange(2, 3, lastRow - 1, 1).setNumberFormat("@");
    range.setValues(vals);
  }
}

function cleanText_(val) {
  if (val === null || val === undefined) return "";
  return String(val).replace(/^'/, "").trim();
}

function safeSheetText_(value) {
  const text = String(value || "");
  return /^[\s]*[=+\-@]/.test(text) ? "'" + text : text;
}

function getIdempotencyCacheKey_(payload) {
  const requestId = String((payload && payload.idempotencyKey) || "").trim();
  if (!/^[A-Za-z0-9._:-]{8,120}$/.test(requestId)) return "";
  const action = String((payload && payload.action) || "");
  if (!/^[a-z_]{1,60}$/.test(action)) return "";
  return "thayyiba:" + action + ":" + requestId;
}

function getIdempotentResponse_(payload) {
  const key = getIdempotencyCacheKey_(payload);
  if (!key) return null;
  const value = CacheService.getScriptCache().get(key);
  if (!value) return null;
  const cached = JSON.parse(value);
  if (cached.signature !== idempotencyRequestSignature_(payload)) {
    return {
      status: "error",
      code: "IDEMPOTENCY_CONFLICT",
      message: "Kunci idempotensi sudah digunakan untuk isi permintaan yang berbeda."
    };
  }
  return cached.result;
}

function mutationResponse_(payload, result) {
  const key = getIdempotencyCacheKey_(payload);
  if (key && result && result.status === "ok") {
    CacheService.getScriptCache().put(key, JSON.stringify({
      signature: idempotencyRequestSignature_(payload),
      result: result
    }), 21600);
  }
  return jsonResponse_(result);
}

function idempotencyRequestSignature_(payload) {
  const request = Object.assign({}, payload || {});
  delete request.token;
  delete request.idempotencyKey;
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    JSON.stringify(request)
  );
  return bytes.map(function (byte) {
    return ("0" + ((byte + 256) % 256).toString(16)).slice(-2);
  }).join("");
}

function appendAuditRecord_(sheet, actorRole, action, entityId, before, after) {
  const json = function (value) {
    return value === null || value === undefined ? "" : JSON.stringify(value);
  };
  const row = sheet.getLastRow() + 1;
  sheet.getRange(row, 1).setNumberFormat("@");
  sheet.getRange(row, 1, 1, AUDIT_HEADERS.length).setValues([[
    new Date().toISOString(),
    String(actorRole || ""),
    String(action || ""),
    String(action || "").indexOf("saving") >= 0 ? "Tabungan" :
      String(action || "").indexOf("student") >= 0 ? "Santri" :
      String(action || "").indexOf("staff") >= 0 ? "Staf" : "Transaksi",
    safeSheetText_(entityId),
    json(before),
    json(after)
  ]]);
}

function transactionAuditSnapshot_(item) {
  if (!item) return null;
  return {
    id: String(item.id || ""),
    date: String(item.date || ""),
    unit: String(item.unit || ""),
    type: String(item.type || ""),
    account: String(item.account || ""),
    nis: String(item.nis || ""),
    studentName: String(item.studentName || ""),
    sppMonth: String(item.sppMonth || ""),
    description: String(item.desc || ""),
    amount: Number(item.amount || 0),
    staffId: String(item.staffId || ""),
    staffName: String(item.staffName || ""),
    staffPosition: String(item.staffPosition || ""),
    staffMonth: String(item.staffMonth || "")
  };
}

function staffAuditSnapshot_(staff) {
  if (!staff) return null;
  return {
    id: String(staff.id || ""),
    name: String(staff.name || ""),
    position: String(staff.position || ""),
    monthlyKafalah: Number(staff.monthlyKafalah || 0),
    status: String(staff.status || "")
  };
}

function savingAuditSnapshot_(item) {
  if (!item) return null;
  return {
    id: String(item.id || ""),
    date: String(item.date || ""),
    nis: String(item.nis || ""),
    studentName: String(item.studentName || ""),
    type: String(item.type || ""),
    amount: Number(item.amount || 0),
    method: String(item.method || ""),
    description: String(item.desc || "")
  };
}

function studentAuditSnapshot_(student) {
  if (!student) return null;
  return {
    nis: String(student.nis || ""),
    name: String(student.name || ""),
    gender: String(student.gender || ""),
    kelas: String(student.kelas || ""),
    spp: Number(student.spp || 0),
    status: String(student.status || "")
  };
}

function isValidIsoDate_(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.getUTCFullYear() === Number(match[1]) &&
    date.getUTCMonth() === Number(match[2]) - 1 &&
    date.getUTCDate() === Number(match[3]);
}

function formatDateCell_(val, tz) {
  if (!val) return "";
  if (val instanceof Date) {
    return Utilities.formatDate(val, tz, "yyyy-MM-dd");
  }
  return String(val).trim();
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
