"""Referral points pages: the admin ranking and rounds, and each user's own points."""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db.models import Count, Q, Sum
from django.shortcuts import get_object_or_404
from rest_framework import permissions, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from accounts.rbac import user_has_any_permission
from .models import ReferralPointEntry, ReferralRound
from .referral_points import current_round, start_new_round

User = get_user_model()
VIEW_PERMS = ('marketing.view', 'marketing.manage', 'finance.view', 'finance.manage', 'customers.view')
MANAGE_PERMS = ('marketing.manage', 'finance.manage')


def _pts(value):
    """Points always shown with two decimals, e.g. '74.90'."""
    return str(Decimal(value or 0).quantize(Decimal('0.01')))


def _round_json(r, open_id):
    return {'id': r.id, 'number': r.number, 'started_at': r.started_at, 'ended_at': r.ended_at,
            'is_current': r.id == open_id}


def _friend_name(u):
    if u is None:
        return 'Deleted account'
    full = f"{u.first_name or ''} {u.last_name or ''}".strip()
    return full or u.username


def _entry_json(e, admin=False):
    data = {
        'id': e.id, 'friend': 'You' if e.kind == 'own_first_order' else _friend_name(e.buyer), 'kind': e.kind, 'kind_label': e.get_kind_display(),
        'status': e.status, 'points': _pts(e.points), 'created_at': e.created_at, 'confirmed_at': e.confirmed_at,
        'round': e.round.number if e.round_id else None,
    }
    if admin:
        data.update(order_id=e.order.order_id if e.order_id else None, order_status=e.order.status if e.order_id else None,
                    order_value=_pts(e.order_value), rate=_pts(e.rate), flagged=e.flagged, flag_reason=e.flag_reason,
                    buyer_id=e.buyer_id)
    return data


@api_view(['GET'])
@permission_classes([permissions.IsAuthenticated])
def my_referral_points(request):
    """The signed-in user's points in the current round, pending points, and recent entries."""
    rnd = current_round()
    mine = ReferralPointEntry.objects.filter(earner=request.user)
    points = mine.filter(round=rnd, status='confirmed').aggregate(t=Sum('points'))['t'] or 0
    pending = mine.filter(status='pending').aggregate(t=Sum('points'))['t'] or 0
    # This round's entries and orders still waiting for delivery, so the list adds up to what's shown.
    entries = mine.filter(Q(round=rnd, status='confirmed') | Q(status='pending')).select_related('buyer', 'round')[:50]
    return Response({
        'round': {'number': rnd.number, 'started_at': rnd.started_at},
        'points': _pts(points), 'pending': _pts(pending),
        'entries': [_entry_json(e) for e in entries],
    })


@api_view(['GET'])
@permission_classes([permissions.IsAuthenticated])
def admin_rounds(request):
    if not user_has_any_permission(request.user, VIEW_PERMS):
        return Response({'error': 'Not allowed'}, status=status.HTTP_403_FORBIDDEN)
    open_round = current_round()
    return Response([_round_json(r, open_round.id) for r in ReferralRound.objects.all()])


