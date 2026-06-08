(function () {
  "use strict";

  /** Bump when compose UI changes — must match manifest version */
  const GHCE_BUILD = "2.3.2";
  window.GHCE_COMPOSE_BUILD = GHCE_BUILD;

  const PANEL_ID = "ghce-panel";
  const FAB_ID = "ghce-fab";

  let state = {
    users: [],
    filtered: [],
    filterId: "has_email",
    sortBy: "contributions_desc",
    query: "",
    loading: false,
    context: null,
    searchIndex: null,
    countries: [],
    country: null,
    metric: "total_contributions",
    savedLogins: new Set(),
    browseUsers: [],
    viewMode: "browse",
    serverConnected: false,
    apiUrl: null,
    joinApproved: false,
    joinStatus: "none",
    myOwnerIp: null,
    emailClaims: {},
    loginOwners: {},
    countryComboOpen: false,
    countrySearchQuery: "",
  };

  let serverCheckCache = null;
  let serverCheckCacheAt = 0;
  let countryComboBlurTimer = null;

  let panelEl = null;
  let listEl = null;
  let detailEl = null;
  let initialized = false;

  boot();
  document.addEventListener("turbo:load", boot);
  document.addEventListener("pjax:end", boot);
  window.addEventListener("popstate", boot);

  function isGitHubSite() {
    return /^https:\/\/github\.com\b/i.test(location.href);
  }

  function boot() {
    if (!isGitHubSite()) return;
    if (!document.body) return;
    if (!document.getElementById(PANEL_ID)) {
      initialized = false;
    }
    if (initialized) return;
    init();
  }

  function buildDefaultComposeContent(displayName) {
    const who = displayName || "there";
    return {
      subject: `Following up — ${who}`,
      body: [
        `Hi ${who},`,
        "",
        "I hope you are doing well. I am reaching out after finding your contact through GitHub.",
        "",
        "I would appreciate the chance to connect briefly. Please reply to this email at your convenience.",
        "",
        "Best regards",
      ].join("\n"),
    };
  }

  function sanitizeOutboundBody(body) {
    let text = String(body || "")
      .replace(/https?:\/\/meet\.google\.com\/lookup\/[^\s)]+/gi, "https://meet.google.com/new")
      .replace(/\r\n/g, "\n")
      .trim();
    const lines = text.split("\n");
    const nonEmpty = lines.filter((l) => l.trim());
    const onlyLink =
      nonEmpty.length <= 2 &&
      nonEmpty.every((l) => /^https?:\/\//i.test(l.trim()) || !l.trim());
    if (onlyLink && nonEmpty.length) {
      return [
        "Hello,",
        "",
        "I wanted to follow up with you. Please reply to this email when you have a moment.",
        "",
        "If you would like to meet by video, you can use Google Meet:",
        "https://meet.google.com/new",
        "",
        "Best regards",
      ].join("\n");
    }
    return text;
  }

  function sendMessage(msg) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(msg, (res) => {
        if (chrome.runtime.lastError) {
          resolve({ error: chrome.runtime.lastError.message });
        } else {
          resolve(res ?? { error: "No response from extension" });
        }
      });
    });
  }

  function init() {
    if (initialized && document.getElementById(PANEL_ID)) return;

    const context = detectContext();
    state.context = context;

    if (!document.getElementById(FAB_ID)) createFab();
    if (!document.getElementById(PANEL_ID)) createPanel();
    else {
      panelEl = document.getElementById(PANEL_ID);
      listEl = panelEl.querySelector('[data-el="list"]');
      detailEl = panelEl.querySelector('[data-el="detail"]');
    }

    showPanel();
    bindProgressListener();
    loadCountryList();

    if (!window.__ghcePanelStarted) {
      window.__ghcePanelStarted = true;
      startPanel(context);
    } else {
      initArchive();
    }
    initialized = true;
  }

  function showPanel() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    panel.classList.remove("ghce-hidden");
    panel.style.display = "flex";
  }

  async function startPanel(context) {
    if (context.mode === "country") {
      state.country = context.country;
      state.metric = context.metric;
      setCountrySelect(context.country);
    } else if (isTopUsersRepo()) {
      state.country = state.country || "colombia";
      setCountrySelect(state.country);
    }

    await initArchive();
    loadBrowseSource(context);
  }

  async function getServerCheck() {
    const now = Date.now();
    if (serverCheckCache && now - serverCheckCacheAt < 15000) {
      return serverCheckCache;
    }
    const check = await sendMessage({ type: "CHECK_SERVER" });
    serverCheckCache = check;
    serverCheckCacheAt = now;
    return check;
  }

  async function initArchive() {
    setLoading(true);
    updateConnectionStatus("connecting");

    try {
      const check = await getServerCheck();
      if (!check?.connected) {
        state.serverConnected = false;
        updateConnectionStatus("offline", check?.error);
        showError(
          check?.error ||
            "Cannot reach server. Set API URL to http://YOUR-PC:8000 in the extension popup and ensure the backend is running."
        );
        return;
      }

      state.serverConnected = true;
      state.apiUrl = check.apiUrl || null;
      state.myOwnerIp = check.clientIp || null;
      state.joinApproved = !!check.approved;
      state.joinStatus = check.joinStatus || "none";

      if (!check.approved) {
        updateConnectionStatus("offline", check.joinMessage || "Join not approved");
        showError(
          check.joinMessage ||
            "Request server access in the extension popup (⚙). An admin must approve under GitHub Scraper → Extension."
        );
        showPanel();
        return;
      }

      updateConnectionStatus("connected", check.apiUrl);
      state.viewMode = "browse";
      setActiveTab("browse");

      await loadCountryList();
      await loadSavedList(true);
      await refreshEmailClaims();
      const country = state.country || state.countries[0]?.id || "colombia";
      state.country = country;
      syncCountryComboInput();
      await loadCountry(country, state.metric, false);
      bindCountryCombo();
      showPanel();
    } catch (err) {
      state.serverConnected = false;
      updateConnectionStatus("offline", err.message);
      showError(err.message);
    } finally {
      setLoading(false);
      const bar = panelEl?.querySelector(".ghce-progress-bar");
      if (bar) bar.style.width = "100%";
    }
  }

  function applyEmailClaims(claims, loginOwners, myOwnerIp) {
    state.emailClaims =
      claims && typeof claims === "object" ? claims : {};
    state.loginOwners =
      loginOwners && typeof loginOwners === "object" ? loginOwners : {};
    if (myOwnerIp) state.myOwnerIp = myOwnerIp;
  }

  async function refreshEmailClaims() {
    if (!state.serverConnected) return;
    try {
      const res = await sendMessage({ type: "LOAD_EMAIL_CLAIMS" });
      if (res?.ok) {
        applyEmailClaims(res.claims, res.loginOwners, res.myOwnerIp);
      }
    } catch {
      /* optional */
    }
  }

  function emailRules() {
    return (
      window.GHCE_EMAIL || {
        isClaimable: (e) => !!e && String(e).includes("@"),
        isNoReply: () => false,
        loginsMatch: (a, b) =>
          String(a || "").toLowerCase() === String(b || "").toLowerCase(),
      }
    );
  }

  function isEmailGloballyTaken(email, allowLogin = null) {
    const rules = emailRules();
    const e = String(email || "").trim().toLowerCase();
    if (!e || !rules.isClaimable(e) || !state.emailClaims[e]) return false;
    const claim = state.emailClaims[e];
    const allow = String(allowLogin || "").toLowerCase();
    if (allow && rules.loginsMatch(claim.githubLogin, allow)) return false;
    return true;
  }

  function claimableEmailsForUser(user) {
    return contactEmailList(user).filter((e) => emailRules().isClaimable(e));
  }

  function isLoginClaimedByOther(login) {
    const key = String(login || "").toLowerCase();
    if (!key || state.savedLogins.has(key)) return false;
    const owner = state.loginOwners[key];
    if (!owner) return false;
    const mine = String(state.myOwnerIp || "").trim();
    return !!(mine && owner !== mine);
  }

  function getAddToListBlockReason(user) {
    if (!user?.login) return null;
    const login = user.login.toLowerCase();
    if (state.savedLogins.has(login)) return null;
    if (isLoginClaimedByOther(login)) {
      return `@${user.login} is already on another operator's list`;
    }

    const rules = emailRules();
    const preferred = pickPreferredEmail(user);
    const toCheck = [];
    if (preferred && rules.isClaimable(preferred)) toCheck.push(preferred);
    for (const e of claimableEmailsForUser(user)) {
      if (!toCheck.includes(e)) toCheck.push(e);
    }

    for (const e of toCheck) {
      if (isEmailGloballyTaken(e, login)) {
        const c = state.emailClaims[e];
        return `${e} is already on @${c?.githubLogin || "another contact"}'s list`;
      }
    }
    return null;
  }

  function mapApiContact(c) {
    if (!c) return null;
    const login = String(c.githubLogin || c.login || "").trim();
    if (!login) return null;
    const allEmails =
      c.allEmails?.length > 0
        ? c.allEmails
        : c.email
          ? [c.email]
          : [];
    return {
      login,
      name: c.name || login,
      company: c.company || null,
      location: c.location || null,
      country: c.country || null,
      bio: c.description || c.bio || null,
      twitter: c.twitter || null,
      email: c.email || allEmails[0] || null,
      emailSource: c.emailSource || null,
      allEmails,
      hasEmail: !!(c.email || allEmails.length),
      html_url:
        c.githubUrl ||
        (login.startsWith("mail-") ? "" : `https://github.com/${login}`),
      avatar: c.avatarUrl || `https://github.com/${login}.png`,
      avatarUrl: c.avatarUrl || "",
      blog: c.website || null,
      totalContributions: c.totalContributions || 0,
      publicContributions: c.publicContributions || 0,
      outreachStatus: c.outreachStatus || "pending",
      emailsSentCount: c.emailsSentCount || 0,
      savedIp: c.savedIp || c.contactIp || "",
      githubCreatedAt: c.githubCreatedAt || c.created_at,
      githubUpdatedAt: c.githubUpdatedAt || c.updated_at,
      lastScrapedAt: c.lastScrapedAt || c.last_scraped_at,
      following: c.following,
      publicRepos: c.publicRepos ?? c.public_repos,
      publicGists: c.publicGists ?? c.public_gists,
      followers: c.followers,
      fromDatabase: true,
    };
  }

  function applySavedUsers(users, meta = {}) {
    state.users = users;
    if (meta.myOwnerIp) state.myOwnerIp = meta.myOwnerIp;
    state.savedLogins = new Set(
      users.map((u) => (u.login || "").toLowerCase()).filter(Boolean)
    );
    buildSearchIndex();
    refreshList();
    updateTabCounts();
  }

  async function showBrowseFallback(hint) {
    if (!state.country) {
      state.country = state.context?.country || "colombia";
      setCountrySelect(state.country);
    }
    switchView("browse");
    await loadCountry(state.country, state.metric, false);
    if (hint) toast(hint);
  }

  function loadBrowseSource(context) {
    const country =
      (context.mode === "country" && context.country) ||
      state.country ||
      "colombia";
    state.country = country;
    setCountrySelect(country);

    loadCountry(country, state.metric, state.viewMode !== "browse");
  }

  function isTopUsersRepo() {
    return location.pathname.includes("gayanvoice/top-github-users");
  }

  function detectContext() {
    const path = location.pathname;
    const countryMatch = path.match(
      /top-github-users\/blob\/[^/]+\/markdown\/([^/]+)\/([^/.]+)\.md/
    );
    if (countryMatch) {
      return {
        mode: "country",
        metric: countryMatch[1],
        country: countryMatch[2],
      };
    }

    const repoMatch = path.match(/^\/([^/]+)\/([^/]+)\/?$/);
    if (
      repoMatch &&
      !["settings", "orgs", "marketplace", "features", "login"].includes(
        repoMatch[1]
      )
    ) {
      return {
        mode: "repo",
        owner: repoMatch[1],
        repo: repoMatch[2],
      };
    }
    return { mode: "unknown" };
  }

  function createFab() {
    const fab = document.createElement("button");
    fab.id = FAB_ID;
    fab.className = "ghce-toggle-fab";
    fab.title = "GitHub Contact Explorer";
    fab.textContent = "👥";
    fab.addEventListener("click", () => {
      const panel = document.getElementById(PANEL_ID);
      if (!panel) {
        init();
        return;
      }
      if (panel.style.display === "none") {
        showPanel();
      } else {
        panel.style.display = "none";
      }
    });
    document.body.appendChild(fab);
  }

  function createPanel() {
    const title =
      state.context?.mode === "country"
        ? `Contacts · ${capitalize(state.context.country)}`
        : state.context?.mode === "repo"
          ? `Contributors · ${state.context.owner}/${state.context.repo}`
          : "GitHub Contact Explorer";

    panelEl = document.createElement("div");
    panelEl.id = PANEL_ID;
    panelEl.innerHTML = `
      <div class="ghce-header">
        <h2>${escapeHtml(title)}</h2>
        <span class="ghce-build-tag" title="Extension build">v${GHCE_BUILD}</span>
        <button type="button" data-action="settings" title="Archive settings">⚙</button>
        <button type="button" data-action="collapse" title="Collapse">−</button>
        <button type="button" data-action="close" title="Close">×</button>
      </div>
      <div class="ghce-progress"><div class="ghce-progress-bar"></div></div>
      <div class="ghce-body">
        <div class="ghce-toolbar">
          <div class="ghce-status" data-el="connection">
            <span class="ghce-dot" data-el="dot"></span>
            <span data-el="connection-text">Connecting…</span>
          </div>
          <div class="ghce-tabs">
            <button type="button" class="ghce-tab" data-tab="saved">My List <span data-el="tab-saved-count">0</span></button>
            <button type="button" class="ghce-tab active" data-tab="browse">Browse</button>
          </div>
          <div class="ghce-country-combo" data-el="country-combo" data-browse-only>
            <div class="ghce-country-combo-field">
              <input
                type="text"
                data-input="country-combo"
                placeholder="Search or select country…"
                autocomplete="off"
                aria-controls="ghce-country-combo-list"
                aria-expanded="false"
              />
              <button type="button" class="ghce-country-combo-chevron" data-action="country-combo-toggle" tabindex="-1" aria-label="Show countries">▾</button>
            </div>
            <ul class="ghce-country-combo-list" id="ghce-country-combo-list" data-el="country-combo-list" role="listbox" hidden></ul>
          </div>
          <input type="search" placeholder="Search login, name, company, email…" data-input="search" />
          <div class="ghce-row">
            <select data-input="filter">
              <option value="all">All users</option>
              <option value="has_email" selected>Has email</option>
              <option value="no_email">No email</option>
              <option value="has_website">Has website</option>
              <option value="has_company">Has company</option>
            </select>
            <select data-input="sort">
              <option value="contributions_desc">Top contributions</option>
              <option value="email_first">Email first</option>
              <option value="name_asc">Name A–Z</option>
            </select>
          </div>
          <div class="ghce-stats" data-el="stats">Loading…</div>
        </div>
        <div class="ghce-list" data-el="list"></div>
      </div>
      <div class="ghce-detail" data-el="detail"></div>
    `;
    document.body.appendChild(panelEl);

    listEl = panelEl.querySelector('[data-el="list"]');
    detailEl = panelEl.querySelector('[data-el="detail"]');

    panelEl.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.tab));
    });

    bindCountryCombo();

    panelEl.querySelector('[data-input="search"]').addEventListener(
      "input",
      debounce((e) => {
        state.query = e.target.value;
        refreshList();
      }, 120)
    );

    panelEl.querySelector('[data-input="filter"]').addEventListener(
      "change",
      (e) => {
        state.filterId = e.target.value;
        refreshList();
      }
    );

    panelEl.querySelector('[data-input="sort"]').addEventListener(
      "change",
      (e) => {
        state.sortBy = e.target.value;
        refreshList();
      }
    );

    panelEl.querySelector('[data-action="add-email"]')?.addEventListener(
      "click",
      () => openArchiveModal()
    );

    panelEl.querySelector('[data-action="settings"]')?.addEventListener(
      "click",
      () => {
        sendMessage({ type: "OPEN_EXTENSION_POPUP" });
        toast("Open the extension icon to configure Gmail", "info");
      }
    );

    panelEl.querySelector('[data-action="collapse"]').addEventListener(
      "click",
      () => panelEl.classList.toggle("ghce-collapsed")
    );

    panelEl.querySelector('[data-action="close"]').addEventListener(
      "click",
      () => {
        panelEl.style.display = "none";
      }
    );

    makeDraggable(panelEl.querySelector(".ghce-header"), panelEl);
    showPanel();
  }

  function bindProgressListener() {
    if (window.__ghceBound) return;
    window.__ghceBound = true;

    chrome.runtime.onMessage.addListener((msg) => {
      if (msg.type === "SHOW_PANEL") {
        init();
        showPanel();
        initArchive();
        return;
      }
      if (msg.type === "ENRICH_PROGRESS") {
        const pct = msg.total ? Math.round((msg.done / msg.total) * 100) : 0;
        const bar = panelEl?.querySelector(".ghce-progress-bar");
        if (bar) bar.style.width = `${pct}%`;
        const stats = panelEl?.querySelector('[data-el="stats"]');
        if (stats)
          stats.textContent = `Enriching profiles… ${msg.done}/${msg.total}`;
      }
      if (msg.type === "ENRICH_COMPLETE" && msg.users?.length) {
        state.users = msg.users;
        buildSearchIndex();
        refreshList();
        toast("Contact info updated");
        const bar = panelEl?.querySelector(".ghce-progress-bar");
        if (bar) bar.style.width = "100%";
      }
      if (msg.type === "ENRICH_ERROR") {
        toast(`Enrichment paused: ${msg.error}`);
      }
      if (msg.type === "SAVED_LIST_UPDATED" && state.serverConnected) {
        loadSavedList(true);
        refreshEmailClaims();
      }
    });
  }

  function updateConnectionStatus(mode, detail) {
    const wrap = panelEl?.querySelector("[data-el=connection]");
    const dot = panelEl?.querySelector("[data-el=dot]");
    const text = panelEl?.querySelector("[data-el=connection-text]");
    if (!wrap) return;
    wrap.className = `ghce-status ghce-status-${mode}`;
    if (dot) dot.className = `ghce-dot ghce-dot-${mode}`;
    if (text) {
      if (mode === "connected") {
        const host = detail ? detail.replace(/^https?:\/\//, "") : "";
        text.textContent = host ? `Archive · ${host}` : "Archive connected";
      } else if (mode === "connecting") {
        text.textContent = "Connecting to archive…";
      } else {
        text.textContent = detail || "Archive offline";
      }
    }
  }

  function setActiveTab(tab) {
    panelEl?.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tab);
    });
    const browseOnly = panelEl?.querySelectorAll("[data-browse-only]");
    browseOnly?.forEach((el) => {
      el.style.display = tab === "browse" ? "" : "none";
    });
  }

  async function switchView(mode) {
    state.viewMode = mode;
    setActiveTab(mode);
    if (mode === "saved") {
      if (state.serverConnected) {
        await loadSavedList(true);
      }
      updatePanelTitle("My List");
    } else {
      if (!state.browseUsers.length && state.country) {
        await loadCountry(state.country, state.metric);
      } else {
        state.users = state.browseUsers;
        buildSearchIndex();
        refreshList();
        if (state.country) updatePanelTitle(state.country);
      }
      syncCountryComboInput();
    }
  }

  function updateTabCounts() {
    const el = panelEl?.querySelector("[data-el=tab-saved-count]");
    if (el) el.textContent = String(state.savedLogins.size);
  }

  async function loadSavedList(quiet) {
    if (!state.serverConnected) return false;
    try {
      const res = await sendMessage({ type: "LOAD_SAVED_CONTACTS" });
      if (res?.error) throw new Error(res.error);
      applySavedUsers(res.users || [], { myOwnerIp: res.myOwnerIp });
      await refreshEmailClaims();
      if (!quiet) toast(`${state.users.length} contacts in your list`);
      return true;
    } catch (err) {
      const msg = err.message || "Failed to load My List";
      if (!quiet) toast(msg);
      if (state.viewMode === "saved") {
        showError(msg);
      }
      return false;
    }
  }

  async function loadCountryList() {
    try {
      const res = await sendMessage({ type: "LIST_COUNTRIES" });
      if (res?.error) throw new Error(res.error);
      state.countries = res.countries || [];
      populateCountrySelect();
    } catch {
      state.countries = [
        { id: "colombia", name: "Colombia" },
        { id: "us", name: "United States" },
      ];
      populateCountrySelect();
    }
  }

  function populateCountrySelect() {
    syncCountryComboInput();
    renderCountryComboList();
  }

  function setCountrySelect(country) {
    if (country) state.country = country;
    syncCountryComboInput();
  }

  function getCountryComboEls() {
    return {
      combo: panelEl?.querySelector("[data-el=country-combo]"),
      input: panelEl?.querySelector('[data-input="country-combo"]'),
      list: panelEl?.querySelector("[data-el=country-combo-list]"),
    };
  }

  function getFilteredCountryList(query) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return state.countries;
    return state.countries.filter(
      (c) =>
        c.id.includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.id.replace(/_/g, " ").includes(q)
    );
  }

  function renderCountryComboList() {
    const { list, input } = getCountryComboEls();
    if (!list) return;

    if (!state.countries.length) {
      list.innerHTML =
        '<li class="ghce-country-combo-empty" role="presentation">Loading countries…</li>';
      return;
    }

    const q = state.countryComboOpen
      ? String(state.countrySearchQuery ?? input?.value ?? "")
          .trim()
          .toLowerCase()
      : "";
    const countries = getFilteredCountryList(q);

    if (!countries.length) {
      list.innerHTML =
        '<li class="ghce-country-combo-empty" role="presentation">No countries match</li>';
      return;
    }

    list.innerHTML = countries
      .map((c) => {
        const selected = c.id === state.country;
        return `<li role="option" class="ghce-country-combo-option${selected ? " is-selected" : ""}" data-country-id="${escapeAttr(c.id)}" aria-selected="${selected}">${escapeHtml(c.name)}</li>`;
      })
      .join("");
  }

  function syncCountryComboInput() {
    const { input } = getCountryComboEls();
    if (!input || state.countryComboOpen) return;

    if (!state.countries.length) {
      input.value = "";
      input.placeholder = "Loading countries…";
      input.disabled = true;
      return;
    }

    input.disabled = false;
    input.placeholder = "Search or select country…";

    if (state.country) {
      const c = state.countries.find((x) => x.id === state.country);
      input.value = c
        ? c.name
        : capitalize(String(state.country).replace(/_/g, " "));
    } else {
      input.value = "";
    }
    state.countrySearchQuery = "";
  }

  function openCountryCombo() {
    const { combo, input, list } = getCountryComboEls();
    if (!combo || !input || !list) return;
    state.countryComboOpen = true;
    combo.classList.add("is-open");
    input.setAttribute("aria-expanded", "true");
    list.hidden = false;
    renderCountryComboList();
  }

  function closeCountryCombo() {
    const { combo, input, list } = getCountryComboEls();
    if (!combo || !input || !list) return;
    state.countryComboOpen = false;
    combo.classList.remove("is-open");
    input.setAttribute("aria-expanded", "false");
    list.hidden = true;
    state.countrySearchQuery = "";
    syncCountryComboInput();
  }

  async function pickCountryFromCombo(countryId) {
    clearTimeout(countryComboBlurTimer);
    const id = String(countryId || "").toLowerCase().trim();
    closeCountryCombo();
    if (!id || id === state.country) {
      syncCountryComboInput();
      return;
    }
    state.country = id;
    updatePanelTitle(id);
    state.viewMode = "browse";
    setActiveTab("browse");
    await loadCountry(state.country, state.metric);
  }

  function bindCountryCombo() {
    const { combo, input, list } = getCountryComboEls();
    const toggle = panelEl?.querySelector('[data-action="country-combo-toggle"]');
    if (!combo || !input || !list || combo.dataset.bound) return;
    combo.dataset.bound = "1";

    input.addEventListener("focus", () => {
      clearTimeout(countryComboBlurTimer);
      state.countrySearchQuery = "";
      input.value = "";
      input.placeholder = "Search or select country…";
      openCountryCombo();
    });

    input.addEventListener("input", () => {
      state.countrySearchQuery = input.value;
      openCountryCombo();
      renderCountryComboList();
    });

    input.addEventListener("keydown", (e) => {
      const options = [...list.querySelectorAll("[data-country-id]")];
      const activeIdx = options.findIndex((el) =>
        el.classList.contains("is-active")
      );
      if (e.key === "ArrowDown") {
        e.preventDefault();
        const next = options[Math.min(activeIdx + 1, options.length - 1)];
        options.forEach((el, i) =>
          el.classList.toggle("is-active", el === next)
        );
        next?.scrollIntoView({ block: "nearest" });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        const prev = options[Math.max(activeIdx - 1, 0)];
        options.forEach((el) => el.classList.remove("is-active"));
        prev?.classList.add("is-active");
        prev?.scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter") {
        e.preventDefault();
        const pick =
          options[activeIdx] || options[0];
        if (pick) pickCountryFromCombo(pick.dataset.countryId);
      } else if (e.key === "Escape") {
        closeCountryCombo();
        input.blur();
      }
    });

    input.addEventListener("blur", () => {
      countryComboBlurTimer = setTimeout(() => closeCountryCombo(), 150);
    });

    toggle?.addEventListener("mousedown", (e) => {
      e.preventDefault();
      if (state.countryComboOpen) closeCountryCombo();
      else {
        input.focus();
        openCountryCombo();
      }
    });

    list.addEventListener("mousedown", (e) => {
      const opt = e.target.closest("[data-country-id]");
      if (opt) {
        e.preventDefault();
        pickCountryFromCombo(opt.dataset.countryId);
      }
    });
  }

  function updatePanelTitle(country) {
    const h2 = panelEl?.querySelector(".ghce-header h2");
    if (!h2) return;
    h2.textContent =
      country === "My List"
        ? "My List · Database"
        : `Contacts · ${capitalize(country)}`;
  }

  async function loadCountry(country, metric, backgroundOnly = false) {
    if (!backgroundOnly) setLoading(true);
    try {
      const res = await sendMessage({
        type: "LOAD_COUNTRY",
        country,
        metric,
      });
      if (res.error) throw new Error(res.error);

      state.browseUsers = res.users || [];
      state.country = country;
      setCountrySelect(country);

      if (!backgroundOnly || state.viewMode === "browse") {
        state.users = state.browseUsers;
        buildSearchIndex();
        refreshList();
        updatePanelTitle(country);
        showPanel();
        if (!backgroundOnly) {
          toast(
            res.fromDatabase
              ? `${state.browseUsers.length} users from database`
              : res.fromCache
                ? "Loaded from cache"
                : `${state.browseUsers.length} users loaded`
          );
        }
      }
    } catch (err) {
      if (!backgroundOnly) showError(err.message);
    } finally {
      if (!backgroundOnly) {
        setLoading(false);
        const bar = panelEl?.querySelector(".ghce-progress-bar");
        if (bar) bar.style.width = "100%";
      }
    }
  }

  async function loadRepo(owner, repo, backgroundOnly = false) {
    if (!backgroundOnly) setLoading(true);
    try {
      const res = await sendMessage({
        type: "LOAD_REPO_COMMITS",
        owner,
        repo,
      });
      if (res.error) throw new Error(res.error);
      state.browseUsers = res.users;
      if (state.viewMode === "browse") {
        state.users = state.browseUsers;
        buildSearchIndex();
        refreshList();
        if (!backgroundOnly) toast(res.fromCache ? "Loaded from cache" : "Contributors loaded");
      }
    } catch (err) {
      if (!backgroundOnly) showError(err.message);
    } finally {
      if (!backgroundOnly) setLoading(false);
    }
  }

  function parsePageTable() {
    const table = document.querySelector(".markdown-body table, article table, table");
    if (!table) return [];
    const rows = [...table.querySelectorAll("tr")].slice(1);
    return rows
      .map((row) => {
        const cells = row.querySelectorAll("td");
        if (cells.length < 7) return null;
        const link = cells[1].querySelector('a[href^="https://github.com/"]');
        if (!link) return null;
        const login = (link.getAttribute("href") || "")
          .replace("https://github.com/", "")
          .split("/")[0];
        return {
          login,
          rank: parseInt(cells[0].textContent, 10) || 0,
          totalContributions: parseInt(
            String(cells[6].textContent).replace(/,/g, ""),
            10
          ) || 0,
        };
      })
      .filter(Boolean);
  }

  function mergePageData(apiUsers, pageUsers) {
    const rankMap = new Map(pageUsers.map((u) => [u.login.toLowerCase(), u]));
    return apiUsers.map((u) => {
      const p = rankMap.get(u.login.toLowerCase());
      if (p) {
        return {
          ...u,
          rank: p.rank || u.rank,
          totalContributions: p.totalContributions || u.totalContributions,
        };
      }
      return u;
    });
  }

  function buildSearchIndex() {
    state.searchIndex = new SearchIndex();
    state.searchIndex.build(state.users);
  }

  function refreshList() {
    let list = state.users;

    if (state.query && state.searchIndex) {
      list = state.searchIndex.search(state.query);
    }

    list = applyFilter(list, state.filterId);
    list = sortUsers(list, state.sortBy);
    state.filtered = list;

    updateStats();
    renderList(list);
  }

  function updateStats() {
    const el = panelEl?.querySelector('[data-el="stats"]');
    if (!el) return;
    const mode =
      state.viewMode === "saved" ? "Saved list" : `Browse · ${state.country || ""}`;
    if (state.viewMode === "saved") {
      const withIp = state.users.filter((u) => u.savedIp).length;
      const totalSent = state.users.reduce((s, u) => s + emailSentCount(u), 0);
      const ipPart = state.myOwnerIp ? ` · your IP ${state.myOwnerIp}` : "";
      const sentPart = totalSent ? ` · ${totalSent} emails sent` : "";
      el.textContent = `${mode} · ${state.filtered.length} shown · ${withIp} contacts${ipPart}${sentPart}`;
      return;
    }
    const withEmail = state.users.filter((u) => u.hasEmail).length;
    el.textContent = `${mode} · ${state.filtered.length} shown · ${withEmail} with email`;
  }

  function emailSentCount(user) {
    return Math.max(0, Number(user?.emailsSentCount) || 0);
  }

  function isSent(user) {
    return (
      emailSentCount(user) > 0 ||
      user?.outreachStatus === "sent" ||
      user?.outreachStatus === "read"
    );
  }

  function isRead(user) {
    return user?.outreachStatus === "read" || !!user?.emailReadAt;
  }

  function deliveryIconSvg(double) {
    const path =
      '<path fill="currentColor" d="M6.2 11.2 3.4 8.4l-.9.9 3.7 3.7 8-8-.9-.9-7.1 7.1z"/>';
    const one = `<svg class="ghce-check" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">${path}</svg>`;
    if (!double) return one;
    return `<span class="ghce-check-pair">${one}${one}</span>`;
  }

  function renderDeliveryStatus(user) {
    if (!isSent(user)) return "";
    if (isRead(user)) {
      const n = emailSentCount(user);
      const extra = n > 1 ? ` · ${n} messages` : "";
      return `<span class="ghce-delivery ghce-delivery-read" title="Viewed${extra}" aria-label="Viewed">${deliveryIconSvg(true)}</span>`;
    }
    const n = emailSentCount(user);
    const title = n > 1 ? `Sent · ${n} messages` : "Sent";
    return `<span class="ghce-delivery ghce-delivery-sent" title="${escapeAttr(title)}" aria-label="Sent">${deliveryIconSvg(false)}</span>`;
  }

  function contactEmailList(user) {
    const seen = new Set();
    const out = [];
    for (const e of [user?.email, ...(user?.allEmails || [])]) {
      const v = String(e || "").trim().toLowerCase();
      if (!v || !v.includes("@") || seen.has(v)) continue;
      seen.add(v);
      out.push(v);
    }
    return out;
  }

  function avatarUrlFor(user) {
    const stored = String(user?.avatarUrl || user?.avatar || "").trim();
    const login = String(user?.login || "").toLowerCase();
    if (stored && !(login.startsWith("mail-") && stored.includes("github.com"))) {
      return stored;
    }
    const email = contactEmailList(user)[0] || "";
    if (email) {
      return `https://www.gravatar.com/avatar?d=identicon&s=128&email=${encodeURIComponent(email)}`;
    }
    if (login && !login.startsWith("mail-")) {
      return `https://github.com/${login}.png`;
    }
    const label = user?.name || login || "Contact";
    return `https://ui-avatars.com/api/?name=${encodeURIComponent(label)}&background=1f6feb&color=fff&size=128`;
  }

  function isArchiveEntry(user) {
    if (!user) return false;
    const login = String(user.login || "").toLowerCase();
    return (
      user.fromDatabase &&
      (user.emailSource === "manual" || login.startsWith("mail-"))
    );
  }

  function contactHasSendableEmail(user) {
    return contactEmailList(user).length > 0 || !!pickPreferredEmail(user);
  }

  function pickPreferredEmail(user) {
    const list = [];
    if (user?.email) list.push(user.email);
    if (Array.isArray(user?.allEmails)) list.push(...user.allEmails);
    const gmail = list.find((e) =>
      /@(gmail\.com|googlemail\.com)$/i.test(String(e || "").trim())
    );
    return (gmail || user?.email || list[0] || "").trim().toLowerCase();
  }

  function renderListSubtitle(user) {
    if (state.viewMode === "saved") {
      const ip = user.savedIp
        ? escapeHtml(user.savedIp)
        : '<span class="ghce-muted-ip">No IP saved</span>';
      const em = pickPreferredEmail(user);
      const emHtml = em
        ? ` · <span class="ghce-list-email">${escapeHtml(em)}</span>`
        : "";
      return `${ip}${emHtml}`;
    }
    const parts = [
      user.name || user.company || user.location || "",
    ].filter(Boolean);
    const line = parts.join("") || "";
    return `${escapeHtml(line)}${user.email ? ` · ${escapeHtml(user.email)}` : ""}`;
  }

  function renderActionButton(user) {
    if (state.viewMode !== "saved") {
      const loginKey = String(user.login || "").toLowerCase();
      const added = state.savedLogins.has(loginKey);
      const blockReason = getAddToListBlockReason(user);
      if (blockReason) {
        return `<button type="button" class="ghce-btn-add ghce-btn-add-taken" disabled title="${escapeAttr(blockReason)}">Unavailable</button>`;
      }
      return `<button type="button" class="ghce-btn-add${added ? " ghce-added" : ""}" data-add="${escapeAttr(user.login)}"${added ? " disabled" : ""} title="${added ? "Already in your list" : "Add to My List"}">${added ? "Added" : "Add to List"}</button>`;
    }

    const n = emailSentCount(user);
    const disabled = !contactHasSendableEmail(user);
    const status = isSent(user) ? renderDeliveryStatus(user) : "";
    const label = "Send";
    const cls = `ghce-btn-send${n > 0 ? " ghce-btn-send-done" : ""}${disabled ? " ghce-btn-send-disabled" : ""}`;
    const title = disabled
      ? "No email on file"
      : n > 0
        ? `Send another email (${n} sent so far)`
        : "Compose and send email";
    return `<button type="button" class="${cls}" data-send="${escapeAttr(user.login)}"${disabled ? " disabled" : ""} title="${escapeAttr(title)}"><span class="ghce-btn-send-text">${label}</span>${status}</button>`;
  }

  function renderList(users) {
    if (!listEl) return;
    if (!users.length) {
      const emptyMsg =
        state.viewMode === "saved"
          ? "Your list is empty. Open Browse, pick a country, then click Add to List on a contact."
          : "No users match your search or filter.";
      listEl.innerHTML = `<div class="ghce-empty">${escapeHtml(emptyMsg)}</div>`;
      return;
    }

    const fragment = document.createDocumentFragment();
    const slice = users.slice(0, 500);

    for (const user of slice) {
      const row = document.createElement("div");
      const sent = state.viewMode === "saved" && isSent(user);
      row.className = sent ? "ghce-user ghce-user-sent" : "ghce-user";
      row.dataset.login = user.login;

      const delivery =
        state.viewMode === "saved" ? renderDeliveryStatus(user) : "";

      const avatarSrc = avatarUrlFor(user);
      row.innerHTML = `
        <img src="${escapeAttr(avatarSrc)}" alt="" loading="lazy" data-avatar-fallback="${escapeAttr(avatarUrlFor({ ...user, avatar: "", avatarUrl: "" }))}" />
        <div class="ghce-user-info">
          <strong>${escapeHtml(user.login)}</strong>
          <span class="${state.viewMode === "saved" ? "ghce-user-ip" : ""}">${renderListSubtitle(user)}</span>
        </div>
        <span class="ghce-badge ${user.hasEmail ? "" : "ghce-none"}">${user.hasEmail ? "✉" : "—"}</span>
        ${delivery}
        <div class="ghce-actions">
          ${renderActionButton(user)}
          <button type="button" data-info="${escapeAttr(user.login)}">Info</button>
        </div>
      `;

      row.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        openDetail(user);
      });

      row.querySelector("[data-add]")?.addEventListener("click", (e) => {
        e.stopPropagation();
        addUserToList(user, e.currentTarget);
      });

      row.querySelector("[data-send]")?.addEventListener("click", (e) => {
        e.stopPropagation();
        sendEmailToUser(user, e.currentTarget);
      });

      row.querySelector("[data-info]")?.addEventListener("click", (e) => {
        e.stopPropagation();
        openDetail(user);
      });

      row.querySelector("img[data-avatar-fallback]")?.addEventListener("error", (e) => {
        const img = e.currentTarget;
        const fb = img.dataset.avatarFallback;
        if (fb && img.src !== fb) img.src = fb;
      });

      fragment.appendChild(row);
    }

    listEl.innerHTML = "";
    listEl.appendChild(fragment);

    if (users.length > 500) {
      const more = document.createElement("div");
      more.className = "ghce-empty";
      more.textContent = `Showing first 500 of ${users.length}. Refine search to see more.`;
      listEl.appendChild(more);
    }
  }

  function formatProfileDate(iso) {
    if (!iso) return null;
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return String(iso);
      return d.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    } catch {
      return String(iso);
    }
  }

  function buildUserDetailMeta(user) {
    const items = [];
    const push = (k, v, opts = {}) => {
      if (v == null || v === "") return;
      items.push({ k, v: String(v), ...opts });
    };

    push("Company", user.company);
    push("Region", user.country || user.location);
    push("Location", user.location && user.location !== user.country ? user.location : null);
    push("Joined GitHub", formatProfileDate(user.githubCreatedAt));
    push("Profile updated", formatProfileDate(user.githubUpdatedAt));
    push("Last in archive", formatProfileDate(user.lastScrapedAt));
    push("Followers", user.followers != null ? String(user.followers) : null);
    push("Following", user.following != null ? String(user.following) : null);
    push("Public repos", user.publicRepos != null ? String(user.publicRepos) : null);
    if (user.publicGists) push("Public gists", String(user.publicGists));
    if (user.twitter) {
      items.push({ k: "Twitter", v: user.twitter, link: true });
    }
    if (user.blog || user.website) {
      items.push({
        k: "Website",
        v: user.blog || user.website,
        link: true,
      });
    }
    if (state.viewMode === "saved" && user.savedIp) {
      items.push({ k: "List ID", v: user.savedIp, mono: true });
    }
    if (
      (user.totalContributions != null || user.publicContributions != null) &&
      !isArchiveEntry(user)
    ) {
      push(
        "Activity (archive)",
        `${user.followers ?? "—"} followers · ${user.publicRepos ?? user.publicContributions ?? "—"} repos`
      );
    }
    return items;
  }

  async function openDetail(user) {
    detailEl.classList.add("ghce-open");
    renderDetailView(user, { loading: false });
  }

  function renderDetailView(user, opts = {}) {
    const { loading, error } = opts;
    const emails = contactEmailList(user);
    const emailPlaceholder = "No email in archive";
    const delivery = isSent(user) ? renderDeliveryStatus(user) : "";
    const emailListHtml = emails.length
      ? `<ul class="ghce-email-archive-list">${emails
          .map((e) => `<li class="ghce-email-archive-item">${escapeHtml(e)}</li>`)
          .join("")}</ul>`
      : `<p class="ghce-detail-hint ghce-detail-hint-empty">No emails saved yet.</p>`;
    const canMarkRead = isSent(user) && !isRead(user);
    const meta = buildUserDetailMeta(user);

    detailEl.innerHTML = `
      <div class="ghce-detail-header">
        <button type="button" class="ghce-detail-back" data-back aria-label="Back">←</button>
        <strong class="ghce-detail-login">@${escapeHtml(user.login)}</strong>
        ${delivery}
      </div>
      <div class="ghce-detail-body">
        <section class="ghce-detail-hero">
          <img class="ghce-detail-avatar" src="${escapeAttr(avatarUrlFor(user))}" alt="" data-avatar-fallback="${escapeAttr(avatarUrlFor({ name: user.name, login: user.login }))}" />
          <div class="ghce-detail-hero-text">
            <h3>${escapeHtml(user.name || user.login)}</h3>
            <p class="ghce-detail-bio">${escapeHtml(user.bio || (loading ? "Loading profile…" : ""))}</p>
          </div>
        </section>
        ${error ? `<p class="ghce-error">${escapeHtml(error)}</p>` : ""}

        <section class="ghce-detail-card">
          <div class="ghce-detail-card-head">
            <span class="ghce-detail-card-title">Contact</span>
            ${user.emailSource === "manual" ? `<span class="ghce-detail-tag">Manual</span>` : user.emailSource ? `<span class="ghce-detail-tag">${escapeHtml(user.emailSource)}</span>` : ""}
          </div>
          ${emailListHtml}
          <p class="ghce-detail-email-readonly" data-el="email">${escapeHtml(emails.join(", ") || emailPlaceholder)}</p>
        </section>

        ${
          meta.length
            ? `<section class="ghce-detail-meta">${meta
                .map(
                  (m) => `
              <div class="ghce-detail-meta-item">
                <span class="ghce-detail-meta-k">${escapeHtml(m.k)}</span>
                <span class="ghce-detail-meta-v${m.mono ? " ghce-user-ip" : ""}">${
                  m.link
                    ? `<a href="${escapeAttr(normalizeUrl(String(m.v)))}" target="_blank" rel="noopener">${escapeHtml(String(m.v))}</a>`
                    : escapeHtml(String(m.v))
                }</span>
              </div>`
                )
                .join("")}</section>`
            : ""
        }

        ${
          user.blog
            ? `<a class="ghce-detail-link" href="${escapeAttr(normalizeUrl(user.blog))}" target="_blank" rel="noopener">${escapeHtml(user.blog)}</a>`
            : ""
        }

        <div class="ghce-detail-actions">
          ${
            state.viewMode === "saved"
              ? `<button class="ghce-btn-primary ghce-btn-send-detail" data-send-detail type="button"${contactHasSendableEmail(user) ? "" : " disabled"}>Send email</button>
          ${canMarkRead ? `<button type="button" class="ghce-btn-ghost" data-mark-read>Mark as viewed</button>` : ""}`
              : (() => {
                  const loginKey = String(user.login || "").toLowerCase();
                  const added = state.savedLogins.has(loginKey);
                  const block = getAddToListBlockReason(user);
                  if (block) {
                    return `<button type="button" class="ghce-btn-add ghce-btn-add-taken" disabled title="${escapeAttr(block)}">Unavailable</button>`;
                  }
                  return `<button type="button" class="ghce-btn-primary ghce-btn-add${added ? " ghce-added" : ""}" data-add-detail${added ? " disabled" : ""}>${added ? "Added to list" : "Add to List"}</button>`;
                })()
          }
          <button type="button" class="ghce-btn-ghost ghce-btn-ai-analysis" data-ai-analysis>AI Analysis</button>
          <a class="ghce-btn-ghost ghce-detail-gh-link" href="${escapeAttr(user.html_url || `https://github.com/${user.login}`)}" target="_blank" rel="noopener">GitHub profile</a>
        </div>
      </div>
    `;

    detailEl.querySelector("[data-back]").addEventListener("click", () => {
      detailEl.classList.remove("ghce-open");
    });

    detailEl.querySelector("[data-send-detail]")?.addEventListener("click", () => {
      sendEmailToUser(user, detailEl.querySelector("[data-send-detail]"));
    });

    detailEl.querySelector("[data-add-detail]")?.addEventListener("click", (e) => {
      addUserToList(user, e.currentTarget);
    });

    detailEl.querySelector("[data-edit-archive]")?.addEventListener("click", () => {
      openArchiveModal({ edit: user });
    });

    detailEl.querySelector(".ghce-detail-avatar")?.addEventListener("error", (e) => {
      const img = e.currentTarget;
      const fb = img.dataset.avatarFallback;
      if (fb && img.src !== fb) img.src = fb;
    });

    detailEl.querySelector("[data-mark-read]")?.addEventListener("click", () => {
      markContactAsRead(user, detailEl.querySelector("[data-mark-read]"));
    });

    detailEl.querySelector("[data-ai-analysis]")?.addEventListener("click", () => {
      openAiAnalysisModal(user);
    });
  }

  function loginFromEmail(email) {
    const local = String(email || "")
      .split("@")[0]
      .replace(/[^a-z0-9]/gi, "")
      .toLowerCase();
    return local ? `mail-${local.slice(0, 40)}` : "mail-contact";
  }

  function isValidEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
  }

  function findContactByEmail(email) {
    const em = String(email || "").trim().toLowerCase();
    if (!emailRules().isClaimable(em)) {
      return state.users.find((u) => contactEmailList(u).includes(em));
    }
    if (isEmailGloballyTaken(em)) {
      const claim = state.emailClaims[em];
      const fromList = state.users.find(
        (u) => u.login?.toLowerCase() === claim?.githubLogin?.toLowerCase()
      );
      if (fromList) return fromList;
      if (claim?.githubLogin) {
        return { login: claim.githubLogin, email: em, name: claim.name || em };
      }
    }
    return state.users.find((u) => contactEmailList(u).includes(em));
  }

  async function getApiBaseUrl() {
    if (state.apiUrl) return state.apiUrl.replace(/\/$/, "");
    const check = await sendMessage({ type: "CHECK_SERVER" });
    if (!check?.connected || !check?.apiUrl) {
      throw new Error(check?.error || "Server offline. Configure Supabase in server/.env and run npm start.");
    }
    state.apiUrl = check.apiUrl;
    state.serverConnected = true;
    return check.apiUrl.replace(/\/$/, "");
  }

  async function saveArchiveEntryForm(payload, imageFile) {
    let avatar = null;
    if (imageFile) {
      const buf = await imageFile.arrayBuffer();
      avatar = {
        bytes: Array.from(new Uint8Array(buf)),
        name: imageFile.name,
        type: imageFile.type || "image/jpeg",
      };
    }

    const res = await sendMessage({
      type: "SAVE_ARCHIVE_ENTRY",
      payload,
      avatar,
    });

    if (res?.error) throw new Error(res.error);
    if (!res?.ok) {
      throw new Error(res?.error || "Could not save to archive");
    }
    return res;
  }

  function openArchiveModal(opts = {}) {
    const editing = opts.edit || null;
    const presetEmail = contactEmailList(editing)[0] || "";
    const presetName = editing?.name || "";
    const presetCompany = editing?.company || "";
    const presetCountry = editing?.country || editing?.location || "";
    const presetLink = editing?.website || editing?.blog || "";
    const presetLogin = editing?.login || "";
    const presetAvatarUrl = editing ? avatarUrlFor(editing) : "";
    const isEdit = !!editing;
    let selectedFile = null;
    let previewObjectUrl = null;

    return new Promise((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "ghce-modal-overlay";
      overlay.innerHTML = `
        <div class="ghce-modal ghce-modal-add-archive" role="dialog" aria-labelledby="ghce-archive-title" tabindex="-1">
          <div class="ghce-modal-accent"></div>
          <header class="ghce-modal-header">
            <div class="ghce-modal-icon ghce-modal-icon-email" aria-hidden="true">✉</div>
            <div class="ghce-modal-header-text">
              <h3 class="ghce-modal-title" id="ghce-archive-title">${isEdit ? "Edit archive entry" : "New archive entry"}</h3>
              <p class="ghce-modal-subtitle">Save a contact to My List — then send email from the list.</p>
            </div>
          </header>
          <div class="ghce-modal-body ghce-archive-form">
            <div class="ghce-archive-photo">
              <img class="ghce-archive-preview" data-preview alt="" src="${escapeAttr(presetAvatarUrl)}" />
              <label class="ghce-form-label" for="ghce-archive-photo-file">Picture</label>
              <input id="ghce-archive-photo-file" class="ghce-form-file" type="file" accept="image/jpeg,image/png,image/gif,image/webp" data-field="avatar-file" />
              <button type="button" class="ghce-btn-ghost ghce-btn-mini ghce-clear-photo" data-clear-photo hidden>Remove photo</button>
            </div>
            <div class="ghce-archive-fields">
              <label class="ghce-form-label" for="ghce-archive-email">Email <span class="ghce-required">*</span></label>
              <input id="ghce-archive-email" class="ghce-form-input" type="email" data-field="email" required placeholder="name@example.com" value="${escapeAttr(presetEmail)}" />
              <label class="ghce-form-label" for="ghce-archive-name">Name <span class="ghce-required">*</span></label>
              <input id="ghce-archive-name" class="ghce-form-input" type="text" data-field="name" required placeholder="Full name" value="${escapeAttr(presetName)}" />
              <label class="ghce-form-label" for="ghce-archive-company">Company</label>
              <input id="ghce-archive-company" class="ghce-form-input" type="text" data-field="company" placeholder="Company name" value="${escapeAttr(presetCompany)}" />
              <label class="ghce-form-label" for="ghce-archive-country">Region / country</label>
              <input id="ghce-archive-country" class="ghce-form-input" type="text" data-field="country" placeholder="e.g. Colombia" value="${escapeAttr(presetCountry)}" />
              <label class="ghce-form-label" for="ghce-archive-link">Link</label>
              <input id="ghce-archive-link" class="ghce-form-input" type="url" data-field="link" placeholder="https://website or profile" value="${escapeAttr(presetLink)}" />
              <label class="ghce-form-label" for="ghce-archive-login">GitHub username</label>
              <input id="ghce-archive-login" class="ghce-form-input" type="text" data-field="login" placeholder="Optional" value="${escapeAttr(presetLogin)}" ${isEdit ? "readonly" : ""} />
            </div>
            <p class="ghce-modal-hint">Gmail addresses send directly from My List. Use Cancel to discard.</p>
            <p class="ghce-form-error" data-form-error hidden></p>
          </div>
          <footer class="ghce-modal-footer">
            <button type="button" class="ghce-modal-btn ghce-modal-btn-secondary" data-cancel>Cancel</button>
            <button type="button" class="ghce-modal-btn ghce-modal-btn-primary ghce-modal-btn-success" data-save-archive>Save to archive</button>
          </footer>
        </div>`;

      document.body.appendChild(overlay);
      requestAnimationFrame(() => overlay.classList.add("ghce-modal-visible"));

      const dialog = overlay.querySelector(".ghce-modal");
      const preview = overlay.querySelector("[data-preview]");
      const fields = {
        email: overlay.querySelector('[data-field="email"]'),
        name: overlay.querySelector('[data-field="name"]'),
        company: overlay.querySelector('[data-field="company"]'),
        country: overlay.querySelector('[data-field="country"]'),
        link: overlay.querySelector('[data-field="link"]'),
        avatarFile: overlay.querySelector('[data-field="avatar-file"]'),
        login: overlay.querySelector('[data-field="login"]'),
      };
      const clearPhotoBtn = overlay.querySelector("[data-clear-photo]");
      const errEl = overlay.querySelector("[data-form-error]");

      const refreshPreview = () => {
        if (selectedFile && previewObjectUrl) {
          preview.src = previewObjectUrl;
          return;
        }
        preview.src = avatarUrlFor({
          email: fields.email.value.trim(),
          name: fields.name.value.trim(),
          login: fields.login.value.trim() || loginFromEmail(fields.email.value),
          avatarUrl: presetAvatarUrl,
        });
      };
      refreshPreview();

      fields.avatarFile.addEventListener("change", () => {
        selectedFile = fields.avatarFile.files[0] || null;
        if (previewObjectUrl) {
          URL.revokeObjectURL(previewObjectUrl);
          previewObjectUrl = null;
        }
        if (selectedFile) {
          previewObjectUrl = URL.createObjectURL(selectedFile);
          preview.src = previewObjectUrl;
          clearPhotoBtn.hidden = false;
        } else {
          refreshPreview();
          clearPhotoBtn.hidden = true;
        }
      });

      clearPhotoBtn.addEventListener("click", () => {
        selectedFile = null;
        fields.avatarFile.value = "";
        if (previewObjectUrl) {
          URL.revokeObjectURL(previewObjectUrl);
          previewObjectUrl = null;
        }
        refreshPreview();
        clearPhotoBtn.hidden = true;
      });

      const saveBtn = overlay.querySelector("[data-save-archive]");

      const finish = (val) => {
        if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
        overlay.classList.remove("ghce-modal-visible");
        setTimeout(() => overlay.remove(), 180);
        resolve(val);
      };

      const showError = (msg) => {
        errEl.textContent = msg;
        errEl.hidden = !msg;
      };

      const validateArchiveEmail = () => {
        const email = fields.email.value.trim().toLowerCase();
        const targetLogin =
          fields.login.value.trim().replace(/^@/, "").toLowerCase() ||
          editing?.login ||
          loginFromEmail(email);
        if (!email || !isValidEmail(email)) {
          if (!email) showError("");
          if (saveBtn) saveBtn.disabled = false;
          return;
        }
        if (!emailRules().isClaimable(email)) {
          showError("");
          if (saveBtn) saveBtn.disabled = false;
          return;
        }
        if (isEmailGloballyTaken(email, targetLogin)) {
          const c = state.emailClaims[email];
          showError(
            `This email is already on @${c?.githubLogin || "another contact"}'s list and cannot be added again.`
          );
          if (saveBtn) saveBtn.disabled = true;
          return;
        }
        const dup = findContactByEmail(email);
        if (dup && dup.login?.toLowerCase() !== targetLogin.toLowerCase()) {
          showError(`This email is already archived under @${dup.login}.`);
          if (saveBtn) saveBtn.disabled = true;
          return;
        }
        showError("");
        if (saveBtn) saveBtn.disabled = false;
      };

      fields.email.addEventListener("input", () => {
        validateArchiveEmail();
        refreshPreview();
      });
      fields.login.addEventListener("input", validateArchiveEmail);
      fields.name.addEventListener("input", refreshPreview);
      preview.addEventListener("error", () => refreshPreview());
      validateArchiveEmail();

      overlay.querySelector("[data-cancel]").addEventListener("click", () => finish(null));
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) finish(null);
      });

      overlay
        .querySelector("[data-save-archive]")
        .addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const email = fields.email.value.trim().toLowerCase();
        const name = fields.name.value.trim();
        const company = fields.company.value.trim();
        const country = fields.country.value.trim();
        const link = fields.link.value.trim();
        const githubLogin = fields.login.value.trim().replace(/^@/, "").toLowerCase();

        if (!isValidEmail(email)) {
          showError("Enter a valid email address.");
          fields.email.focus();
          return;
        }
        if (!name) {
          showError("Enter a name for this contact.");
          fields.name.focus();
          return;
        }

        const targetLogin =
          githubLogin || (editing?.login || loginFromEmail(email));

        await refreshEmailClaims();
        if (isEmailGloballyTaken(email, targetLogin)) {
          const c = state.emailClaims[email];
          showError(
            `This email is already on @${c?.githubLogin || "another contact"}'s list.`
          );
          return;
        }
        const dup = findContactByEmail(email);
        if (dup && dup.login?.toLowerCase() !== targetLogin.toLowerCase()) {
          showError(`This email is already archived under @${dup.login}.`);
          return;
        }

        showError("");
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving…";

        try {
          const allEmails = contactEmailList(editing).length
            ? [...new Set([...contactEmailList(editing), email])]
            : [email];

          const res = await saveArchiveEntryForm(
            {
              email,
              name,
              company,
              country,
              website: link,
              githubLogin: targetLogin,
              avatarUrl: selectedFile ? "" : editing?.avatarUrl || editing?.avatar || "",
              allEmails,
            },
            selectedFile
          );

          if (res.contact) {
            const patch = contactFromApiPatch(res.contact);
            const idx = state.users.findIndex(
              (u) => u.login.toLowerCase() === targetLogin.toLowerCase()
            );
            if (idx >= 0) state.users[idx] = { ...state.users[idx], ...patch };
            else state.users.unshift({ login: targetLogin, ...patch });
            state.savedLogins.add(targetLogin.toLowerCase());
            buildSearchIndex();
          }

          await loadSavedList(true);
          await refreshEmailClaims();
          if (state.viewMode !== "saved") switchView("saved");

          const savedLogin = (
            res.contact?.login ||
            res.contact?.githubLogin ||
            targetLogin
          ).toLowerCase();
          const savedUser = state.users.find(
            (u) => u.login.toLowerCase() === savedLogin
          );
          if (savedUser && detailEl.classList.contains("ghce-open")) {
            renderDetailView(savedUser, { loading: false });
          }

          toast(
            res.created ? `Archived ${name}` : `Updated ${name} in archive`,
            "success"
          );
          finish(res);
        } catch (err) {
          showError(err.message || "Could not save to archive");
          saveBtn.disabled = false;
          saveBtn.textContent = "Save to archive";
        }
      });

      const onKey = (e) => {
        if (e.key === "Escape") {
          finish(null);
          document.removeEventListener("keydown", onKey);
        }
        if (e.key === "Enter" && !saveBtn.disabled) {
          const tag = e.target?.tagName?.toLowerCase();
          if (tag !== "textarea") {
            e.preventDefault();
            saveBtn.click();
          }
        }
      };
      document.addEventListener("keydown", onKey);
      dialog?.focus();
      fields.email.focus();
    });
  }

  function contactFromApiPatch(contact) {
    const login = (contact.githubLogin || contact.login || "").toLowerCase();
    return {
      login,
      name: contact.name || login,
      email: contact.email || null,
      allEmails: contact.allEmails || (contact.email ? [contact.email] : []),
      hasEmail: !!(contact.email || contact.allEmails?.length),
      company: contact.company || null,
      country: contact.country || null,
      location: contact.location || contact.country || null,
      blog: contact.website || null,
      website: contact.website || null,
      avatar: contact.avatar || null,
      avatarUrl: contact.avatarUrl || "",
      emailSource: contact.emailSource || "manual",
      savedIp: contact.savedIp || contact.contactIp,
      outreachStatus: contact.outreachStatus,
      emailReadAt: contact.emailReadAt,
      emailsSentCount: contact.emailsSentCount,
      fromDatabase: true,
    };
  }

  async function markContactAsRead(user, buttonEl) {
    const btn = buttonEl;
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Updating…";
    }
    try {
      const res = await sendMessage({
        type: "MARK_EMAIL_READ",
        login: user.login,
      });
      if (res?.error) throw new Error(res.error);
      const patch = res.contact
        ? contactFromApiPatch(res.contact)
        : { outreachStatus: "read", emailReadAt: new Date().toISOString() };
      applyEmailPatch(user, patch);
      toast("Marked as viewed", "success");
      renderDetailView(user, { loading: false });
    } catch (err) {
      toast(err.message || "Could not update status", "error");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Mark as viewed";
      }
    }
  }

  function applyEmailPatch(user, patch) {
    const idx = state.users.findIndex(
      (u) => u.login.toLowerCase() === user.login.toLowerCase()
    );
    if (idx >= 0) state.users[idx] = { ...state.users[idx], ...patch };
    Object.assign(user, patch);
    refreshList();
  }

  async function resolveHubForUser(user) {
    const remote = await sendMessage({ type: "GET_CONTACT_HUB", user });
    if (remote?.ok) return remote;
    if (typeof window.GHCE_resolveContactHub === "function") {
      return window.GHCE_resolveContactHub(user);
    }
    return {
      ok: false,
      error:
        remote?.error ||
        "Reload the extension at chrome://extensions, then try again.",
    };
  }

  async function sendEmailToUser(user, buttonEl) {
    if (
      window.GHCE_COMPOSE_BUILD &&
      window.GHCE_COMPOSE_BUILD !== GHCE_BUILD
    ) {
      console.warn(
        `GHCE: tab build ${window.GHCE_COMPOSE_BUILD}, extension ${GHCE_BUILD} — refresh GitHub (F5) if compose looks wrong.`
      );
    }

    const loginKey = String(user?.login || "").toLowerCase();
    if (state.viewMode !== "saved" || !state.savedLogins.has(loginKey)) {
      showAlert(
        "info",
        "Add to My List first",
        "Open My List or click Add to List on this contact before sending email."
      );
      return;
    }

    if (!contactHasSendableEmail(user)) {
      showAlert(
        "error",
        "No email address",
        `${user?.login || "This contact"} has no email saved. Open the archive entry and add an email, or use ✉+ in the header.`
      );
      return;
    }

    const hub = await resolveHubForUser(user);
    if (!hub?.ok) {
      showAlert(
        "error",
        "Cannot connect",
        hub?.error || "Only Gmail and Outlook addresses are supported."
      );
      return;
    }

    const resolvedUser = {
      ...user,
      email: hub.email,
      gmail: hub.gmail,
      hasEmail: true,
      allEmails: hub.allEmails || user.allEmails || [hub.email],
    };
    applyEmailPatch(resolvedUser, {
      email: hub.email,
      gmail: hub.gmail,
      allEmails: hub.allEmails,
    });

    const btn = buttonEl;
    const prevText = btn?.textContent;
    if (btn) btn.disabled = true;

    try {
      const res = await openUnifiedCompose(resolvedUser, hub);
      if (!res?.ok) {
        if (res !== null) toast("Cancelled", "info");
        return;
      }

      if (res.emailsSentCount != null) {
        applyEmailPatch(resolvedUser, {
          emailsSentCount: res.emailsSentCount,
          outreachStatus: "sent",
          ...(res.contact || {}),
        });
        showAlert(
          "success",
          "Delivered",
          `Message sent to ${hub.fullEmail}.${res.emailsSentCount > 1 ? ` (${res.emailsSentCount} total to ${user.login})` : ""} Mark as viewed from the contact profile when they open it.`
        );
      }
    } catch (err) {
      const msg = err.message || "Something went wrong.";
      showAlert(
        "error",
        "Send failed",
        err.needsConfiguration || /not configured/i.test(msg)
          ? `${msg}\n\nExtension → Configuration → App Password or Connect with Google.`
          : msg
      );
    } finally {
      if (btn) {
        btn.disabled = !contactHasSendableEmail(resolvedUser);
        btn.innerHTML = `<span class="ghce-btn-send-text">Send</span>${renderDeliveryStatus(resolvedUser)}`;
      }
    }
  }

  function bindHubActionButtons(root, hub, meta, handlers) {
    const map = [
      ["[data-video-now]", handlers.onVideo],
      ["[data-message]", handlers.onMessage],
      ["[data-add-person]", handlers.onAddPerson],
      ["[data-send-web]", handlers.onSendWeb],
      ["[data-calendar]", handlers.onCalendar],
      ["[data-video-invite]", handlers.onVideoInvite],
      ["[data-copy-meet]", handlers.onCopyMeet],
    ];
    for (const [sel, fn] of map) {
      if (!fn) continue;
      root.querySelectorAll(sel).forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          fn();
        });
      });
    }
  }

  function openUnifiedCompose(user, hub) {
    const meta = providerMeta(hub.provider);
    const isGmail = hub.provider === "gmail";
    const delivery = renderDeliveryStatus(user);
    const headerTitle = isGmail ? "Gmail · New Message" : `${meta.label} · New Message`;

    return new Promise((resolve) => {
      const existing = document.getElementById("ghce-compose");
      if (existing) existing.remove();

      const wrap = document.createElement("div");
      wrap.id = "ghce-compose";
      wrap.className = `ghce-compose-wrap ghce-compose-wrap-unified${isGmail ? " ghce-compose-wrap-gmail" : ""}`;
      wrap.dataset.ghceBuild = GHCE_BUILD;
      wrap.innerHTML = `
        <div class="ghce-compose ghce-compose-v161 ghce-compose-gmail-first${isGmail ? " ghce-compose-is-gmail" : ""}" data-ghce-build="${GHCE_BUILD}" role="dialog" aria-label="${escapeHtml(headerTitle)}">
          <header class="ghce-compose-header ${isGmail ? "ghce-compose-header-gmail" : "ghce-compose-header-connect"}">
            <span class="ghce-compose-title">${escapeHtml(headerTitle)}</span>
            <span class="ghce-compose-provider ghce-compose-provider-${meta.cls}">${escapeHtml(meta.label)}</span>
            <div class="ghce-compose-winbtns">
              <button type="button" class="ghce-compose-winbtn" data-min aria-label="Minimize">−</button>
              <button type="button" class="ghce-compose-winbtn" data-close aria-label="Close">×</button>
            </div>
          </header>

          <section class="ghce-gmail-compose-first">
            <div class="ghce-compose-row ghce-compose-to">
              <span class="ghce-compose-label">To</span>
              <span class="ghce-compose-to-value">${escapeHtml(hub.fullEmail)}</span>
            </div>
            <div class="ghce-compose-row ghce-compose-row-input">
              <input type="text" class="ghce-compose-subject" data-subject placeholder="Subject" />
            </div>
            <textarea class="ghce-compose-body" data-body placeholder=""></textarea>
            <footer class="ghce-compose-footer ghce-compose-footer-gmail">
              <button type="button" class="ghce-compose-send ghce-compose-send-${meta.cls}" data-send>
                <span class="ghce-compose-send-label">Send</span>
                ${delivery}
              </button>
              ${
                isGmail
                  ? `<button type="button" class="ghce-compose-open-gmail" data-send-web title="Open in Gmail">Open Gmail</button>`
                  : `<button type="button" class="ghce-compose-open-gmail" data-send-web>Open ${escapeHtml(meta.label)}</button>`
              }
              <div class="ghce-compose-tools-inline">
                <button type="button" class="ghce-tool-inline" data-video-now title="Video call">📹</button>
                <button type="button" class="ghce-tool-inline" data-message title="Message">💬</button>
                <button type="button" class="ghce-tool-inline" data-add-person title="Contacts">👤</button>
                <button type="button" class="ghce-tool-inline" data-calendar title="Schedule">📅</button>
                <div class="ghce-compose-more-wrap">
                  <button type="button" class="ghce-tool-inline ghce-tool-more" data-more-menu aria-expanded="false" title="More actions">⋯</button>
                  <div class="ghce-compose-popover" data-more-panel hidden>
                    <button type="button" data-video-invite>Video invite email</button>
                    <button type="button" data-copy-meet>Copy Meet link</button>
                    ${isSent(user) && !isRead(user) ? `<button type="button" data-mark-read-compose>Mark as viewed</button>` : ""}
                  </div>
                </div>
              </div>
              <button type="button" class="ghce-compose-discard" data-close title="Discard">🗑</button>
            </footer>
          </section>
        </div>
      `;

      document.body.appendChild(wrap);
      requestAnimationFrame(() => wrap.classList.add("ghce-compose-visible"));

      const close = (result) => {
        wrap.classList.remove("ghce-compose-visible");
        setTimeout(() => wrap.remove(), 200);
        resolve(result);
      };

      const openUrl = (url) => {
        if (url) window.open(url, "_blank", "noopener,noreferrer");
      };

      const hubHandlers = {
        onVideo: () => {
          openUrl(hub.actions.videoMeet);
          toast(
            hub.provider === "gmail"
              ? "Opening Google Meet"
              : "Opening Teams",
            "success"
          );
        },
        onMessage: () => {
          openUrl(hub.actions.message);
          toast("Opening chat", "info");
        },
        onAddPerson: () => {
          openUrl(hub.actions.addContact);
          toast("Opening contacts", "info");
        },
        onSendWeb: () => {
          openUrl(hub.actions.sendMail);
          toast(`Opened ${meta.label}`, "success");
        },
        onCalendar: () => {
          openUrl(hub.actions.calendar);
          toast("Opened calendar", "info");
        },
        onVideoInvite: () => {
          openUrl(hub.actions.videoInvite);
          toast("Opened video invite in mail", "success");
        },
        onCopyMeet: async () => {
          const link =
            hub.actions.videoMeetNew ||
            hub.actions.videoMeet ||
            "https://meet.google.com/new";
          try {
            await navigator.clipboard.writeText(link);
            toast("Meet link copied", "success");
          } catch {
            openUrl(link);
          }
        },
      };

      bindHubActionButtons(wrap, hub, meta, hubHandlers);

      const moreBtn = wrap.querySelector("[data-more-menu]");
      const morePanel = wrap.querySelector("[data-more-panel]");
      if (moreBtn && morePanel) {
        moreBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const willOpen = morePanel.hidden;
          morePanel.hidden = !willOpen;
          moreBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
        });
        wrap.addEventListener("click", (e) => {
          if (e.target.closest(".ghce-compose-more-wrap")) return;
          morePanel.hidden = true;
          moreBtn.setAttribute("aria-expanded", "false");
        });
        morePanel.addEventListener("click", (e) => e.stopPropagation());
      }

      wrap.querySelector("[data-mark-read-compose]")?.addEventListener("click", async () => {
        try {
          const res = await sendMessage({
            type: "MARK_EMAIL_READ",
            login: user.login,
          });
          if (res?.error) throw new Error(res.error);
          applyEmailPatch(
            user,
            res.contact
              ? contactFromApiPatch(res.contact)
              : { outreachStatus: "read", emailReadAt: new Date().toISOString() }
          );
          wrap.querySelector("[data-mark-read-compose]")?.remove();
          const statusEl = wrap.querySelector(".ghce-delivery");
          if (statusEl) {
            statusEl.outerHTML = renderDeliveryStatus(user);
          }
          toast("Marked as viewed", "success");
        } catch (err) {
          toast(err.message || "Could not update", "error");
        }
      });

      wrap.querySelectorAll("[data-close]").forEach((el) => {
        el.addEventListener("click", () => close(null));
      });
      wrap.querySelector("[data-min]")?.addEventListener("click", () => {
        wrap.querySelector(".ghce-compose")?.classList.toggle("ghce-compose-min");
      });
      wrap.addEventListener("click", (e) => {
        if (e.target === wrap) close(null);
      });

      const sendBtn = wrap.querySelector("[data-send]");
      const subjectEl = wrap.querySelector("[data-subject]");
      const bodyEl = wrap.querySelector("[data-body]");

      const lightField = {
        color: "#202124",
        background: "#ffffff",
        WebkitTextFillColor: "#202124",
        caretColor: "#202124",
      };
      Object.assign(subjectEl.style, lightField);
      Object.assign(bodyEl.style, lightField);

      const defaults = buildDefaultComposeContent(
        hub.displayName || user.name || user.login
      );
      subjectEl.value = defaults.subject;
      bodyEl.value = defaults.body;

      sendBtn.addEventListener("click", async () => {
        const subject = subjectEl.value.trim();
        const body = sanitizeOutboundBody(bodyEl.value.trim());
        if (!body && !subject) {
          showAlert("error", "Empty message", "Add a subject or message before sending.");
          return;
        }

        sendBtn.disabled = true;
        const label = sendBtn.querySelector(".ghce-compose-send-label");
        const prev = label?.textContent;
        if (label) label.textContent = "Sending…";

        try {
          const res = await sendMessage({
            type: "SEND_EMAIL",
            login: user.login,
            email: hub.fullEmail || user.email,
            subject,
            body,
          });
          if (res?.error || !res?.ok) {
            if (res.browserFallback && res.composeUrl) {
              const openWeb = await showSendFallback(res.error, res.composeUrl, meta);
              if (openWeb) {
                window.open(res.composeUrl, "_blank", "noopener,noreferrer");
                const marked = await sendMessage({
                  type: "MARK_EMAIL_SENT",
                  login: user.login,
                });
                close(
                  marked?.ok
                    ? {
                        ok: true,
                        fallback: true,
                        emailsSentCount: marked.emailsSentCount,
                        contact: marked.contact,
                      }
                    : { ok: true, fallback: true }
                );
                return;
              }
            }
            const e = new Error(res?.error || "Send failed");
            e.needsConfiguration = res.needsConfiguration;
            throw e;
          }
          close(res);
        } catch (err) {
          const hint = err.needsConfiguration
            ? `${err.message}\n\nExtension → Configuration → Test Gmail (App Password).`
            : err.message;
          showAlert("error", "Send failed", hint);
          sendBtn.disabled = false;
          if (label) label.textContent = prev || "Send";
        }
      });

      subjectEl.focus();

      if (isGmail && hub.actions?.sendMail) {
        requestAnimationFrame(() => {
          wrap.scrollTop = 0;
        });
      }
    });
  }

  function providerMeta(provider) {
    if (provider === "gmail") {
      return {
        label: "Gmail",
        cls: "gmail",
        glyph: "M",
        accent: "Open Gmail",
      };
    }
    if (provider === "outlook") {
      return {
        label: "Outlook",
        cls: "outlook",
        glyph: "O",
        accent: "Open Outlook",
      };
    }
    return { label: "Email", cls: "generic", glyph: "@", accent: "Continue" };
  }

  function mountModal(innerHtml, options = {}) {
    const { confirm = false, dismissOnOverlay = true } = options;
    return new Promise((resolve) => {
      const overlay = document.createElement("div");
      overlay.className = "ghce-modal-overlay";
      overlay.innerHTML = innerHtml;
      document.body.appendChild(overlay);
      requestAnimationFrame(() => overlay.classList.add("ghce-modal-visible"));

      const dialog = overlay.querySelector(".ghce-modal");
      const finish = (val) => {
        overlay.classList.remove("ghce-modal-visible");
        setTimeout(() => overlay.remove(), 180);
        resolve(val);
      };

      overlay.querySelector("[data-ok]")?.addEventListener("click", () => finish(true));
      overlay.querySelector("[data-cancel]")?.addEventListener("click", () => finish(false));
      if (dismissOnOverlay) {
        overlay.addEventListener("click", (e) => {
          if (e.target === overlay) finish(false);
        });
      }

      const onKey = (e) => {
        if (e.key === "Escape") {
          finish(false);
          document.removeEventListener("keydown", onKey);
        }
        if (e.key === "Enter" && confirm) {
          finish(true);
          document.removeEventListener("keydown", onKey);
        }
      };
      document.addEventListener("keydown", onKey);
      dialog?.focus();
    });
  }

  function showSendFallback(message, composeUrl, meta) {
    const label = meta?.label || "Gmail";
    return mountModal(
      `
      <div class="ghce-modal ghce-modal-alert ghce-modal-warn" role="alertdialog" tabindex="-1">
        <div class="ghce-modal-accent"></div>
        <header class="ghce-modal-header ghce-modal-header-alert">
          <div class="ghce-modal-icon" aria-hidden="true">!</div>
          <div class="ghce-modal-header-text">
            <h3 class="ghce-modal-title">SMTP not ready</h3>
            <p class="ghce-modal-msg">${escapeHtml(message || "Configure email in the extension.")}</p>
            <p class="ghce-modal-msg ghce-modal-sub">Open ${escapeHtml(label)} in your browser with this message pre-filled?</p>
          </div>
        </header>
        <footer class="ghce-modal-footer">
          <button type="button" class="ghce-modal-btn" data-cancel>Cancel</button>
          <button type="button" class="ghce-modal-btn ghce-modal-btn-primary" data-ok>Open ${escapeHtml(label)}</button>
        </footer>
      </div>`,
      { confirm: true }
    );
  }

  function showAlert(kind, title, message) {
    const icon =
      kind === "success" ? "✓" : kind === "error" ? "!" : "i";
    return mountModal(
      `
      <div class="ghce-modal ghce-modal-alert ghce-modal-${kind}" role="alertdialog" tabindex="-1">
        <div class="ghce-modal-accent"></div>
        <header class="ghce-modal-header ghce-modal-header-alert">
          <div class="ghce-modal-icon" aria-hidden="true">${icon}</div>
          <div class="ghce-modal-header-text">
            <h3 class="ghce-modal-title">${escapeHtml(title)}</h3>
            <p class="ghce-modal-msg">${escapeHtml(message)}</p>
          </div>
        </header>
        <footer class="ghce-modal-footer ghce-modal-footer-single">
          <button type="button" class="ghce-modal-btn ghce-modal-btn-primary" data-ok>Got it</button>
        </footer>
      </div>`
    );
  }

  function showComposeConfirm(preview, user) {
    const meta = providerMeta(preview.provider);
    const avatar = escapeAttr(
      user.avatar || `https://github.com/${user.login}.png`
    );
    return mountModal(
      `
      <div class="ghce-modal ghce-modal-compose" role="dialog" tabindex="-1">
        <header class="ghce-modal-header">
          <div class="ghce-provider-badge ghce-provider-${meta.cls}" aria-hidden="true">
            <span class="ghce-provider-glyph">${meta.glyph}</span>
          </div>
          <div class="ghce-modal-header-text">
            <h3 class="ghce-modal-title">Open compose</h3>
            <p class="ghce-modal-subtitle">Send via <strong>${escapeHtml(meta.label)}</strong></p>
          </div>
        </header>
        <div class="ghce-modal-body">
          <div class="ghce-recipient-card">
            <span class="ghce-recipient-label">Recipient</span>
            <div class="ghce-recipient-email" title="${escapeAttr(user.email)}">${escapeHtml(user.email)}</div>
            <div class="ghce-recipient-user">
              <img src="${avatar}" alt="" width="22" height="22" />
              <span class="ghce-recipient-login">${escapeHtml(user.login)}</span>
              ${user.name ? `<span class="ghce-recipient-name">${escapeHtml(user.name)}</span>` : ""}
            </div>
          </div>
          <p class="ghce-modal-hint">A new ${escapeHtml(meta.label)} tab will open with this address pre-filled.</p>
        </div>
        <footer class="ghce-modal-footer">
          <button type="button" class="ghce-modal-btn ghce-modal-btn-secondary" data-cancel>Cancel</button>
          <button type="button" class="ghce-modal-btn ghce-modal-btn-primary ghce-modal-btn-${meta.cls}" data-ok>${escapeHtml(meta.accent)}</button>
        </footer>
      </div>`,
      { confirm: true }
    );
  }

  function showMarkSentConfirm(user, providerLabel) {
    const via = providerLabel ? ` via ${providerLabel}` : "";
    return mountModal(
      `
      <div class="ghce-modal ghce-modal-mark" role="dialog" tabindex="-1">
        <header class="ghce-modal-header">
          <div class="ghce-provider-badge ghce-provider-sent" aria-hidden="true">
            <span class="ghce-provider-glyph">✓</span>
          </div>
          <div class="ghce-modal-header-text">
            <h3 class="ghce-modal-title">Mark as sent?</h3>
            <p class="ghce-modal-subtitle">Confirm after you send${escapeHtml(via)}</p>
          </div>
        </header>
        <div class="ghce-modal-body">
          <div class="ghce-recipient-card ghce-recipient-card-compact">
            <div class="ghce-recipient-user">
              <span class="ghce-recipient-login">${escapeHtml(user.login)}</span>
              <span class="ghce-recipient-email-inline">${escapeHtml(user.email)}</span>
            </div>
          </div>
          <p class="ghce-modal-hint">The contact will show a delivery checkmark in My List.</p>
        </div>
        <footer class="ghce-modal-footer">
          <button type="button" class="ghce-modal-btn ghce-modal-btn-secondary" data-cancel>Not yet</button>
          <button type="button" class="ghce-modal-btn ghce-modal-btn-primary ghce-modal-btn-success" data-ok>Yes, mark sent</button>
        </footer>
      </div>`,
      { confirm: true }
    );
  }

  async function addUserToList(user, buttonEl, enrichFirst = true) {
    if (!user?.login) return;
    const loginKey = user.login.toLowerCase();
    if (state.savedLogins.has(loginKey)) {
      toast("Already in your list");
      return;
    }

    const blockReason = getAddToListBlockReason(user);
    if (blockReason) {
      toast(blockReason, "info");
      return;
    }

    const btn = buttonEl;
    const prevText = btn?.textContent;
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Saving…";
    }

    try {
      const res = await sendMessage({
        type: "ADD_TO_LIST",
        user,
        context: { country: state.country || "" },
        enrichFirst,
      });
      if (res?.error) throw new Error(res.error);

      const mapped = mapApiContact(res.contact) || user;
      state.savedLogins.add(loginKey);

      const loaded = await loadSavedList(true);
      if (!loaded) {
        const idx = state.users.findIndex(
          (u) => u.login.toLowerCase() === loginKey
        );
        if (idx >= 0) {
          state.users[idx] = { ...state.users[idx], ...mapped };
        } else {
          state.users = [mapped, ...state.users];
        }
        buildSearchIndex();
        updateTabCounts();
      }

      await refreshEmailClaims();
      await switchView("saved");

      const savedIp = mapped.savedIp || res.contact?.savedIp;
      toast(
        res.created
          ? `${user.login} added to My List${savedIp ? ` · ${savedIp}` : ""}`
          : `${user.login} updated in My List`
      );
    } catch (err) {
      toast(err.message || "Failed to save");
    } finally {
      if (btn) {
        const blocked = getAddToListBlockReason(user);
        btn.disabled = !!blocked;
        btn.textContent = blocked
          ? "Unavailable"
          : state.savedLogins.has(loginKey)
            ? "Added"
            : prevText || "Add to List";
        if (state.savedLogins.has(loginKey)) btn.classList.add("ghce-added");
      }
    }
  }

  function setLoading(on) {
    state.loading = on;
    if (!listEl) return;
    if (on) {
      listEl.innerHTML = `<div class="ghce-loading">Loading contributors and contact info…</div>`;
    }
  }

  function showError(msg) {
    if (listEl) listEl.innerHTML = `<div class="ghce-error">${escapeHtml(msg)}</div>`;
  }

  function showEmpty(msg) {
    if (listEl) listEl.innerHTML = `<div class="ghce-empty">${escapeHtml(msg)}</div>`;
  }

  async function copyText(text, successMsg) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast(successMsg);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      toast(successMsg);
    }
  }

  function toast(msg, variant) {
    const t = document.createElement("div");
    t.className = variant ? `ghce-toast ghce-toast-${variant}` : "ghce-toast";
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  }

  function makeDraggable(handle, el) {
    let sx, sy, ox, oy;
    handle.addEventListener("mousedown", (e) => {
      if (e.target.closest("button")) return;
      sx = e.clientX;
      sy = e.clientY;
      const r = el.getBoundingClientRect();
      ox = r.left;
      oy = r.top;
      el.style.right = "auto";
      el.style.left = `${ox}px`;
      el.style.top = `${oy}px`;

      const onMove = (ev) => {
        el.style.left = `${ox + ev.clientX - sx}px`;
        el.style.top = `${oy + ev.clientY - sy}px`;
      };
      const onUp = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    });
  }

  /* Inline copies of filter/sort/search for content script (no ES modules in content) */
  class SearchIndex {
    constructor() {
      this.entries = [];
      this.tokenMap = new Map();
    }
    static tokenize(text) {
      return (text || "")
        .toLowerCase()
        .replace(/[^a-z0-9@._-]+/g, " ")
        .split(/\s+/)
        .filter(Boolean);
    }
    build(users) {
      this.entries = users;
      this.tokenMap.clear();
      users.forEach((user, idx) => {
        const blob = [user.login, user.name, user.company, user.location, user.email, user.bio, user.blog, user.savedIp].join(" ");
        const tokens = new Set(SearchIndex.tokenize(blob));
        for (const t of tokens) {
          if (!this.tokenMap.has(t)) this.tokenMap.set(t, new Set());
          this.tokenMap.get(t).add(idx);
        }
      });
    }
    search(query) {
      const q = (query || "").trim().toLowerCase();
      if (!q) return this.entries;
      const terms = SearchIndex.tokenize(q);
      if (!terms.length) return this.entries;
      let indices = null;
      for (const term of terms) {
        const hits = this._matchTerm(term);
        if (indices === null) indices = hits;
        else {
          const next = new Set();
          for (const i of hits) if (indices.has(i)) next.add(i);
          indices = next;
        }
        if (!indices.size) return [];
      }
      return [...indices].sort((a, b) => a - b).map((i) => this.entries[i]);
    }
    _matchTerm(term) {
      const exact = this.tokenMap.get(term);
      if (exact) return new Set(exact);
      const partial = new Set();
      for (const [token, ids] of this.tokenMap) {
        if (token.includes(term) || term.includes(token)) {
          for (const id of ids) partial.add(id);
        }
      }
      return partial;
    }
  }

  function applyFilter(users, filterId) {
    switch (filterId) {
      case "has_email":
        return users.filter((u) => u.hasEmail);
      case "no_email":
        return users.filter((u) => !u.hasEmail);
      case "has_website":
        return users.filter((u) => u.blog);
      case "has_company":
        return users.filter((u) => u.company && u.company !== "No Company");
      default:
        return users;
    }
  }

  function sortUsers(users, sortBy) {
    const list = [...users];
    switch (sortBy) {
      case "contributions_desc":
        return list.sort((a, b) => (b.totalContributions || 0) - (a.totalContributions || 0));
      case "name_asc":
        return list.sort((a, b) => (a.login || "").localeCompare(b.login || ""));
      case "email_first":
        return list.sort((a, b) => {
          if (a.hasEmail !== b.hasEmail) return (b.hasEmail ? 1 : 0) - (a.hasEmail ? 1 : 0);
          return (a.login || "").localeCompare(b.login || "");
        });
      default:
        return list;
    }
  }

  function debounce(fn, ms) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  function serializeUserForAi(user) {
    const linkedin = [user.blog, user.website, user.linkedin].find((u) =>
      /linkedin\.com\/in\//i.test(String(u || ""))
    );
    return {
      login: user.login,
      name: user.name,
      bio: user.bio,
      company: user.company,
      location: user.location,
      country: user.country,
      blog: user.blog,
      website: user.website,
      linkedin: linkedin || null,
      twitter: user.twitter,
      html_url: user.html_url,
      email: user.email,
      allEmails: contactEmailList(user),
      followers: user.followers,
      following: user.following,
      publicRepos: user.publicRepos,
      githubCreatedAt: user.githubCreatedAt,
      totalContributions: user.totalContributions,
      publicContributions: user.publicContributions,
      description: user.description,
    };
  }

  function buildLocalUserSourceBrief(user) {
    const lines = [];
    const name = user.name || user.login || "Unknown";
    lines.push(`Name: ${name}`);
    if (user.login) lines.push(`GitHub: @${user.login}`);
    if (user.html_url) lines.push(`Profile: ${user.html_url}`);
    if (user.company) lines.push(`Company: ${user.company}`);
    if (user.location || user.country) {
      lines.push(`Location: ${user.location || user.country}`);
    }
    if (user.bio) lines.push(`Bio: ${user.bio}`);
    const emails = contactEmailList(user);
    if (emails.length) lines.push(`Emails: ${emails.join(", ")}`);
    if (user.blog || user.website) {
      lines.push(`Links: ${[user.blog, user.website].filter(Boolean).join(" · ")}`);
    }
    if (user.twitter) lines.push(`Twitter: ${user.twitter}`);
    return lines.join("\n");
  }

  async function getAiProviderPreference() {
    const { aiProvider } = await chrome.storage.local.get("aiProvider");
    if (!aiProvider || aiProvider === "deepseek") return "gemini";
    return aiProvider === "openai" ? "openai" : "gemini";
  }

  async function setAiProviderPreference(provider) {
    const p = provider === "openai" ? "openai" : "gemini";
    await chrome.storage.local.set({ aiProvider: p });
  }

  function fmtUsageNum(n) {
    if (n == null || n === "" || Number.isNaN(Number(n))) return "—";
    return Number(n).toLocaleString();
  }

  function renderAiUsagePanel(usage) {
    if (!usage?.ok) {
      return `<div class="ghce-ai-usage ghce-ai-usage-error">${escapeHtml(usage?.error || "Usage unavailable")}</div>`;
    }
    const openai = usage.openai || {};
    const gemini = usage.gemini || {};
    return `
      <div class="ghce-ai-usage">
        <strong>API keys</strong>
        <p>OpenAI: ${openai.configured ? "configured" : "not set"} · Gemini: ${gemini.configured ? "configured" : "not set"}</p>
        <p class="ghce-ai-usage-note">${escapeHtml(usage.note || "")}</p>
      </div>`;
  }

  async function loadAiUsageIntoModal(overlay) {
    const host = overlay.querySelector("[data-el=ai-usage-host]");
    if (!host) return;
    host.innerHTML = `<div class="ghce-ai-usage-loading">Loading usage…</div>`;
    const usage = await sendMessage({ type: "AI_USAGE_STATUS" });
    host.innerHTML = renderAiUsagePanel(usage);
  }

  async function renderOpenAiAccessBanner(host, statusRes, onRefresh) {
    if (!host) return;
    const p = statusRes?.providers || {};
    if (!p.openaiKey) {
      host.innerHTML = "";
      return;
    }
    if (p.openai) {
      host.innerHTML = "";
      return;
    }
    const access = statusRes?.openaiAccess || {};
    const st = access.status || "none";
    if (st === "pending") {
      host.innerHTML = `<div class="ghce-ai-access-banner ghce-ai-access-pending">${escapeHtml(
        access.message || "OpenAI access pending admin approval."
      )}</div>`;
      return;
    }
    if (st === "rejected") {
      host.innerHTML = `<div class="ghce-ai-access-banner ghce-ai-access-rejected">${escapeHtml(
        access.message || "OpenAI access was rejected."
      )}</div>`;
      return;
    }
    host.innerHTML = `
      <div class="ghce-ai-access-banner">
        <p>OpenAI (GPT) requires admin approval. Gemini works without a separate request.</p>
        <button type="button" class="ghce-modal-btn ghce-modal-btn-primary ghce-ai-request-openai" data-ai-request-openai>
          Request OpenAI access
        </button>
      </div>`;
    host.querySelector("[data-ai-request-openai]")?.addEventListener("click", async () => {
      const btn = host.querySelector("[data-ai-request-openai]");
      if (btn) btn.disabled = true;
      const res = await sendMessage({ type: "REQUEST_OPENAI_ACCESS" });
      if (btn) btn.disabled = false;
      if (!res?.ok) {
        toast(res?.error || "Request failed", "info");
        return;
      }
      toast(res.message || "OpenAI access requested", "info");
      if (typeof onRefresh === "function") await onRefresh();
    });
  }

  function updateSwitchUIFromStatus(statusRes, switchBtns, providerRef, configured) {
    const p = statusRes?.providers || configured || {};
    switchBtns.forEach((btn) => {
      const prov = btn.dataset.aiProvider;
      btn.classList.toggle("is-active", prov === providerRef);
      const missing =
        (prov === "openai" && !p.openai) ||
        (prov === "gemini" && !p.gemini);
      btn.classList.toggle("is-disabled", missing);
      btn.disabled = missing;
    });
  }

  async function openAiAnalysisModal(user) {
    let provider = await getAiProviderPreference();
    const statusRes = await sendMessage({ type: "AI_PROVIDER_STATUS" });
    const configured = statusRes?.providers || {};
    if (!configured.openai && configured.gemini) provider = "gemini";
    if (configured.openai && !configured.gemini) provider = "openai";

    const overlay = document.createElement("div");
    overlay.className = "ghce-modal-overlay ghce-modal-overlay-ai";
    overlay.innerHTML = `
      <div class="ghce-modal ghce-modal-ai" role="dialog" aria-labelledby="ghce-ai-title" tabindex="-1">
        <header class="ghce-ai-modal-top">
          <button type="button" class="ghce-ai-modal-close" data-ai-close aria-label="Close">×</button>
          <div class="ghce-ai-provider-switch" role="group" aria-label="AI provider">
            <button type="button" class="ghce-ai-provider-opt" data-ai-provider="openai" title="OpenAI API">
              <span class="ghce-ai-provider-name">OpenAI</span>
              <span class="ghce-ai-provider-desc">GPT analysis</span>
            </button>
            <button type="button" class="ghce-ai-provider-opt" data-ai-provider="gemini" title="Google Gemini API">
              <span class="ghce-ai-provider-name">Gemini</span>
              <span class="ghce-ai-provider-desc">Gemini analysis</span>
            </button>
          </div>
          <h3 class="ghce-ai-modal-title" id="ghce-ai-title">AI Analysis · @${escapeHtml(user.login || "")}</h3>
        </header>
        <div class="ghce-ai-openai-access" data-el="ai-openai-access"></div>
        <div class="ghce-ai-usage-host" data-el="ai-usage-host"></div>
        <details class="ghce-ai-source-details" open>
          <summary>Source profile data (includes visited websites)</summary>
          <pre class="ghce-ai-pre ghce-ai-source-pre" data-el="ai-source-brief"></pre>
        </details>
        <div class="ghce-ai-panels">
          <section class="ghce-ai-panel ghce-ai-panel-answer">
            <div class="ghce-ai-panel-label">AI answer <span class="ghce-ai-editable-tag">editable</span></div>
            <textarea class="ghce-ai-editor" data-el="ai-answer" rows="16" placeholder="AI analysis or generated letter will appear here…"></textarea>
          </section>
        </div>
        <footer class="ghce-ai-modal-footer">
          <button type="button" class="ghce-modal-btn ghce-modal-btn-primary ghce-modal-btn-letter" data-ai-generate-letter>Generate letter</button>
          <button type="button" class="ghce-modal-btn ghce-modal-btn-secondary" data-ai-copy>Copy answer</button>
          <button type="button" class="ghce-modal-btn ghce-modal-btn-secondary" data-ai-rerun>Run analysis</button>
          <button type="button" class="ghce-modal-btn ghce-modal-btn-secondary" data-ai-close>Close</button>
        </footer>
      </div>
    `;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add("ghce-modal-visible"));

    const sourceBriefEl = overlay.querySelector("[data-el=ai-source-brief]");
    const answerEl = overlay.querySelector("[data-el=ai-answer]");
    const switchBtns = overlay.querySelectorAll("[data-ai-provider]");
    let lastAnalysisContext = "";

    const closeModal = () => {
      overlay.classList.remove("ghce-modal-visible");
      setTimeout(() => overlay.remove(), 180);
    };

    function setSourceBrief(text) {
      if (sourceBriefEl) sourceBriefEl.textContent = text || "";
    }

    function setAnswerLoading(msg) {
      answerEl.disabled = true;
      answerEl.value = msg || "Working…";
    }

    function setPanelsEnabled() {
      answerEl.disabled = false;
    }

    let liveConfigured = { ...configured };

    function updateSwitchUI() {
      updateSwitchUIFromStatus(
        { providers: liveConfigured },
        switchBtns,
        provider,
        liveConfigured
      );
    }

    async function runAnalysis() {
      const activeBtn = overlay.querySelector(`[data-ai-provider="${provider}"]`);
      if (activeBtn?.disabled) {
        answerEl.disabled = false;
        if (provider === "openai" && liveConfigured.openaiKey && !liveConfigured.openai) {
          answerEl.value =
            "OpenAI requires admin approval. Click “Request OpenAI access” above, then wait for approval in Program users.";
        } else {
          answerEl.value = `Add ${provider === "gemini" ? "GEMINI" : "OPENAI"}_API_KEY to backend/.env and restart the API.`;
        }
        return;
      }
      setSourceBrief(buildLocalUserSourceBrief(user));
      setAnswerLoading("Running AI analysis…");
      const res = await sendMessage({
        type: "AI_ANALYZE_USER",
        provider,
        user: serializeUserForAi(user),
      });
      setPanelsEnabled();
      if (!res?.ok) {
        const errMsg = res?.error || "AI analysis failed";
        answerEl.value = errMsg;
        toast(errMsg, "info");
        return;
      }
      if (res.sourceBrief) setSourceBrief(res.sourceBrief);
      answerEl.value = res.analysis || "";
      lastAnalysisContext = res.analysis || "";
      if (Array.isArray(res.urlsChecked) && res.urlsChecked.length) {
        const ok = (res.urlPreviews || []).filter((p) => p && p.ok).length;
        toast(
          `Visited ${res.urlsChecked.length} site(s) for analysis — ${ok} loaded successfully`,
          "info"
        );
      }
      if (res.providerFallback) {
        toast("Gemini quota reached — OpenAI was used for this request.", "info");
      }
      loadAiUsageIntoModal(overlay);
    }

    async function runGenerateLetter() {
      const activeBtn = overlay.querySelector(`[data-ai-provider="${provider}"]`);
      if (activeBtn?.disabled) {
        toast("Configure API key for selected provider", "info");
        return;
      }
      setAnswerLoading("Generating outreach letter…");
      const res = await sendMessage({
        type: "AI_GENERATE_LETTER",
        provider,
        user: serializeUserForAi(user),
        analysis: lastAnalysisContext || answerEl.value.trim(),
      });
      setPanelsEnabled();
      if (!res?.ok) {
        toast(res?.error || "Letter generation failed", "info");
        return;
      }
      if (res.sourceBrief) setSourceBrief(res.sourceBrief);
      answerEl.value = res.letter || "";
      lastAnalysisContext = answerEl.value;
      toast("Letter ready — edit and use Send on My List", "info");
      loadAiUsageIntoModal(overlay);
    }

    switchBtns.forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (btn.disabled) return;
        provider = btn.dataset.aiProvider;
        await setAiProviderPreference(provider);
        updateSwitchUI();
        runAnalysis();
      });
    });

    overlay.querySelectorAll("[data-ai-close]").forEach((btn) => {
      btn.addEventListener("click", closeModal);
    });

    overlay.querySelector("[data-ai-copy]")?.addEventListener("click", async () => {
      const text = answerEl.value.trim();
      if (!text) {
        toast("Nothing to copy yet", "info");
        return;
      }
      await copyText(text, "Copied AI answer");
    });

    overlay.querySelector("[data-ai-rerun]")?.addEventListener("click", () => {
      runAnalysis();
    });

    overlay.querySelector("[data-ai-generate-letter]")?.addEventListener("click", () => {
      runGenerateLetter();
    });

    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeModal();
    });

    const onKey = (e) => {
      if (e.key === "Escape") {
        closeModal();
        document.removeEventListener("keydown", onKey);
      }
    };
    document.addEventListener("keydown", onKey);

    const accessHost = overlay.querySelector("[data-el=ai-openai-access]");
    const refreshAiAccessUi = async () => {
      const fresh = await sendMessage({ type: "AI_PROVIDER_STATUS" });
      liveConfigured = { ...(fresh?.providers || liveConfigured) };
      await renderOpenAiAccessBanner(accessHost, fresh, refreshAiAccessUi);
      updateSwitchUI();
    };
    await renderOpenAiAccessBanner(accessHost, statusRes, refreshAiAccessUi);

    updateSwitchUI();
    await setAiProviderPreference(provider);
    setSourceBrief(buildLocalUserSourceBrief(user));
    loadAiUsageIntoModal(overlay);

    const hasAnyKey = configured.gemini || configured.geminiKey || configured.openaiKey;
    if (!hasAnyKey) {
      answerEl.value =
        "No AI API keys on server. Add OPENAI_API_KEY and/or GEMINI_API_KEY to backend/.env, then restart start-api.ps1.";
      return;
    }

    runAnalysis();
  }

  function capitalize(s) {
    return (s || "").replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeAttr(s) {
    return escapeHtml(s).replace(/'/g, "&#39;");
  }

  function normalizeUrl(url) {
    if (!url) return "#";
    return /^https?:\/\//i.test(url) ? url : `https://${url}`;
  }
})();
