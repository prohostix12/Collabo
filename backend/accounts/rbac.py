"""RBAC evaluation helpers, anti-privilege-escalation services, and DRF permission classes."""

from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.utils import timezone
from rest_framework.permissions import BasePermission

from .rbac_models import Permission, RBACAuditLog, Role, RolePermission, UserRole

User = get_user_model()


# ---------------------------------------------------------------------------
# Request metadata helper
# ---------------------------------------------------------------------------

def get_client_ip(request):
    if request is None:
        return None
    xff = request.META.get('HTTP_X_FORWARDED_FOR')
    if xff:
        return xff.split(',')[0].strip()
    return request.META.get('REMOTE_ADDR')


# ---------------------------------------------------------------------------
# Permission evaluation helpers
# ---------------------------------------------------------------------------

def is_admin_employee(user) -> bool:
    """Return True if ``user`` is an active admin/staff account."""
    if user is None or not getattr(user, 'is_authenticated', False):
        return False
    if not getattr(user, 'is_active', False):
        return False
    return bool(
        getattr(user, 'is_superuser', False)
        or getattr(user, 'is_staff', False)
        or getattr(user, 'user_type', None) == 'admin'
    )


def is_super_admin(user) -> bool:
    """Return True if ``user`` is an active Django superuser or holds an active Super Admin RBAC role."""
    if not is_admin_employee(user):
        return False
    if getattr(user, 'is_superuser', False):
        return True
    return UserRole.objects.filter(
        user=user,
        is_active=True,
        role__is_active=True,
        role__is_super_admin=True,
    ).exists()


def get_user_roles(user):
    """Return a QuerySet of active RBAC roles assigned to an active admin employee."""
    if not is_admin_employee(user):
        return Role.objects.none()
    return Role.objects.filter(
        is_active=True,
        user_assignments__user=user,
        user_assignments__is_active=True,
    ).distinct()


def get_user_permissions(user) -> set:
    """Return the set of active ``module.action`` permission codes held by ``user``."""
    if not is_admin_employee(user):
        return set()
    if is_super_admin(user):
        return set(Permission.objects.filter(is_active=True).values_list('code', flat=True))
    return set(
        Permission.objects.filter(
            is_active=True,
            roles__is_active=True,
            roles__user_assignments__user=user,
            roles__user_assignments__is_active=True,
        )
        .values_list('code', flat=True)
        .distinct()
    )


def user_has_permission(user, perm_code: str) -> bool:
    if not perm_code or not is_admin_employee(user):
        return False
    if is_super_admin(user):
        return Permission.objects.filter(code=perm_code, is_active=True).exists()
    return Permission.objects.filter(
        code=perm_code,
        is_active=True,
        roles__is_active=True,
        roles__user_assignments__user=user,
        roles__user_assignments__is_active=True,
    ).exists()


def user_has_any_permission(user, perm_codes) -> bool:
    codes = set(perm_codes or [])
    if not codes:
        return False
    return bool(get_user_permissions(user) & codes)


def user_has_all_permissions(user, perm_codes) -> bool:
    codes = set(perm_codes or [])
    if not codes:
        return False
    return codes.issubset(get_user_permissions(user))


# ---------------------------------------------------------------------------
# Audit logging helpers
# ---------------------------------------------------------------------------

