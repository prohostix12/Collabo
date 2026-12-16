from xml.sax.saxutils import escape

from django.conf import settings
from django.http import HttpResponse
from django.views.decorators.cache import cache_page
from django.views.decorators.http import require_safe

from accounts.models import SellerProfile
from .models import Product

# Public, indexable pages of the React app (see the routes in src/App.js).
STATIC_PATHS = [
    ('/', 'daily', '1.0'),
    ('/sell', 'weekly', '0.8'),
    ('/sell/how-it-works', 'monthly', '0.6'),
    ('/about', 'monthly', '0.5'),
    ('/services', 'monthly', '0.5'),
    ('/creators', 'monthly', '0.5'),
    ('/shipping-policy', 'yearly', '0.3'),
    ('/return-policy', 'yearly', '0.3'),
    ('/privacy', 'yearly', '0.3'),
    ('/terms', 'yearly', '0.3'),
]


def _url(base, path, lastmod=None, changefreq='weekly', priority='0.5'):
    parts = [f'<loc>{escape(base + path)}</loc>']
    if lastmod:
        parts.append(f'<lastmod>{lastmod.date().isoformat()}</lastmod>')
    parts.append(f'<changefreq>{changefreq}</changefreq>')
    parts.append(f'<priority>{priority}</priority>')
    return '  <url>' + ''.join(parts) + '</url>'


@require_safe
@cache_page(60 * 60)
def sitemap_xml(request):
    base = settings.FRONTEND_URL.rstrip('/')
    urls = [_url(base, path, None, freq, prio) for path, freq, prio in STATIC_PATHS]

    stores = SellerProfile.objects.filter(
        verification_status='approved', store_slug__isnull=False, store_visible=True,
    ).exclude(store_slug='').order_by('id')
    for s in stores:
        urls.append(_url(base, f'/store/{s.store_slug}', None, 'weekly', '0.6'))

    # Same visibility rule the storefront uses for buyers: approved and active.
    products = Product.objects.filter(status='approved', is_active=True).order_by('id')
    for p in products.only('id', 'updated_at'):
        urls.append(_url(base, f'/?pid={p.id}', p.updated_at, 'weekly', '0.7'))

    body = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + '\n'.join(urls) + '\n</urlset>\n'
    )
    return HttpResponse(body, content_type='application/xml; charset=utf-8')
