(function (global) {
  "use strict";

  function digits(value) {
    return String(value == null ? "" : value).replace(/\D/g, "");
  }

  function display(value) {
    const raw = digits(value);
    return raw ? Number(raw).toLocaleString("id-ID") : "";
  }

  function bind(input) {
    if (input.dataset.rupiahBound === "true") return;
    input.type = "text";
    input.inputMode = "numeric";
    input.autocomplete = "off";
    input.dataset.rupiahBound = "true";
    input.addEventListener("input", function () {
      const cursor = input.selectionStart || 0;
      const digitCountBeforeCursor = digits(input.value.slice(0, cursor)).length;
      const formatted = display(input.value);
      input.value = formatted;
      let nextCursor = 0;
      let seenDigits = 0;
      while (nextCursor < formatted.length && seenDigits < digitCountBeforeCursor) {
        if (/\d/.test(formatted.charAt(nextCursor))) seenDigits++;
        nextCursor++;
      }
      input.setSelectionRange(nextCursor, nextCursor);
    });
    input.addEventListener("blur", function () {
      input.value = display(input.value);
    });
    input.value = display(input.value);
  }

  function get(id) {
    const input = document.getElementById(id);
    if (!input) throw new Error("Kolom nominal tidak ditemukan: " + id);
    return Number(digits(input.value) || 0);
  }

  function set(id, value) {
    const input = document.getElementById(id);
    if (!input) throw new Error("Kolom nominal tidak ditemukan: " + id);
    const raw = value === "" || value == null ? "" : String(Math.max(0, Math.trunc(Number(value) || 0)));
    input.value = display(raw);
  }

  function initialize() {
    document.querySelectorAll("[data-rupiah]").forEach(bind);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize);
  } else {
    initialize();
  }

  global.RupiahInput = { get: get, set: set, refresh: initialize };
})(window);