def log_rbac_event(
    *,
    actor,
    action: str,
    target_user=None,
    target_role=None,
    target_permission=None,
    target_label: str = '',
    changes=None,
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> RBACAuditLog:
    if not target_label:
        if target_user is not None and target_role is not None:
            target_label = f'{target_user.email} -> {target_role.name}'
        elif target_role is not None and target_permission is not None:
            target_label = f'{target_role.name} :: {target_permission.code}'
        elif target_role is not None:
            target_label = target_role.name
        elif target_user is not None:
            target_label = target_user.email
        elif target_permission is not None:
            target_label = target_permission.code

    return RBACAuditLog.objects.create(
        actor=actor if getattr(actor, 'pk', None) else None,
        actor_email=getattr(actor, 'email', '') or '',
        action=action,
        target_user=target_user,
        target_role=target_role,
        target_permission=target_permission,
        target_label=target_label,
        changes=changes or {},
        reason=reason or '',
        ip_address=ip_address,
        user_agent=user_agent or '',
    )


def log_sensitive_admin_action(
    *,
    actor,
    target_label: str,
    changes=None,
    reason: str = '',
    target_user=None,
    ip_address=None,
    user_agent: str = '',
) -> RBACAuditLog:
    """Record a sensitive admin action (e.g. payout approval, commission update, bulk export)."""
    return log_rbac_event(
        actor=actor,
        action='sensitive_action',
        target_user=target_user,
        target_label=target_label,
        changes=changes or {},
        reason=reason,
        ip_address=ip_address,
        user_agent=user_agent,
    )


# ---------------------------------------------------------------------------
# Anti-privilege-escalation guards
# ---------------------------------------------------------------------------

def _block_escalation(
    *,
    actor,
    message: str,
    target_user=None,
    target_role=None,
    target_permission=None,
    changes=None,
    ip_address=None,
    user_agent: str = '',
):
    """Persist an escalation_blocked audit record and raise PermissionDenied."""
    log_rbac_event(
        actor=actor,
        action='escalation_blocked',
        target_user=target_user,
        target_role=target_role,
        target_permission=target_permission,
        changes=changes or {},
        reason=message,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    raise PermissionDenied(message)


def _assert_actor_has_rbac_perm(
    actor,
    required_codes,
    *,
    target_user=None,
    target_role=None,
    target_permission=None,
    ip_address=None,
    user_agent: str = '',
):
    if not is_admin_employee(actor):
        _block_escalation(
            actor=actor,
            message='Only active admin employees can perform RBAC management actions.',
            target_user=target_user,
            target_role=target_role,
            target_permission=target_permission,
            ip_address=ip_address,
            user_agent=user_agent,
        )
    if is_super_admin(actor):
        return
    if not user_has_any_permission(actor, required_codes):
        _block_escalation(
            actor=actor,
            message=f"Missing required permission (one of: {', '.join(sorted(required_codes))}).",
            target_user=target_user,
            target_role=target_role,
            target_permission=target_permission,
            ip_address=ip_address,
            user_agent=user_agent,
        )


def _assert_not_last_super_admin(target_user, role):
    """Prevent revoking/deactivating the last active Super Admin on the platform."""
    if not role.is_super_admin:
        return
    other_active_role_holders = (
        UserRole.objects.filter(
            role__is_super_admin=True,
            role__is_active=True,
            is_active=True,
            user__is_active=True,
        )
        .exclude(user=target_user)
        .exists()
    )
    other_active_superusers = (
        User.objects.filter(is_superuser=True, is_active=True)
        .exclude(pk=target_user.pk)
        .exists()
    )
    if not other_active_role_holders and not other_active_superusers:
        raise ValidationError(
            'Cannot remove or deactivate the last active Super Admin on the platform.'
        )


# ---------------------------------------------------------------------------
# Audited, escalation-safe RBAC mutation services
# ---------------------------------------------------------------------------

def create_custom_role(
    *,
    actor,
    name: str,
    description: str = '',
    permission_codes=None,
    slug: str = '',
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> Role:
    """Create a custom (non-system, non-Super-Admin) role with configurable permissions."""
    _assert_actor_has_rbac_perm(
        actor,
        {'roles.create', 'roles.manage'},
        ip_address=ip_address,
        user_agent=user_agent,
    )

    requested_codes = sorted(set(permission_codes or []))
    perms = list(Permission.objects.filter(code__in=requested_codes, is_active=True))
    found_codes = {p.code for p in perms}
    missing = sorted(set(requested_codes) - found_codes)
    if missing:
        raise ValidationError(f"Unknown or inactive permission codes: {', '.join(missing)}")

    if not is_super_admin(actor):
        actor_perms = get_user_permissions(actor)
        unheld = sorted(found_codes - actor_perms)
        if unheld:
            _block_escalation(
                actor=actor,
                message=f"Cannot create role with permissions you do not hold: {', '.join(unheld)}.",
                changes={'requested_permissions': requested_codes, 'unheld_permissions': unheld},
                ip_address=ip_address,
                user_agent=user_agent,
            )

    with transaction.atomic():
        role = Role.objects.create(
            name=name,
            slug=slug,
            description=description,
            is_system=False,
            is_super_admin=False,
            is_active=True,
            created_by=actor,
        )
        for perm in perms:
            RolePermission.objects.create(role=role, permission=perm, granted_by=actor)

        log_rbac_event(
            actor=actor,
            action='role_created',
            target_role=role,
            changes={'name': role.name, 'slug': role.slug, 'permissions': sorted(found_codes)},
            reason=reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
    return role


def update_custom_role(
    *,
    actor,
    role: Role,
    name=None,
    description=None,
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> Role:
    """Update a custom (non-system) role's metadata with full audit logging."""
    _assert_actor_has_rbac_perm(
        actor,
        {'roles.edit', 'roles.manage'},
        target_role=role,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    if role.is_system or role.is_super_admin:
        _block_escalation(
            actor=actor,
            message='Protected system roles cannot be modified.',
            target_role=role,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    changes = {}
    if name is not None and name.strip() != role.name:
        changes['name'] = {'old': role.name, 'new': name.strip()}
        role.name = name.strip()
    if description is not None and description != role.description:
        changes['description'] = {'old': role.description, 'new': description}
        role.description = description

    if not changes:
        return role

    with transaction.atomic():
        role.save()
        log_rbac_event(
            actor=actor,
            action='role_updated',
            target_role=role,
            changes=changes,
            reason=reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
    return role


def delete_custom_role(
    *,
    actor,
    role: Role,
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> None:
    """Delete a custom (non-system) role and record an audit trail."""
    _assert_actor_has_rbac_perm(
        actor,
        {'roles.delete', 'roles.manage'},
        target_role=role,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    if role.is_system or role.is_super_admin:
        _block_escalation(
            actor=actor,
            message='Protected system roles cannot be deleted.',
            target_role=role,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    snapshot = {
        'name': role.name,
        'slug': role.slug,
        'assigned_users_count': role.user_assignments.count(),
    }
    target_label = f'{role.name} ({role.slug})'

    with transaction.atomic():
        log_rbac_event(
            actor=actor,
            action='role_deleted',
            target_role=None,
            target_label=target_label,
            changes=snapshot,
            reason=reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
        role.delete()


def grant_permission_to_role(
    *,
    actor,
    role: Role,
    permission: Permission,
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> RolePermission:
    _assert_actor_has_rbac_perm(
        actor,
        {'roles.edit', 'roles.manage'},
        target_role=role,
        target_permission=permission,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    if role.is_super_admin and not is_super_admin(actor):
        _block_escalation(
            actor=actor,
            message='Only a Super Admin can modify Super Admin role permissions.',
            target_role=role,
            target_permission=permission,
            ip_address=ip_address,
            user_agent=user_agent,
        )
    if not is_super_admin(actor) and not user_has_permission(actor, permission.code):
        _block_escalation(
            actor=actor,
            message=f"Cannot grant permission '{permission.code}' that you do not hold.",
            target_role=role,
            target_permission=permission,
            changes={'permission': permission.code},
            ip_address=ip_address,
            user_agent=user_agent,
        )
    if not permission.is_active:
        raise ValidationError(f"Permission '{permission.code}' is inactive.")

    with transaction.atomic():
        rp, created = RolePermission.objects.get_or_create(
            role=role,
            permission=permission,
            defaults={'granted_by': actor},
        )
        if created:
            log_rbac_event(
                actor=actor,
                action='permission_granted',
                target_role=role,
                target_permission=permission,
                changes={'role': role.slug, 'permission': permission.code},
                reason=reason,
                ip_address=ip_address,
                user_agent=user_agent,
            )
    return rp


def revoke_permission_from_role(
    *,
    actor,
    role: Role,
    permission: Permission,
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> bool:
    _assert_actor_has_rbac_perm(
        actor,
        {'roles.edit', 'roles.manage'},
        target_role=role,
        target_permission=permission,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    if role.is_super_admin and not is_super_admin(actor):
        _block_escalation(
            actor=actor,
            message='Only a Super Admin can modify Super Admin role permissions.',
            target_role=role,
            target_permission=permission,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    with transaction.atomic():
        deleted, _ = RolePermission.objects.filter(role=role, permission=permission).delete()
        if deleted:
            log_rbac_event(
                actor=actor,
                action='permission_revoked',
                target_role=role,
                target_permission=permission,
                changes={'role': role.slug, 'permission': permission.code},
                reason=reason,
                ip_address=ip_address,
                user_agent=user_agent,
            )
    return bool(deleted)


def set_role_active(
    *,
    actor,
    role: Role,
    is_active: bool,
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> Role:
    _assert_actor_has_rbac_perm(
        actor,
        {'roles.edit', 'roles.manage'},
        target_role=role,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    if role.is_super_admin and not is_super_admin(actor):
        _block_escalation(
            actor=actor,
            message='Only a Super Admin can activate or deactivate the Super Admin role.',
            target_role=role,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    old_state = role.is_active
    if old_state == is_active:
        return role

    with transaction.atomic():
        role.is_active = is_active
        role.save()
        log_rbac_event(
            actor=actor,
            action='role_activated' if is_active else 'role_deactivated',
            target_role=role,
            changes={'is_active': {'old': old_state, 'new': is_active}},
            reason=reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
    return role


def assign_role_to_user(
    *,
    actor,
    target_user,
    role: Role,
    notes: str = '',
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> UserRole:
    """Assign an active RBAC role to an admin employee with anti-escalation checks."""
    _assert_actor_has_rbac_perm(
        actor,
        {'roles.manage', 'users.manage'},
        target_user=target_user,
        target_role=role,
        ip_address=ip_address,
        user_agent=user_agent,
    )

    if actor.pk == target_user.pk and not is_super_admin(actor):
        _block_escalation(
            actor=actor,
            message='Self-assignment of roles is prohibited.',
            target_user=target_user,
            target_role=role,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    if role.is_super_admin and not is_super_admin(actor):
        _block_escalation(
            actor=actor,
            message='Only a Super Admin can assign the Super Admin role.',
            target_user=target_user,
            target_role=role,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    if not is_super_admin(actor):
        actor_perms = get_user_permissions(actor)
        role_perms = set(
            role.permissions.filter(is_active=True).values_list('code', flat=True)
        )
        unheld = sorted(role_perms - actor_perms)
        if unheld:
            _block_escalation(
                actor=actor,
                message=(
                    f"Cannot assign role '{role.name}' because it grants permissions you do not hold: "
                    f"{', '.join(unheld)}."
                ),
                target_user=target_user,
                target_role=role,
                changes={'unheld_permissions': unheld},
                ip_address=ip_address,
                user_agent=user_agent,
            )

    with transaction.atomic():
        assignment, created = UserRole.objects.get_or_create(
            user=target_user,
            role=role,
            defaults={
                'is_active': True,
                'assigned_by': actor,
                'notes': notes,
            },
        )
        if not created and not assignment.is_active:
            assignment.is_active = True
            assignment.assigned_by = actor
            if notes:
                assignment.notes = notes
            assignment.save()
            log_rbac_event(
                actor=actor,
                action='user_role_activated',
                target_user=target_user,
                target_role=role,
                changes={'is_active': {'old': False, 'new': True}},
                reason=reason,
                ip_address=ip_address,
                user_agent=user_agent,
            )
        elif created:
            log_rbac_event(
                actor=actor,
                action='user_role_assigned',
                target_user=target_user,
                target_role=role,
                changes={'role': role.slug, 'user_email': target_user.email},
                reason=reason,
                ip_address=ip_address,
                user_agent=user_agent,
            )
    return assignment


def set_user_role_active(
    *,
    actor,
    target_user,
    role: Role,
    is_active: bool,
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> UserRole:
    """Activate or deactivate an existing employee role assignment."""
    _assert_actor_has_rbac_perm(
        actor,
        {'roles.manage', 'users.manage'},
        target_user=target_user,
        target_role=role,
        ip_address=ip_address,
        user_agent=user_agent,
    )

    if role.is_super_admin and not is_super_admin(actor):
        _block_escalation(
            actor=actor,
            message='Only a Super Admin can modify Super Admin role assignments.',
            target_user=target_user,
            target_role=role,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    if is_active and actor.pk == target_user.pk and not is_super_admin(actor):
        _block_escalation(
            actor=actor,
            message='Self-activation of roles is prohibited.',
            target_user=target_user,
            target_role=role,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    assignment = UserRole.objects.get(user=target_user, role=role)
    if assignment.is_active == is_active:
        return assignment

    if not is_active:
        _assert_not_last_super_admin(target_user, role)

    old_state = assignment.is_active
    with transaction.atomic():
        assignment.is_active = is_active
        if not is_active:
            assignment.deactivated_by = actor
            assignment.deactivated_at = timezone.now()
        else:
            assignment.deactivated_by = None
            assignment.deactivated_at = None
        assignment.save()

        log_rbac_event(
            actor=actor,
            action='user_role_activated' if is_active else 'user_role_deactivated',
            target_user=target_user,
            target_role=role,
            changes={'is_active': {'old': old_state, 'new': is_active}},
            reason=reason,
            ip_address=ip_address,
            user_agent=user_agent,
        )
    return assignment


def revoke_role_from_user(
    *,
    actor,
    target_user,
    role: Role,
    reason: str = '',
    ip_address=None,
    user_agent: str = '',
) -> bool:
    """Permanently remove a role assignment from an employee."""
    _assert_actor_has_rbac_perm(
        actor,
        {'roles.manage', 'users.manage'},
        target_user=target_user,
        target_role=role,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    if role.is_super_admin and not is_super_admin(actor):
        _block_escalation(
            actor=actor,
            message='Only a Super Admin can revoke the Super Admin role.',
            target_user=target_user,
            target_role=role,
            ip_address=ip_address,
            user_agent=user_agent,
        )

    _assert_not_last_super_admin(target_user, role)

    with transaction.atomic():
        deleted, _ = UserRole.objects.filter(user=target_user, role=role).delete()
        if deleted:
            log_rbac_event(
                actor=actor,
                action='user_role_revoked',
                target_user=target_user,
                target_role=role,
                changes={'role': role.slug, 'user_email': target_user.email},
                reason=reason,
                ip_address=ip_address,
                user_agent=user_agent,
            )
    return bool(deleted)


# ---------------------------------------------------------------------------
# Reusable DRF Permission Classes
# ---------------------------------------------------------------------------

class IsSuperAdmin(BasePermission):
    """Allows access only to active Super Admins."""

    message = 'Super Admin privileges are required for this action.'

    def has_permission(self, request, view):
        return is_super_admin(getattr(request, 'user', None))


class HasRBACPermission(BasePermission):
    """DRF permission class checking ``view.rbac_permissions`` (or ``rbac_any_permissions``).

    Usage on a class-based view::

        class OrderApprovalView(APIView):
            permission_classes = [HasRBACPermission]
            rbac_permissions = ['orders.approve']

    Or via the ``require_rbac_permission(...)`` factory on function-based or class-based views.
    """

    required_permissions = ()
    require_all = True
    message = 'You do not have the required RBAC permission to perform this action.'

    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        if not is_admin_employee(user):
            return False

        view_all = getattr(view, 'rbac_permissions', None)
        view_any = getattr(view, 'rbac_any_permissions', None)

        if view_all:
            return user_has_all_permissions(user, view_all)
        if view_any:
            return user_has_any_permission(user, view_any)
        if self.required_permissions:
            if self.require_all:
                return user_has_all_permissions(user, self.required_permissions)
            return user_has_any_permission(user, self.required_permissions)
        return is_super_admin(user)


def require_rbac_permission(*perm_codes, require_all: bool = True):
    """Factory returning a DRF permission class enforcing one or more RBAC permission codes."""

    class _DynamicRBACPermission(HasRBACPermission):
        required_permissions = tuple(perm_codes)

    _DynamicRBACPermission.require_all = require_all
    _DynamicRBACPermission.__name__ = f"RequireRBAC_{'_'.join(c.replace('.', '_') for c in perm_codes)}"
    return _DynamicRBACPermission

