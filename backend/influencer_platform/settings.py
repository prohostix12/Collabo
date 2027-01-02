import os
import platform
from pathlib import Path
from decouple import config
import dj_database_url

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent

# Detect OS for platform-specific defaults
IS_MACOS = platform.system() == 'Darwin'
IS_WINDOWS = platform.system() == 'Windows'
IS_RENDER = 'RENDER' in os.environ

# Define a persistent data directory
# On Render: use /data (persistent disk mount)
# On macOS/Windows (local dev): use BASE_DIR / 'data'
if IS_RENDER:
    _default_data_dir = '/data'
else:
    _default_data_dir = str(BASE_DIR / 'data')
DATA_DIR = Path(config('DATA_DIR', default=_default_data_dir))

SECRET_KEY = config('SECRET_KEY')

DEBUG = config('DEBUG', default=False, cast=bool)



# Application definition

DJANGO_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
]

THIRD_PARTY_APPS = [
    'rest_framework',
    'rest_framework_simplejwt',
    'corsheaders',
    'django_filters',
]

LOCAL_APPS = [
    'accounts',
    'collaborations',
    'payments',
    'social_media',
    'support',
    'landing',
    'ecommerce',
    'pricing',
    'outreach',
    'ads',
    'push',
]

INSTALLED_APPS = DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'influencer_platform.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'influencer_platform.wsgi.application'


# Database Configuration — PostgreSQL only
DATABASE_URL = config('DATABASE_URL', default='')

# SSL is required for remote databases (Render, RDS) but not for local dev
_db_ssl_require = not (IS_MACOS or IS_WINDOWS) or IS_RENDER
_db_sslmode_default = 'require' if IS_RENDER else 'disable' if (IS_MACOS or IS_WINDOWS) else 'prefer'

if DATABASE_URL:
    DATABASES = {
        'default': dj_database_url.parse(
            DATABASE_URL,
            conn_max_age=600,
            ssl_require=_db_ssl_require,
        )
    }
else:
    _db_sslmode = config('DB_SSLMODE', default=_db_sslmode_default)
    _db_options = {}
    if _db_sslmode != 'disable':
        _db_options['sslmode'] = _db_sslmode

    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.postgresql',
            'NAME': config('DB_NAME', default='postgres'),
            'USER': config('DB_USER', default='postgres'),
            'PASSWORD': config('DB_PASSWORD', default=''),
            'HOST': config('DB_HOST', default='localhost'),
            'PORT': config('DB_PORT', default='5432'),
        }
    }
    if _db_options:
        DATABASES['default']['OPTIONS'] = _db_options


# Password validation
AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]

# Internationalization
LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True

# Static files (CSS, JavaScript, Images)
STATIC_URL = '/static/'
STATIC_ROOT = os.path.join(BASE_DIR, 'staticfiles')

STORAGES = {
    "default": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
    },
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedStaticFilesStorage",
    },
}

# Base64-embedded images (product/store photos) in JSON request bodies can be several MB;
# the Django defaults (2.5MB) reject those before our own view code runs.
DATA_UPLOAD_MAX_MEMORY_SIZE = 25 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 25 * 1024 * 1024

MEDIA_URL = '/media/'
# Ensure Media is stored on the Persistent Disk
MEDIA_ROOT = DATA_DIR / 'media'
# Create media root if it doesn't exist (safe for read-only build environments)
try:
    if not os.path.exists(MEDIA_ROOT):
        os.makedirs(MEDIA_ROOT, exist_ok=True)
except OSError:
    # This might happen during Render build time when /data is not mounted
    pass

# Razorpay
RAZORPAY_KEY_ID = config('RAZORPAY_KEY_ID', default='rzp_test_XXXXXXXXXXXXXXXX')
RAZORPAY_KEY_SECRET = config('RAZORPAY_KEY_SECRET', default='XXXXXXXXXXXXXXXXXXXXXXXX')
RAZORPAY_WEBHOOK_SECRET = config('RAZORPAY_WEBHOOK_SECRET', default='')

# Shiprocket
SHIPROCKET_EMAIL = config('SHIPROCKET_EMAIL', default='')
SHIPROCKET_PASSWORD = config('SHIPROCKET_PASSWORD', default='')

# Custom User Model
AUTH_USER_MODEL = 'accounts.User'

# REST Framework Configuration
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'accounts.authentication.SafeJWTAuthentication',
        'rest_framework.authentication.SessionAuthentication',
    ),
    'DEFAULT_PERMISSION_CLASSES': (
        'rest_framework.permissions.IsAuthenticated',
    ),
    'DEFAULT_FILTER_BACKENDS': (
        'django_filters.rest_framework.DjangoFilterBackend',
    ),
    'DEFAULT_PAGINATION_CLASS': 'influencer_platform.pagination.FlexiblePageNumberPagination',
    'PAGE_SIZE': 10,
}

