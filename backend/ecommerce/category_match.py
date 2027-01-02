"""Finds the existing category for a product in a bulk upload file.

Bulk upload never creates categories. A file's category often isn't written exactly as
the site's category: a small spelling mistake ("Home & Kichen"), Shopify's own category
path ("Home & Garden > Kitchen & Dining > ... > Ice Cube Trays"), or a narrow type
("Lunch Box"). CategoryMatcher tries, in this order, and says which way it found it:

  exact     the type, or a level of the product's own category path, is a category
            (ignoring case, "&"/"and", and plurals)
  spelling  the same with a small spelling mistake
  shopify   Shopify's category path maps to one of the main categories
  keyword   words in the type, or else in the product name, point to a main category
  tag       one of the product's tags is a category: tags are marketing labels
            ("Gift", "Navratri", "home improvement"), so they come last
  default   the category the uploader chose for products that match nothing

Only categories that exist are ever returned; a rule whose category isn't on the site
is ignored.
"""
import difflib
import re

HOW_LABELS = {
    'exact': 'Exact match',
    'spelling': 'Spelling corrected',
    'shopify': 'From Shopify category',
    'keyword': 'From keywords',
    'tag': 'From the product tags',
    'chosen': 'Chosen by you in the preview',
    'default': 'Default category you chose',
}

# A typo fix needs the same number of words, each close to a word of the category
# ("kichen" / "kitchen" is 0.92), and the whole name close too. Words of 3 letters or
# fewer must be exact, so "Hair Accessories" never becomes "Car Accessories".
SPELLING_CUTOFF = 0.88
SPELLING_WORD_CUTOFF = 0.8
SPELLING_MIN_LENGTH = 5

# Shopify's standard product taxonomy -> main category. The longest matching start of the
# path wins, so "Home & Garden > Decor" beats "Home & Garden".
# Roots of Shopify's category tree that hold all kinds of products; a category that came
# only from one of these (or from a tag) is checked against the product's name.
VAGUE_ROOTS = {'home & garden', 'hardware', 'business & industrial', 'health & beauty'}

SHOPIFY_CATEGORY_MAP = {
    'home & garden': 'Home & Kitchen',
    'home & garden > kitchen & dining': 'Home & Kitchen',
    'home & garden > household appliances': 'Home & Kitchen',
    'home & garden > household appliance accessories': 'Home & Kitchen',
    'home & garden > household supplies': 'Home & Kitchen',
    'home & garden > household supplies > laundry supplies': 'Bath, Cleaning & Laundry',
    'home & garden > household supplies > household cleaning supplies': 'Bath, Cleaning & Laundry',
    'home & garden > bathroom accessories': 'Bath, Cleaning & Laundry',
    'home & garden > decor': 'Home Decor & Lighting',
    'home & garden > lighting': 'Home Decor & Lighting',
    'home & garden > lighting accessories': 'Home Decor & Lighting',
    'home & garden > linens & bedding': 'Home Decor & Lighting',
    'home & garden > lawn & garden': 'Garden & Outdoor',
    'home & garden > parasols & rain umbrellas': 'Garden & Outdoor',
    'home & garden > smoking accessories': 'Everyday Essentials',
    'electronics': 'Electronics & Gadgets',
    'electronics > communications': 'Mobile & Computer Accessories',
    'electronics > computers': 'Mobile & Computer Accessories',
    'cameras & optics': 'Electronics & Gadgets',
    'apparel & accessories': 'Fashion, Bags & Luggage',
    'apparel & accessories > jewelry': 'Jewellery & Watches',
    'luggage & bags': 'Fashion, Bags & Luggage',
    'office supplies': 'Stationery & Office',
    'arts & entertainment': 'Stationery & Office',
    'arts & entertainment > party & celebration': 'Pooja, Festive & Gifting',
    'religious & ceremonial': 'Pooja, Festive & Gifting',
    'sporting goods': 'Health, Wellness & Fitness',
    'sporting goods > outdoor recreation': 'Garden & Outdoor',
    'toys & games': 'Toys, Games & Baby',
    'baby & toddler': 'Toys, Games & Baby',
    'health & beauty': 'Beauty & Personal Care',
    'health & beauty > health care': 'Health, Wellness & Fitness',
    'business & industrial': 'Home Improvement & Tools',
    'business & industrial > food service': 'Home & Kitchen',
    'business & industrial > hairdressing & cosmetology': 'Beauty & Personal Care',
    'hardware': 'Home Improvement & Tools',
    'vehicles & parts': 'Car & Motorbike',
    'animals & pet supplies': 'Everyday Essentials',
    'food, beverages & tobacco': 'Everyday Essentials',
}

