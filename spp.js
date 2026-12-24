(function (global) {
  "use strict";

  function summarize(monthlyPayments, tariff, months) {
    return summarizeByYear({ "": monthlyPayments || {} }, tariff, months, [""]);
  }

  function getMonth(transaction, months) {
    const validMonths = Array.isArray(months) ? months : [];
    const assignedMonth = String(transaction && transaction.sppMonth || "");
    if (validMonths.indexOf(assignedMonth) >= 0) return assignedMonth;
    const description = String(transaction && transaction.desc || "");
    return validMonths.find(function (month) {
      return new RegExp("\\b" + month + "\\b", "i").test(description);
    }) || "";
  }

  function isPayment(transaction) {
    if (!transaction || transaction.type !== "IN" || !transaction.nis) return false;
    const account = String(transaction.account || "").toLowerCase();
    const description = String(transaction.desc || "").toLowerCase();
    return account.includes("spp") || account.includes("syahriah") ||
      description.includes("spp") || description.includes("syahriah");
  }

  function terbilang(value) {
    const amount = Math.floor(Number(value));
    if (!Number.isFinite(amount) || amount < 0) return "nominal tidak valid";
    if (amount === 0) return "nol rupiah";
    const units = ["nol", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];
    const say = number => {
      if (number < 12) return units[number];
      if (number < 20) return number === 10 ? "sepuluh" : number === 11 ? "sebelas" : `${say(number - 10)} belas`;
      if (number < 100) return `${say(Math.floor(number / 10))} puluh${number % 10 ? ` ${say(number % 10)}` : ""}`;
      if (number < 200) return `seratus${number > 100 ? ` ${say(number - 100)}` : ""}`;
      if (number < 1000) return `${say(Math.floor(number / 100))} ratus${number % 100 ? ` ${say(number % 100)}` : ""}`;
      if (number < 2000) return `seribu${number > 1000 ? ` ${say(number - 1000)}` : ""}`;
      if (number < 1000000) return `${say(Math.floor(number / 1000))} ribu${number % 1000 ? ` ${say(number % 1000)}` : ""}`;
      if (number < 1000000000) return `${say(Math.floor(number / 1000000))} juta${number % 1000000 ? ` ${say(number % 1000000)}` : ""}`;
      if (number < 1000000000000) return `${say(Math.floor(number / 1000000000))} miliar${number % 1000000000 ? ` ${say(number % 1000000000)}` : ""}`;
      return `${say(Math.floor(number / 1000000000000))} triliun${number % 1000000000000 ? ` ${say(number % 1000000000000)}` : ""}`;
    };
    return `${say(amount)} rupiah`;
  }

  function summarizeByYear(paymentsByYear, tariff, months, years) {
    const amount = Math.max(0, Number(tariff) || 0);
    const reportYears = years && years.length ? years : [""];
    const summary = {
      paid: 0,
      arrears: 0,
      overpayment: 0,
      paidMonths: 0,
      periodCount: months.length * reportYears.length,
      byMonth: {}
    };

    months.forEach(function (month) {
      summary.byMonth[month] = { paid: 0, target: 0, arrears: 0, overpayment: 0 };
    });

    reportYears.forEach(function (year) {
      const yearPayments = (paymentsByYear || {})[year] || {};
      months.forEach(function (month) {
        const paid = Math.max(0, Number(yearPayments[month]) || 0);
        const arrears = Math.max(0, amount - paid);
        const overpayment = amount > 0 ? Math.max(0, paid - amount) : paid;
        const monthSummary = summary.byMonth[month];
        monthSummary.paid += paid;
        monthSummary.target += amount;
        monthSummary.arrears += arrears;
        monthSummary.overpayment += overpayment;
        summary.paid += paid;
        summary.arrears += arrears;
        summary.overpayment += overpayment;
        if (amount === 0 || paid >= amount) summary.paidMonths++;
      });
    });
    return summary;
  }

  function years(yearFilter, transactions, currentYear) {
    if (yearFilter !== "ALL") return [String(yearFilter)];
    const available = new Set([String(currentYear || new Date().getFullYear())]);
    (transactions || []).forEach(function (transaction) {
      const year = String(transaction.date || "").slice(0, 4);
      if (/^\d{4}$/.test(year)) available.add(year);
    });
    return Array.from(available).sort();
  }

  global.ThayyibaSpp = {
    summarize: summarize,
    summarizeByYear: summarizeByYear,
    years: years,
    getMonth: getMonth,
    isPayment: isPayment,
    terbilang: terbilang
  };
})(window);