# JWT Settings
from datetime import timedelta
from decimal import Decimal
SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(minutes=config('JWT_ACCESS_TOKEN_MINUTES', default=60 if not DEBUG else 1440, cast=int)),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=config('JWT_REFRESH_TOKEN_DAYS', default=7, cast=int)),
    'ROTATE_REFRESH_TOKENS': config('JWT_ROTATE_REFRESH_TOKENS', default=False, cast=bool),
    'BLACKLIST_AFTER_ROTATION': True,
    'AUTH_HEADER_TYPES': ('Bearer',),
}
# Legacy JWT migration control: keep False during rollout so pre-session tokens expire naturally,
# then enable JWT_REQUIRE_SESSION_ID=True in production after 7 days.
JWT_REQUIRE_SESSION_ID = config('JWT_REQUIRE_SESSION_ID', default=False, cast=bool)

# Explicit RBAC Maker-Checker Policy (secure defaults; overridable via environment variables)
RBAC_MAKER_CHECKER = {
    'enabled': config('RBAC_MAKER_CHECKER_ENABLED', default=True, cast=bool),
    'seller_payout': config('RBAC_MC_SELLER_PAYOUT', default=True, cast=bool),
    'wallet_payout': config('RBAC_MC_WALLET_PAYOUT', default=True, cast=bool),
    'payout_threshold': Decimal(config('RBAC_MC_PAYOUT_THRESHOLD', default='0')),
    'platform_commission': config('RBAC_MC_PLATFORM_COMMISSION', default=True, cast=bool),
    'seller_commission': config('RBAC_MC_SELLER_COMMISSION', default=True, cast=bool),
    'elevated_role_assignment': config('RBAC_MC_ELEVATED_ROLE', default=True, cast=bool),
    'elevated_permission_grant': config('RBAC_MC_ELEVATED_PERM', default=True, cast=bool),
    'elevated_invitation': config('RBAC_MC_ELEVATED_INVITE', default=True, cast=bool),
    'elevated_role_reactivation': config('RBAC_MC_ELEVATED_REACTIVATE', default=True, cast=bool),
    'user_delete': config('RBAC_MC_USER_DELETE', default=True, cast=bool),
    'admin_password_reset': config('RBAC_MC_ADMIN_PW_RESET', default=True, cast=bool),
    'seller_suspend': config('RBAC_MC_SELLER_SUSPEND', default=True, cast=bool),
    'affiliate_rate_change': config('RBAC_MC_AFFILIATE_RATE', default=True, cast=bool),
    'privileged_employee_deactivate': config('RBAC_MC_PRIVILEGED_DEACTIVATE', default=True, cast=bool),
}

# CORS Settings (explicit origins in production; allow-all only in DEBUG dev)
CORS_ALLOW_ALL_ORIGINS = DEBUG
CORS_ALLOW_CREDENTIALS = True

# Stripe Settings
STRIPE_PUBLIC_KEY = config('STRIPE_PUBLISHABLE_KEY', default='')
STRIPE_SECRET_KEY = config('STRIPE_SECRET_KEY', default='')
STRIPE_WEBHOOK_SECRET = config('STRIPE_WEBHOOK_SECRET', default='')

# Celery Settings
CELERY_BROKER_URL = config('REDIS_URL', default='redis://localhost:6379')
CELERY_RESULT_BACKEND = config('REDIS_URL', default='redis://localhost:6379')
CELERY_ACCEPT_CONTENT = ['json']
CELERY_TASK_SERIALIZER = 'json'
CELERY_RESULT_SERIALIZER = 'json'
CELERY_TIMEZONE = TIME_ZONE

# Email Settings
# The backend that delivers mail (the EMAIL_BACKEND env setting, SMTP in production). Every email first goes
# through CompanyFooterBackend, which adds the registered company name and address at the end.
EMAIL_DELIVERY_BACKEND = config('EMAIL_BACKEND', default='django.core.mail.backends.smtp.EmailBackend')
EMAIL_BACKEND = 'influencer_platform.email_backend.CompanyFooterBackend'
EMAIL_HOST = config('EMAIL_HOST', default='')
EMAIL_PORT = config('EMAIL_PORT', default=587, cast=int)
EMAIL_USE_TLS = config('EMAIL_USE_TLS', default=True, cast=bool)
EMAIL_HOST_USER = config('EMAIL_HOST_USER', default='')
EMAIL_HOST_PASSWORD = config('EMAIL_HOST_PASSWORD', default='')
DEFAULT_FROM_EMAIL = config('DEFAULT_FROM_EMAIL', default='')

# Final Production Security & Host validation
ALLOWED_HOSTS = [
    'collabo-backend-uyi4.onrender.com',
    'collabo-backend-y2de.onrender.com',
    '.onrender.com',
    'localhost',
    '127.0.0.1',
    'testserver',
    '13.206.88.135',
    'ec2-13-206-88-135.ap-south-1.compute.amazonaws.com',
    'collabo.co.in',
    'www.collabo.co.in',
    'collabokart.com',
    'www.collabokart.com',
]

