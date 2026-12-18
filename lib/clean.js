// Turns ADP's pasted-from-Google-Docs description HTML into clean, styled HTML.
const cheerio = require('cheerio');

const LATO = `<span style="font-family: 'Lato', sans-serif; font-weight: 700;">`;
const TAGLINE = /^<p>(?:Full|Part)-Time \|[^<]*<\/p>/i;

function unwrap($, el) {
  $(el).replaceWith($(el).contents());
}

// Step 1: strip ADP's inline styling down to plain semantic HTML.
function basicClean(raw) {
  const $ = cheerio.load(raw || '', null, false);

  // Styled spans: keep bold as <strong> and italic as <em>, drop the rest.
  let spans;
  while ((spans = $('span')).length) {
    const el = spans.last();
    const style = el.attr('style') || '';
    const bold = /font-weight:\s*(700|bold)/.test(style);
    const italic = /font-style:\s*italic/.test(style);
    const inner = el.html();
    if (bold) el.replaceWith(`<strong>${inner}</strong>`);
    else if (italic) el.replaceWith(`<em>${inner}</em>`);
    else unwrap($, el);
  }

  // Remove every attribute except link targets.
  $('*').each((_, node) => {
    for (const name of Object.keys(node.attribs || {})) {
      if (!(node.name === 'a' && name === 'href')) $(node).removeAttr(name);
    }
  });

  $('div').each((_, el) => unwrap($, el));
  $('h2 strong, h3 strong, h4 strong').each((_, el) => unwrap($, el));
  $('li > p').each((_, el) => unwrap($, el));

  // Drop empty elements (keep ones that only hold a <br> or image; removed later).
  $('p, li, h2, h3, h4, strong, em').each((_, el) => {
    const $el = $(el);
    if (!$el.text().trim() && !$el.find('br, img').length) $el.remove();
  });

  $('p, li, h2, h3, h4').each((_, el) => {
    const $el = $(el);
    $el.html(($el.html() || '').replace(/\u00a0|&nbsp;/g, ' ').replace(/\s+/g, ' ').trim());
  });

  return $.html().replace(/>\s+</g, '><').trim();
}

// Text of each block (paragraph, heading, list item), in order.
function blocks(html) {
  const $ = cheerio.load(html, null, false);
  return $('p, li, h2, h3, h4')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter(Boolean);
}

// Step 2: team rules. Returns the plain version (for Google's JobPosting markup)
// and the styled version (for the Duda page).
function finishDescription(basic) {
  const clean = basic
    .replace(TAGLINE, '') // "Full-Time | Bee Cave, Texas | ..." is already in other columns
    .replace(/<(\/?)h2>/gi, '<$1h3>')
    .replace(/<p><br\s*\/?><\/p>|<h3><br\s*\/?><\/h3>/gi, '')
    .replace(/<\/p><br\s*\/?><p>/gi, '</p><p>');

  // Spacing first, so a paragraph that is all <b> keeps normal paragraph spacing,
  // then <b> becomes <strong> and headings and bold text get the Lato span.
  const styled = clean
    .replace(/^<p><strong>/, '<p style="margin:0 0 12px;line-height:1.4;"><strong>')
    .replace(/<p><strong>/g, '<p style="margin:28px 0 8px;line-height:1.4;"><strong>')
    .replace(/<p>/g, '<p style="margin:0 0 16px;line-height:1.6;">')
    .replace(/<h3>/g, '<h3 style="margin:28px 0 8px;line-height:1.3;">')
    .replace(/<ul>/g, '<ul style="margin:0 0 16px;padding-left:24px;">')
    .replace(/<li>/g, '<li style="margin:0 0 6px;line-height:1.6;">')
    .replace(/<b>([^<]*)<\/b>/g, '<strong>$1</strong>')
    .replace(/(<h3 style="[^"]*">)([^<]*)<\/h3>/g, `$1${LATO}$2</span></h3>`)
    .replace(/<strong>([^<]*)<\/strong>/g, `<strong>${LATO}$1</span></strong>`);

  return { clean, styled };
}

module.exports = { basicClean, finishDescription, blocks, TAGLINE };
