const ALLOWED_TAGS = new Set([
  'a', 'b', 'blockquote', 'br', 'code', 'div', 'em', 'h1', 'h2', 'h3', 'img',
  'li', 'ol', 'p', 'pre', 'span', 'strong', 'sub', 'sup', 'u', 'ul',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
]);
const ALLOWED_ATTRIBUTES = new Set(['alt', 'class', 'href', 'src', 'target', 'colspan', 'rowspan']);

/** Removes executable markup before knowledge-record HTML is rendered or reloaded. */
export function sanitizeHtml(value: string): string {
  const document = new DOMParser().parseFromString(value, 'text/html');

  for (const element of document.body.querySelectorAll('*')) {
    if (!ALLOWED_TAGS.has(element.tagName.toLowerCase())) {
      element.replaceWith(...Array.from(element.childNodes));
      continue;
    }

    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const attributeValue = attribute.value.trim();
      const isSafeLink = name === 'href' && /^(https?:|mailto:|#|\/)/i.test(attributeValue);
      const isSafeImage = name === 'src' && /^(https?:|data:image\/(png|gif|jpeg|webp);base64,)/i.test(attributeValue);
      // Merged cells (from a pasted table) keep their span, a small whole number.
      const isSpan = (name === 'colspan' || name === 'rowspan') && /^[1-9]\d?$/.test(attributeValue);

      if (!ALLOWED_ATTRIBUTES.has(name) || (name === 'href' && !isSafeLink) || (name === 'src' && !isSafeImage)
        || ((name === 'colspan' || name === 'rowspan') && !isSpan)) {
        element.removeAttribute(attribute.name);
      }
    }

    if (element.tagName.toLowerCase() === 'a' && element.getAttribute('target') === '_blank') {
      element.setAttribute('rel', 'noopener noreferrer');
    }
  }

  return document.body.innerHTML;
}
