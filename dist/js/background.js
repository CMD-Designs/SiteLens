(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const requestStarts = new Map();
  const tabState = new Map();
  const actionApi = api.action;
  const dnsTypes = new Set(["A", "AAAA", "CNAME", "MX", "NS", "TXT", "SOA", "CAA", "DS", "DNSKEY", "SRV", "PTR"]);
  const dnsAnalysisTypes = ["A", "AAAA", "CNAME", "MX", "NS", "TXT", "SOA", "CAA", "DS", "DNSKEY"];
  const dnsTypeNames = {
    1: "A",
    2: "NS",
    5: "CNAME",
    6: "SOA",
    12: "PTR",
    15: "MX",
    16: "TXT",
    28: "AAAA",
    33: "SRV",
    43: "DS",
    48: "DNSKEY",
    257: "CAA",
  };

  function tabStateStorageKey(tabId) {
    return `tabState:${tabId}`;
  }

  async function persistTabState(tabId, state) {
    if (tabId < 0 || !state) {
      return;
    }

    try {
      await api.storage.local.set({ [tabStateStorageKey(tabId)]: state });
    } catch (error) {
      // Persisted tab state is best effort; in-memory state still powers the current event page.
    }
  }

  async function loadPersistedTabState(tabId, tabUrl) {
    try {
      const stored = await api.storage.local.get(tabStateStorageKey(tabId));
      const state = stored[tabStateStorageKey(tabId)] || null;

      if (!state || (state.finalUrl && tabUrl && state.finalUrl !== tabUrl)) {
        return null;
      }

      tabState.set(tabId, state);
      return state;
    } catch (error) {
      return null;
    }
  }

  async function removePersistedTabState(tabId) {
    try {
      await api.storage.local.remove(tabStateStorageKey(tabId));
    } catch (error) {
      // Storage cleanup is best effort.
    }
  }

  function stateFor(tabId, requestId) {
    const existing = tabState.get(tabId);
    if (!existing || existing.requestId !== requestId) {
      const next = {
        requestId,
        navigation: [],
        finalUrl: "",
        siteUrl: "",
        siteIp: "",
        robots: null,
        updatedAt: Date.now(),
      };
      tabState.set(tabId, next);
      return next;
    }

    return existing;
  }

  function isHttpUrl(value) {
    return typeof value === "string" && /^https?:\/\//i.test(value);
  }

  function statusKind(statusCode) {
    if (statusCode >= 400) {
      return "bad";
    }
    if (statusCode >= 300) {
      return "warn";
    }
    if (statusCode >= 200) {
      return "ok";
    }
    return "";
  }

  function normalizeHeaders(headers) {
    const normalized = {};

    for (const header of headers || []) {
      const name = String(header.name || "").toLowerCase();
      const value = String(header.value || "");

      if (!name) {
        continue;
      }

      normalized[name] = normalized[name] ? `${normalized[name]}, ${value}` : value;
    }

    return normalized;
  }

  function headerRows(headers) {
    return Object.keys(headers || {})
      .sort()
      .map((name) => ({
        name,
        value: headers[name],
      }));
  }

  async function setBadge(tabId, statusCode) {
    if (!actionApi || !statusCode || tabId < 0) {
      return;
    }

    const colors = {
      ok: "#11823b",
      warn: "#a05a00",
      bad: "#b42318",
      "": "#506070",
    };
    const kind = statusKind(statusCode);

    try {
      await actionApi.setBadgeBackgroundColor({ tabId, color: colors[kind] });
      await actionApi.setBadgeText({ tabId, text: String(statusCode) });
    } catch (error) {
      // Badge updates are best effort; closed or special tabs can reject.
    }
  }

  function recordNavigation(details, redirectUrl) {
    if (details.tabId < 0 || !isHttpUrl(details.url)) {
      return;
    }

    const startedAt = requestStarts.get(details.requestId) || performance.now();
    const state = stateFor(details.tabId, details.requestId);
    const entry = {
      url: details.url,
      redirectUrl: redirectUrl || "",
      ip: details.ip || "",
      method: details.method || "GET",
      statusCode: details.statusCode || 0,
      statusLine: details.statusLine || "",
      headers: normalizeHeaders(details.responseHeaders),
      durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
    };

    state.navigation.push(entry);
    state.finalUrl = redirectUrl || details.url;
    state.siteIp = details.ip || state.siteIp;
    state.updatedAt = Date.now();

    try {
      const parsed = new URL(state.finalUrl);
      state.siteUrl = `${parsed.origin}/`;
    } catch (error) {
      state.siteUrl = "";
    }

    persistTabState(details.tabId, state);
  }

  async function refreshRobots(state) {
    if (!state.siteUrl || state.robots !== null) {
      return;
    }

    try {
      const response = await fetch(`${state.siteUrl}robots.txt`, { cache: "no-store" });
      state.robots = response.ok ? await response.text() : "";
    } catch (error) {
      state.robots = "";
    }
  }

  function getFinalNavigation(state) {
    if (!state || !state.navigation.length) {
      return null;
    }

    return state.navigation[state.navigation.length - 1];
  }

  async function injectPageAnalysis(tabId) {
    await api.scripting.executeScript({
      target: { tabId },
      files: ["dist/js/content.js"],
    });

    const results = await api.scripting.executeScript({
      target: { tabId },
      func: () => (window.__sitelensAnalyzePage ? window.__sitelensAnalyzePage() : null),
    });

    return results && results[0] ? results[0].result : null;
  }

  function cleanDnsName(name) {
    return String(name || "")
      .trim()
      .replace(/^https?:\/\//i, "")
      .split("/")[0]
      .replace(/\.$/, "");
  }

  function isIpAddress(value) {
    return /^(\d{1,3}\.){3}\d{1,3}$/.test(value) || /^[0-9a-f:]+$/i.test(value);
  }

  function reverseIpv4(value) {
    return value.split(".").reverse().join(".") + ".in-addr.arpa";
  }

  async function resolveDns(name, type) {
    const cleanName = cleanDnsName(name);
    const cleanType = String(type || "A").trim().toUpperCase();

    if (!cleanName) {
      throw new Error("Enter a domain name.");
    }

    if (!dnsTypes.has(cleanType)) {
      throw new Error("Unsupported DNS record type.");
    }

    const url = new URL("https://cloudflare-dns.com/dns-query");
    url.searchParams.set("name", cleanName);
    url.searchParams.set("type", cleanType);

    const response = await fetch(url.toString(), {
      headers: {
        Accept: "application/dns-json",
      },
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(`DNS lookup failed with HTTP ${response.status}.`);
    }

    return response.json();
  }

  function answerRows(response, requestedType) {
    return (response.Answer || []).map((answer) => ({
      name: answer.name || "",
      type: dnsTypeNames[answer.type] || requestedType || String(answer.type || ""),
      ttl: answer.TTL || 0,
      data: answer.data || "",
    }));
  }

  async function analyzeDns(name) {
    const cleanName = cleanDnsName(name);

    if (!cleanName) {
      throw new Error("Enter a domain name.");
    }

    const lookups = dnsAnalysisTypes.map((recordType) =>
      resolveDns(cleanName, recordType)
        .then((response) => ({
          recordType,
          status: response.Status,
          answers: answerRows(response, recordType),
        }))
        .catch((error) => ({
          recordType,
          status: "error",
          error: error && error.message ? error.message : String(error),
          answers: [],
        })),
    );

    lookups.push(
      resolveDns(`_dmarc.${cleanName}`, "TXT")
        .then((response) => ({
          recordType: "DMARC",
          status: response.Status,
          answers: answerRows(response, "TXT"),
        }))
        .catch((error) => ({
          recordType: "DMARC",
          status: "error",
          error: error && error.message ? error.message : String(error),
          answers: [],
        })),
    );

    if (isIpAddress(cleanName) && cleanName.includes(".")) {
      lookups.push(
        resolveDns(reverseIpv4(cleanName), "PTR")
          .then((response) => ({
            recordType: "PTR",
            status: response.Status,
            answers: answerRows(response, "PTR"),
          }))
          .catch((error) => ({
            recordType: "PTR",
            status: "error",
            error: error && error.message ? error.message : String(error),
            answers: [],
          })),
      );
    }

    const records = await Promise.all(lookups);
    const txtAnswers = records
      .filter((record) => record.recordType === "TXT")
      .flatMap((record) => record.answers);
    const dmarcAnswers = records
      .filter((record) => record.recordType === "DMARC")
      .flatMap((record) => record.answers);
    const mxAnswers = records
      .filter((record) => record.recordType === "MX")
      .flatMap((record) => record.answers);
    const nsAnswers = records
      .filter((record) => record.recordType === "NS")
      .flatMap((record) => record.answers);
    const caaAnswers = records
      .filter((record) => record.recordType === "CAA")
      .flatMap((record) => record.answers);
    const dsAnswers = records
      .filter((record) => record.recordType === "DS")
      .flatMap((record) => record.answers);
    const dnskeyAnswers = records
      .filter((record) => record.recordType === "DNSKEY")
      .flatMap((record) => record.answers);

    return {
      domain: cleanName,
      records,
      summary: {
        hasA: records.some((record) => record.recordType === "A" && record.answers.length),
        hasAAAA: records.some((record) => record.recordType === "AAAA" && record.answers.length),
        hasMX: mxAnswers.length > 0,
        hasNS: nsAnswers.length > 0,
        hasSPF: txtAnswers.some((answer) => answer.data.toLowerCase().includes("v=spf1")),
        hasDMARC: dmarcAnswers.some((answer) => answer.data.toLowerCase().includes("v=dmarc1")),
        hasCAA: caaAnswers.length > 0,
        hasDNSSEC: dsAnswers.length > 0 || dnskeyAnswers.length > 0,
        nameservers: nsAnswers.map((answer) => answer.data),
        mailExchangers: mxAnswers.map((answer) => answer.data),
      },
    };
  }

  async function getIpinfoToken() {
    const stored = await api.storage.local.get({ ipinfoToken: "" });
    return stored.ipinfoToken || "";
  }

  async function lookupIp(ip) {
    const token = await getIpinfoToken();

    if (!token) {
      return {
        configured: false,
        data: null,
      };
    }

    const target = ip || "me";
    const url = new URL(`https://api.ipinfo.io/lite/${encodeURIComponent(target)}`);
    url.searchParams.set("token", token);

    const response = await fetch(url.toString(), { cache: "no-store" });

    if (!response.ok) {
      throw new Error(`IPinfo lookup failed with HTTP ${response.status}.`);
    }

    return {
      configured: true,
      data: await response.json(),
    };
  }

  async function saveIpinfoToken(token) {
    await api.storage.local.set({ ipinfoToken: String(token || "").trim() });
    return { saved: true };
  }

  function cookieUrl(cookie, fallbackProtocol) {
    const domain = cookie.domain && cookie.domain.startsWith(".") ? cookie.domain.slice(1) : cookie.domain;
    const protocol = cookie.secure ? "https:" : fallbackProtocol;
    return `${protocol}//${domain}${cookie.path || "/"}`;
  }

  async function deleteCookiesForOrigin(originUrl) {
    const parsed = new URL(originUrl);
    const cookies = await api.cookies.getAll({ domain: parsed.hostname });
    let removed = 0;

    for (const cookie of cookies) {
      const cookieDomain = cookie.domain.startsWith(".") ? cookie.domain.slice(1) : cookie.domain;
      const matchesHost = parsed.hostname === cookieDomain || parsed.hostname.endsWith(`.${cookieDomain}`);

      if (!matchesHost) {
        continue;
      }

      await api.cookies.remove({
        url: cookieUrl(cookie, parsed.protocol),
        name: cookie.name,
        storeId: cookie.storeId,
      });
      removed += 1;
    }

    return { removed };
  }

  async function getTabReport(tab) {
    const state = tabState.get(tab.id) || (await loadPersistedTabState(tab.id, tab.url)) || {
      requestId: null,
      navigation: [],
      finalUrl: tab.url || "",
      siteUrl: "",
      siteIp: "",
      robots: null,
      updatedAt: Date.now(),
    };

    if (!state.siteUrl && isHttpUrl(tab.url)) {
      const parsed = new URL(tab.url);
      state.siteUrl = `${parsed.origin}/`;
    }

    await refreshRobots(state);

    let page = null;
    let pageError = "";

    try {
      page = await injectPageAnalysis(tab.id);
    } catch (error) {
      pageError = error && error.message ? error.message : "Page analysis failed.";
    }

    const finalNavigation = getFinalNavigation(state);

    return {
      tab: {
        id: tab.id,
        title: tab.title || "",
        url: tab.url || "",
      },
      page,
      pageError,
      network: {
        finalStatus: finalNavigation ? finalNavigation.statusCode : 0,
        finalUrl: state.finalUrl || tab.url || "",
        siteIp: state.siteIp || "",
        method: finalNavigation ? finalNavigation.method : "",
        statusLine: finalNavigation ? finalNavigation.statusLine : "",
        finalHeaders: finalNavigation ? finalNavigation.headers : {},
        finalHeaderRows: finalNavigation ? headerRows(finalNavigation.headers) : [],
        redirectCount: Math.max(0, state.navigation.length - 1),
        totalDurationMs: finalNavigation ? finalNavigation.durationMs : 0,
        navigation: state.navigation,
        robotsAvailable: Boolean(state.robots),
        robotsLength: state.robots ? state.robots.length : 0,
      },
      updatedAt: state.updatedAt,
    };
  }

  const requestFilter = {
    urls: ["http://*/*", "https://*/*"],
    types: ["main_frame"],
  };

  api.webRequest.onBeforeRequest.addListener((details) => {
    if (details.tabId >= 0) {
      requestStarts.set(details.requestId, performance.now());
    }
  }, requestFilter);

  api.webRequest.onBeforeRedirect.addListener(
    (details) => {
      recordNavigation(details, details.redirectUrl);
    },
    requestFilter,
    ["responseHeaders"],
  );

  api.webRequest.onCompleted.addListener(
    (details) => {
      recordNavigation(details, "");
      setBadge(details.tabId, details.statusCode);
      requestStarts.delete(details.requestId);
    },
    requestFilter,
    ["responseHeaders"],
  );

  api.webRequest.onErrorOccurred.addListener((details) => {
    requestStarts.delete(details.requestId);
  }, requestFilter);

  api.tabs.onRemoved.addListener((tabId) => {
    tabState.delete(tabId);
    removePersistedTabState(tabId);
  });

  function handleMessage(message) {
    if (!message || !message.type) {
      return Promise.resolve({ ok: false, error: "Message type missing." });
    }

    const handlers = {
      getTabReport: () => getTabReport(message.tab),
      resolveDns: () => resolveDns(message.name, message.recordType),
      analyzeDns: () => analyzeDns(message.name),
      lookupIp: () => lookupIp(message.ip),
      saveIpinfoToken: () => saveIpinfoToken(message.token),
      getIpinfoToken: async () => ({ configured: Boolean(await getIpinfoToken()) }),
      deleteCookiesForOrigin: () => deleteCookiesForOrigin(message.originUrl),
    };

    const handler = handlers[message.type];

    if (!handler) {
      return Promise.resolve({ ok: false, error: "Unknown message type." });
    }

    return handler()
      .then((data) => ({ ok: true, data }))
      .catch((error) => ({
        ok: false,
        error: error && error.message ? error.message : String(error),
      }));
  }

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    handleMessage(message).then(sendResponse);
    return true;
  });
})();
