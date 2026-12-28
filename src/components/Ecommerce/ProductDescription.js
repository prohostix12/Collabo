import React, { useState } from 'react';

// Product descriptions arrive as plain text (often from supplier imports) with line breaks,
// "•" bullets, "Label | value" measurement rows and "Q: ... A: ..." lines. This turns that
// text into headings, lists, a small table and Q&A pairs. Anything it doesn't recognise
// stays a normal paragraph, so no text is ever dropped.

const HEADINGS = [
  'key features', 'key benefits', 'features', 'product highlights', 'highlights', 'product details',
  'specifications', 'specification', 'product dimensions', 'dimensions', "what's in the box", 'whats in the box',
  'package includes', 'package contents', 'in the box', 'materials & care', 'material & care', 'how to use',
  'uses & applications', 'uses', 'care instructions', 'warranty', 'faq', 'faqs',
];
const HEADINGS_LONGEST_FIRST = [...HEADINGS].sort((a, b) => b.length - a.length);
const BULLET = /^\s*(?:[•●▪◦‣∙·*✓✔➤►-]|\d{1,2}[.)])\s+/;
const QA = /^\s*Q\d{0,2}\s*[:.)-]\s*(.+?)\s*:?\s*A\d{0,2}\s*[:.)-]\s*(.+)$/i;
const isHeading = (line) => HEADINGS.includes(line.trim().replace(/[:\s]+$/, '').toLowerCase());

// Section names that suppliers often run into the previous sentence ("...person. Materials & Care The tool is...").
// Only clear multi-word names (and FAQ) right after a sentence ends are split off, so normal sentences are safe.
const INLINE_HEADINGS = [
  'Materials? & Care', 'Care Instructions', 'Key Features', 'Key Benefits', 'Product Highlights', 'Product Details',
  'Package Includes', 'Package Contents', "What's in the Box", 'How to Use', 'Uses & Applications', 'FAQs?',
];
// Case-insensitive for the section name only: the next word must still start with a capital letter.
const anyCase = (pattern) => pattern.replace(/[a-z]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);
const INLINE_HEADING = new RegExp(`([.!?])\\s*(${INLINE_HEADINGS.map(anyCase).join('|')})\\s+(?=[A-Z])`, 'g');
const INLINE_QA = /([.!?])\s*(Q\d{0,2}\s*:\s)/g;
const splitRunOns = (text) => text.replace(INLINE_HEADING, '$1\n$2\n').replace(INLINE_QA, '$1\n$2');

const splitLabel = (text) => {
  // "Effortless Lifting: Our leverage system..." -> label "Effortless Lifting"
  const m = text.match(/^([^:]{2,40}):\s+(.+)$/);
  return m ? { label: m[1].trim(), text: m[2].trim() } : { label: '', text: text.trim() };
};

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
      return <h4 className="text-[13px] font-bold text-slate-900 dark:text-white tracking-tight pt-1">{block.text}</h4>;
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
              <dd className="font-semibold text-slate-800 dark:text-slate-100">{it.value}</dd>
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

const LONG = 900; // characters; longer descriptions start folded

export const ProductDescription = ({ text }) => {
  const [open, setOpen] = useState(false);
  const blocks = parseDescription(text);
  if (!blocks.length) return null;
  const long = String(text).length > LONG;
  return (
    <section aria-label="Product description" className="space-y-2">
      <h3 className="text-sm font-black text-slate-900 dark:text-white">Product description</h3>
      <div className="relative">
        <div className={`space-y-3.5 text-[13.5px] leading-[1.7] text-slate-600 dark:text-slate-300 text-left ${long && !open ? 'max-h-[340px] overflow-hidden' : ''}`}>
          {blocks.map((b, i) => <Block key={i} block={b} />)}
        </div>
        {long && !open && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-white dark:from-slate-950 to-transparent" />
        )}
      </div>
      {long && (
        <button type="button" onClick={() => setOpen(o => !o)} className="text-xs font-bold text-orange-600 hover:text-orange-700">
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </section>
  );
};

export default ProductDescription;
