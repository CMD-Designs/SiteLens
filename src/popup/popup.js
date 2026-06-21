(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const dom = window.SiteLensDOM;
  const state = {
    tab: null,
    report: null,
    serverIpReport: null,
    clientIpReport: null,
    dnsAnalysis: null,
    manifest: api.runtime.getManifest(),
  };
  const viewStateKey = "sitelensPopupViewState";

  const nodes = {
    statusPill: document.getElementById("status-pill"),
    content: document.querySelector(".content"),
    overviewGrid: document.getElementById("overview-grid"),
    dnsInfoPanel: document.getElementById("dns-info-panel"),
    healthPanel: document.getElementById("health-panel"),
    detailsPanel: document.getElementById("details-panel"),
    serverPanel: document.getElementById("server-panel"),
    redirectsPanel: document.getElementById("redirects-panel"),
    ipPanel: document.getElementById("ip-panel"),
    dnsPanel: document.getElementById("dns-panel"),
    dnsForm: document.getElementById("dns-form"),
    dnsName: document.getElementById("dns-name"),
    dnsType: document.getElementById("dns-type"),
    useCurrentDomain: document.getElementById("use-current-domain"),
    analyzeDns: document.getElementById("analyze-dns"),
    settingsForm: document.getElementById("settings-form"),
    tokenInput: document.getElementById("ipinfo-token"),
    deleteCookies: document.getElementById("delete-cookies"),
    settingsStatus: document.getElementById("settings-status"),
    refreshReport: document.getElementById("refresh-report"),
    refreshDnsInfo: document.getElementById("refresh-dns-info"),
    exportJson: document.getElementById("export-json"),
    exportCsv: document.getElementById("export-csv"),
  };

  function message(payload) {
    return api.runtime.sendMessage(payload).then((response) => {
      if (!response || !response.ok) {
        throw new Error(response && response.error ? response.error : "Extension request failed.");
      }
      return response.data;
    });
  }

  function formatMs(value) {
    return value ? `${value} ms` : "Not captured";
  }

  function formatStatus(value) {
    return value ? String(value) : "Not captured";
  }

  function firstRecordData(recordType, fallback) {
    const record = state.dnsAnalysis && state.dnsAnalysis.records ? state.dnsAnalysis.records.find((item) => item.recordType === recordType) : null;
    const answers = record && record.answers ? record.answers : [];
    return answers.length ? answers.map((answer) => answer.data).join(", ") : fallback || "Not found";
  }

  function matchingRecordData(recordType, matcher, fallback) {
    const record = state.dnsAnalysis && state.dnsAnalysis.records ? state.dnsAnalysis.records.find((item) => item.recordType === recordType) : null;
    const answers = record && record.answers ? record.answers.filter((answer) => matcher(String(answer.data || ""))) : [];
    return answers.length ? answers.map((answer) => answer.data).join(", ") : fallback || "Not found";
  }

  function recordCount(recordType) {
    const record = state.dnsAnalysis && state.dnsAnalysis.records ? state.dnsAnalysis.records.find((item) => item.recordType === recordType) : null;
    return record && record.answers ? record.answers.length : 0;
  }

  function dnsSummaryValue(recordType, missingLabel) {
    const count = recordCount(recordType);
    return count ? firstRecordData(recordType) : missingLabel || "Not found";
  }

  function formatIpLocation(data) {
    if (!data || !Object.keys(data).length) {
      return "Not available";
    }

    return [data.city, data.region || data.region_name, data.country || data.country_name].filter(Boolean).join(", ") || "Not available";
  }

  async function copyText(value, element) {
    const text = String(value || "").trim();

    if (!text || text === "Not available") {
      return;
    }

    try {
      await navigator.clipboard.writeText(text);
      if (element) {
        const originalTooltip = element.getAttribute("data-tooltip") || "Click to copy";
        element.setAttribute("data-tooltip", "Copied");
        element.classList.add("copied");
        setTimeout(() => {
          element.setAttribute("data-tooltip", originalTooltip);
          element.classList.remove("copied");
        }, 1100);
      }
    } catch (error) {
      if (element) {
        const originalTooltip = element.getAttribute("data-tooltip") || "Click to copy";
        element.setAttribute("data-tooltip", "Copy failed");
        setTimeout(() => {
          element.setAttribute("data-tooltip", originalTooltip);
        }, 1100);
      }
    }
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

  function setStatusPill(statusCode) {
    const kind = statusKind(statusCode);
    nodes.statusPill.className = ["status-pill", kind].join(" ").trim();
    nodes.statusPill.textContent = statusCode ? String(statusCode) : "Ready";
  }

  function getActiveHostname() {
    const page = state.report && state.report.page;
    if (page && page.hostname) {
      return page.hostname;
    }

    try {
      return new URL(state.tab.url).hostname;
    } catch (error) {
      return "";
    }
  }

  function getActiveOrigin() {
    try {
      return new URL(state.tab.url).origin;
    } catch (error) {
      return "";
    }
  }

  function scoreKind(score) {
    if (score >= 80) {
      return "ok";
    }
    if (score >= 55) {
      return "warn";
    }
    return "bad";
  }

  function scoreCard(label, score, detail) {
    return infoCard(label, score, detail, scoreKind(score));
  }

  function infoCard(label, value, detail, kind) {
    return dom.el("div", {
      className: ["score-card", kind || ""].join(" ").trim(),
      children: [
        dom.el("div", { className: "score-label", text: label }),
        dom.el("div", { className: "score-value", text: `${value}` }),
        dom.el("div", { className: "score-detail", text: detail }),
      ],
    });
  }

  function isHttpErrorPage() {
    const statusCode = state.report && state.report.network ? state.report.network.finalStatus : 0;
    return statusCode >= 400;
  }

  function updateSeoVisibility() {
    const navButton = document.querySelector('.nav-button[data-view="details"]');
    const shouldHide = isHttpErrorPage();

    if (navButton) {
      navButton.classList.toggle("hidden", shouldHide);
    }

    if (shouldHide && document.getElementById("view-details").classList.contains("active")) {
      switchView("overview");
    }
  }

  function calculateSeoScore(page) {
    if (!page || !page.url) {
      return { score: 0, detail: "No page data" };
    }

    const checks = [
      page.titleLength >= 20 && page.titleLength <= 65,
      page.descriptionLength >= 70 && page.descriptionLength <= 170,
      page.hasViewport,
      page.canonicalStatus === "Self canonical",
      !page.noindex,
      page.counts && page.counts.h1 === 1,
      page.counts && page.counts.imagesWithoutAlt === 0,
      page.details && page.details.structuredData && page.details.structuredData.jsonLdCount > 0,
    ];
    const passed = checks.filter(Boolean).length;
    return {
      score: Math.round((passed / checks.length) * 100),
      detail: `${passed}/${checks.length} checks passed`,
    };
  }

  function calculateSecurityScore(headers) {
    const checks = [
      Boolean(headerValue(headers, "strict-transport-security")),
      Boolean(headerValue(headers, "content-security-policy")),
      Boolean(headerValue(headers, "x-frame-options")),
      Boolean(headerValue(headers, "referrer-policy")),
      Boolean(headerValue(headers, "permissions-policy")),
      Boolean(headerValue(headers, "x-content-type-options")),
    ];
    const passed = checks.filter(Boolean).length;
    return {
      score: Math.round((passed / checks.length) * 100),
      detail: `${passed}/${checks.length} headers sent`,
    };
  }

  function calculateDnsScore() {
    const summary = state.dnsAnalysis && state.dnsAnalysis.summary ? state.dnsAnalysis.summary : null;

    if (!summary) {
      return { score: 0, detail: "DNS scan pending" };
    }

    const checks = [summary.hasA, summary.hasNS, summary.hasMX, summary.hasSPF, summary.hasDMARC, summary.hasCAA, summary.hasDNSSEC];
    const passed = checks.filter(Boolean).length;
    return {
      score: Math.round((passed / checks.length) * 100),
      detail: `${passed}/${checks.length} signals found`,
    };
  }

  async function getActiveTab() {
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    return tabs[0] || null;
  }

  function currentViewContext() {
    const report = state.report || {};
    const network = report.network || {};
    return {
      tabId: state.tab ? state.tab.id : null,
      url: network.finalUrl || (state.tab ? state.tab.url : ""),
      updatedAt: report.updatedAt || 0,
    };
  }

  async function saveViewState(viewName) {
    if (!state.report || !state.tab) {
      return;
    }

    try {
      await api.storage.local.set({
        [viewStateKey]: {
          ...currentViewContext(),
          viewName,
        },
      });
    } catch (error) {
      // Restoring the last popup view is best effort.
    }
  }

  async function restoreViewState() {
    if (!state.report || !state.tab) {
      return;
    }

    try {
      const stored = await api.storage.local.get(viewStateKey);
      const viewState = stored[viewStateKey];
      const context = currentViewContext();

      if (
        viewState &&
        viewState.viewName &&
        !(viewState.viewName === "details" && isHttpErrorPage()) &&
        viewState.tabId === context.tabId &&
        viewState.url === context.url &&
        viewState.updatedAt === context.updatedAt
      ) {
        switchView(viewState.viewName, false);
      }
    } catch (error) {
      // Default Overview view is fine if restoration fails.
    }
  }

  function renderDnsStatusRow(summary) {
    return dom.el("div", {
      className: "status-row",
      children: [
        dom.badge(summary.hasA ? `${recordCount("A")} A` : "No A", summary.hasA ? "ok" : "bad"),
        dom.badge(summary.hasAAAA ? `${recordCount("AAAA")} AAAA` : "No AAAA", summary.hasAAAA ? "ok" : "warn"),
        dom.badge(summary.hasMX ? `${recordCount("MX")} MX` : "No MX", summary.hasMX ? "ok" : "warn"),
        dom.badge(summary.hasSPF ? "SPF" : "No SPF", summary.hasSPF ? "ok" : "warn"),
        dom.badge(summary.hasDMARC ? "DMARC" : "No DMARC", summary.hasDMARC ? "ok" : "warn"),
        dom.badge(summary.hasCAA ? `${recordCount("CAA")} CAA` : "No CAA", summary.hasCAA ? "ok" : "warn"),
        dom.badge(summary.hasDNSSEC ? "DNSSEC signal" : "No DNSSEC", summary.hasDNSSEC ? "ok" : "warn"),
      ],
    });
  }

  function hasCloudflareNameservers(summary) {
    return Boolean(summary && summary.nameservers && summary.nameservers.some((name) => String(name).toLowerCase().includes("cloudflare.com")));
  }

  function hasCloudflareServerSignal(headers) {
    const server = headerValue(headers || {}, "server").toLowerCase();
    return server.includes("cloudflare") || Boolean(headerValue(headers || {}, "cf-ray")) || Boolean(headerValue(headers || {}, "cf-cache-status"));
  }

  function hasCloudflareSignal() {
    const summary = state.dnsAnalysis && state.dnsAnalysis.summary ? state.dnsAnalysis.summary : {};
    const headers = state.report && state.report.network ? state.report.network.finalHeaders || {} : {};
    return hasCloudflareNameservers(summary) || hasCloudflareServerSignal(headers);
  }

  function cloudflareNotice() {
    if (!hasCloudflareSignal()) {
      return null;
    }

    return dom.el("div", {
      className: "notice",
      text: "Cloudflare detected. DNS, server, and IP values may point to Cloudflare proxy or edge infrastructure instead of the origin host.",
    });
  }

  function renderRecordValue(record, answer) {
    if (record && (record.recordType === "A" || record.recordType === "AAAA")) {
      return dom.el("button", {
        className: "value copyable-value mono",
        text: answer.data,
        attrs: {
          type: "button",
          "data-copy-value": answer.data,
          "data-tooltip": "Click to copy",
          "aria-label": `Copy ${record.recordType} value`,
        },
      });
    }

    return dom.el("div", { className: "value mono", text: answer.data });
  }

  function renderRecordList(record) {
    const answers = record && record.answers ? record.answers : [];

    if (!answers.length) {
      return dom.empty(record && record.error ? record.error : "No answers returned.");
    }

    return dom.el("div", {
      className: "record-list",
      children: answers.map((answer) =>
        dom.el("div", {
          className: "record-item",
          children: [
            dom.el("div", {
              className: "record-data",
              children: [
                renderRecordValue(record, answer),
                dom.el("div", { className: "record-meta", text: `${answer.name} | ${answer.type} | TTL ${answer.ttl}` }),
              ],
            }),
          ],
        }),
      ),
    });
  }

  function renderDnsOverviewPanel() {
    const analysis = state.dnsAnalysis;

    if (!analysis) {
      return dom.panel("DNS Info", [dom.metric("Status", "Loading DNS analysis.")], "full");
    }

    if (analysis.error) {
      return dom.panel("DNS Info", [dom.metric("Domain", analysis.domain || getActiveHostname(), "mono"), dom.metric("Status", analysis.error)], "full");
    }

    const summary = analysis.summary || {};
    return dom.el("section", {
      className: "panel full",
      children: [
        dom.el("h3", { text: "DNS Info" }),
        renderDnsStatusRow(summary),
        cloudflareNotice(),
        dom.el("div", {
          className: "dns-overview-list",
          children: [
            dom.copyMetric("Domain", analysis.domain, "mono"),
            dom.copyMetric("A", dnsSummaryValue("A"), "mono"),
            dom.copyMetric("AAAA", dnsSummaryValue("AAAA", "Not found"), "mono"),
            dom.metric("Nameservers", summary.nameservers && summary.nameservers.length ? summary.nameservers.join(", ") : "Not found", "mono"),
          ],
        }),
      ],
    });
  }

  function renderDnsAnalysisPanel(target, options) {
    const panelTarget = target || nodes.dnsInfoPanel;
    const config = options || {};
    const analysis = state.dnsAnalysis;

    dom.clear(panelTarget);

    if (!analysis) {
      panelTarget.appendChild(dom.empty("Loading DNS analysis for the current domain."));
      return;
    }

    if (analysis.error) {
      panelTarget.appendChild(dom.panel("DNS Info", [dom.copyMetric("Domain", analysis.domain || getActiveHostname(), "mono"), dom.metric("Status", analysis.error)]));
      return;
    }

    const summary = analysis.summary || {};
    const records = analysis.records || [];
    const priority = ["A", "AAAA", "CNAME", "MX", "NS", "TXT", "DMARC", "CAA", "SOA", "DS", "DNSKEY", "PTR"];
    const order = (recordType) => {
      const index = priority.indexOf(recordType);
      return index === -1 ? 999 : index;
    };
    const sortedRecords = records.slice().sort((a, b) => order(a.recordType) - order(b.recordType));
    const stack = dom.el("div", { className: "stack" });

    stack.appendChild(
      dom.el("section", {
        className: "panel",
        children: [
          dom.el("h3", { text: "Domain Summary" }),
          renderDnsStatusRow(summary),
          cloudflareNotice(),
          dom.el("div", {
            className: "dns-summary-grid",
            children: [
              dom.copyMetric("Domain", analysis.domain, "mono"),
              dom.copyMetric("A", dnsSummaryValue("A"), "mono"),
              dom.copyMetric("AAAA", dnsSummaryValue("AAAA", "Not found"), "mono"),
              dom.metric("Nameservers", summary.nameservers && summary.nameservers.length ? summary.nameservers.join(", ") : "Not found", "mono"),
              dom.metric("Mail exchangers", summary.mailExchangers && summary.mailExchangers.length ? summary.mailExchangers.join(", ") : "Not found", "mono"),
              dom.metric("SPF", summary.hasSPF ? matchingRecordData("TXT", (value) => value.toLowerCase().includes("v=spf1")) : "Not found", "mono"),
              dom.metric("DMARC", summary.hasDMARC ? firstRecordData("DMARC") : "Not found", "mono"),
              dom.metric("CAA", dnsSummaryValue("CAA", "Not found"), "mono"),
            ],
          }),
        ],
      }),
    );

    stack.appendChild(
      dom.el("div", {
        className: ["dns-record-grid", config.compact ? "compact" : ""].join(" ").trim(),
        children: sortedRecords.map((record) =>
          dom.el("section", {
            className: "panel",
            children: [dom.el("h3", { text: record.recordType }), renderRecordList(record)],
          }),
        ),
      }),
    );

    panelTarget.appendChild(stack);
  }

  function renderCurrentIpOverviewPanel() {
    const report = state.clientIpReport || {};

    if (!report.configured) {
      return dom.panel("Your IP Info", [dom.metric("Status", "Add an IPinfo Lite token in Settings to enable client IP details.")], "full");
    }

    if (report.error) {
      return dom.panel("Your IP Info", [dom.metric("Status", report.error)], "full");
    }

    const data = report.data || {};
    if (!Object.keys(data).length) {
      return dom.panel("Your IP Info", [dom.metric("Status", "Loading client IP details.")], "full");
    }

    return dom.panel(
      "Your IP Info",
      [
        dom.copyMetric("IP", data.ip, "mono"),
        dom.copyMetric("ASN", data.asn, "mono"),
        dom.metric("Network", data.as_name || data.org),
        dom.metric("Location", formatIpLocation(data)),
        dom.metric("Timezone", data.timezone),
      ],
      "full",
    );
  }

  function renderOverview() {
    const report = state.report;
    const page = report.page || {};
    const network = report.network || {};
    const headers = network.finalHeaders || {};
    const seoScore = calculateSeoScore(page);
    const securityScore = calculateSecurityScore(headers);
    const dnsScore = calculateDnsScore();
    const scoreCards = [
      isHttpErrorPage()
        ? infoCard("HTTP", network.finalStatus || "Error", "Error response", "bad")
        : scoreCard("SEO", seoScore.score, seoScore.detail),
      scoreCard("Security Headers", securityScore.score, securityScore.detail),
      scoreCard("DNS", dnsScore.score, dnsScore.detail),
    ];

    dom.clear(nodes.overviewGrid);
    nodes.overviewGrid.className = "panel-grid overview-grid";
    nodes.overviewGrid.appendChild(
      dom.el("section", {
        className: "panel full",
        children: [
          dom.el("h3", { text: "Snapshot Scores" }),
          dom.el("div", {
            className: "score-grid",
            children: scoreCards,
          }),
        ],
      }),
    );
    nodes.overviewGrid.appendChild(renderDnsOverviewPanel());
    nodes.overviewGrid.appendChild(renderCurrentIpOverviewPanel());
    nodes.overviewGrid.appendChild(
      dom.panel(
        "Network",
        [
          dom.metric("Final status", formatStatus(network.finalStatus)),
          dom.metric("Redirects", network.redirectCount),
          dom.metric("Request time", formatMs(network.totalDurationMs)),
          dom.copyMetric("Server IP", network.siteIp || "Not captured", "mono"),
          dom.metric("Server", headerValue(headers, "server") || "Not sent"),
        ],
        "full",
      ),
    );
    nodes.overviewGrid.appendChild(
      dom.panel(
        "Active Page",
        [
          dom.metric("Title", page.title || report.tab.title),
          dom.metric("URL", network.finalUrl || report.tab.url, "mono"),
          dom.metric("Host", page.hostname || getActiveHostname(), "mono"),
        ],
        "full",
      ),
    );
    if (!isHttpErrorPage()) {
      nodes.overviewGrid.appendChild(
        dom.panel(
          "Page Health Snapshot",
          [
            dom.metric("Title length", page.titleLength || 0),
            dom.metric("Description length", page.descriptionLength || 0),
            dom.metric("Viewport", page.hasViewport ? "Present" : "Missing"),
            dom.metric("Canonical", page.canonicalStatus || "Not available"),
            dom.metric("Images missing alt", page.counts ? page.counts.imagesWithoutAlt : 0),
          ],
          "full",
        ),
      );
    }

    if (report.pageError) {
      nodes.overviewGrid.appendChild(dom.panel("Page Analysis", [dom.metric("Status", report.pageError)], "full"));
    }
  }

  function qualityBadge(label, isOk) {
    return dom.badge(label, isOk ? "ok" : "warn");
  }

  function renderHealth() {
    const page = (state.report && state.report.page) || {};
    const network = (state.report && state.report.network) || {};

    dom.clear(nodes.healthPanel);

    if (!state.report || !page.url) {
      nodes.healthPanel.appendChild(dom.empty("Page details are not available for this tab."));
      return;
    }

    const summary = dom.el("div", {
      className: "status-row",
      children: [
        dom.badge(`HTTP ${formatStatus(network.finalStatus)}`, statusKind(network.finalStatus)),
        qualityBadge(page.hasViewport ? "Viewport present" : "Viewport missing", page.hasViewport),
        qualityBadge(page.noindex ? "Noindex" : "Index allowed", !page.noindex),
        qualityBadge(page.nofollow ? "Nofollow" : "Follow allowed", !page.nofollow),
      ],
    });

    nodes.healthPanel.appendChild(summary);
    nodes.healthPanel.appendChild(
      dom.panel("Metadata", [
        dom.metric("Title", page.title),
        dom.metric("Title length", page.titleLength),
        dom.metric("Description", page.description),
        dom.metric("Description length", page.descriptionLength),
        dom.metric("Viewport", page.viewport || "Missing"),
        dom.metric("Language", page.language || "Not declared"),
      ]),
    );
    nodes.healthPanel.appendChild(
      dom.panel("Crawl Signals", [
        dom.metric("Canonical", page.canonical || "Missing", "mono"),
        dom.metric("Canonical status", page.canonicalStatus),
        dom.metric("Robots meta", page.robots || "Not declared"),
        dom.metric("Robots.txt captured", network.robotsAvailable ? `${network.robotsLength} characters` : "No"),
      ]),
    );
    nodes.healthPanel.appendChild(
      dom.panel("Page Counts", [
        dom.metric("H1", page.counts.h1),
        dom.metric("H2", page.counts.h2),
        dom.metric("H3-H6", page.counts.h3 + page.counts.h4 + page.counts.h5 + page.counts.h6),
        dom.metric("Paragraphs", page.counts.p),
        dom.metric("Links", page.counts.links),
        dom.metric("Internal links", page.counts.internalLinks),
        dom.metric("External links", page.counts.externalLinks),
        dom.metric("NoFollow links", page.counts.nofollowLinks),
        dom.metric("Images", page.counts.images),
        dom.metric("Images without alt", page.counts.imagesWithoutAlt),
      ]),
    );
  }

  function sampleRows(rows, emptyLabel) {
    return rows && rows.length ? rows : [{ text: emptyLabel, url: "", rel: "", follow: "" }];
  }

  function renderHeadingTable(title, rows) {
    return dom.el("section", {
      className: "panel",
      children: [
        dom.el("h3", { text: title }),
        rows.length
          ? dom.table(
              [
                { key: "index", label: "#" },
                { key: "level", label: "Level" },
                { key: "text", label: "Text" },
              ],
              rows,
            )
          : dom.empty("No headings found."),
      ],
    });
  }

  function renderDetails() {
    const page = state.report && state.report.page ? state.report.page : {};
    const details = page.details || {};
    const linkDetails = details.links || {};
    const imageDetails = details.images || {};
    const structured = details.structuredData || {};

    dom.clear(nodes.detailsPanel);

    if (isHttpErrorPage()) {
      nodes.detailsPanel.appendChild(dom.empty("Page content analysis is skipped for HTTP error responses."));
      return;
    }

    if (!state.report || !page.url) {
      nodes.detailsPanel.appendChild(dom.empty("SEO details are not available for this tab."));
      return;
    }

    const stack = dom.el("div", { className: "stack" });
    stack.appendChild(
      dom.panel("Link And Image Summary", [
        dom.metric("Total links", linkDetails.total || 0),
        dom.metric("Internal links", linkDetails.internal || 0),
        dom.metric("External links", linkDetails.external || 0),
        dom.metric("NoFollow links", linkDetails.nofollow || 0),
        dom.metric("Images", imageDetails.total || 0),
        dom.metric("Missing alt text", imageDetails.missingAltCount || 0),
      ]),
    );

    stack.appendChild(
      renderHeadingTable(
        "Heading Text",
        ["h1", "h2", "h3", "h4", "h5", "h6"].flatMap((level) => (details.headings && details.headings[level] ? details.headings[level] : [])),
      ),
    );

    stack.appendChild(
      dom.el("section", {
        className: "panel",
        children: [
          dom.el("h3", { text: "Top Visible Terms" }),
          details.topTerms && details.topTerms.length
            ? dom.table(
                [
                  { key: "term", label: "Term" },
                  { key: "count", label: "Count" },
                ],
                details.topTerms,
              )
            : dom.empty("No visible terms found."),
        ],
      }),
    );

    stack.appendChild(
      dom.el("section", {
        className: "panel",
        children: [
          dom.el("h3", { text: "External Link Samples" }),
          dom.table(
            [
              { key: "text", label: "Anchor" },
              { key: "url", label: "URL", className: "mono" },
              { key: "rel", label: "Rel" },
              { key: "follow", label: "Follow" },
            ],
            sampleRows(linkDetails.externalSamples, "No external links found."),
          ),
        ],
      }),
    );

    stack.appendChild(
      dom.el("section", {
        className: "panel",
        children: [
          dom.el("h3", { text: "Internal Link Samples" }),
          dom.table(
            [
              { key: "text", label: "Anchor" },
              { key: "url", label: "URL", className: "mono" },
              { key: "rel", label: "Rel" },
              { key: "follow", label: "Follow" },
            ],
            sampleRows(linkDetails.internalSamples, "No internal links found."),
          ),
        ],
      }),
    );

    stack.appendChild(
      dom.el("section", {
        className: "panel",
        children: [
          dom.el("h3", { text: "Images Missing Alt Text" }),
          imageDetails.missingAlt && imageDetails.missingAlt.length
            ? dom.table(
                [
                  { key: "index", label: "#" },
                  { key: "src", label: "Source", className: "mono" },
                ],
                imageDetails.missingAlt,
              )
            : dom.empty("No missing alt text found."),
        ],
      }),
    );

    stack.appendChild(
      dom.panel("Structured Data", [
        dom.metric("JSON-LD blocks", structured.jsonLdCount || 0),
        dom.metric("JSON-LD types", structured.jsonLdTypes && structured.jsonLdTypes.length ? structured.jsonLdTypes.join(", ") : "Not found"),
        dom.metric("Microdata items", structured.microdataCount || 0),
        dom.metric("RDFa items", structured.rdfaCount || 0),
      ]),
    );

    stack.appendChild(
      dom.el("section", {
        className: "panel",
        children: [
          dom.el("h3", { text: "Open Graph Metadata" }),
          details.openGraph && details.openGraph.length
            ? dom.table(
                [
                  { key: "name", label: "Name", className: "mono" },
                  { key: "value", label: "Value" },
                ],
                details.openGraph,
              )
            : dom.empty("No Open Graph tags found."),
        ],
      }),
    );

    stack.appendChild(
      dom.el("section", {
        className: "panel",
        children: [
          dom.el("h3", { text: "Twitter Card Metadata" }),
          details.twitter && details.twitter.length
            ? dom.table(
                [
                  { key: "name", label: "Name", className: "mono" },
                  { key: "value", label: "Value" },
                ],
                details.twitter,
              )
            : dom.empty("No Twitter card tags found."),
        ],
      }),
    );

    nodes.detailsPanel.appendChild(stack);
  }

  function headerValue(headers, name) {
    return headers[String(name).toLowerCase()] || "";
  }

  function renderHeaderPanel(title, headers, names) {
    const rows = names.map((name) => dom.metric(name, headerValue(headers, name) || "Not sent", "mono"));
    return dom.panel(title, rows);
  }

  function renderServer() {
    const network = state.report && state.report.network ? state.report.network : {};
    const headers = network.finalHeaders || {};
    const headerRows = network.finalHeaderRows || [];

    dom.clear(nodes.serverPanel);

    if (!state.report || !network.finalStatus) {
      nodes.serverPanel.appendChild(dom.empty("Server details are not available yet. Refresh the page and reopen SiteLens if needed."));
      return;
    }

    const stack = dom.el("div", { className: "stack" });
    const notice = cloudflareNotice();

    if (notice) {
      stack.appendChild(notice);
    }

    stack.appendChild(
      dom.panel("Connection", [
        dom.metric("Final URL", network.finalUrl, "mono"),
        dom.copyMetric("IP", network.siteIp || "Not captured", "mono"),
        dom.metric("Status", network.statusLine || network.finalStatus),
        dom.metric("Method", network.method || "GET"),
        dom.metric("Request time", formatMs(network.totalDurationMs)),
      ]),
    );
    stack.appendChild(
      renderHeaderPanel("Server Headers", headers, [
        "server",
        "date",
        "content-type",
        "content-encoding",
        "cache-control",
        "vary",
        "etag",
        "last-modified",
        "expires",
        "link",
      ]),
    );
    stack.appendChild(
      renderHeaderPanel("Security Headers", headers, [
        "strict-transport-security",
        "content-security-policy",
        "x-frame-options",
        "referrer-policy",
        "permissions-policy",
        "x-content-type-options",
      ]),
    );
    stack.appendChild(
      renderHeaderPanel("CDN And Proxy Hints", headers, [
        "cf-ray",
        "cf-cache-status",
        "x-cache",
        "x-served-by",
        "via",
        "x-vercel-id",
        "x-firefox-spdy",
        "x-firefox-early-data",
      ]),
    );

    if (headerRows.length) {
      stack.appendChild(
        dom.el("section", {
          className: "panel",
          children: [
            dom.el("h3", { text: "All Response Headers" }),
            dom.table(
              [
                { key: "name", label: "Header", className: "mono" },
                { key: "value", label: "Value", className: "mono" },
              ],
              headerRows,
            ),
          ],
        }),
      );
    }

    nodes.serverPanel.appendChild(stack);
  }

  function renderRedirects() {
    const navigation = state.report && state.report.network ? state.report.network.navigation : [];

    dom.clear(nodes.redirectsPanel);

    if (!navigation || !navigation.length) {
      nodes.redirectsPanel.appendChild(dom.empty("No main-frame redirect trace has been captured yet. Refresh the page and reopen SiteLens if needed."));
      return;
    }

    nodes.redirectsPanel.appendChild(
      dom.table(
        [
          { key: "statusCode", label: "Status" },
          { key: "durationMs", label: "Time" },
          { key: "url", label: "URL", className: "mono" },
          { key: "redirectUrl", label: "Redirect To", className: "mono" },
          { key: "ip", label: "IP", className: "mono" },
        ],
        navigation.map((entry) => ({
          statusCode: entry.statusCode || "0",
          durationMs: formatMs(entry.durationMs),
          url: entry.url,
          redirectUrl: entry.redirectUrl || "Final response",
          ip: entry.ip || "Not captured",
        })),
      ),
    );
  }

  function renderIp() {
    dom.clear(nodes.ipPanel);

    if (!state.clientIpReport && !state.serverIpReport) {
      nodes.ipPanel.appendChild(dom.empty("Loading IP intelligence."));
      return;
    }

    if ((state.clientIpReport && !state.clientIpReport.configured) || (state.serverIpReport && !state.serverIpReport.configured)) {
      nodes.ipPanel.appendChild(dom.empty("Add an IPinfo Lite token in Settings to enable IP and ASN fields."));
      return;
    }

    const stack = dom.el("div", { className: "stack" });
    const serverData = state.serverIpReport && state.serverIpReport.data ? state.serverIpReport.data : {};
    const clientData = state.clientIpReport && state.clientIpReport.data ? state.clientIpReport.data : {};

    if (state.serverIpReport && state.serverIpReport.error) {
      stack.appendChild(dom.panel("Domain Server IP", [dom.metric("Status", state.serverIpReport.error)]));
    }

    if (Object.keys(serverData).length) {
      stack.appendChild(renderIpPanel("Domain Server IP", serverData));
    } else if (!state.serverIpReport || !state.serverIpReport.error) {
      stack.appendChild(dom.panel("Domain Server IP", [dom.metric("Status", "Server IP not captured yet.")]));
    }

    if (state.clientIpReport && state.clientIpReport.error) {
      stack.appendChild(dom.panel("Your Client IP", [dom.metric("Status", state.clientIpReport.error)]));
    }

    if (Object.keys(clientData).length) {
      stack.appendChild(renderIpPanel("Your Client IP", clientData));
    }

    nodes.ipPanel.appendChild(stack);
  }

  function renderIpPanel(title, data) {
    return dom.panel(title, [
      dom.copyMetric("IP", data.ip, "mono"),
      dom.copyMetric("ASN", data.asn, "mono"),
      dom.metric("Network", data.as_name || data.org),
      dom.copyMetric("Domain", data.as_domain, "mono"),
      dom.metric("Country", data.country || data.country_name),
      dom.metric("Region", data.region || data.region_name),
      dom.metric("City", data.city),
      dom.metric("Postal", data.postal),
      dom.metric("Timezone", data.timezone),
      dom.metric("Continent", data.continent),
    ]);
  }

  function renderDnsResult(result) {
    dom.clear(nodes.dnsPanel);

    const answers = result.Answer || [];
    if (!answers.length) {
      nodes.dnsPanel.appendChild(dom.empty("No DNS answers returned."));
      return;
    }

    nodes.dnsPanel.appendChild(
      dom.table(
        [
          { key: "name", label: "Name", className: "mono" },
          { key: "type", label: "Type" },
          { key: "ttl", label: "TTL" },
          { key: "data", label: "Data", className: "mono" },
        ],
        answers.map((answer) => ({
          name: answer.name,
          type: answer.type,
          ttl: answer.TTL,
          data: answer.data,
        })),
      ),
    );
  }

  function renderDnsAnalysis(result) {
    state.dnsAnalysis = result;
    renderDnsAnalysisPanel(nodes.dnsPanel);
    renderDnsAnalysisPanel(nodes.dnsInfoPanel);
    renderOverview();
  }

  async function loadDnsSummary() {
    const domain = getActiveHostname();

    if (!domain) {
      state.dnsAnalysis = {
        domain: "",
        summary: {},
        records: [],
        error: "DNS analysis is available only on pages with a hostname.",
      };
      renderDnsAnalysisPanel(nodes.dnsInfoPanel);
      renderOverview();
      return;
    }

    try {
      state.dnsAnalysis = await message({ type: "analyzeDns", name: domain });
    } catch (error) {
      state.dnsAnalysis = {
        domain,
        summary: {},
        records: [],
        error: error.message,
      };
    }

    renderDnsAnalysisPanel(nodes.dnsInfoPanel);
    renderOverview();
  }

  async function refreshDnsInfo() {
    dom.clear(nodes.dnsInfoPanel);
    nodes.dnsInfoPanel.appendChild(dom.empty("Refreshing DNS analysis for the current domain."));
    await loadDnsSummary();
  }

  function exportFilename(extension) {
    const host = getActiveHostname() || "site";
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    return `sitelens-${host}-${stamp}.${extension}`;
  }

  function exportPayload() {
    return {
      exportedAt: new Date().toISOString(),
      extension: {
        name: state.manifest.name,
        version: state.manifest.version,
      },
      report: state.report,
      dnsAnalysis: state.dnsAnalysis,
      ip: {
        server: state.serverIpReport,
        client: state.clientIpReport,
      },
    };
  }

  function downloadText(filename, mimeType, content) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function csvEscape(value) {
    return `"${String(value === undefined || value === null ? "" : value).replace(/"/g, '""')}"`;
  }

  function exportCsvRows() {
    const report = state.report || {};
    const page = report.page || {};
    const network = report.network || {};
    const dns = state.dnsAnalysis && state.dnsAnalysis.summary ? state.dnsAnalysis.summary : {};
    const seoScore = calculateSeoScore(page);
    const securityScore = calculateSecurityScore(network.finalHeaders || {});
    const dnsScore = calculateDnsScore();
    const rows = [
      ["metric", "value"],
      ["url", network.finalUrl || (report.tab ? report.tab.url : "") || ""],
      ["host", page.hostname || getActiveHostname()],
      ["http_status", network.finalStatus || ""],
      ["server_ip", network.siteIp || ""],
      ["request_time_ms", network.totalDurationMs || ""],
      ["redirect_count", network.redirectCount || 0],
      ["seo_score", seoScore.score],
      ["security_score", securityScore.score],
      ["dns_score", dnsScore.score],
      ["title_length", page.titleLength || 0],
      ["description_length", page.descriptionLength || 0],
      ["h1_count", page.counts ? page.counts.h1 : 0],
      ["links", page.counts ? page.counts.links : 0],
      ["internal_links", page.counts ? page.counts.internalLinks : 0],
      ["external_links", page.counts ? page.counts.externalLinks : 0],
      ["images", page.counts ? page.counts.images : 0],
      ["images_without_alt", page.counts ? page.counts.imagesWithoutAlt : 0],
      ["dns_a", dns.hasA ? "present" : "missing"],
      ["dns_mx", dns.hasMX ? "present" : "missing"],
      ["dns_spf", dns.hasSPF ? "present" : "missing"],
      ["dns_dmarc", dns.hasDMARC ? "present" : "missing"],
      ["dns_caa", dns.hasCAA ? "present" : "missing"],
      ["dns_dnssec", dns.hasDNSSEC ? "present" : "missing"],
    ];

    return rows.map((row) => row.map(csvEscape).join(",")).join("\n");
  }

  async function loadIpIntel() {
    const ip = state.report && state.report.network ? state.report.network.siteIp : "";
    const safeLookup = (payload) =>
      message(payload).catch((error) => ({
        configured: true,
        data: null,
        error: error.message,
      }));
    const serverLookup = ip ? safeLookup({ type: "lookupIp", ip }) : Promise.resolve({ configured: true, data: null });
    const clientLookup = safeLookup({ type: "lookupIp", ip: "" });
    const results = await Promise.all([serverLookup, clientLookup]);
    state.serverIpReport = results[0];
    state.clientIpReport = results[1];
    renderIp();
    if (state.report) {
      renderOverview();
    }
  }

  async function loadReport() {
    state.tab = await getActiveTab();

    if (!state.tab) {
      setStatusPill(0);
      dom.clear(nodes.overviewGrid);
      nodes.overviewGrid.appendChild(dom.empty("No active tab is available."));
      return;
    }

    state.report = await message({ type: "getTabReport", tab: state.tab });
    setStatusPill(state.report.network.finalStatus);
    nodes.dnsName.value = getActiveHostname();
    updateSeoVisibility();
    renderOverview();
    renderHealth();
    renderDetails();
    renderServer();
    renderRedirects();
    await restoreViewState();
    await Promise.all([loadDnsSummary(), loadIpIntel()]);
  }

  function switchView(viewName, persist) {
    for (const button of document.querySelectorAll(".nav-button")) {
      button.classList.toggle("active", button.dataset.view === viewName);
    }

    for (const view of document.querySelectorAll(".view")) {
      view.classList.toggle("active", view.id === `view-${viewName}`);
    }

    if (nodes.content) {
      nodes.content.scrollTop = 0;
    }

    if (persist !== false) {
      saveViewState(viewName);
    }
  }

  function bindNavigation() {
    for (const button of document.querySelectorAll(".nav-button")) {
      button.addEventListener("click", () => switchView(button.dataset.view));
    }
  }

  function bindDnsForm() {
    nodes.dnsForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      dom.clear(nodes.dnsPanel);
      nodes.dnsPanel.appendChild(dom.empty("Looking up DNS records."));

      try {
        const result = await message({
          type: "resolveDns",
          name: nodes.dnsName.value,
          recordType: nodes.dnsType.value,
        });
        renderDnsResult(result);
      } catch (error) {
        dom.clear(nodes.dnsPanel);
        nodes.dnsPanel.appendChild(dom.empty(error.message));
      }
    });

    nodes.useCurrentDomain.addEventListener("click", () => {
      nodes.dnsName.value = getActiveHostname();
      nodes.dnsName.focus();
    });

    nodes.analyzeDns.addEventListener("click", async () => {
      dom.clear(nodes.dnsPanel);
      nodes.dnsPanel.appendChild(dom.empty("Analyzing DNS records."));

      try {
        const result = await message({
          type: "analyzeDns",
          name: nodes.dnsName.value,
        });
        renderDnsAnalysis(result);
      } catch (error) {
        dom.clear(nodes.dnsPanel);
        nodes.dnsPanel.appendChild(dom.empty(error.message));
      }
    });
  }

  function bindSettings() {
    nodes.settingsForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const token = nodes.tokenInput.value.trim();
      await message({ type: "saveIpinfoToken", token });
      nodes.tokenInput.value = "";
      nodes.settingsStatus.textContent = token ? "IPinfo token saved." : "IPinfo token cleared.";
      await loadIpIntel();
    });

    nodes.deleteCookies.addEventListener("click", async () => {
      const origin = getActiveOrigin();

      if (!origin) {
        nodes.settingsStatus.textContent = "Cookie deletion is only available on HTTP and HTTPS pages.";
        return;
      }

      try {
        const granted = await api.permissions.request({
          permissions: ["cookies"],
          origins: [`${origin}/*`],
        });

        if (!granted) {
          nodes.settingsStatus.textContent = "Cookie permission was not granted.";
          return;
        }

        const result = await message({ type: "deleteCookiesForOrigin", originUrl: origin });
        nodes.settingsStatus.textContent = `Removed ${result.removed} cookie${result.removed === 1 ? "" : "s"} for this site.`;
      } catch (error) {
        nodes.settingsStatus.textContent = error.message;
      }
    });
  }

  function bindOverviewActions() {
    nodes.refreshReport.addEventListener("click", async () => {
      dom.clear(nodes.overviewGrid);
      nodes.overviewGrid.appendChild(dom.empty("Refreshing SiteLens report."));
      await loadReport();
    });

    nodes.exportJson.addEventListener("click", () => {
      downloadText(exportFilename("json"), "application/json", JSON.stringify(exportPayload(), null, 2));
    });

    nodes.exportCsv.addEventListener("click", () => {
      downloadText(exportFilename("csv"), "text/csv", exportCsvRows());
    });

    nodes.refreshDnsInfo.addEventListener("click", async () => {
      await refreshDnsInfo();
    });
  }

  function bindCopyActions() {
    document.addEventListener("click", (event) => {
      const button = event.target.closest("[data-copy-value]");
      if (!button) {
        return;
      }
      copyText(button.getAttribute("data-copy-value"), button);
    });
  }

  async function init() {
    bindNavigation();
    bindDnsForm();
    bindSettings();
    bindOverviewActions();
    bindCopyActions();

    try {
      await loadReport();
    } catch (error) {
      setStatusPill(0);
      dom.clear(nodes.overviewGrid);
      nodes.overviewGrid.appendChild(dom.empty(error.message));
    }
  }

  init();
})();
