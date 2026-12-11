from django.test import TestCase
from rest_framework.test import APIClient

from .models import User


class RegisterFullName(TestCase):
    def test_name_with_spaces_is_accepted(self):
        r = APIClient().post('/api/auth/register/', {
            'email': 'maaz@example.com', 'username': 'Mohammed Maaz Hussain',
            'password': 'pass12345!', 'password_confirm': 'pass12345!',
            'user_type': 'buyer', 'agreed_to_terms': True}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(User.objects.get(email='maaz@example.com').username, 'Mohammed Maaz Hussain')