# CORS & CSRF Configuration (strict explicit allow-list when DEBUG=False)
CORS_ALLOW_ALL_ORIGINS = DEBUG
CORS_ALLOWED_ORIGINS = [
    "https://collabo-4q46.vercel.app",
    "https://collabo-backend-uyi4.onrender.com",
    "http://localhost:3000",
    "http://collabo.co.in",
    "https://collabo.co.in",
    "http://www.collabo.co.in",
    "https://www.collabo.co.in",
    "http://13.206.88.135",
    "http://collabokart.com",
    "https://collabokart.com",
    "http://www.collabokart.com",
    "https://www.collabokart.com",
]
CSRF_TRUSTED_ORIGINS = [
    "https://collabo-4q46.vercel.app",
    "https://*.onrender.com",
    "http://collabo.co.in",
    "https://collabo.co.in",
    "http://www.collabo.co.in",
    "https://www.collabo.co.in",
    "http://13.206.88.135",
    "http://collabokart.com",
    "https://collabokart.com",
    "http://www.collabokart.com",
    "https://www.collabokart.com",
]


# Security settings for production
if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
    SECURE_BROWSER_XSS_FILTER = True
    SECURE_CONTENT_TYPE_NOSNIFF = True
    X_FRAME_OPTIONS = 'DENY'
    SECURE_SSL_REDIRECT = config('SECURE_SSL_REDIRECT', default=False, cast=bool)
    SESSION_COOKIE_SECURE = config('SESSION_COOKIE_SECURE', default=True, cast=bool)
    CSRF_COOKIE_SECURE = config('CSRF_COOKIE_SECURE', default=True, cast=bool)
    SESSION_COOKIE_HTTPONLY = True
else:
    # Always set proxy header on Render environments
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')




# Frontend URL for password reset and invitation links — defaults safely to https://collabokart.com in production
FRONTEND_URL = config('FRONTEND_URL', default='http://localhost:3000' if DEBUG else 'https://collabokart.com')

# Gupshup WhatsApp / SMS
GUPSHUP_API_KEY = config('GUPSHUP_API_KEY', default='')
GUPSHUP_SOURCE_NUMBER = config('GUPSHUP_SOURCE_NUMBER', default='')
GUPSHUP_APP_NAME = config('GUPSHUP_APP_NAME', default='')
# Gupshup template id for the "back in stock" WhatsApp message (params: name,
# item, link). Leave empty until Meta approves the template — email still sends.
GUPSHUP_TEMPLATE_BACK_IN_STOCK = config('GUPSHUP_TEMPLATE_BACK_IN_STOCK', default='')

# Mobile push (Firebase Cloud Messaging). Absolute path to the Firebase
# service-account JSON; leave empty to switch push off. Never commit that file.
FIREBASE_CREDENTIALS_FILE = config('FIREBASE_CREDENTIALS_FILE', default='')

# Bright Data — Web Unlocker API, used only by the `pricing` app (backend-only,
# never exposed to the frontend) to fetch Amazon/Flipkart product pages for
# competitor price comparison. Leaving these unset just makes price checks a
# no-op (BrightDataNotConfigured, logged and recorded as a failed check) —
# nothing else in the app depends on them being set.
BRIGHTDATA_API_KEY = config('BRIGHTDATA_API_KEY', default='')
BRIGHTDATA_ZONE = config('BRIGHTDATA_ZONE', default='')
BRIGHTDATA_API_URL = config('BRIGHTDATA_API_URL', default='https://api.brightdata.com/request')
BRIGHTDATA_TIMEOUT_SECS = config('BRIGHTDATA_TIMEOUT_SECS', default=30, cast=int)
BRIGHTDATA_COUNTRY = config('BRIGHTDATA_COUNTRY', default='in')

# Bright Data — Dataset API (trigger/poll a pre-built Amazon/Flipkart scraper
# instead of Web Unlocker's raw-HTML-per-URL flow). Same API key as above,
# one dataset per platform. See pricing/brightdata_dataset_client.py.
BRIGHT_DATA_AMAZON_DATASET_ID = config('BRIGHT_DATA_AMAZON_DATASET_ID', default='')
BRIGHT_DATA_FLIPKART_DATASET_ID = config('BRIGHT_DATA_FLIPKART_DATASET_ID', default='')

# Brand outreach (bulk emails to brands): pace and daily cap. The same mailbox also sends order emails,
# so the cap protects it from being blocked for bulk sending.
OUTREACH_DAILY_LIMIT = config('OUTREACH_DAILY_LIMIT', default=200, cast=int)
OUTREACH_DELAY_SECONDS = config('OUTREACH_DELAY_SECONDS', default=4, cast=float)
