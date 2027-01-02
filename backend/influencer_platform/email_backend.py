"""Email backend that adds Collabo's registered name and office address to the end of every
email the site sends (account, order, stock-alert, ad and outreach emails alike), then hands
the message to the real backend, EMAIL_DELIVERY_BACKEND (SMTP in production)."""
from django.conf import settings
from django.core.mail import get_connection
from django.core.mail.backends.base import BaseEmailBackend

from .company import with_company_footer


def add_company_footer(message):
    """Add the footer to a Django EmailMessage in place (the plain text and any HTML part)."""
    if getattr(message, 'content_subtype', 'plain') == 'html':
        _, message.body = with_company_footer(None, message.body)
    else:
        message.body, _ = with_company_footer(message.body)
    alternatives = getattr(message, 'alternatives', None)
    if alternatives:
        message.alternatives = [
            (with_company_footer(None, content)[1] if mimetype == 'text/html' and isinstance(content, str) else content, mimetype)
            for content, mimetype in alternatives
        ]
    return message


class CompanyFooterBackend(BaseEmailBackend):
    def __init__(self, fail_silently=False, **kwargs):
        super().__init__(fail_silently=fail_silently)
        self.inner = get_connection(settings.EMAIL_DELIVERY_BACKEND, fail_silently=fail_silently, **kwargs)

    def open(self):
        return self.inner.open()

    def close(self):
        return self.inner.close()

    def send_messages(self, email_messages):
        for message in email_messages or []:
            add_company_footer(message)
        return self.inner.send_messages(email_messages)
