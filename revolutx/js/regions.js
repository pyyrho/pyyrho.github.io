// Update only nodes that changed on the same screen. Real navigation still
// mounts a fresh view. Stable nodes keep focus, selection and scroll position.
function identity(node) {
  if (node.nodeType !== 1) return String(node.nodeType);
  const d = node.dataset;
  return (
    node.localName +
    "|" +
    (node.id ||
      d.message ||
      d.art ||
      d.planSymbol ||
      (d.act ? d.act + "/" + (d.id || "") : "") ||
      node.getAttribute("name") ||
      "")
  );
}
function merge(node, next) {
  if (node.nodeType !== 1) {
    if (node.nodeValue !== next.nodeValue) node.nodeValue = next.nodeValue;
    return;
  }
  if (node.id === "pet-studio" && node.dataset.bound && next.id === "pet-studio") return;
  if (node.id === "prompt") {
    if (node.value !== next.value) node.value = next.value;
    node.placeholder = next.placeholder;
    return;
  }
  if (
    node.classList.contains("rx-screen") &&
    next.classList.contains("rx-screen")
  )
    return;
  if (node.dataset.article && node.dataset.article === next.dataset.article &&
      node.dataset.title === next.dataset.title && node.firstChild) return;
  // Keep an explicitly opened preview when the parent chat updates.
  if (node.classList.contains("code-block") && next.classList.contains("code-block") &&
      node.querySelector(".vk-code") && next.querySelector(".vk-code") &&
      node.querySelector("pre")?.isEqualNode(next.querySelector("pre"))) return;
  if (node.dataset.rxView && node.dataset.rxView === next.dataset.rxView)
    return;
  // Preserve the live WebGL canvas, its drawing buffer and animation clock.
  if (node.classList.contains("sculpt") && next.classList.contains("sculpt"))
    return;
  if (
    node.dataset.planSymbol ||
    node.dataset.art ||
    (node.dataset.photo &&
      node.dataset.photo === next.dataset.photo &&
      node.querySelector("img")) ||
    node.isEqualNode(next)
  )
    return;
  for (const name of node.getAttributeNames()) {
    if (
      !next.hasAttribute(name) &&
      !(name === "open" && node.tagName === "DETAILS")
    )
      node.removeAttribute(name);
  }
  for (const { name, value } of next.attributes) {
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
  }
  reconcile(node, next);
}
function reconcile(container, next) {
  let current = container.firstChild;
  for (const incoming of Array.from(next.childNodes)) {
    if (current && identity(current) === identity(incoming)) {
      merge(current, incoming);
      current = current.nextSibling;
    } else if (
      current?.nextSibling &&
      identity(current.nextSibling) === identity(incoming)
    ) {
      const stale = current;
      current = current.nextSibling;
      stale.remove();
      merge(current, incoming);
      current = current.nextSibling;
    } else {
      container.insertBefore(incoming, current);
    }
  }
  while (current) {
    const stale = current;
    current = current.nextSibling;
    stale.remove();
  }
}
export function updateRegion(container, html, replace = false) {
  const template = document.createElement("template");
  template.innerHTML = html;
  if (replace) container.replaceChildren(template.content);
  else reconcile(container, template.content);
}
