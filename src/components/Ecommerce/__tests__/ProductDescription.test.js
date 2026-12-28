import { parseDescription } from '../ProductDescription';

const SUPPLIER_TEXT = [
  'Tired of struggling with heavy furniture? This lifter makes moving easy. Key features',
  '• Effortless Lifting: Our leverage system lifts heavy furniture with ease.',
  '• 360° Mobility: Four rollers move in every direction.',
  'Q: Can I use this on all floors?: A: Yes, it has rubber tips.',
  'Q: Can one person use it?: A: Yes.',
  'Product Dimensions Length | 35 cm',
  'Width | 10 cm',
  'Product details',
  '• HSN code: 820559',
  '• Country of origin: China',
].join('\n');

test('supplier descriptions become headings, lists, Q&A and a table', () => {
  expect(parseDescription(SUPPLIER_TEXT)).toEqual([
    { type: 'paragraph', text: 'Tired of struggling with heavy furniture? This lifter makes moving easy.' },
    { type: 'heading', text: 'Key features' },
    { type: 'list', items: [
      { label: 'Effortless Lifting', text: 'Our leverage system lifts heavy furniture with ease.' },
      { label: '360° Mobility', text: 'Four rollers move in every direction.' },
    ] },
    { type: 'faq', items: [
      { q: 'Can I use this on all floors?', a: 'Yes, it has rubber tips.' },
      { q: 'Can one person use it?', a: 'Yes.' },
    ] },
    { type: 'heading', text: 'Product Dimensions' },
    { type: 'specs', items: [{ key: 'Length', value: '35 cm' }, { key: 'Width', value: '10 cm' }] },
    { type: 'heading', text: 'Product details' },
    { type: 'list', items: [{ label: 'HSN code', text: '820559' }, { label: 'Country of origin', text: 'China' }] },
  ]);
});

test('no text is ever dropped', () => {
  const words = (s) => s.replace(/[•|:]/g, ' ').split(/\s+/).filter(w => w && !/^(Q|A)$/.test(w));
  const blocks = parseDescription(SUPPLIER_TEXT);
  const out = blocks.map(b => b.text || b.items.map(i => [i.label, i.text, i.key, i.value, i.q, i.a].filter(Boolean).join(' ')).join(' ')).join(' ');
  expect(words(out).sort()).toEqual(words(SUPPLIER_TEXT).sort());
});

test('plain descriptions stay paragraphs; a long single line is not a heading', () => {
  expect(parseDescription('A simple mug.\nDishwasher safe.')).toEqual([
    { type: 'paragraph', text: 'A simple mug.' }, { type: 'paragraph', text: 'Dishwasher safe.' },
  ]);
  expect(parseDescription('')).toEqual([]);
  expect(parseDescription(null)).toEqual([]);
  const blocks = parseDescription('This sentence about the product is clearly much longer than forty characters\n• One');
  expect(blocks[0].type).toBe('paragraph');
});

test('dash and numbered lists, and text with a colon that is not a label', () => {
  expect(parseDescription('Package Includes\n- 1 x Lifter\n2) 4 x Rollers')).toEqual([
    { type: 'heading', text: 'Package Includes' },
    { type: 'list', items: [{ label: '', text: '1 x Lifter' }, { label: '', text: '4 x Rollers' }] },
  ]);
  expect(parseDescription('• Note: this label is fine but this one is far too long to be a label: really')[0].items[0].label).toBe('Note');
});

test('section names and Q&A run into a sentence are split off', () => {
  const text = '• User-Friendly Design: Easy for one person. Materials & Care The body is steel. Wipe clean. FAQ Q: Max weight?: A: Typical appliances.';
  expect(parseDescription(text)).toEqual([
    { type: 'list', items: [{ label: 'User-Friendly Design', text: 'Easy for one person.' }] },
    { type: 'heading', text: 'Materials & Care' },
    { type: 'paragraph', text: 'The body is steel. Wipe clean.' },
    { type: 'heading', text: 'FAQ' },
    { type: 'faq', items: [{ q: 'Max weight?', a: 'Typical appliances.' }] },
  ]);
  // an ordinary sentence that merely contains such words is left alone
  expect(parseDescription('Built to last. Key features include a steel body.')).toEqual([
    { type: 'paragraph', text: 'Built to last. Key features include a steel body.' },
  ]);
});

test('a heading right after a full stop, and numbered Q1/Q2 questions', () => {
  expect(parseDescription('Hand-finished craftsmanship.Key features\n• Metal body')).toEqual([
    { type: 'paragraph', text: 'Hand-finished craftsmanship.' },
    { type: 'heading', text: 'Key features' },
    { type: 'list', items: [{ label: '', text: 'Metal body' }] },
  ]);
  expect(parseDescription('FAQ\nQ1: What age? A: 3 to 6 years. Q2: What material? A: Wood.')).toEqual([
    { type: 'heading', text: 'FAQ' },
    { type: 'faq', items: [{ q: 'What age?', a: '3 to 6 years.' }, { q: 'What material?', a: 'Wood.' }] },
  ]);
});

test('"Name :-" markers become headings', () => {
  expect(parseDescription('Colour may vary.Key Features :-\n• Compact 220ml\n• Screw cap. Ideal For :-\n• Travel\nKeywords :-mini bottle, water bottle')).toEqual([
    { type: 'paragraph', text: 'Colour may vary.' },
    { type: 'heading', text: 'Key Features' },
    { type: 'list', items: [{ label: '', text: 'Compact 220ml' }, { label: '', text: 'Screw cap.' }] },
    { type: 'heading', text: 'Ideal For' },
    { type: 'list', items: [{ label: '', text: 'Travel' }] },
    { type: 'heading', text: 'Keywords' },
    { type: 'paragraph', text: 'mini bottle, water bottle' },
  ]);
});

test('a section name glued onto the next sentence is split off', () => {
  expect(parseDescription('• Soft, non-glare light that improves safety Materials & careThis outdoor light is built with sturdy plastic.')).toEqual([
    { type: 'list', items: [{ label: '', text: 'Soft, non-glare light that improves safety' }] },
    { type: 'heading', text: 'Materials & care' },
    { type: 'paragraph', text: 'This outdoor light is built with sturdy plastic.' },
  ]);
  // ordinary words are never split
  expect(parseDescription('Take good care of the panel.')).toEqual([{ type: 'paragraph', text: 'Take good care of the panel.' }]);
});

test('an "a-" inside a word is not an answer marker', () => {
  expect(parseDescription('Q: Is it ultra-soft and BPA-free? A: Yes, both.')).toEqual([
    { type: 'faq', items: [{ q: 'Is it ultra-soft and BPA-free?', a: 'Yes, both.' }] },
  ]);
  expect(parseDescription('Q1. What material?A. Microfibre.')).toEqual([
    { type: 'faq', items: [{ q: 'What material?', a: 'Microfibre.' }] },
  ]);
});