# What a product is, from its name. PRODUCT_RULES are specific product words and phrases;
# they are read first in the name's main phrase (before "–", "|", "with", "for", "("), then
# in the whole name, and the first rule that matches wins. When they disagree with a
# category that came from the file's category path or tags, the name wins (see match()).
# GENERAL_RULES are looser words, only used when nothing else found a category.
PRODUCT_RULES = [
    ('Toys, Games & Baby', r'toys?\b|doll|puzzle|fidget|board game|rubik|building blocks?|play ?(set|mat|tent|house)|stuffed|plush|teether|rattle'),
    ('Pooja, Festive & Gifting', r'pooja|puja|diya|rangoli|dandiya|idol|murti|diwali|rakhi|festive|festival|toran|kumkum|agarbatti|dhoop|'
                                 r'gift (box|bag|hamper|wrap)|wrapping paper|party (glasses|popper|hat|decoration|supplies)|balloons?'),
    ('Jewellery & Watches', r'jewel|earrings?|necklace|bracelet|pendant|anklet|bangles?|jhumka|mangalsutra|nose (pin|ring)|watch(es)?\b'),
    ('Health, Wellness & Fitness', r'migraine|pain relief|massage (pillow|chair|gun|belt|cushion)|urinal bottle|hot water bag|ice (bag|pack)|heating (bag|pad|belt)|knee support( cap)?|eye (wash|cleaning) cup|urinal|pill (box|organi[sz]er|organiser|cutter|crusher)|first aid|medicine|massager?|knee (cap|support)|posture|'
                                   r'back support|yoga|resistance band|skipping rope|dumbbells?|push ?up|hand grip|ear ?plugs?|thermometer|'
                                   r'pedal exerciser|swim(ming)? (cap|goggles?)|heel (protector|pad|cushion)'),
    ('Stationery & Office', r'writing (tablet|pad|board)|lcd writing|courier bags?|packing tape|whiteboard|bookmark|pencil (case|box)|pen (stand|holder)|'
                            r'stationery|notebook|diary|eraser|sharpener|stapler|sticky notes?|marker|crayon|colou?r(ing)? (pencils?|book)|pens?\b|pencils?\b'),
    ('Home Improvement & Tools', r'(safety|box|paper|utility) cutter|(line )?tester pen|welding( (goggles|glasses|helmet|gloves|mask))?|safety (goggles|glasses|helmet|gloves|shoes)|glass cutter|tile cutter|pipe cutter|putty knife|utility knife|tool (kit|set|box)|screwdrivers?|measuring tape|tape measure|glue gun|wall plugs?|drill|'
                                 r'spanner|wrench|plier|hammer|padlock|door (stopper|lock|closer)|tap (filter|extension)|pipe|insulation tape|epoxy'),
    ('Garden & Outdoor', r'spray gun|water gun|hose|sprinkler|garden|plant(er|s)?\b|pruning|seeds?\b|flower pot|camping|tent\b|bird feeder|lawn'),
    ('Bath, Cleaning & Laundry', r'shower head|plunger|bathroom (mug|set|shelf|organi[sz]er)|hair catcher|drain|sink strainer|toilet|mop|broom|dust ?pan|cleaning (brush|cloth|sponge|kit|tool)|scrub(ber)?|'
                                 r'lint|laundry|clothes? (dryer|drying|clip|peg)|washing machine|soap (dish|dispenser|holder)|toothbrush holder|bath|shower|'
                                 r'towel|bucket|squeegee|wiper|duster|detergent'),
    ('Mobile & Computer Accessories', r'phone (holder|stand|case|cover|mount|grip|ring|pouch)|mobile (holder|stand|cover|pouch)|laptop|keyboard|'
                                      r'mouse|usb (hub|cable)|charging cable|charger|earphones?|headphones?|selfie stick|tripod|power bank|otg'),
    ('Car & Motorbike', r'car (seat|wash|mirror|charger|perfume|freshener|cover|organi[sz]er|sun ?shade|dashboard|trash|holder|neck pillow|backrest)|bike|bicycle|'
                        r'helmet|tyres?\b|tires?\b|scooter|vehicle'),
    ('Home & Kitchen', r'mosquito|insect|pest\b|cockroach|repellent'),
    ('Home Decor & Lighting', r'decor|lamp|lights?\b|lighting|led\b|candles?|lantern|vase|artificial (flower|plant)|wall (art|sticker|clock)|'
                              r'photo frame|curtain|cushion|bedsheet|pillow|showpiece|statue|figurine|fairy lights|string lights|air freshener'),
    ('Home & Kitchen', r'kitchen|cook|lunch ?box|tiffin|water bottle|bottle|ice (cube|tray|mould)|trays?\b|utensil|spoon|ladle|spatula|knife|knives|'
                       r'cutter|peeler|grater|slicer|chopper|scooper|squeezer|juicer|blender|whisk|container|jars?\b|canister|storage|racks?\b|'
                       r'organi[sz]er|hooks?\b|hangers?\b|mugs?\b|cups?\b|tumbler|glass(es)?\b|plates?\b|bowls?\b|dining|tableware|casserole|'
                       r'eggs?\b|pizza|cookie|baking|strainer|colander|sieve|kettle|flask|apron|dispenser|stove|gas\b|cookware|tawa|kadai|'
                       r'pan\b|lid\b|dustbin|garbage bag|chopping board|napkin|coaster|tissue'),
    ('Beauty & Personal Care', r'beauty|makeup|make-up|cosmetic|hair (brush|band|clip|pin|dryer|straightener|curler|comb|accessor)|skin|facial|'
                               r'face (mask|wash|roller)|nail (polish|paint|art|dryer|cutter|clipper|file|kit|extension)|lipstick|lip balm|comb|shav|beard|trimmer|perfume|groom|mirror|tweezer'),
    ('Fashion, Bags & Luggage', r'(driving |sun|swimming |party )glasses|sunglass(es)?|spectacles|goggles|lingerie|fashion tape|body tape|bags?\b|wallet|purse|luggage|pouch|backpack|handbag|tote|caps?\b|hats?\b|socks?\b|'
                                r'gloves?\b|scarf|shawl|belt|clothing|apparel|umbrella|passport'),
    ('Electronics & Gadgets', r'electronic|gadget|speaker|torch( light)?|flashlights?|fans?\b|battery|batteries|remote|smart|projector|calculator|'
                              r'digital|extension board|power strip'),
    ('Everyday Essentials', r'pets?\b|dog|cats?\b|food|snack'),
]
GENERAL_RULES = [
    ('Toys, Games & Baby', r'kids?\b|baby|infant|toddler|children'),
    ('Pooja, Festive & Gifting', r'gift'),
    ('Home Improvement & Tools', r'tool|tape|adhesive|repair|hardware'),
    ('Mobile & Computer Accessories', r'mobile|phone|usb|computer|tablet'),
]
_compile = lambda rules: [(cat, re.compile(r'\b(?:' + rx + r')', re.I)) for cat, rx in rules]
_PRODUCT_RES, _GENERAL_RES = _compile(PRODUCT_RULES), _compile(GENERAL_RULES)
_KEYWORD_RES = _PRODUCT_RES + _GENERAL_RES  # kept for older callers
_HEAD_SPLIT = re.compile(r'\s[\u2013\u2014-]\s|\s*\|\s*|\s\(|,\s|\s(?:with|for|and set of|in)\s', re.I)


