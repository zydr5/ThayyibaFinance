(function () {
  "use strict";

  const pages = [
    { href: "index.html", label: "Keuangan & Laporan" },
    { href: "santri.html", label: "Data Santri" },
    { href: "spp.html", label: "SPP Santri" },
    { href: "ustadz.html", label: "Data Ustadz / Guru" },
    { href: "tabungan.html", label: "Tabungan Santri" }
  ];

  function makeIcon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "20");
    svg.setAttribute("height", "20");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const paths = name === "close"
      ? ["M18 6 6 18", "m6 6 12 12"]
      : ["M4 6h16", "M4 12h16", "M4 18h16"];
    paths.forEach(function (pathData) {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", pathData);
      svg.appendChild(path);
    });
    return svg;
  }

  function addStyles() {
    const style = document.createElement("style");
    style.textContent = [
      ".finance-drawer-hidden{display:none!important}",
      "#financeDrawerBackdrop{position:fixed;inset:0;z-index:80;background:rgba(15,23,42,.48);opacity:0;visibility:hidden;transition:opacity .18s ease,visibility .18s ease}",
      "#financeDrawerBackdrop.is-open{opacity:1;visibility:visible}",
      "#financeDrawer{position:absolute;inset:0 auto 0 0;width:min(21rem,88vw);padding:1.25rem;background:#fff;box-shadow:0 20px 60px rgba(0,0,0,.2);transform:translateX(-102%);transition:transform .2s ease;overflow-y:auto}",
      "#financeDrawerBackdrop.is-open #financeDrawer{transform:translateX(0)}",
      ".finance-drawer-link{display:flex;align-items:center;width:100%;min-height:44px;padding:.65rem .75rem;border-radius:.75rem;color:#334155;text-decoration:none;font-size:.875rem;font-weight:600;transition:background .15s,color .15s}",
      ".finance-drawer-link:hover,.finance-drawer-link[aria-current=page]{background:#fff5f4;color:#76131b}",
      ".finance-drawer-action{width:100%;min-height:44px;text-align:left;border:1px solid #e7e5e4;border-radius:.75rem;background:#fff;padding:.65rem .75rem;color:#334155;font-family:inherit;font-size:.875rem;font-weight:600;cursor:pointer}",
      ".finance-drawer-action:hover{background:#f8faf9;border-color:#cbd5d1}",
      "#financeMenuButton{display:inline-flex;align-items:center;justify-content:center;min-width:42px;min-height:42px;border:1px solid #e7e5e4;border-radius:.75rem;background:#fff;color:#76131b;cursor:pointer}",
      "#financeDrawerClose{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border:1px solid #e7e5e4;border-radius:.75rem;background:#fff;color:#475569;cursor:pointer}",
      ".finance-header-brand{margin-left:.5rem!important}",
      ".finance-header-actions{margin-left:auto}",
      "@media(max-width:640px){body{padding-bottom:max(12px,env(safe-area-inset-bottom))!important}#appShell>header>div{min-height:60px!important;padding:8px 12px!important;gap:8px!important;flex-wrap:nowrap!important}.finance-header-brand{min-width:0!important;flex:1 1 auto!important;margin-left:0!important}.finance-header-brand img{width:108px!important;height:auto!important;max-height:38px!important}.finance-header-brand .leading-tight{display:none!important}.finance-header-actions{gap:6px!important}.finance-header-actions>.bg-stone-100{flex-wrap:nowrap!important;white-space:nowrap!important}.finance-header-actions>.bg-stone-100 button{padding:.35rem .5rem!important;font-size:.7rem!important;white-space:nowrap!important}#syncBadge{display:none!important}#appShell main{padding-left:12px!important;padding-right:12px!important;padding-top:16px!important}.mobile-summary{gap:.65rem!important}.mobile-summary>*{padding:.875rem!important;border-radius:1rem!important}.mobile-summary>* >:nth-child(2){font-size:clamp(1rem,4vw,1.25rem)!important;line-height:1.2!important}.mobile-summary>* >:nth-child(3){font-size:.68rem!important;line-height:1.25!important}}",
      "@media(max-width:360px){#appShell>header>div.finance-header-has-role-switch{flex-wrap:wrap!important}#appShell>header>div.finance-header-has-role-switch .finance-header-actions{flex:0 0 100%!important;justify-content:center!important;margin-left:0!important}}",
      "@media(prefers-reduced-motion:reduce){#financeDrawerBackdrop,#financeDrawer{transition:none}}"
    ].join("");
    document.head.appendChild(style);
  }

  function setup() {
    const appShell = document.getElementById("appShell");
    const header = appShell && appShell.querySelector("header");
    if (!appShell || !header || document.getElementById("financeDrawerBackdrop")) return;
    addStyles();

    header.querySelectorAll('button[onclick*="openConfigModal"],button[onclick*="syncFromSheets"],button[onclick*="logout"],button[onclick*="openChangePwModal"]').forEach(function (button) {
      button.classList.add("finance-drawer-hidden");
    });
    const knownPages = pages.map(function (page) { return page.href; });
    header.querySelectorAll("a[href]").forEach(function (link) {
      const href = link.getAttribute("href");
      if (knownPages.indexOf(href) >= 0 && !link.querySelector("img")) {
        link.classList.add("finance-drawer-hidden");
      }
    });

    const headerContent = header.firstElementChild || header;
    const headerBrand = headerContent.firstElementChild;
    const headerActions = headerContent.lastElementChild;
    if (header.querySelector("#btnRoleBendahara")) headerContent.classList.add("finance-header-has-role-switch");
    headerContent.classList.remove("justify-between");
    if (headerBrand) headerBrand.classList.add("finance-header-brand");
    if (headerActions && headerActions !== headerBrand) headerActions.classList.add("finance-header-actions");

    const menuButton = document.createElement("button");
    menuButton.type = "button";
    menuButton.id = "financeMenuButton";
    menuButton.setAttribute("aria-label", "Buka menu navigasi");
    menuButton.setAttribute("aria-controls", "financeDrawer");
    menuButton.setAttribute("aria-expanded", "false");
    menuButton.appendChild(makeIcon("menu"));
    headerContent.insertBefore(menuButton, headerContent.firstChild);

    const backdrop = document.createElement("div");
    backdrop.id = "financeDrawerBackdrop";
    backdrop.setAttribute("aria-hidden", "true");
    const drawer = document.createElement("aside");
    drawer.id = "financeDrawer";
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("aria-modal", "true");
    drawer.setAttribute("aria-labelledby", "financeDrawerTitle");

    const drawerHeader = document.createElement("div");
    drawerHeader.className = "flex items-center justify-between gap-3 pb-4 border-b border-stone-200";
    const title = document.createElement("h2");
    title.id = "financeDrawerTitle";
    title.className = "text-base font-bold text-brand-900";
    title.textContent = "Menu Thayyiba Finance";
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.id = "financeDrawerClose";
    closeButton.setAttribute("aria-label", "Tutup menu");
    closeButton.appendChild(makeIcon("close"));
    drawerHeader.appendChild(title);
    drawerHeader.appendChild(closeButton);
    drawer.appendChild(drawerHeader);

    const pageSection = document.createElement("nav");
    pageSection.setAttribute("aria-label", "Halaman utama");
    pageSection.className = "py-4";
    const pageHeading = document.createElement("p");
    pageHeading.className = "px-3 pb-2 text-[10px] font-bold uppercase tracking-[.12em] text-stone-400";
    pageHeading.textContent = "Halaman";
    pageSection.appendChild(pageHeading);
    const rawPath = location.pathname.split("/").pop() || "index.html";
    const currentPage = rawPath.indexOf(".html") >= 0 ? rawPath : rawPath + ".html";
    pages.forEach(function (page) {
      const link = document.createElement("a");
      link.href = page.href;
      link.className = "finance-drawer-link";
      link.textContent = page.label;
      if (currentPage === page.href) {
        link.setAttribute("aria-current", "page");
        link.addEventListener("click", function (event) { event.preventDefault(); closeDrawer(); });
      } else {
        link.addEventListener("click", closeDrawer);
      }
      pageSection.appendChild(link);
    });
    drawer.appendChild(pageSection);

    if (currentPage === "index.html") {
      const reportSection = document.createElement("section");
      reportSection.className = "border-t border-stone-200 py-4";
      const reportHeading = document.createElement("p");
      reportHeading.className = "px-3 pb-2 text-[10px] font-bold uppercase tracking-[.12em] text-stone-400";
      reportHeading.textContent = "Laporan cepat";
      reportSection.appendChild(reportHeading);
      [
        ["kas", "Buku Kas"],
        ["lr", "Laba Rugi"],
        ["neraca", "Neraca"],
        ["spp", "Rekap SPP"],
        ["tabungan", "Rekap Tabungan"]
      ].forEach(function (item) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "finance-drawer-link";
        button.textContent = item[1];
        button.addEventListener("click", function () {
          if (typeof window.switchTab === "function") window.switchTab(item[0]);
          closeDrawer();
        });
        reportSection.appendChild(button);
      });
      drawer.appendChild(reportSection);
    }

    const utilitySection = document.createElement("section");
    utilitySection.className = "border-t border-stone-200 py-4 space-y-2";
    const utilityHeading = document.createElement("p");
    utilityHeading.className = "px-3 pb-1 text-[10px] font-bold uppercase tracking-[.12em] text-stone-400";
    utilityHeading.textContent = "Utilitas";
    utilitySection.appendChild(utilityHeading);
    [
      ["openConfigModal", "Koneksi Google Sheets"],
      ["syncFromSheets", "Sinkronkan data"],
      ["openChangePwModal", "Ganti password"],
      ["logout", "Kunci / keluar"]
    ].forEach(function (item) {
      const action = document.createElement("button");
      action.type = "button";
      action.className = "finance-drawer-action";
      action.textContent = item[1];
      if (item[0] === "openConfigModal") action.setAttribute("data-bendahara-only", "true");
      action.addEventListener("click", function () {
        closeDrawer();
        if (typeof window[item[0]] === "function") window[item[0]]();
      });
      if (item[0] === "openChangePwModal" && currentPage !== "index.html") return;
      utilitySection.appendChild(action);
    });
    drawer.appendChild(utilitySection);
    backdrop.appendChild(drawer);
    document.body.appendChild(backdrop);

    function applyRole(role) {
      const currentRole = role === "kyai" ? "kyai" : "bendahara";
      document.body.dataset.userRole = currentRole;
      drawer.querySelectorAll("[data-bendahara-only]").forEach(function (element) {
        element.classList.toggle("finance-drawer-hidden", currentRole === "kyai");
      });
    }

    const savedRole = window.ThayyibaAuth && window.ThayyibaAuth.role
      ? window.ThayyibaAuth.role()
      : (sessionStorage.getItem("thayyiba_auth_role") || sessionStorage.getItem("thayyiba_santri_auth_role"));
    applyRole(savedRole);
    window.addEventListener("thayyiba:rolechange", function (event) {
      applyRole(event.detail && event.detail.role);
    });

    let previousFocus = null;
    function openDrawer() {
      previousFocus = document.activeElement;
      backdrop.classList.add("is-open");
      backdrop.setAttribute("aria-hidden", "false");
      menuButton.setAttribute("aria-expanded", "true");
      document.body.style.overflow = "hidden";
      closeButton.focus();
    }
    function closeDrawer() {
      backdrop.classList.remove("is-open");
      backdrop.setAttribute("aria-hidden", "true");
      menuButton.setAttribute("aria-expanded", "false");
      document.body.style.overflow = "";
      if (previousFocus && typeof previousFocus.focus === "function") previousFocus.focus();
    }
    menuButton.addEventListener("click", openDrawer);
    closeButton.addEventListener("click", closeDrawer);
    backdrop.addEventListener("click", function (event) {
      if (event.target === backdrop) closeDrawer();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && backdrop.classList.contains("is-open")) closeDrawer();
      if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const target = event.target;
        if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
        const search = document.querySelector("#filterSearch, #staffSearch");
        if (search) {
          event.preventDefault();
          search.focus();
        }
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setup);
  } else {
    setup();
  }
})();
