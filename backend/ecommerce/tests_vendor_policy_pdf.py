import shutil
import tempfile
from unittest import mock

from django.core.files.storage import FileSystemStorage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User

from .models import Vendor


def pdf(name='policy.pdf', body=b'%PDF-1.4 test'):
    return SimpleUploadedFile(name, body, content_type='application/pdf')


class VendorPolicyPdf(TestCase):
    def setUp(self):
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp, True)
        patcher = mock.patch.object(Vendor._meta.get_field('return_policy_pdf'), 'storage', FileSystemStorage(location=tmp))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.admin = APIClient()
        self.admin.force_authenticate(User.objects.create_superuser(email='a@example.com', username='a', password='pass12345!'))
        self.vendor = Vendor.objects.create(name='SupplierCo')
        self.url = f'/api/ecommerce/vendors/{self.vendor.pk}/'

    def test_upload_download_and_remove(self):
        r = self.admin.patch(self.url, {'return_policy_pdf': pdf()}, format='multipart')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.data['return_policy_pdf_name'], 'policy.pdf')
        self.assertNotIn('return_policy_pdf', r.data)        # no file path handed out
        got = self.admin.get(self.url + 'return-policy/')
        self.assertEqual(b''.join(got.streaming_content), b'%PDF-1.4 test')
        r = self.admin.patch(self.url, {'remove_return_policy_pdf': 'true'}, format='multipart')
        self.assertEqual(r.data['return_policy_pdf_name'], '')
        self.assertEqual(self.admin.get(self.url + 'return-policy/').status_code, 404)

    def test_saving_other_fields_keeps_the_pdf(self):
        self.admin.patch(self.url, {'return_policy_pdf': pdf()}, format='multipart')
        r = self.admin.patch(self.url, {'name': 'Renamed'}, format='json')
        self.assertEqual(r.data['return_policy_pdf_name'], 'policy.pdf')

    def test_only_real_pdfs(self):
        for bad in (pdf('x.pdf', b'<html>'), pdf('x.exe')):
            r = self.admin.patch(self.url, {'return_policy_pdf': bad}, format='multipart')
            self.assertEqual(r.status_code, 400)

    def test_others_cannot_download(self):
        self.admin.patch(self.url, {'return_policy_pdf': pdf()}, format='multipart')
        self.assertEqual(APIClient().get(self.url + 'return-policy/').status_code, 401)
        other = APIClient()
        other.force_authenticate(User.objects.create_user(email='b@example.com', username='b', password='pass12345!', user_type='buyer'))
        self.assertEqual(other.get(self.url + 'return-policy/').status_code, 403)
