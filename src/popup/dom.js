(function () {
  function text(value) {
    return value === undefined || value === null || value === "" ? "Not available" : String(value);
  }

  function clear(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function el(tag, options) {
    const node = document.createElement(tag);
    const config = options || {};

    if (config.className) {
      node.className = config.className;
    }

    if (config.text !== undefined) {
      node.textContent = text(config.text);
    }

    if (config.attrs) {
      for (const [key, value] of Object.entries(config.attrs)) {
        node.setAttribute(key, value);
      }
    }

    if (config.children) {
      for (const child of config.children) {
        if (child) {
          node.appendChild(child);
        }
      }
    }

    return node;
  }

  function metric(label, value, extraClass) {
    return el("div", {
      className: "metric",
      children: [
        el("div", { className: "label", text: label }),
        el("div", { className: ["value", extraClass || ""].join(" ").trim(), text: value }),
      ],
    });
  }

  function copyMetric(label, value, extraClass) {
    const cleanValue = text(value);
    return el("div", {
      className: "metric",
      children: [
        el("div", { className: "label", text: label }),
        el("button", {
          className: ["value", "copyable-value", extraClass || ""].join(" ").trim(),
          text: cleanValue,
          attrs: {
            type: "button",
            "data-copy-value": cleanValue,
            "data-tooltip": "Click to copy",
            "aria-label": `Copy ${label}`,
          },
        }),
      ],
    });
  }

  function panel(title, rows, className) {
    const body = el("div");
    for (const row of rows) {
      body.appendChild(row);
    }

    return el("section", {
      className: ["panel", className || ""].join(" ").trim(),
      children: [el("h3", { text: title }), body],
    });
  }

  function badge(textValue, kind) {
    return el("span", {
      className: ["badge", kind || ""].join(" ").trim(),
      text: textValue,
    });
  }

  function empty(message) {
    return el("div", { className: "empty", text: message });
  }

  function table(columns, rows) {
    const tableNode = el("table", { className: "table" });
    const thead = el("thead");
    const headRow = el("tr");
    const tbody = el("tbody");

    for (const column of columns) {
      headRow.appendChild(el("th", { text: column.label }));
    }

    thead.appendChild(headRow);

    for (const row of rows) {
      const tr = el("tr");
      for (const column of columns) {
        tr.appendChild(el("td", { className: column.className || "", text: row[column.key] }));
      }
      tbody.appendChild(tr);
    }

    tableNode.appendChild(thead);
    tableNode.appendChild(tbody);
    return tableNode;
  }

  window.SiteLensDOM = {
    badge,
    clear,
    copyMetric,
    el,
    empty,
    metric,
    panel,
    table,
    text,
  };
})();