@api_view(['POST'])
@permission_classes([permissions.IsAuthenticated])
def admin_start_round(request):
    """End the current round (its ranking becomes final) and start the next at zero."""
    if not user_has_any_permission(request.user, MANAGE_PERMS):
        return Response({'error': 'Not allowed'}, status=status.HTTP_403_FORBIDDEN)
    expected = request.data.get('current_round')
    open_round = current_round()
    if str(expected) != str(open_round.number):
        return Response({'error': f'Round {open_round.number} is the current round. Refresh and try again.'},
                        status=status.HTTP_409_CONFLICT)
    new = start_new_round(request.user)
    return Response(_round_json(new, new.id), status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([permissions.IsAuthenticated])
def admin_ranking(request):
    """Every referrer's points in one round, highest first. ?round=<id> (default: current),
    ?q= search by name/email/phone, ?page=&page_size=."""
    if not user_has_any_permission(request.user, VIEW_PERMS):
        return Response({'error': 'Not allowed'}, status=status.HTTP_403_FORBIDDEN)
    open_round = current_round()
    rid = request.query_params.get('round', '')
    rnd = get_object_or_404(ReferralRound, pk=rid) if rid.isdigit() else open_round
    is_current = rnd.pk == open_round.pk

    rows = {r['earner']: r for r in ReferralPointEntry.objects.filter(round=rnd, status='confirmed').values('earner').annotate(
        points=Sum('points'),
        orders=Count('id', filter=Q(kind__in=('first_order', 'order'))),
        flagged=Count('id', filter=Q(flagged=True, kind__in=('first_order', 'order'))),
    )}
    pending = {}
    if is_current:  # orders not delivered yet only ever count towards the open round
        for r in ReferralPointEntry.objects.filter(status='pending').values('earner').annotate(
                points=Sum('points'), flagged=Count('id', filter=Q(flagged=True))):
            pending[r['earner']] = r
            rows.setdefault(r['earner'], {'earner': r['earner'], 'points': 0, 'orders': 0, 'flagged': 0})

    users = {u.id: u for u in User.objects.filter(pk__in=rows.keys())}
    friends = dict(User.objects.filter(referred_by__in=rows.keys()).values('referred_by').annotate(n=Count('id')).values_list('referred_by', 'n'))
    ranked = sorted(rows.values(), key=lambda r: (-(r['points'] or 0), r['earner']))
    out, rank, last = [], 0, None
    for i, r in enumerate(ranked, start=1):
        if r['points'] != last:
            rank, last = i, r['points']
        u = users.get(r['earner'])
        if u is None:
            continue
        p = pending.get(r['earner'], {})
        out.append({
            'rank': rank, 'user_id': u.id, 'name': _friend_name(u), 'username': u.username, 'email': u.email,
            'phone': u.phone or '', 'user_type': u.user_type,
            'points': _pts(r['points']), 'pending': _pts(p.get('points')),
            'orders': r['orders'], 'friends': friends.get(u.id, 0),
            'flagged': r['flagged'] + (p.get('flagged') or 0),
        })

    q = (request.query_params.get('q') or '').strip().lower()
    if q:
        out = [r for r in out if q in r['name'].lower() or q in r['username'].lower() or q in (r['email'] or '').lower() or q in r['phone']]
    try:
        page = max(1, int(request.query_params.get('page', 1)))
        size = max(1, min(int(request.query_params.get('page_size', 50)), 200))
    except ValueError:
        page, size = 1, 50
    return Response({
        'round': _round_json(rnd, open_round.id),
        'count': len(out),
        'total_points': _pts(sum((r['points'] or 0) for r in rows.values())),
        'results': out[(page - 1) * size: page * size],
    })


@api_view(['GET'])
@permission_classes([permissions.IsAuthenticated])
def admin_user_entries(request, user_id):
    """One referrer's entries: ?round=<id> for that round's confirmed entries (plus pending
    ones when it is the current round); without it, everything."""
    if not user_has_any_permission(request.user, VIEW_PERMS):
        return Response({'error': 'Not allowed'}, status=status.HTTP_403_FORBIDDEN)
    user = get_object_or_404(User, pk=user_id)
    qs = ReferralPointEntry.objects.filter(earner=user).select_related('buyer', 'order', 'round')
    rid = request.query_params.get('round', '')
    if rid.isdigit():
        open_round = current_round()
        match = Q(round_id=int(rid))
        if int(rid) == open_round.pk:
            match |= Q(status='pending')
        qs = qs.filter(match)
    return Response({'user': {'id': user.id, 'name': _friend_name(user), 'email': user.email},
                     'entries': [_entry_json(e, admin=True) for e in qs[:500]]})
