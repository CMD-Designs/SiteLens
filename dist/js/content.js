(function () {
  const stopWords = new Set([
    "about",
    "after",
    "again",
    "also",
    "and",
    "are",
    "because",
    "been",
    "but",
    "can",
    "for",
    "from",
    "have",
    "how",
    "into",
    "more",
    "not",
    "our",
    "that",
    "the",
    "their",
    "there",
    "this",
    "to",
    "was",
    "were",
    "what",
    "when",
    "where",
    "who",
    "will",
    "with",
    "you",
    "your",
  ]);

  function getMeta(name) {
    const selector = [
      `meta[name="${name}"]`,
      `meta[property="${name}"]`,
      `meta[name="${name.toLowerCase()}"]`,
      `meta[property="${name.toLowerCase()}"]`,
    ].join(",");
    const node = document.querySelector(selector);
    return node ? node.getAttribute("content") || "" : "";
  }

  function getCanonical() {
    const node = document.querySelector('link[rel~="canonical"]');
    return node ? node.href || node.getAttribute("href") || "" : "";
  }

  function canonicalStatus(canonical, pageUrl) {
    if (!canonical) {
      return "Missing";
    }

    try {
      const current = new URL(pageUrl);
      const target = new URL(canonical, pageUrl);
      current.hash = "";
      target.hash = "";
      return current.href === target.href ? "Self canonical" : "Different canonical";
    } catch (error) {
      return "Invalid canonical";
    }
  }

  function count(selector) {
    return document.querySelectorAll(selector).length;
  }

  function cleanText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function truncate(value, limit) {
    const text = cleanText(value);
    return text.length > limit ? `${text.slice(0, limit - 1)}...` : text;
  }

  function headingDetails() {
    const details = {};

    for (const tag of ["h1", "h2", "h3", "h4", "h5", "h6"]) {
      details[tag] = Array.from(document.querySelectorAll(tag))
        .slice(0, 20)
        .map((node, index) => ({
          level: tag.toUpperCase(),
          index: index + 1,
          text: truncate(node.textContent, 180),
        }));
    }

    return details;
  }

  function linkDetails() {
    const links = Array.from(document.querySelectorAll("a[href]"));
    let internal = 0;
    let external = 0;
    let nofollow = 0;
    const internalSamples = [];
    const externalSamples = [];

    for (const link of links) {
      let url;

      try {
        url = new URL(link.href, location.href);
      } catch (error) {
        continue;
      }

      const rel = link.getAttribute("rel") || "";
      const row = {
        text: truncate(link.textContent || link.getAttribute("aria-label") || link.href, 90),
        url: truncate(url.href, 140),
        rel: rel || "none",
        follow: rel.toLowerCase().includes("nofollow") ? "NoFollow" : "DoFollow",
      };

      if (row.follow === "NoFollow") {
        nofollow += 1;
      }

      if (url.origin === location.origin) {
        internal += 1;
        if (internalSamples.length < 12) {
          internalSamples.push(row);
        }
      } else {
        external += 1;
        if (externalSamples.length < 12) {
          externalSamples.push(row);
        }
      }
    }

    return {
      total: links.length,
      internal,
      external,
      nofollow,
      internalSamples,
      externalSamples,
    };
  }

  function imageDetails() {
    const images = Array.from(document.querySelectorAll("img"));
    const missingAlt = images
      .filter((image) => !cleanText(image.getAttribute("alt")))
      .slice(0, 20)
      .map((image, index) => ({
        index: index + 1,
        src: truncate(image.currentSrc || image.src || image.getAttribute("src") || "Inline image", 140),
      }));

    return {
      total: images.length,
      missingAltCount: images.filter((image) => !cleanText(image.getAttribute("alt"))).length,
      missingAlt,
    };
  }

  function topTerms() {
    const text = cleanText(document.body ? document.body.innerText : "");
    const counts = new Map();
    const words = text.toLowerCase().match(/[a-z][a-z0-9'-]{2,}/g) || [];

    for (const word of words) {
      if (stopWords.has(word) || word.length < 3) {
        continue;
      }
      counts.set(word, (counts.get(word) || 0) + 1);
    }

    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 16)
      .map(([term, countValue]) => ({ term, count: countValue }));
  }

  function collectMetaPrefix(prefix) {
    const rows = [];
    const selector = `meta[property^="${prefix}"], meta[name^="${prefix}"]`;

    for (const node of document.querySelectorAll(selector)) {
      rows.push({
        name: node.getAttribute("property") || node.getAttribute("name") || "",
        value: truncate(node.getAttribute("content") || "", 220),
      });
    }

    return rows.slice(0, 24);
  }

  function structuredDataDetails() {
    const jsonLd = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
    const types = [];

    for (const node of jsonLd.slice(0, 12)) {
      try {
        const parsed = JSON.parse(node.textContent || "{}");
        const items = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of items) {
          if (item && item["@type"]) {
            types.push(Array.isArray(item["@type"]) ? item["@type"].join(", ") : String(item["@type"]));
          }
        }
      } catch (error) {
        types.push("Invalid JSON-LD");
      }
    }

    return {
      jsonLdCount: jsonLd.length,
      jsonLdTypes: types.slice(0, 12),
      microdataCount: count("[itemscope]"),
      rdfaCount: count("[typeof]"),
    };
  }

  function analyzePage() {
    const title = document.title || "";
    const description = getMeta("description");
    const robots = getMeta("robots");
    const robotsValue = robots.toLowerCase();
    const viewport = getMeta("viewport");
    const canonical = getCanonical();
    const headings = {
      h1: count("h1"),
      h2: count("h2"),
      h3: count("h3"),
      h4: count("h4"),
      h5: count("h5"),
      h6: count("h6"),
    };
    const links = linkDetails();
    const images = imageDetails();

    return {
      url: location.href,
      origin: location.origin,
      hostname: location.hostname,
      title,
      titleLength: title.length,
      description,
      descriptionLength: description.length,
      viewport,
      hasViewport: Boolean(viewport),
      canonical,
      canonicalStatus: canonicalStatus(canonical, location.href),
      robots,
      noindex: robotsValue.includes("noindex"),
      nofollow: robotsValue.includes("nofollow"),
      indexStatus: robotsValue.includes("noindex") ? "Noindex" : "Index allowed",
      followStatus: robotsValue.includes("nofollow") ? "Nofollow" : "Follow allowed",
      counts: {
        ...headings,
        p: count("p"),
        strong: count("strong"),
        em: count("em"),
        links: links.total,
        internalLinks: links.internal,
        externalLinks: links.external,
        nofollowLinks: links.nofollow,
        images: images.total,
        imagesWithoutAlt: images.missingAltCount,
      },
      details: {
        headings: headingDetails(),
        links,
        images,
        topTerms: topTerms(),
        openGraph: collectMetaPrefix("og:"),
        twitter: collectMetaPrefix("twitter:"),
        structuredData: structuredDataDetails(),
      },
      language: document.documentElement.lang || "",
    };
  }

  window.__sitelensAnalyzePage = analyzePage;
})();