_FILLER = re.compile(r'(\s+(set|kit|pack|pcs?|pieces?|combo|pair|\d+[\w-]*|of|\d+\s*pcs?))+\s*$', re.I)


def head_of(title):
    """The main phrase without trailing "Set", "Kit", "(2 Pc)"-style words: its last word is what the product is."""
    return _FILLER.sub('', main_phrase(title)).strip()


def main_phrase(title):
    """The part of a product name that says what it is: "Putty Knife Scraper" from
    "Putty Knife Scraper with Ergonomic Handle – Stainless Steel"."""
    return _HEAD_SPLIT.split(title or '', maxsplit=1)[0].strip()


def category_key(name):
    """Spelling-tolerant form of a category name, so 'Toy' finds 'Toys' and
    'Home and Kitchen' finds 'Home & Kitchen'."""
    words = re.findall(r'\w+', re.sub(r"['\u2019]", '', (name or '').lower()))
    out = []
    for w in words:
        if w == 'and':
            continue
        if len(w) > 3:
            if w.endswith('ies'):
                w = w[:-3] + 'y'
            elif re.search(r'(ch|sh|x|ss|zz)es$', w):
                w = w[:-2]
            elif w.endswith('s') and not w.endswith('ss'):
                w = w[:-1]
        out.append(w)
    return ' '.join(sorted(out))


