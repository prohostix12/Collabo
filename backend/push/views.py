from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import DeviceToken


class DeviceView(APIView):
    """POST   {token, platform}  register this phone for the logged-in user
    DELETE {token}            forget it (called on logout)"""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        token = str(request.data.get('token') or '').strip()
        platform = request.data.get('platform') or DeviceToken.ANDROID
        if not token or len(token) > 512:
            return Response({'error': 'A valid token is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if platform not in dict(DeviceToken.PLATFORMS):
            return Response({'error': 'platform must be android or ios.'}, status=status.HTTP_400_BAD_REQUEST)
        # One phone = one token; if another account used this phone before, it moves to this one.
        _, created = DeviceToken.objects.update_or_create(
            token=token, defaults={'user': request.user, 'platform': platform})
        return Response({'registered': True}, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    def delete(self, request):
        token = str(request.data.get('token') or request.query_params.get('token') or '').strip()
        if token:
            DeviceToken.objects.filter(token=token, user=request.user).delete()
        return Response({'registered': False})
