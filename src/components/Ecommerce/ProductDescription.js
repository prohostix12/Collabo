import React from 'react';

// Product descriptions arrive as plain text (often from supplier imports) with line breaks,
// "•" bullets, "Label | value" measurement rows and "Q: ... A: ..." lines. This turns that
// text into headings, lists, a small table and Q&A pairs, always shown in full. Anything it
// doesn't recognise stays a normal paragraph, so no text is ever dropped.

const HEADINGS = [
  'key features', 'key benefits', 'features', 'product highlights', 'highlights', 'product details',
  'specifications', 'specification', 'product dimensions', 'dimensions', "what's in the box", 'whats in the box',
  'package includes', 'package contents', 'in the box', 'materials & care', 'material & care', 'how to use',
  'uses & applications', 'uses', 'care instructions', 'warranty', 'faq', 'faqs',
];
const HEADINGS_LONGEST_FIRST = [...HEADINGS].sort((a, b) => b.length - a.length);
const BULLET = /^\s*(?:[•●▪◦‣∙·*✓✔➤►-]|\d{1,2}[.)])\s+/;
// The "A:" marker must start a word, so the "a-" in "ultra-soft" or "BPA-free" is never read as an answer.
const QA = /^\s*Q\d{0,2}\s*[:.)-]\s*(.+?)\s*:?\s*\bA\d{0,2}\s*[:.)-]\s*(.+)$/i;
const isHeading = (line) => HEADINGS.includes(line.trim().replace(/[:\s]+$/, '').toLowerCase());

