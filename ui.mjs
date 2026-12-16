export function escape(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

export function dateLabel(date) {
  return new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium" }).format(new Date(date));
}

export function heading(title, description = "", extra = "") {
  return `<header class="page-heading"><div><h1 tabindex="-1">${escape(title)}</h1>${description ? `<p>${escape(description)}</p>` : ""}</div>${extra}</header>`;
}

export function button(label, action, options = {}) {
  const { id = "", className = "primary", extra = "" } = options;
  return `<button type="button" class="button ${className}" data-action="${action}" ${id ? `data-id="${escape(id)}"` : ""} ${extra}>${escape(label)}</button>`;
}

export function lessonLink(lesson) {
  return "#lekcja/" + lesson.id;
}

export function backLink(href, label) {
  return `<a class="back" href="${href}"><span aria-hidden="true">←</span> ${label}</a>`;
}

export function empty(title, text, action = "") {
  return `<div class="empty"><h2>${escape(title)}</h2><p>${escape(text)}</p>${action}</div>`;
}

export function field(label, name, value, max, options = {}) {
  const { optional = false, lines = 0, placeholder = "" } = options;
  const attributes = `name="${name}" maxlength="${max}" ${optional ? "" : "required"} placeholder="${escape(placeholder)}"`;
  return `<label class="field"><span>${label}</span>${lines
    ? `<textarea ${attributes} rows="${lines}">${escape(value)}</textarea>`
    : `<input ${attributes} value="${escape(value)}">`}</label>`;
}

