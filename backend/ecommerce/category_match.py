"""Finds the existing category for a product in a bulk upload file.

Bulk upload never creates categories. A file's category often isn't written exactly as
the site's category: a small spelling mistake ("Home & Kichen"), Shopify's own category
path ("Home & Garden > Kitchen & Dining > ... > Ice Cube Trays"), or a narrow type
("Lunch Box"). CategoryMatcher tries, in this order, and says which way it found it:

  exact     the name is a category (ignoring case, "&"/"and", and plurals)
  spelling  the name is a category with a small spelling mistake
  shopify   Shopify's category path maps to one of the main categories
  keyword   a word in the type, or else in the product name, points to a main category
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

# Words -> main category, checked in this order (the first that matches wins), first on
# the file's type and then on the product name. More specific products come before the
# audience words, so "Kids Lunch Box" is a kitchen item, not a toy.
KEYWORD_RULES = [
    ('Pooja, Festive & Gifting', r'pooja|puja|diya|rangoli|dandiya|idol|diwali|rakhi|festive|festival|gift'),
    ('Jewellery & Watches', r'jewel|earring|necklace|bracelet|pendant|anklet|bangle|jhumka|mangalsutra|watch(es)?\b'),
    ('Mobile & Computer Accessories', r'mobile|phone|smartphone|laptop|computer|keyboard|mouse|usb|charger|tablet|selfie'),
    ('Car & Motorbike', r'car\b|cars\b|bike|motorbike|motorcycle|helmet|vehicle|tyre|tire\b|scooter'),
    ('Bath, Cleaning & Laundry', r'clean|laundry|washing|mop|scrub|bath|toilet|detergent|lint|broom|duster|wiper|cloth dryer|clothes dryer'),
    ('Home & Kitchen', r'kitchen|cook|lunch ?box|tiffin|bottle|ice (cube|tray)|tray|utensil|spoon|knife|cutter|peeler|grater|slicer|'
                       r'chopper|container|jar|canister|storage|rack|organi[sz]er|hook|mug|cup|tumbler|glass|plate|bowl|dining|'
                       r'tableware|egg|pizza|cookie|baking|strainer|colander|sieve|kettle|flask|apron|hanger|lunch|dispenser'),
    ('Home Decor & Lighting', r'decor|lamp|light|candle|vase|artificial (flower|plant)|wall (art|sticker)|photo frame|curtain|cushion|bedsheet|pillow'),
    ('Garden & Outdoor', r'garden|plant|pruning|seed|outdoor|camping|umbrella|parasol|lawn'),
    ('Beauty & Personal Care', r'beauty|makeup|make-up|cosmetic|hair|skin|facial|face (mask|wash)|nail|lipstick|lip balm|comb|shav|beard|perfume|groom'),
    ('Health, Wellness & Fitness', r'fitness|exercise|yoga|gym|sport|massage|health|medical|pill|skipping|dumbbell|swim'),
    ('Toys, Games & Baby', r'toy|game|puzzle|baby|kid|infant|doll|play'),
    ('Stationery & Office', r'stationery|office|pen\b|pens\b|pencil|notebook|diary|paper|file|folder|craft|paint|marker|stapler|desk'),
    ('Fashion, Bags & Luggage', r'bag|wallet|purse|luggage|travel|pouch|backpack|cap\b|hat\b|sock|glove|scarf|shawl|belt|clothing|apparel'),
    ('Home Improvement & Tools', r'tool|drill|screw|hardware|tape|adhesive|repair|plier|hammer|spanner|wrench|padlock|lock\b'),
    ('Electronics & Gadgets', r'electronic|gadget|speaker|headphone|earphone|torch|flashlight|fan\b|battery|remote|smart'),
    ('Everyday Essentials', r'pet\b|pets\b|dog|cat\b|cats\b|food|snack'),
]
_KEYWORD_RES = [(cat, re.compile(r'\b(?:' + rx + r')', re.I)) for cat, rx in KEYWORD_RULES]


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
    def __init__(self, category_names, default_category=None):
        self.by_lower, self.by_key = {}, {}
        for name in category_names:
            self.by_lower[name.lower()] = name
            self.by_key.setdefault(category_key(name), name)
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

    def _keyword(self, text):
        for target, rx in _KEYWORD_RES:
            if text and rx.search(text) and self.existing(target):
                return self.existing(target)
        return None

    def match(self, names, taxonomy='', type_text='', title=''):
        """(category, how, from_value) for the first way that finds one, else (None, '', '').

        names     candidate names, most specific first (exact matching tries all of them)
        taxonomy  a Shopify-style path "A > B > C", if the file has one
        type_text the file's own type/category text, for spelling and keywords
        title     the product name, for keywords when nothing else matched
        """
        names = [n.strip() for n in names if n and n.strip()]
        for n in names:
            found = self.existing(n)
            if found:
                return found, 'exact', n
        for n in [type_text] + [p.strip() for p in reversed((taxonomy or '').split('>'))]:
            found = self._spelling(n) if n and n.strip() else None
            if found:
                return found, 'spelling', n.strip()
        found = self._shopify(taxonomy)
        if found:
            return found, 'shopify', ' > '.join(p.strip() for p in taxonomy.split('>') if p.strip())
        for text in (type_text, title):
            found = self._keyword(text)
            if found:
                return found, 'keyword', text
        if self.default_category:
            return self.default_category, 'default', ''
        return None, '', ''