// Section names that suppliers often run into the previous sentence ("...person. Materials & Care The tool is...").
// Only clear multi-word names (and FAQ) right after a sentence ends are split off, so normal sentences are safe.
const INLINE_HEADINGS = [
  'Materials? & Care', 'Care Instructions', 'Key Features', 'Key Benefits', 'Product Highlights', 'Product Details',
  'Package Includes', 'Package Contents', "What's in the Box", 'How to Use', 'Uses & Applications', 'FAQs?',
];
// Case-insensitive for the section name only: the next word must still start with a capital letter.
const anyCase = (pattern) => pattern.replace(/[a-z]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);
const INLINE_NAMES = INLINE_HEADINGS.map(anyCase).join('|');
const INLINE_HEADING = new RegExp(`([.!?])\\s*(${INLINE_NAMES})\\s+(?=[A-Z])`, 'g');
// "...improving safety Materials & careThis outdoor light...": the name glued straight onto
// the next sentence with no space. Normal text never runs a lowercase word into a capital.
const GLUED_HEADING = new RegExp(`(^|[\\s.!?])(${INLINE_NAMES})(?=[A-Z][a-z])`, 'g');
const INLINE_QA = /([.!?])\s*(Q\d{0,2}\s*:\s)/g;
// "Key Features :-", "Ideal For :-": a short name followed by ":-" is always a heading.
const DASH_HEADING = /\s*([A-Z][A-Za-z&'/ ]{1,40}?)\s*:-\s*/g;
const splitRunOns = (text) => text
  .replace(DASH_HEADING, '\n$1:\n')
  .replace(GLUED_HEADING, '$1\n$2\n')
  .replace(INLINE_HEADING, '$1\n$2\n')
  .replace(INLINE_QA, '$1\n$2');

const splitLabel = (text) => {
  // "Effortless Lifting: Our leverage system..." -> label "Effortless Lifting"
  const m = text.match(/^([^:]{2,40}):\s+(.+)$/);
  return m ? { label: m[1].trim(), text: m[2].trim() } : { label: '', text: text.trim() };
};

// One heading style for every section of the product page.
export const SECTION_TITLE = 'text-[15px] font-bold text-slate-900 dark:text-white';

export const parseDescription = (raw) => {
  const blocks = [];
  const push = (type, item) => {
    const last = blocks[blocks.length - 1];
    if (last && last.type === type && type !== 'paragraph' && type !== 'heading') last.items.push(item);
    else blocks.push(type === 'paragraph' || type === 'heading' ? { type, text: item } : { type, items: [item] });
  };
  const lines = splitRunOns(String(raw || '').replace(/\r\n?/g, '\n')).split('\n').map(l => l.trim()).filter(Boolean);
  lines.forEach((line, i) => {
    const next = lines[i + 1] || '';
    const nextIsStructured = BULLET.test(next) || next.includes(' | ') || QA.test(next);
    if (isHeading(line)) { push('heading', line.replace(/[:\s]+$/, '')); return; }
    const qa = line.match(QA);
    if (qa) { push('faq', { q: qa[1].replace(/[:\s]+$/, ''), a: qa[2] }); return; }
    if (BULLET.test(line)) { push('list', splitLabel(line.replace(BULLET, ''))); return; }
    if (line.length <= 41 && line.endsWith(':') && !line.includes(' | ')) { push('heading', line.slice(0, -1).trim()); return; }
    if (line.includes(' | ')) {
      let [key, ...rest] = line.split(' | ');
      // "Product Dimensions Length | 35 cm": a heading glued to the first row
      const glued = HEADINGS.find(h => key.toLowerCase().startsWith(h + ' '));
      if (glued) { push('heading', key.slice(0, glued.length)); key = key.slice(glued.length); }
      push('specs', { key: key.trim(), value: rest.join(' | ').trim() });
      return;
    }
    // "...a heavy lifting task. Key features" followed by bullets: split the heading off
    if (nextIsStructured) {
      // longest name first, so "Key features" wins over "features"; it may follow a space or a full stop
      const low = line.toLowerCase().replace(/:$/, '');
      const tail = HEADINGS_LONGEST_FIRST.find(h => low.endsWith(h) && /[\s.!?]/.test(low.charAt(low.length - h.length - 1)));
      if (tail) {
        const cut = low.length - tail.length;
        const before = line.slice(0, cut).trim();
        if (before) push('paragraph', before);
        push('heading', line.slice(cut).replace(/[:\s]+$/, ''));
        return;
      }
      // A short title-like line right before a list or table is its heading
      if (line.length <= 40 && !/[.!?,;]$/.test(line) && /^[A-Z0-9]/.test(line)) { push('heading', line.replace(/:$/, '')); return; }
    }
    push('paragraph', line);
  });
  return blocks;
};

const Block = ({ block }) => {
  switch (block.type) {
    case 'heading':
      return <h4 className="text-sm font-semibold text-slate-900 dark:text-white pt-1">{block.text}</h4>;
    case 'list':
      return (
        <ul className="space-y-2">
          {block.items.map((it, i) => (
            <li key={i} className="flex gap-2.5">
              <span className="mt-[7px] w-1.5 h-1.5 rounded-full bg-orange-500 shrink-0" aria-hidden="true" />
              <span>
                {it.label && <span className="font-semibold text-slate-800 dark:text-slate-100">{it.label}: </span>}
                {it.text}
              </span>
            </li>
          ))}
        </ul>
      );
    case 'specs':
      return (
        <dl className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
          {block.items.map((it, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-3.5 py-2 odd:bg-slate-50/70 dark:odd:bg-slate-800/40">
              <dt className="text-slate-500 dark:text-slate-400">{it.key}</dt>
              <dd className="font-medium text-slate-800 dark:text-slate-100 [overflow-wrap:anywhere]">{it.value}</dd>
            </div>
          ))}
        </dl>
      );
    case 'faq':
      return (
        <div className="space-y-3">
          {block.items.map((it, i) => (
            <div key={i}>
              <p className="font-semibold text-slate-800 dark:text-slate-100">{it.q}</p>
              <p className="mt-0.5">{it.a}</p>
            </div>
          ))}
        </div>
      );
    default:
      return <p>{block.text}</p>;
  }
};

export const ProductDescription = ({ text }) => {
  const blocks = parseDescription(text);
  if (!blocks.length) return null;
  return (
    <section aria-label="Product description" className="space-y-2">
      <h3 className={SECTION_TITLE}>Product description</h3>
      <div className="space-y-3.5 text-[13.5px] leading-[1.7] text-slate-600 dark:text-slate-300 text-left">
        {blocks.map((b, i) => <Block key={i} block={b} />)}
      </div>
    </section>
  );
};

export default ProductDescription;
