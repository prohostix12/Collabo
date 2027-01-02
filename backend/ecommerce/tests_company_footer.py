from django.core import mail
from django.core.mail import EmailMultiAlternatives, send_mail
from django.test import SimpleTestCase, override_settings

from influencer_platform.company import COMPANY_ADDRESS, COMPANY_NAME

WRAPPED = dict(EMAIL_BACKEND='influencer_platform.email_backend.CompanyFooterBackend',
               EMAIL_DELIVERY_BACKEND='django.core.mail.backends.locmem.EmailBackend')


@override_settings(**WRAPPED)
class CompanyFooterTests(SimpleTestCase):
    def test_every_email_ends_with_the_registered_name_and_address(self):
        send_mail('Hi', 'Plain text body', 'from@example.com', ['to@example.com'],
                  html_message='<html><body><p>Hello</p></body></html>')
        m = mail.outbox[-1]
        self.assertTrue(m.body.endswith(f'{COMPANY_NAME}, {COMPANY_ADDRESS}'))
        html = m.alternatives[0][0]
        self.assertIn(COMPANY_ADDRESS, html)
        self.assertLess(html.index(COMPANY_ADDRESS), html.index('</body>'))  # inside the body

    def test_added_once_and_for_html_only_messages(self):
        msg = EmailMultiAlternatives('Hi', f'Already has it: {COMPANY_ADDRESS}', 'from@example.com', ['to@example.com'])
        msg.attach_alternative('<p>No body tag</p>', 'text/html')
        msg.send()
        m = mail.outbox[-1]
        self.assertEqual(m.body.count(COMPANY_ADDRESS), 1)
        self.assertEqual(m.alternatives[0][0].count(COMPANY_ADDRESS), 1)

    def test_order_email_footer_names_the_company(self):
        from .order_emails import _wrap_html
        html = _wrap_html('Title', 'Asha', '<p>intro</p>')
        self.assertIn(f'&copy; {COMPANY_NAME}', html)
        self.assertEqual(html.count(COMPANY_ADDRESS), 1)
