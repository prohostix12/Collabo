from django.conf import settings
from django.db import models


class DeviceToken(models.Model):
    """A Firebase Cloud Messaging token for one installed copy of the mobile app.

    The app registers its token after login and removes it on logout. A token
    belongs to whoever last registered it (one phone, many accounts over time),
    and is deleted automatically when Firebase says it is no longer valid."""
    ANDROID, IOS = 'android', 'ios'
    PLATFORMS = ((ANDROID, 'Android'), (IOS, 'iOS'))

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='push_devices')
    token = models.CharField(max_length=512, unique=True)
    platform = models.CharField(max_length=10, choices=PLATFORMS, default=ANDROID)
    created_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-last_seen_at']

    def __str__(self):
        return f"{self.platform} device of user {self.user_id}"