def _path(text):
    return ' > '.join(p.strip().lower() for p in (text or '').split('>') if p.strip())


class CategoryMatcher:
    def __init__(self, category_names, default_category=None, main_of=None):
        """main_of maps a sub-category to its main category, so the product's name can
        be checked against the main category a match would put it in."""
        self.by_lower, self.by_key = {}, {}
        for name in category_names:
            self.by_lower[name.lower()] = name
            self.by_key.setdefault(category_key(name), name)
        self.main_of = dict(main_of or {})
        self._split = [(key.split(), name) for key, name in self.by_key.items()]
        self._spelled = {}
        self.default_category = default_category

    def existing(self, name):
        """The site's category for this name, ignoring case, '&'/'and' and plurals."""
        if not name:
            return None
        return self.by_lower.get(name.strip().lower()) or self.by_key.get(category_key(name))

    def _spelling(self, name):
        key = category_key(name)
        if key not in self._spelled:
            self._spelled[key] = self._closest(key)
        return self._spelled[key]

    def _closest(self, key):
        words = key.split()
        if len(key) < SPELLING_MIN_LENGTH:
            return None
        best = None
        for cat_words, cat in self._split:
            if len(cat_words) != len(words):
                continue
            # Cheap upper bounds first: most categories can't be close, so skip the full comparison.
            joined = ' '.join(cat_words)
            quick = difflib.SequenceMatcher(None, key, joined)
            if quick.real_quick_ratio() < SPELLING_CUTOFF or quick.quick_ratio() < SPELLING_CUTOFF:
                continue
            free, ok = list(range(len(cat_words))), True
            for w in words:
                ratio, i = max((difflib.SequenceMatcher(None, w, cat_words[j]).ratio(), j) for j in free)
                short = len(w) <= 3 or len(cat_words[i]) <= 3
                if ratio < SPELLING_WORD_CUTOFF or (short and w != cat_words[i]):
                    ok = False
                    break
                free.remove(i)
            if not ok:
                continue
            total = quick.ratio()
            if total >= SPELLING_CUTOFF and (best is None or total > best[0]):
                best = (total, cat)
        return best[1] if best else None

    def _shopify(self, taxonomy):
        path = _path(taxonomy)
        best = None
        for prefix, target in SHOPIFY_CATEGORY_MAP.items():
            if (path == prefix or path.startswith(prefix + ' >')) and (best is None or len(prefix) > len(best[0])):
                if self.existing(target):
                    best = (prefix, target)
        return self.existing(best[1]) if best else None

    def _rules(self, text, rules):
        for target, rx in rules:
            if text and rx.search(text) and self.existing(target):
                return self.existing(target)
        return None

    def _keyword(self, text):
        """Main category from words: product words in the main phrase, then in the whole
        text, then the looser general words."""
        return (self._rules(main_phrase(text), _PRODUCT_RES) or self._rules(text, _PRODUCT_RES)
                or self._rules(text, _GENERAL_RES))

    def name_says(self, title):
        """The main category the product's name clearly points to: a product word or phrase
        that ends its main phrase ("... LED Flashlight" -> Electronics & Gadgets). The longest
        such match wins. None when the name's last word isn't a known product word."""
        head = head_of(title)
        best = None
        for target, rx in _PRODUCT_RES:
            for m in rx.finditer(head):
                # the match must reach the end of the last word
                rest = head[m.end():]
                if re.fullmatch(r'\w*', rest) and self.existing(target):
                    if best is None or (m.end() - m.start()) > best[0]:
                        best = (m.end() - m.start(), self.existing(target))
        return best[1] if best else None

    def _main(self, category):
        return self.main_of.get(category) or category

    def _check_name(self, found, how, frm, title, vague=True):
        """A vague category from the file (a tag, the top level of a category path, or the
        Home & Garden catch-all) gives way when the product's name clearly says otherwise."""
        said = self.name_says(title) if (title and vague) else None
        if said and self._main(said) != self._main(found):
            return said, 'keyword', head_of(title)
        return found, how, frm

    def match(self, names, taxonomy='', type_text='', title='', tags=()):
        """(category, how, from_value) for the first way that finds one, else (None, '', '').

        names     candidate names, most specific first: the type, then the category path's
                  levels (exact matching tries all of them)
        taxonomy  a Shopify-style path "A > B > C", if the file has one
        type_text the file's own type/category text, for spelling and keywords
        title     the product name, for keywords when nothing else matched
        tags      the product's tags, tried only when everything else found nothing
        """
        names = [n.strip() for n in names if n and n.strip()]
        typed = (type_text or '').strip().lower()
        levels = [p.strip() for p in (taxonomy or '').split('>') if p.strip()]
        # The top level of a longer path in a mixed root ("Hardware" in "Hardware > Plumbing > ...") is vague.
        vague_level = lambda n: len(levels) > 1 and n.lower() == levels[0].lower() and _path(n) in VAGUE_ROOTS
        for n in names:
            found = self.existing(n)
            if found:
                if typed and n.lower() == typed:
                    return found, 'exact', n  # the uploader's own Type is kept as it is
                return self._check_name(found, 'exact', n, title, vague=vague_level(n))
        for n in [type_text] + list(reversed(levels)):
            found = self._spelling(n) if n and n.strip() else None
            if found:
                return self._check_name(found, 'spelling', n.strip(), title, vague=vague_level(n.strip()))
        found = self._shopify(taxonomy)
        if found:
            # Only the mapping of a whole mixed root (no more specific part of the path was mapped) is vague.
            path = _path(taxonomy)
            specific = any(path == prefix or path.startswith(prefix + ' >') for prefix in SHOPIFY_CATEGORY_MAP if '>' in prefix)
            vague = bool(levels) and _path(levels[0]) in VAGUE_ROOTS and not specific
            return self._check_name(found, 'shopify', ' > '.join(levels), title, vague=vague)
        for text in (type_text, title):
            found = self._keyword(text)
            if found:
                return found, 'keyword', main_phrase(text) if text == title else text
        for t in tags:
            found = self.existing(t) if t and t.strip() else None
            if found:
                return self._check_name(found, 'tag', t.strip(), title, vague=True)
        if self.default_category:
            return self.default_category, 'default', ''
        return None, '', ''
