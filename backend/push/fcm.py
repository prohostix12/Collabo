"""Send mobile push notifications through Firebase Cloud Messaging (HTTP v1).

Configuration (server .env):
    FIREBASE_CREDENTIALS_FILE  absolute path to the Firebase service-account JSON
                               (Firebase console → Project settings → Service
                               accounts → Generate new private key). Keep it out
                               of git.

Until that is set, every send is a silent no-op, so callers never need to check.
Sending never raises: push is a best-effort extra on top of email/WhatsApp.
"""
import json
import logging
import threading

from django.conf import settings
from django.db import transaction

logger = logging.getLogger(__name__)

SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'
_session = None
_project_id = None
_lock = threading.Lock()


def _client():
    """Authorised HTTP session + project id, created once per process."""
    global _session, _project_id
    path = getattr(settings, 'FIREBASE_CREDENTIALS_FILE', '')
    if not path:
        return None, None
    with _lock:
        if _session is None:
            try:
                from google.auth.transport.requests import AuthorizedSession
                from google.oauth2 import service_account
                with open(path, encoding='utf-8') as fh:
                    info = json.load(fh)
                creds = service_account.Credentials.from_service_account_info(info, scopes=[SCOPE])
                _session, _project_id = AuthorizedSession(creds), info['project_id']
            except Exception:
                logger.exception('Push disabled: could not load Firebase credentials from %s', path)
                return None, None
    return _session, _project_id


def is_configured():
    return bool(getattr(settings, 'FIREBASE_CREDENTIALS_FILE', ''))


def _message(token, title, body, route, image):
    data = {'route': route or '/'}
    notification = {'title': title[:120], 'body': body[:400]}
    if image and image.startswith('https://'):
        notification['image'] = image
    return {'message': {
        'token': token,
        'notification': notification,
        'data': data,
        'android': {'priority': 'high', 'notification': {'channel_id': 'collabo_updates', 'sound': 'default'}},
        'apns': {'payload': {'aps': {'sound': 'default'}}},
    }}


# FCM v1 error codes meaning "this token will never work again".
_DEAD = {'UNREGISTERED', 'NOT_FOUND', 'INVALID_ARGUMENT', 'SENDER_ID_MISMATCH'}


def send_to_user_now(user, title, body, route='/', image=''):
    """Send synchronously to every device of `user`. Returns devices reached."""
    from .models import DeviceToken

    if not user or not is_configured():
        return 0
    session, project = _client()
    if session is None:
        return 0
    url = f'https://fcm.googleapis.com/v1/projects/{project}/messages:send'
    reached = 0
    for device in DeviceToken.objects.filter(user=user):
        try:
            r = session.post(url, json=_message(device.token, title, body, route, image), timeout=10)
        except Exception:
            logger.exception('Push send failed (network) for device %s', device.pk)
            continue
        if r.status_code == 200:
            reached += 1
            continue
        try:
            status = r.json().get('error', {}).get('status', '')
            details = r.json().get('error', {}).get('details', [])
            codes = {d.get('errorCode') for d in details if isinstance(d, dict)} | {status}
        except ValueError:
            codes = set()
        if codes & _DEAD or r.status_code == 404:
            device.delete()       # uninstalled app / stale token
        else:
            logger.warning('Push send failed for device %s: %s %s', device.pk, r.status_code, r.text[:300])
    return reached


def send_to_user(user, title, body, route='/', image=''):
    """Fire-and-forget: sends after the current DB transaction commits, on a
    background thread, so web requests and Celery tasks are never slowed down."""
    if not user or not is_configured():
        return

    def _go():
        try:
            send_to_user_now(user, title, body, route, image)
        except Exception:
            logger.exception('Push send crashed for user %s', getattr(user, 'pk', None))

    transaction.on_commit(lambda: threading.Thread(target=_go, daemon=True).start())
