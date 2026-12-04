"""Phase 3 RBAC backend services:
- Secure employee invitations (hashed single-use expiring tokens)
- Employee activation/deactivation & session revocation
- Sensitive action maker-checker approval workflows with atomic execution
"""

import hashlib
import secrets
from datetime import timedelta
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import PermissionDenied, ValidationError
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone

from .models import ApprovalAuditLog, SellerProfile, UserSession
from .rbac import (
    _assert_actor_has_rbac_perm,
    _assert_not_last_super_admin,
    _block_escalation,
    assign_role_to_user,
    get_user_permissions,
    grant_permission_to_role,
    is_admin_employee,
    is_super_admin,
    log_rbac_event,
    set_user_role_active,
    user_has_any_permission,
)
from .rbac_models import EmployeeInvitation, Permission, Role, SensitiveActionApproval, UserRole

User = get_user_model()


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode('utf-8')).hexdigest()


def resolve_frontend_base_url() -> str:
    """Resolve FRONTEND_URL safely: in production (DEBUG=False), never emit localhost links."""
    base = (getattr(settings, 'FRONTEND_URL', '') or '').strip().rstrip('/')
    if not getattr(settings, 'DEBUG', False):
        if not base or 'localhost' in base or '127.0.0.1' in base:
            return 'https://collabokart.com'
    return base or 'http://localhost:3000'


def _send_invitation_email(*, email: str, raw_token: str, role_names: list, inviter_email: str, expires_at):
    frontend_base = resolve_frontend_base_url()
    accept_url = f'{frontend_base}/accept-invite?token={raw_token}'
    subject = 'You have been invited to Collabo Admin'
    body = (
        f'Hello,\n\n'
        f'{inviter_email} has invited you to join the Collabo Admin Console '
        f'with role(s): {", ".join(role_names)}.\n\n'
        f'Accept your invitation here:\n{accept_url}\n\n'
        f'This invitation is single-use and expires on {expires_at.strftime("%Y-%m-%d %H:%M UTC")}.\n'
    )
    from_email = getattr(settings, 'DEFAULT_FROM_EMAIL', '') or 'no-reply@collabo.co.in'
    send_mail(subject, body, from_email, [email], fail_silently=True)


# ===========================================================================
# 1. Employee Invitations
# ===========================================================================

def _assert_actor_can_assign_roles(actor, roles, *, ip_address=None, user_agent=''):
    if is_super_admin(actor):
        return
    actor_perms = get_user_permissions(actor)
    for role in roles:
        if role.is_super_admin:
            _block_escalation(
                actor=actor,
                message='Only a Super Admin can invite an employee with the Super Admin role.',
                target_role=role,
                ip_address=ip_address,
                user_agent=user_agent,
            )
        role_perms = set(role.permissions.filter(is_active=True).values_list('code', flat=True))
        unheld = sorted(role_perms - actor_perms)
        if unheld:
            _block_escalation(
                actor=actor,
                message=(
                    f"Cannot invite with role '{role.name}' because it grants permissions "
                    f"you do not hold: {', '.join(unheld)}."
                ),
                target_role=role,
                changes={'unheld_permissions': unheld},
                ip_address=ip_address,
                user_agent=user_agent,
            )


def invite_employee(
    *,
    actor,
    email: str,
    role_ids: list,
    expires_in_hours: int = 72,
    notes: str = '',
    ip_address=None,
    user_agent: str = '',
) -> EmployeeInvitation:
    """Create a secure, expiring, single-use employee invitation with one or more RBAC roles."""
    _assert_actor_has_rbac_perm(
        actor,
        {'roles.manage', 'users.manage'},
        ip_address=ip_address,
        user_agent=user_agent,
    )

    normalized_email = (email or '').strip().lower()
    if not normalized_email:
        raise ValidationError('A valid email address is required.')

    unique_role_ids = list(dict.fromkeys(role_ids or []))
    if not unique_role_ids:
        raise ValidationError('At least one active role must be selected.')

    roles = list(Role.objects.filter(id__in=unique_role_ids, is_active=True))
    if len(roles) != len(unique_role_ids):
        raise ValidationError('One or more selected roles do not exist or are inactive.')

    _assert_actor_can_assign_roles(actor, roles, ip_address=ip_address, user_agent=user_agent)

    # Mark stale pending invitations for this email as expired before duplicate check
    now = timezone.now()
    EmployeeInvitation.objects.filter(
        email__iexact=normalized_email, status='pending', expires_at__lte=now
    ).update(status='expired')

    if EmployeeInvitation.objects.filter(email__iexact=normalized_email, status='pending').exists():
        raise ValidationError(
            f'An active pending invitation already exists for {normalized_email}. '
            'Resend or cancel the existing invitation instead.'
        )

    raw_token = secrets.token_urlsafe(32)
    expires_at = now + timedelta(hours=max(1, min(int(expires_in_hours or 72), 720)))

    with transaction.atomic():
        invitation = EmployeeInvitation.objects.create(
            email=normalized_email,
            token_hash=_hash_token(raw_token),
            invited_by=actor,
            status='pending',
            expires_at=expires_at,
            notes=notes or '',
        )
        invitation.roles.set(roles)

        log_rbac_event(
            actor=actor,
            action='employee_invited',
            target_label=f'Invited {normalized_email}',
            changes={
                'invitation_id': invitation.id,
                'email': normalized_email,
                'roles': [r.slug for r in roles],
                'expires_at': expires_at.isoformat(),
            },
            reason=notes or '',
            ip_address=ip_address,
            user_agent=user_agent,
        )

    _send_invitation_email(
        email=normalized_email,
        raw_token=raw_token,
        role_names=[r.name for r in roles],
        inviter_email=actor.email,
        expires_at=expires_at,
    )
    return invitation


