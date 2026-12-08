from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static
from django.http import JsonResponse
from ecommerce.seo import sitemap_xml

def api_root(request):
    return JsonResponse({
        'message': 'Collabo API',
        'version': '1.0.0',
        'endpoints': {
            'admin': '/admin/',
            'auth': '/api/auth/',
            'collaborations': '/api/collaborations/',
            'payments': '/api/payments/',
            'social-media': '/api/social-media/',
            'support': '/api/support/',
            'landing': '/api/landing/',
            'ecommerce': '/api/ecommerce/',
            'pricing': '/api/pricing/',
        },
        'status': 'running'
    })

urlpatterns = [
    path('', api_root, name='api-root'),
    path('sitemap.xml', sitemap_xml, name='sitemap'),
    path('admin/', admin.site.urls),
    path('api/auth/', include('accounts.urls')),
    path('api/collaborations/', include('collaborations.urls')),
    path('api/payments/', include('payments.urls')),
    path('api/social-media/', include('social_media.urls')),
    path('api/support/', include('support.urls')),
    path('api/landing/', include('landing.urls')),
    path('api/ecommerce/', include('ecommerce.urls')),
    path('api/pricing/', include('pricing.urls')),
    path('api/outreach/', include('outreach.urls')),
    path('api/ads/', include('ads.urls')),
    path('api/push/', include('push.urls')),
]

# Serve Media and Static files for local and production-at-scale (Render deployment fix)
urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
