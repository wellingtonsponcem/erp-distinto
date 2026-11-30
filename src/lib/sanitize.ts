import sanitizeHtml from 'sanitize-html';

/**
 * Sanitização de HTML que funciona no servidor da Vercel.
 * (isomorphic-dompurify depende do jsdom, que quebra o SSR na Vercel com ERR_REQUIRE_ESM.)
 */

const TAGS_PROPOSTA = [
  'div', 'section', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'span', 'a', 'img', 'ul', 'ol', 'li', 'br', 'hr',
  'strong', 'em', 'u', 'b', 'i', 'style', 'button', 'svg', 'path', 'g', 'circle', 'rect', 'picture', 'source',
  'link', 'header', 'main', 'aside', 'script',
];

const ATTRS_PROPOSTA = [
  'style', 'class', 'src', 'href', 'alt', 'id', 'data-*', 'width', 'height', 'viewbox', 'viewBox', 'fill', 'stroke',
  'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'crossorigin', 'rel', 'media', 'srcset', 'onclick', 'target',
  'd', 'onerror', 'xmlns', 'fill-rule', 'clip-rule', 'stroke-dasharray', 'stroke-dashoffset', 'transform', 'cx', 'cy',
  'r', 'x', 'y', 'rx', 'ry', 'points', 'x1', 'y1', 'x2', 'y2', 'sizes', 'loading', 'decoding', 'fetchpriority',
];

/** HTML das propostas públicas (gerado pelos templates do servidor). Mantém os scripts dos templates. */
export function sanitizarProposta(html: string): string {
  return sanitizeHtml(html || '', {
    allowedTags: TAGS_PROPOSTA,
    allowedAttributes: { '*': ATTRS_PROPOSTA },
    allowVulnerableTags: true,
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https', 'data'], source: ['http', 'https', 'data'] },
    allowProtocolRelative: true,
    parser: { lowerCaseAttributeNames: false },
  });
}

/** HTML do assistente de edição (área logada): mantém tags e atributos, remove <script>. */
export function sanitizarEditor(html: string): string {
  return sanitizeHtml(html || '', {
    allowedTags: false,
    allowedAttributes: false,
    allowVulnerableTags: true,
    exclusiveFilter: (frame) => frame.tag === 'script',
    parser: { lowerCaseAttributeNames: false },
  });
}