def resend_employee_invitation(
    *,
    actor,
    invitation: EmployeeInvitation,
    expires_in_hours: int = 72,
    ip_address=None,
    user_agent: str = '',
) -> EmployeeInvitation:
    """Rotate token, extend expiry, and resend an employee invitation."""
    _assert_actor_has_rbac_perm(
        actor,
        {'roles.manage', 'users.manage'},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    if invitation.status not in ('pending', 'expired'):
        raise ValidationError(f"Cannot resend an invitation with status '{invitation.status}'.")

    roles = list(invitation.roles.filter(is_active=True))
    _assert_actor_can_assign_roles(actor, roles, ip_address=ip_address, user_agent=user_agent)

    raw_token = secrets.token_urlsafe(32)
    new_expires_at = timezone.now() + timedelta(hours=max(1, min(int(expires_in_hours or 72), 720)))

    with transaction.atomic():
        invitation.token_hash = _hash_token(raw_token)
        invitation.status = 'pending'
        invitation.expires_at = new_expires_at
        invitation.save(update_fields=['token_hash', 'status', 'expires_at', 'updated_at'])

        log_rbac_event(
            actor=actor,
            action='invitation_resent',
            target_label=f'Resent invite to {invitation.email}',
            changes={'invitation_id': invitation.id, 'expires_at': new_expires_at.isoformat()},
            ip_address=ip_address,
            user_agent=user_agent,
        )

    _send_invitation_email(
        email=invitation.email,
        raw_token=raw_token,
        role_names=[r.name for r in roles],
        inviter_email=actor.email,
        expires_at=new_expires_at,
    )
    return invitation


def cancel_employee_invitation(
    *,
    actor,
    invitation: EmployeeInvitation,
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> EmployeeInvitation:
    _assert_actor_has_rbac_perm(
        actor,
        {'roles.manage', 'users.manage'},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    if invitation.status != 'pending':
        raise ValidationError(f"Only pending invitations can be cancelled (current status: '{invitation.status}').")

    with transaction.atomic():
        invitation.status = 'cancelled'
        invitation.cancelled_by = actor
        invitation.cancelled_at = timezone.now()
        invitation.save(update_fields=['status', 'cancelled_by', 'cancelled_at', 'updated_at'])

        log_rbac_event(
            actor=actor,
            action='invitation_cancelled',
            target_label=f'Cancelled invite for {invitation.email}',
            changes={'invitation_id': invitation.id, 'email': invitation.email},
            reason=reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
    return invitation


def accept_employee_invitation(
    *,
    raw_token: str,
    email: str = '',
    username: str = '',
    password: str = '',
    ip_address=None,
    user_agent: str = '',
):
    """Accept a single-use, unexpired employee invitation and assign its RBAC roles."""
    cleaned_token = (raw_token or '').strip()
    if not cleaned_token:
        raise ValidationError('Invitation token is required.')

    token_hash = _hash_token(cleaned_token)

    with transaction.atomic():
        invitation = (
            EmployeeInvitation.objects.select_for_update()
            .filter(token_hash=token_hash)
            .first()
        )
        if invitation is None:
            raise ValidationError('Invalid or already-used invitation token.')

        if email and email.strip().lower() != invitation.email.lower():
            raise ValidationError('The provided email address does not match this invitation.')

        if invitation.status != 'pending':
            raise ValidationError(f"This invitation is no longer valid (status: '{invitation.status}').")

        if timezone.now() >= invitation.expires_at:
            invitation.status = 'expired'
            invitation.save(update_fields=['status', 'updated_at'])
            raise ValidationError('This invitation has expired. Ask an administrator to resend it.')

        existing_user = User.objects.filter(email__iexact=invitation.email).first()
        if existing_user is not None:
            user = existing_user
            update_fields = []
            if user.user_type != 'admin':
                user.user_type = 'admin'
                update_fields.append('user_type')
            if not user.is_staff:
                user.is_staff = True
                update_fields.append('is_staff')
            if not user.is_active:
                user.is_active = True
                update_fields.append('is_active')
            if not user.is_verified:
                user.is_verified = True
                update_fields.append('is_verified')
            if update_fields:
                user.save(update_fields=update_fields)
        else:
            if not password or len(password) < 8:
                raise ValidationError('Password must be at least 8 characters long.')
            validate_password(password)

            chosen_username = (username or invitation.email.split('@')[0]).strip()
            base_username = chosen_username
            suffix = 1
            while User.objects.filter(username__iexact=chosen_username).exists():
                chosen_username = f'{base_username}{suffix}'
                suffix += 1

            user = User.objects.create_user(
                username=chosen_username,
                email=invitation.email,
                password=password,
                user_type='admin',
                is_staff=True,
                is_active=True,
                is_verified=True,
            )

        assigned_slugs = []
        for role in invitation.roles.filter(is_active=True):
            assignment, created = UserRole.objects.get_or_create(
                user=user,
                role=role,
                defaults={
                    'is_active': True,
                    'assigned_by': invitation.invited_by,
                    'notes': f'Assigned via invitation #{invitation.id}',
                },
            )
            if not created and not assignment.is_active:
                assignment.is_active = True
                assignment.deactivated_at = None
                assignment.deactivated_by = None
                assignment.save()
            assigned_slugs.append(role.slug)

        invitation.status = 'accepted'
        invitation.accepted_by = user
        invitation.accepted_at = timezone.now()
        invitation.save(update_fields=['status', 'accepted_by', 'accepted_at', 'updated_at'])

        log_rbac_event(
            actor=user,
            action='invitation_accepted',
            target_user=user,
            target_label=f'{user.email} accepted invite #{invitation.id}',
            changes={'invitation_id': invitation.id, 'roles': assigned_slugs},
            ip_address=ip_address,
            user_agent=user_agent,
        )

    return user, invitation


# ===========================================================================
# 2. Employee Activation/Deactivation & Session Revocation
# ===========================================================================

def set_employee_active(
    *,
    actor,
    target_user,
    is_active: bool,
    revoke_sessions: bool = True,
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
):
    """Activate or deactivate an admin employee account, revoking all active sessions on deactivation."""
    _assert_actor_has_rbac_perm(
        actor,
        {'users.manage', 'roles.manage'},
        target_user=target_user,
        ip_address=ip_address,
        user_agent=user_agent,
    )

    if actor.pk == target_user.pk and not is_active:
        _block_escalation(
            actor=actor,
            message='You cannot deactivate your own account.',
            target_user=target_user,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    if is_super_admin(target_user) and not is_super_admin(actor):
        _block_escalation(
            actor=actor,
            message='Only a Super Admin can modify another Super Admin account.',
            target_user=target_user,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    if not is_active and is_super_admin(target_user):
        sa_role = Role.objects.filter(is_super_admin=True, is_active=True).first()
        if sa_role is not None:
            _assert_not_last_super_admin(target_user, sa_role)

    old_active = target_user.is_active
    revoked_count = 0
    with transaction.atomic():
        if old_active != is_active:
            target_user.is_active = is_active
            target_user.save(update_fields=['is_active'])
            log_rbac_event(
                actor=actor,
                action='employee_activated' if is_active else 'employee_deactivated',
                target_user=target_user,
                target_label=target_user.email,
                changes={'is_active': {'old': old_active, 'new': is_active}},
                reason=reason,
                ip_address=ip_address,
                user_agent=user_agent,
            )

        if not is_active and revoke_sessions:
            revoked_count = UserSession.objects.filter(user=target_user, revoked=False).update(
                revoked=True,
                revoked_at=timezone.now(),
            )
            if revoked_count:
                log_rbac_event(
                    actor=actor,
                    action='sessions_revoked_all',
                    target_user=target_user,
                    target_label=f'Revoked {revoked_count} session(s) for {target_user.email}',
                    changes={'revoked_count': revoked_count, 'trigger': 'employee_deactivated'},
                    reason=reason,
                    ip_address=ip_address,
                    user_agent=user_agent,
                )

    return target_user, revoked_count


def revoke_employee_session(
    *,
    actor,
    target_user,
    session_id,
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> UserSession:
    """Revoke a specific employee UserSession so its JWT is rejected immediately."""
    _assert_actor_has_rbac_perm(
        actor,
        {'users.manage', 'roles.manage'},
        target_user=target_user,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    if is_super_admin(target_user) and not is_super_admin(actor) and actor.pk != target_user.pk:
        _block_escalation(
            actor=actor,
            message='Only a Super Admin can revoke sessions of a Super Admin.',
            target_user=target_user,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    session = UserSession.objects.filter(user=target_user, session_id=session_id).first()
    if session is None:
        raise ValidationError('Session not found for this employee.')

    if not session.revoked:
        with transaction.atomic():
            session.revoked = True
            session.revoked_at = timezone.now()
            session.save(update_fields=['revoked', 'revoked_at'])
            log_rbac_event(
                actor=actor,
                action='session_revoked',
                target_user=target_user,
                target_label=f'Session {session.device_name} ({target_user.email})',
                changes={'session_id': str(session.session_id), 'device': session.device_name},
                reason=reason,
                ip_address=ip_address,
                user_agent=user_agent,
            )
    return session


def revoke_all_employee_sessions(
    *,
    actor,
    target_user,
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> int:
    _assert_actor_has_rbac_perm(
        actor,
        {'users.manage', 'roles.manage'},
        target_user=target_user,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    if is_super_admin(target_user) and not is_super_admin(actor) and actor.pk != target_user.pk:
        _block_escalation(
            actor=actor,
            message='Only a Super Admin can revoke sessions of a Super Admin.',
            target_user=target_user,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    with transaction.atomic():
        count = UserSession.objects.filter(user=target_user, revoked=False).update(
            revoked=True,
            revoked_at=timezone.now(),
        )
        log_rbac_event(
            actor=actor,
            action='sessions_revoked_all',
            target_user=target_user,
            target_label=f'Revoked {count} session(s) for {target_user.email}',
            changes={'revoked_count': count},
            reason=reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
    return count


# ===========================================================================
# 3. Sensitive Action Approval Workflows (Maker-Checker / Four-Eyes)
# ===========================================================================

APPROVER_PERMISSIONS_BY_ACTION = {
    'seller_payout': {'payouts.approve', 'payouts.manage'},
    'wallet_payout': {'payouts.approve', 'payouts.manage'},
    'platform_commission': {'settings.edit', 'settings.manage', 'finance.manage'},
    'seller_commission': {'finance.edit', 'finance.manage'},
    'elevated_role_assignment': {'roles.manage', 'users.manage'},
    'elevated_permission_grant': {'roles.edit', 'roles.manage'},
    'elevated_invitation': {'roles.manage', 'users.manage'},
    'elevated_role_reactivation': {'roles.manage', 'users.manage'},
    'user_delete': {'users.delete', 'users.manage'},
    'admin_password_reset': {'users.manage'},
    'seller_suspend': {'sellers.manage'},
    'affiliate_rate_change': {'marketing.edit', 'marketing.manage', 'finance.edit', 'finance.manage'},
    'privileged_employee_deactivate': {'users.manage', 'roles.manage'},
}

# Requesters must hold an active RBAC role with at least one relevant permission for the requested action.
# Bare is_staff=True accounts with no RBAC roles are strictly rejected (H2).
REQUESTER_PERMISSIONS_BY_ACTION = {
    'seller_payout': {'payouts.view', 'payouts.approve', 'payouts.manage', 'finance.view', 'finance.manage', 'orders.manage'},
    'wallet_payout': {'payouts.view', 'payouts.approve', 'payouts.manage', 'finance.view', 'finance.manage', 'orders.manage'},
    'platform_commission': {'settings.edit', 'settings.manage', 'finance.edit', 'finance.manage'},
    'seller_commission': {'finance.edit', 'finance.manage', 'sellers.manage'},
    'elevated_role_assignment': {'roles.manage', 'users.manage'},
    'elevated_permission_grant': {'roles.create', 'roles.edit', 'roles.manage'},
    'elevated_invitation': {'roles.manage', 'users.manage'},
    'elevated_role_reactivation': {'roles.manage', 'users.manage'},
    'user_delete': {'users.delete', 'users.manage'},
    'admin_password_reset': {'users.manage'},
    'seller_suspend': {'sellers.manage', 'sellers.edit'},
    'affiliate_rate_change': {'marketing.edit', 'marketing.manage', 'finance.edit', 'finance.manage'},
    'privileged_employee_deactivate': {'users.manage', 'roles.manage'},
}

ELEVATED_PERMISSION_CODES = frozenset({
    'roles.manage',
    'roles.create',
    'roles.edit',
    'roles.delete',
    'users.manage',
    'users.delete',
    'payouts.approve',
    'payouts.manage',
    'finance.manage',
    'settings.edit',
    'settings.manage',
})

DEFAULT_MAKER_CHECKER_CONFIG = {
    'enabled': True,
    'seller_payout': True,
    'wallet_payout': True,
    'payout_threshold': Decimal('0'),  # >= threshold requires maker-checker (0 = all payouts)
    'platform_commission': True,
    'seller_commission': True,
    'elevated_role_assignment': True,
    'elevated_permission_grant': True,
    'elevated_invitation': True,
    'elevated_role_reactivation': True,
    'user_delete': True,
    'admin_password_reset': True,
    'seller_suspend': True,
    'affiliate_rate_change': True,
    'privileged_employee_deactivate': True,
}


def is_privileged_employee(user) -> bool:
    """Return True if ``user`` is a Super Admin or holds any elevated RBAC permission."""
    if not is_admin_employee(user):
        return False
    if is_super_admin(user):
        return True
    return bool(get_user_permissions(user) & ELEVATED_PERMISSION_CODES)


def get_maker_checker_config() -> dict:
    """Return merged maker-checker policy config (secure defaults, overridable via settings.RBAC_MAKER_CHECKER)."""
    cfg = dict(DEFAULT_MAKER_CHECKER_CONFIG)
    custom = getattr(settings, 'RBAC_MAKER_CHECKER', None)
    if isinstance(custom, dict):
        cfg.update(custom)
    return cfg


def requires_maker_checker(action_type: str, *, amount=None, role: Role = None, roles=None, permission_code: str = '', target_user=None) -> bool:
    """Determine whether an operation MUST go through maker-checker approval.

    Super Admin does NOT silently bypass mandatory maker-checker rules.
    """
    cfg = get_maker_checker_config()
    if not cfg.get('enabled', True):
        return False
    if not cfg.get(action_type, False):
        return False

    if action_type in ('seller_payout', 'wallet_payout') and amount is not None:
        threshold = Decimal(str(cfg.get('payout_threshold', 0)))
        if Decimal(str(amount)) < threshold:
            return False

    if action_type in ('elevated_role_assignment', 'elevated_role_reactivation') and role is not None:
        if role.is_super_admin:
            return True
        role_codes = set(role.permissions.filter(is_active=True).values_list('code', flat=True))
        return bool(role_codes & ELEVATED_PERMISSION_CODES)

    if action_type == 'elevated_invitation' and roles is not None:
        for r in roles:
            if r.is_super_admin:
                return True
            if set(r.permissions.filter(is_active=True).values_list('code', flat=True)) & ELEVATED_PERMISSION_CODES:
                return True
        return False

    if action_type == 'elevated_permission_grant' and permission_code:
        return permission_code in ELEVATED_PERMISSION_CODES

    if action_type in ('admin_password_reset', 'privileged_employee_deactivate') and target_user is not None:
        # Scoped to privileged admin/staff accounts so ordinary customer password resets are unaffected
        return is_privileged_employee(target_user) or bool(
            getattr(target_user, 'is_superuser', False)
            or getattr(target_user, 'is_staff', False)
            or getattr(target_user, 'user_type', None) == 'admin'
        )

    return True


def create_sensitive_approval_request(
    *,
    requester,
    action_type: str,
    payload: dict,
    reason: str = '',
    target_user=None,
    target_role=None,
    target_object_id: str = '',
    target_label: str = '',
    ip_address=None,
    user_agent: str = '',
) -> SensitiveActionApproval:
    if not is_admin_employee(requester):
        _block_escalation(
            actor=requester,
            message='Only active admin employees can submit sensitive approval requests.',
            ip_address=ip_address,
            user_agent=user_agent,
        )
    if action_type not in APPROVER_PERMISSIONS_BY_ACTION:
        raise ValidationError(f"Unsupported sensitive action type '{action_type}'.")

    # H2: Require active RBAC role & action-specific permission (never allow bare is_staff=True)
    req_perms = REQUESTER_PERMISSIONS_BY_ACTION.get(action_type, set())
    if not is_super_admin(requester) and not user_has_any_permission(requester, req_perms):
        _block_escalation(
            actor=requester,
            message=f"Missing required RBAC permission to submit '{action_type}' approval request.",
            changes={'action_type': action_type, 'required_any': sorted(req_perms)},
            ip_address=ip_address,
            user_agent=user_agent,
        )

    payload = dict(payload or {})
    audit_payload = dict(payload)

    # Basic upfront validation per action type
    if action_type in ('seller_payout', 'wallet_payout'):
        if not payload.get('payout_id') and not target_object_id:
            raise ValidationError('payout_id is required.')
        if payload.get('decision', 'complete') not in ('complete', 'reject'):
            raise ValidationError('decision must be "complete" or "reject".')
        target_object_id = str(payload.get('payout_id') or target_object_id)
        target_label = target_label or f'{action_type.replace("_", " ").title()} #{target_object_id}'
    elif action_type == 'platform_commission':
        raw = payload.get('global_commission_rate')
        try:
            rate = int(raw)
        except (TypeError, ValueError):
            raise ValidationError('global_commission_rate must be an integer between 0 and 100.')
        if rate < 0 or rate > 100:
            raise ValidationError('global_commission_rate must be between 0 and 100.')
        target_label = target_label or f'Platform commission -> {rate}%'
    elif action_type == 'seller_commission':
        if target_user is None and payload.get('user_id'):
            target_user = User.objects.filter(pk=payload['user_id']).first()
        if target_user is None:
            raise ValidationError('A valid seller user_id is required.')
        raw = payload.get('commission_rate')
        if raw is not None and str(raw).strip() != '':
            try:
                rate = Decimal(str(raw))
            except (InvalidOperation, ValueError, TypeError):
                raise ValidationError('commission_rate must be a valid number between 0 and 100.')
            if rate < Decimal('0') or rate > Decimal('100'):
                raise ValidationError('commission_rate must be between 0 and 100.')
        target_object_id = str(target_user.id)
        target_label = target_label or f'Seller commission ({target_user.email}) -> {raw}%'
    elif action_type in ('elevated_role_assignment', 'elevated_role_reactivation'):
        if target_user is None and payload.get('user_id'):
            target_user = User.objects.filter(pk=payload['user_id']).first()
        if target_role is None and payload.get('role_id'):
            target_role = Role.objects.filter(pk=payload['role_id']).first()
        if target_user is None or target_role is None:
            raise ValidationError('Valid user_id and role_id are required.')
        target_object_id = str(target_user.id)
        verb = 'Reactivate' if action_type == 'elevated_role_reactivation' else 'Assign'
        target_label = target_label or f'{verb} {target_role.name} for {target_user.email}'
    elif action_type == 'elevated_permission_grant':
        if target_role is None and payload.get('role_id'):
            target_role = Role.objects.filter(pk=payload['role_id']).first()
        perm_code = payload.get('permission_code')
        if target_role is None or not perm_code or not Permission.objects.filter(code=perm_code, is_active=True).exists():
            raise ValidationError('Valid role_id and active permission_code are required.')
        target_object_id = str(target_role.id)
        target_label = target_label or f'Grant {perm_code} to {target_role.name}'
    elif action_type == 'elevated_invitation':
        inv_email = (payload.get('email') or '').strip().lower()
        inv_role_ids = list(dict.fromkeys(payload.get('role_ids') or []))
        if not inv_email or not inv_role_ids:
            raise ValidationError('Valid email and non-empty role_ids are required.')
        roles_found = list(Role.objects.filter(id__in=inv_role_ids, is_active=True))
        if len(roles_found) != len(inv_role_ids):
            raise ValidationError('One or more selected roles do not exist or are inactive.')
        payload['email'] = inv_email
        payload['role_ids'] = inv_role_ids
        target_object_id = inv_email
        target_label = target_label or f'Invite {inv_email} with {", ".join(r.name for r in roles_found)}'
    elif action_type == 'user_delete':
        if target_user is None and payload.get('user_id'):
            target_user = User.objects.filter(pk=payload['user_id']).first()
        if target_user is None:
            raise ValidationError('A valid target user_id is required.')
        if target_user.pk == requester.pk:
            raise ValidationError('You cannot request deletion of your own account.')
        target_object_id = str(target_user.id)
        target_label = target_label or f'Delete user {target_user.email}'
    elif action_type == 'admin_password_reset':
        if target_user is None and payload.get('user_id'):
            target_user = User.objects.filter(pk=payload['user_id']).first()
        if target_user is None:
            raise ValidationError('A valid target user_id is required.')
        raw_pw = payload.pop('new_password', None)
        if raw_pw is not None:
            raw_pw = str(raw_pw).strip()
            if len(raw_pw) < 6:
                raise ValidationError('Password must be at least 6 characters long.')
            payload['password_hash'] = make_password(raw_pw)
        if not payload.get('password_hash'):
            raise ValidationError('new_password is required.')
        audit_payload = {'user_id': target_user.id, 'action': 'admin_password_reset'}
        target_object_id = str(target_user.id)
        target_label = target_label or f'Reset password for privileged user {target_user.email}'
    elif action_type == 'seller_suspend':
        if target_user is None and payload.get('user_id'):
            target_user = User.objects.filter(pk=payload['user_id']).first()
        if target_user is None or not SellerProfile.objects.filter(user=target_user).exists():
            raise ValidationError('A valid seller user_id is required.')
        target_object_id = str(target_user.id)
        target_label = target_label or f'Suspend seller {target_user.email}'
    elif action_type == 'affiliate_rate_change':
        review_id = payload.get('review_id')
        if not review_id:
            raise ValidationError('review_id is required.')
        target_object_id = str(review_id)
        target_label = target_label or f'Update affiliate rates for review #{review_id}'
    elif action_type == 'privileged_employee_deactivate':
        if target_user is None and payload.get('user_id'):
            target_user = User.objects.filter(pk=payload['user_id']).first()
        if target_user is None:
            raise ValidationError('A valid target user_id is required.')
        if target_user.pk == requester.pk:
            raise ValidationError('You cannot request deactivation of your own account.')
        target_object_id = str(target_user.id)
        target_label = target_label or f'Deactivate privileged employee {target_user.email}'

    with transaction.atomic():
        # Prevent duplicate identical pending requests
        duplicate = SensitiveActionApproval.objects.filter(
            action_type=action_type,
            status='pending',
            target_object_id=target_object_id,
            payload=payload,
        ).first()
        if duplicate is not None:
            raise ValidationError(
                f'An identical pending approval request (#{duplicate.id}) already exists for this operation.'
            )

        approval = SensitiveActionApproval.objects.create(
            action_type=action_type,
            status='pending',
            requested_by=requester,
            target_user=target_user,
            target_role=target_role,
            target_object_id=target_object_id,
            target_label=target_label,
            payload=payload,
            reason=reason or '',
        )
        log_rbac_event(
            actor=requester,
            action='approval_requested',
            target_user=target_user,
            target_role=target_role,
            target_label=f'Approval#{approval.id}: {target_label}',
            changes={'action_type': action_type, 'payload': audit_payload},
            reason=reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
    return approval


def _assert_can_decide_approval(approver, approval: SensitiveActionApproval, *, ip_address=None, user_agent=''):
    if not is_admin_employee(approver):
        _block_escalation(
            actor=approver,
            message='Only active admin employees can approve or reject sensitive requests.',
            ip_address=ip_address,
            user_agent=user_agent,
        )
    if approval.requested_by_id == approver.pk:
        _block_escalation(
            actor=approver,
            message='Requesters cannot approve or reject their own sensitive action requests.',
            target_user=approval.target_user,
            target_role=approval.target_role,
            changes={'approval_id': approval.id, 'action_type': approval.action_type},
            ip_address=ip_address,
            user_agent=user_agent,
        )
    required = APPROVER_PERMISSIONS_BY_ACTION.get(approval.action_type, set())
    if not is_super_admin(approver) and not user_has_any_permission(approver, required):
        _block_escalation(
            actor=approver,
            message=f"Missing required approver permission for '{approval.action_type}'.",
            changes={'approval_id': approval.id, 'required': sorted(required)},
            ip_address=ip_address,
            user_agent=user_agent,
        )
    if approval.action_type in ('elevated_role_assignment', 'elevated_role_reactivation', 'elevated_permission_grant'):
        if approval.target_role and approval.target_role.is_super_admin and not is_super_admin(approver):
            _block_escalation(
                actor=approver,
                message='Only a Super Admin can approve Super Admin role or permission changes.',
                target_role=approval.target_role,
                ip_address=ip_address,
                user_agent=user_agent,
            )
    if approval.action_type == 'elevated_invitation':
        role_ids = (approval.payload or {}).get('role_ids') or []
        if Role.objects.filter(id__in=role_ids, is_super_admin=True).exists() and not is_super_admin(approver):
            _block_escalation(
                actor=approver,
                message='Only a Super Admin can approve Super Admin invitations.',
                ip_address=ip_address,
                user_agent=user_agent,
            )
    if approval.action_type in ('user_delete', 'admin_password_reset', 'privileged_employee_deactivate'):
        t = approval.target_user
        if t is not None and (is_super_admin(t) or t.is_superuser or t.is_staff or t.user_type == 'admin') and not is_super_admin(approver):
            _block_escalation(
                actor=approver,
                message='Only a Super Admin can approve sensitive account actions targeting admin/staff accounts.',
                target_user=t,
                ip_address=ip_address,
                user_agent=user_agent,
            )


def _execute_approved_action(*, approver, approval: SensitiveActionApproval, ip_address=None, user_agent='') -> dict:
    """Execute the real operation inside the caller's atomic transaction."""
    action = approval.action_type
    payload = approval.payload or {}

    if action == 'seller_payout':
        from ecommerce.models import SellerPayout
        payout_id = int(payload.get('payout_id') or approval.target_object_id)
        payout = SellerPayout.objects.select_for_update().get(pk=payout_id)
        if payout.status in ('completed', 'rejected'):
            raise ValidationError(f"Seller payout #{payout_id} is already '{payout.status}'.")
        decision = payload.get('decision', 'complete')
        payout.status = 'completed' if decision == 'complete' else 'rejected'
        if decision == 'complete':
            payout.bank_reference = payload.get('bank_reference', '')
        payout.admin_note = payload.get('admin_note', approval.decision_note or '')
        payout.processed_at = timezone.now()
        payout.save()
        return {'payout_id': payout.id, 'status': payout.status, 'amount': str(payout.amount)}

    if action == 'wallet_payout':
        from ecommerce.models import WalletPayout
        payout_id = int(payload.get('payout_id') or approval.target_object_id)
        payout = WalletPayout.objects.select_for_update().get(pk=payout_id)
        if payout.status in ('completed', 'rejected'):
            raise ValidationError(f"Wallet payout #{payout_id} is already '{payout.status}'.")
        decision = payload.get('decision', 'complete')
        payout.status = 'completed' if decision == 'complete' else 'rejected'
        if decision == 'complete':
            payout.bank_reference = payload.get('bank_reference', '')
        payout.admin_note = payload.get('admin_note', approval.decision_note or '')
        payout.processed_at = timezone.now()
        payout.save()
        return {'payout_id': payout.id, 'status': payout.status, 'amount': str(payout.amount)}

    if action == 'platform_commission':
        from ecommerce.views import get_platform_settings, save_platform_settings
        rate = int(payload['global_commission_rate'])
        settings_dict = get_platform_settings()
        old_rate = settings_dict.get('global_commission_rate')
        settings_dict['global_commission_rate'] = rate
        save_platform_settings(settings_dict)
        return {'old_rate': old_rate, 'new_rate': rate}

    if action == 'seller_commission':
        profile = SellerProfile.objects.select_for_update().get(user=approval.target_user)
        old_rate = str(profile.commission_rate) if profile.commission_rate is not None else None
        raw = payload.get('commission_rate')
        if raw is None or str(raw).strip() == '':
            profile.commission_rate = None
        else:
            profile.commission_rate = Decimal(str(raw))
        profile.save(update_fields=['commission_rate'])
        return {
            'seller_id': approval.target_user_id,
            'old_rate': old_rate,
            'new_rate': str(profile.commission_rate) if profile.commission_rate is not None else None,
        }

    if action == 'elevated_role_assignment':
        assignment = assign_role_to_user(
            actor=approver,
            target_user=approval.target_user,
            role=approval.target_role,
            notes=f'Approved via request #{approval.id}',
            reason=approval.decision_note or approval.reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return {'user_role_id': assignment.id, 'role': approval.target_role.slug}

    if action == 'elevated_permission_grant':
        perm = Permission.objects.get(code=payload['permission_code'], is_active=True)
        rp = grant_permission_to_role(
            actor=approver,
            role=approval.target_role,
            permission=perm,
            reason=approval.decision_note or approval.reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return {'role_permission_id': rp.id, 'permission': perm.code}

    if action == 'elevated_invitation':
        invitation = invite_employee(
            actor=approver,
            email=payload['email'],
            role_ids=payload['role_ids'],
            expires_in_hours=payload.get('expires_in_hours', 72),
            notes=payload.get('notes', '') or approval.reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return {'invitation_id': invitation.id, 'email': invitation.email, 'status': invitation.status}

    if action == 'elevated_role_reactivation':
        assignment = set_user_role_active(
            actor=approver,
            target_user=approval.target_user,
            role=approval.target_role,
            is_active=True,
            reason=approval.decision_note or approval.reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return {'user_role_id': assignment.id, 'role': approval.target_role.slug, 'is_active': assignment.is_active}

    if action == 'user_delete':
        target = User.objects.select_for_update().get(pk=approval.target_user_id)
        if is_super_admin(target):
            sa_role = Role.objects.filter(is_super_admin=True, is_active=True).first()
            if sa_role is not None:
                _assert_not_last_super_admin(target, sa_role)
        deleted_info = {'deleted_user_id': target.id, 'email': target.email, 'username': target.username}
        target.delete()
        approval.target_user = None
        return deleted_info

    if action == 'admin_password_reset':
        target = User.objects.select_for_update().get(pk=approval.target_user_id)
        target.password = payload['password_hash']
        target.save(update_fields=['password'])
        revoked = UserSession.objects.filter(user=target, revoked=False).update(
            revoked=True, revoked_at=timezone.now()
        )
        return {'user_id': target.id, 'password_reset': True, 'revoked_sessions': revoked}

    if action == 'seller_suspend':
        target = User.objects.select_for_update().get(pk=approval.target_user_id)
        profile = SellerProfile.objects.select_for_update().get(user=target)
        previous_status = profile.verification_status
        reason_text = payload.get('reason', approval.reason or 'Suspended by admin')
        profile.verification_status = 'suspended'
        profile.rejection_reason = reason_text
        profile.save()
        if target.user_type == 'seller':
            target.user_type = 'buyer'
            target.save(update_fields=['user_type'])
        ApprovalAuditLog.objects.create(
            user=target,
            admin=approver,
            action='suspended',
            previous_status=previous_status,
            new_status='suspended',
            reason=reason_text,
            ip_address=ip_address,
        )
        return {'seller_id': target.id, 'previous_status': previous_status, 'new_status': 'suspended'}

    if action == 'affiliate_rate_change':
        from ecommerce.models import ProductReview
        review = ProductReview.objects.select_for_update().get(pk=int(payload['review_id']))
        old_vals = {
            'custom_discount_percent': review.custom_discount_percent,
            'custom_commission_rate': review.custom_commission_rate,
        }
        if 'custom_discount_percent' in payload:
            review.custom_discount_percent = payload['custom_discount_percent']
        if 'custom_commission_rate' in payload:
            review.custom_commission_rate = payload['custom_commission_rate']
        review.save()
        return {
            'review_id': review.id,
            'old': old_vals,
            'new': {
                'custom_discount_percent': review.custom_discount_percent,
                'custom_commission_rate': review.custom_commission_rate,
            },
        }

    if action == 'privileged_employee_deactivate':
        target = User.objects.select_for_update().get(pk=approval.target_user_id)
        _, revoked = set_employee_active(
            actor=approver,
            target_user=target,
            is_active=False,
            revoke_sessions=True,
            reason=approval.decision_note or approval.reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return {'user_id': target.id, 'is_active': False, 'revoked_sessions': revoked}

    raise ValidationError(f"Unsupported action type '{action}'.")


def approve_sensitive_action(
    *,
    approver,
    approval_id: int,
    decision_note: str = '',
    ip_address=None,
    user_agent: str = '',
) -> SensitiveActionApproval:
    """Atomically approve and execute a pending sensitive action with concurrency locking."""
    # Pre-check authorization outside the atomic rollback block so escalation_blocked persists
    prelim = SensitiveActionApproval.objects.select_related('target_user', 'target_role').get(pk=approval_id)
    _assert_can_decide_approval(approver, prelim, ip_address=ip_address, user_agent=user_agent)

    with transaction.atomic():
        # of=('self',) locks only the approval row itself — target_user/target_role/
        # requested_by are nullable FKs, and Postgres refuses FOR UPDATE across a
        # LEFT OUTER JOIN on the nullable side of a join.
        approval = (
            SensitiveActionApproval.objects.select_for_update(of=('self',))
            .select_related('target_user', 'target_role', 'requested_by')
            .get(pk=approval_id)
        )
        if approval.status != 'pending' or approval.executed:
            raise ValidationError(
                f"Approval #{approval.id} cannot be approved (status='{approval.status}', executed={approval.executed})."
            )

        # Re-validate approver & requester state inside the lock (guards against deactivation/role-revocation race)
        approver.refresh_from_db()
        if not is_admin_employee(approver):
            raise PermissionDenied('Approver account is no longer an active admin employee.')
        if approval.requested_by is None or not approval.requested_by.is_active:
            raise ValidationError(
                'Cannot execute this request because the original requester account is inactive or removed.'
            )
        required = APPROVER_PERMISSIONS_BY_ACTION.get(approval.action_type, set())
        if not is_super_admin(approver) and not user_has_any_permission(approver, required):
            raise PermissionDenied('Approver no longer holds the required RBAC permission.')

        approval.decision_note = decision_note or ''
        result = _execute_approved_action(
            approver=approver,
            approval=approval,
            ip_address=ip_address,
            user_agent=user_agent,
        )

        now = timezone.now()
        approval.status = 'approved'
        approval.approved_by = approver
        approval.decided_at = now
        approval.executed = True
        approval.executed_at = now
        approval.execution_result = result
        approval.save()

        log_rbac_event(
            actor=approver,
            action='approval_approved',
            target_user=approval.target_user,
            target_role=approval.target_role,
            target_label=f'Approved #{approval.id}: {approval.target_label}',
            changes={'approval_id': approval.id, 'action_type': approval.action_type},
            reason=decision_note,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        log_rbac_event(
            actor=approver,
            action='approval_executed',
            target_user=approval.target_user,
            target_role=approval.target_role,
            target_label=f'Executed #{approval.id}: {approval.target_label}',
            changes={'approval_id': approval.id, 'result': result},
            ip_address=ip_address,
            user_agent=user_agent,
        )

    return approval


def reject_sensitive_action(
    *,
    approver,
    approval_id: int,
    decision_note: str = '',
    ip_address=None,
    user_agent: str = '',
) -> SensitiveActionApproval:
    prelim = SensitiveActionApproval.objects.select_related('target_user', 'target_role').get(pk=approval_id)
    _assert_can_decide_approval(approver, prelim, ip_address=ip_address, user_agent=user_agent)

    with transaction.atomic():
        approval = SensitiveActionApproval.objects.select_for_update().get(pk=approval_id)
        if approval.status != 'pending':
            raise ValidationError(f"Only pending requests can be rejected (current status: '{approval.status}').")

        approval.status = 'rejected'
        approval.approved_by = approver
        approval.decision_note = decision_note or ''
        approval.decided_at = timezone.now()
        approval.save()

        log_rbac_event(
            actor=approver,
            action='approval_rejected',
            target_user=approval.target_user,
            target_role=approval.target_role,
            target_label=f'Rejected #{approval.id}: {approval.target_label}',
            changes={'approval_id': approval.id, 'action_type': approval.action_type},
            reason=decision_note,
            ip_address=ip_address,
            user_agent=user_agent,
        )
    return approval


def cancel_sensitive_action(
    *,
    actor,
    approval_id: int,
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> SensitiveActionApproval:
    if not is_admin_employee(actor):
        raise PermissionDenied('Only active admin employees can cancel requests.')

    with transaction.atomic():
        approval = SensitiveActionApproval.objects.select_for_update().get(pk=approval_id)
        if approval.status != 'pending':
            raise ValidationError(f"Only pending requests can be cancelled (current status: '{approval.status}').")
        if approval.requested_by_id != actor.pk and not is_super_admin(actor):
            raise PermissionDenied('Only the original requester or a Super Admin can cancel this request.')

        approval.status = 'cancelled'
        approval.decision_note = reason or ''
        approval.decided_at = timezone.now()
        approval.save()

        log_rbac_event(
            actor=actor,
            action='approval_cancelled',
            target_user=approval.target_user,
            target_role=approval.target_role,
            target_label=f'Cancelled #{approval.id}: {approval.target_label}',
            changes={'approval_id': approval.id, 'action_type': approval.action_type},
            reason=reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
    return approval

