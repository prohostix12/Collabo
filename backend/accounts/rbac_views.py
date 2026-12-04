"""REST API views for Collabo RBAC management.

All mutations delegate to the audited, anti-privilege-escalation services in
``accounts.rbac``. Audit logs are strictly read-only.
"""

from collections import OrderedDict
from datetime import datetime, time

from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework import generics, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from .models import UserSession
from .rbac import (
    assign_role_to_user,
    create_custom_role,
    delete_custom_role,
    get_client_ip,
    get_user_permissions,
    get_user_roles,
    grant_permission_to_role,
    is_admin_employee,
    is_super_admin,
    require_rbac_permission,
    revoke_permission_from_role,
    revoke_role_from_user,
    set_role_active,
    set_user_role_active,
    update_custom_role,
)
from .rbac_models import (
    EmployeeInvitation,
    Permission,
    RBACAuditLog,
    Role,
    SensitiveActionApproval,
    UserRole,
)
from .rbac_phase3 import (
    accept_employee_invitation,
    approve_sensitive_action,
    cancel_employee_invitation,
    cancel_sensitive_action,
    create_sensitive_approval_request,
    invite_employee,
    reject_sensitive_action,
    requires_maker_checker,
    resend_employee_invitation,
    revoke_all_employee_sessions,
    revoke_employee_session,
    set_employee_active,
)
from .rbac_serializers import (
    ApprovalDecisionSerializer,
    AssignEmployeeRolesSerializer,
    EmployeeInvitationSerializer,
    EmployeeInviteAcceptSerializer,
    EmployeeInviteCreateSerializer,
    EmployeeRoleAssignmentSerializer,
    EmployeeWithRolesSerializer,
    PermissionSerializer,
    RBACAuditLogSerializer,
    RoleCreateSerializer,
    RoleDetailSerializer,
    RolePermissionsMutationSerializer,
    RoleSummarySerializer,
    RoleUpdateSerializer,
    SensitiveActionApprovalSerializer,
    SensitiveApprovalCreateSerializer,
    ToggleStatusSerializer,
)
from .serializers import UserSessionSerializer

User = get_user_model()


def _validation_error_response(exc: ValidationError) -> Response:
    if hasattr(exc, 'message_dict'):
        detail = exc.message_dict
    elif hasattr(exc, 'messages'):
        detail = exc.messages[0] if len(exc.messages) == 1 else exc.messages
    else:
        detail = str(exc)
    return Response({'error': detail}, status=status.HTTP_400_BAD_REQUEST)


def _request_meta(request):
    return {
        'ip_address': get_client_ip(request),
        'user_agent': (request.META.get('HTTP_USER_AGENT') or '')[:500],
    }


def _parse_bool_param(value):
    if value is None:
        return None
    low = str(value).strip().lower()
    if low in {'true', '1', 'yes'}:
        return True
    if low in {'false', '0', 'no'}:
        return False
    return None


class RBACPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 100


# ===========================================================================
# 1. Role Management
# ===========================================================================

class RoleListCreateView(APIView):
    """GET: List all roles. POST: Create a custom role."""

    def get_permissions(self):
        if self.request.method == 'POST':
            return [require_rbac_permission('roles.create', 'roles.manage', require_all=False)()]
        return [require_rbac_permission('roles.view', 'roles.manage', require_all=False)()]

    def get(self, request):
        qs = Role.objects.all()
        is_active = _parse_bool_param(request.query_params.get('is_active'))
        if is_active is not None:
            qs = qs.filter(is_active=is_active)
        is_system = _parse_bool_param(request.query_params.get('is_system'))
        if is_system is not None:
            qs = qs.filter(is_system=is_system)
        search = (request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(Q(name__icontains=search) | Q(slug__icontains=search) | Q(description__icontains=search))

        return Response({
            'count': qs.count(),
            'results': RoleSummarySerializer(qs, many=True).data,
        })

    def post(self, request):
        serializer = RoleCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        requested_codes = sorted(set(data.get('permission_codes') or []))
        elevated_codes = [c for c in requested_codes if requires_maker_checker('elevated_permission_grant', permission_code=c)]
        normal_codes = [c for c in requested_codes if c not in elevated_codes]

        # Pre-check anti-escalation for all requested codes
        meta = _request_meta(request)
        if not is_super_admin(request.user):
            from .rbac import _block_escalation, user_has_permission
            for code in requested_codes:
                if not user_has_permission(request.user, code):
                    try:
                        _block_escalation(
                            actor=request.user,
                            message=f"Cannot create role with permission '{code}' that you do not hold.",
                            changes={'permission': code},
                            **meta,
                        )
                    except PermissionDenied as exc:
                        return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        try:
            with transaction.atomic():
                role = create_custom_role(
                    actor=request.user,
                    name=data['name'],
                    slug=data.get('slug', ''),
                    description=data.get('description', ''),
                    permission_codes=normal_codes,
                    reason=data.get('reason', ''),
                    **meta,
                )
                pending_approvals = []
                for code in elevated_codes:
                    ap = create_sensitive_approval_request(
                        requester=request.user,
                        action_type='elevated_permission_grant',
                        target_role=role,
                        payload={'role_id': role.id, 'permission_code': code},
                        reason=data.get('reason', '') or f'Grant elevated permission {code} to new role {role.name}',
                        **meta,
                    )
                    pending_approvals.append(SensitiveActionApprovalSerializer(ap).data)
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        if pending_approvals:
            return Response(
                {
                    'status': 'pending_approval',
                    'approval_required': True,
                    'message': 'Custom role created; elevated permissions require second-party maker-checker approval.',
                    'role': RoleDetailSerializer(role).data,
                    'pending_approvals': pending_approvals,
                },
                status=status.HTTP_202_ACCEPTED,
            )

        return Response(RoleDetailSerializer(role).data, status=status.HTTP_201_CREATED)


class RoleDetailView(APIView):
    """GET: View role details & permissions. PATCH: Edit custom role. DELETE: Delete custom role."""

    def get_permissions(self):
        if self.request.method == 'PATCH':
            return [require_rbac_permission('roles.edit', 'roles.manage', require_all=False)()]
        if self.request.method == 'DELETE':
            return [require_rbac_permission('roles.delete', 'roles.manage', require_all=False)()]
        return [require_rbac_permission('roles.view', 'roles.manage', require_all=False)()]

    def get(self, request, role_id):
        role = get_object_or_404(Role, pk=role_id)
        return Response(RoleDetailSerializer(role).data)

    def patch(self, request, role_id):
        role = get_object_or_404(Role, pk=role_id)
        serializer = RoleUpdateSerializer(data=request.data, context={'role': role})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            updated = update_custom_role(
                actor=request.user,
                role=role,
                name=data.get('name'),
                description=data.get('description'),
                reason=data.get('reason', ''),
                **_request_meta(request),
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response(RoleDetailSerializer(updated).data)

    def delete(self, request, role_id):
        role = get_object_or_404(Role, pk=role_id)
        reason = (request.data.get('reason') if isinstance(request.data, dict) else '') or ''
        try:
            delete_custom_role(
                actor=request.user,
                role=role,
                reason=reason,
                **_request_meta(request),
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response({'message': 'Role deleted successfully.'}, status=status.HTTP_200_OK)


class RoleStatusView(APIView):
    """POST: Activate or deactivate a role."""

    permission_classes = [require_rbac_permission('roles.edit', 'roles.manage', require_all=False)]

    def post(self, request, role_id):
        role = get_object_or_404(Role, pk=role_id)
        serializer = ToggleStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            updated = set_role_active(
                actor=request.user,
                role=role,
                is_active=data['is_active'],
                reason=data.get('reason', ''),
                **_request_meta(request),
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response(RoleDetailSerializer(updated).data)


# ===========================================================================
# 2. Permission Management
# ===========================================================================

class PermissionListView(APIView):
    """GET: List all available permissions grouped by module."""

    permission_classes = [require_rbac_permission('roles.view', 'roles.manage', require_all=False)]

    def get(self, request):
        qs = Permission.objects.all().order_by('module', 'action')
        is_active = _parse_bool_param(request.query_params.get('is_active'))
        if is_active is not None:
            qs = qs.filter(is_active=is_active)
        else:
            qs = qs.filter(is_active=True)

        module_filter = (request.query_params.get('module') or '').strip()
        if module_filter:
            qs = qs.filter(module=module_filter)

        grouped = OrderedDict()
        for perm in qs:
            if perm.module not in grouped:
                grouped[perm.module] = {
                    'module': perm.module,
                    'label': perm.get_module_display(),
                    'permissions': [],
                }
            grouped[perm.module]['permissions'].append(PermissionSerializer(perm).data)

        return Response({
            'total': qs.count(),
            'modules': list(grouped.values()),
        })


class RolePermissionsListView(APIView):
    """GET: View permissions assigned to a specific role."""

    permission_classes = [require_rbac_permission('roles.view', 'roles.manage', require_all=False)]

    def get(self, request, role_id):
        role = get_object_or_404(Role, pk=role_id)
        if role.is_super_admin:
            perms = Permission.objects.filter(is_active=True).order_by('module', 'action')
        else:
            perms = role.permissions.filter(is_active=True).order_by('module', 'action')

        return Response({
            'role_id': role.id,
            'role_name': role.name,
            'role_slug': role.slug,
            'is_super_admin': role.is_super_admin,
            'count': perms.count(),
            'permissions': PermissionSerializer(perms, many=True).data,
        })


class RolePermissionsGrantView(APIView):
    """POST: Grant one or more permissions to a role (anti-escalation enforced)."""

    permission_classes = [require_rbac_permission('roles.edit', 'roles.manage', require_all=False)]

    def post(self, request, role_id):
        role = get_object_or_404(Role, pk=role_id)
        serializer = RolePermissionsMutationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        codes = sorted(set(serializer.validated_data['permission_codes']))
        reason = serializer.validated_data.get('reason', '')
        perms_by_code = {p.code: p for p in Permission.objects.filter(code__in=codes)}
        missing = sorted(set(codes) - set(perms_by_code.keys()))
        if missing:
            return Response(
                {'error': f"Unknown permission codes: {', '.join(missing)}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        meta = _request_meta(request)
        elevated_codes = [c for c in codes if requires_maker_checker('elevated_permission_grant', permission_code=c)]
        normal_codes = [c for c in codes if c not in elevated_codes]

        # Pre-check anti-escalation even for elevated codes before creating approval requests
        from .rbac import _block_escalation, user_has_permission
        if role.is_super_admin and not is_super_admin(request.user):
            try:
                _block_escalation(
                    actor=request.user,
                    message='Only a Super Admin can modify Super Admin role permissions.',
                    target_role=role,
                    **meta,
                )
            except PermissionDenied as exc:
                return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)
        if not is_super_admin(request.user):
            for code in codes:
                if not user_has_permission(request.user, code):
                    try:
                        _block_escalation(
                            actor=request.user,
                            message=f"Cannot grant permission '{code}' that you do not hold.",
                            target_role=role,
                            changes={'permission': code},
                            **meta,
                        )
                    except PermissionDenied as exc:
                        return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        pending_approvals = []
        try:
            with transaction.atomic():
                for code in normal_codes:
                    grant_permission_to_role(
                        actor=request.user,
                        role=role,
                        permission=perms_by_code[code],
                        reason=reason,
                        **meta,
                    )
                for code in elevated_codes:
                    ap = create_sensitive_approval_request(
                        requester=request.user,
                        action_type='elevated_permission_grant',
                        target_role=role,
                        payload={'role_id': role.id, 'permission_code': code},
                        reason=reason or f'Grant elevated permission {code} to {role.name}',
                        **meta,
                    )
                    pending_approvals.append(SensitiveActionApprovalSerializer(ap).data)
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            from .rbac import log_rbac_event
            log_rbac_event(
                actor=request.user,
                action='escalation_blocked',
                target_role=role,
                changes={'attempted_permissions': codes},
                reason=str(exc),
                **meta,
            )
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        if pending_approvals:
            return Response(
                {
                    'status': 'pending_approval',
                    'approval_required': True,
                    'message': 'Elevated permission grant requires second-party maker-checker approval.',
                    'pending_approvals': pending_approvals,
                    'role': RoleDetailSerializer(role).data,
                },
                status=status.HTTP_202_ACCEPTED,
            )

        return Response(RoleDetailSerializer(role).data, status=status.HTTP_200_OK)


class RolePermissionsRevokeView(APIView):
    """POST: Revoke one or more permissions from a role."""

    permission_classes = [require_rbac_permission('roles.edit', 'roles.manage', require_all=False)]

    def post(self, request, role_id):
        role = get_object_or_404(Role, pk=role_id)
        serializer = RolePermissionsMutationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        codes = sorted(set(serializer.validated_data['permission_codes']))
        reason = serializer.validated_data.get('reason', '')
        perms_by_code = {p.code: p for p in Permission.objects.filter(code__in=codes)}
        missing = sorted(set(codes) - set(perms_by_code.keys()))
        if missing:
            return Response(
                {'error': f"Unknown permission codes: {', '.join(missing)}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        meta = _request_meta(request)
        try:
            with transaction.atomic():
                for code in codes:
                    revoke_permission_from_role(
                        actor=request.user,
                        role=role,
                        permission=perms_by_code[code],
                        reason=reason,
                        **meta,
                    )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            from .rbac import log_rbac_event
            log_rbac_event(
                actor=request.user,
                action='escalation_blocked',
                target_role=role,
                changes={'attempted_revoke_permissions': codes},
                reason=str(exc),
                **meta,
            )
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response(RoleDetailSerializer(role).data, status=status.HTTP_200_OK)


# ===========================================================================
# 3. Employee Role Management
# ===========================================================================

class EmployeeRoleListView(generics.ListAPIView):
    """GET: Paginated list of admin/staff employees and their assigned roles."""

    serializer_class = EmployeeWithRolesSerializer
    pagination_class = RBACPagination
    permission_classes = [
        require_rbac_permission('users.view', 'roles.view', 'roles.manage', require_all=False)
    ]

    def get_queryset(self):
        qs = (
            User.objects.filter(Q(user_type='admin') | Q(is_staff=True) | Q(is_superuser=True))
            .prefetch_related('user_roles__role', 'user_roles__assigned_by')
            .order_by('-created_at')
            .distinct()
        )

        search = (self.request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(Q(email__icontains=search) | Q(username__icontains=search))

        is_active = _parse_bool_param(self.request.query_params.get('is_active'))
        if is_active is not None:
            qs = qs.filter(is_active=is_active)

        role_filter = (self.request.query_params.get('role') or '').strip()
        if role_filter:
            if role_filter.isdigit():
                qs = qs.filter(user_roles__role_id=int(role_filter))
            else:
                qs = qs.filter(user_roles__role__slug=role_filter)

        return qs.distinct()


class EmployeeAssignRolesView(APIView):
    """POST: Assign one or multiple roles to an admin employee."""

    permission_classes = [require_rbac_permission('roles.manage', 'users.manage', require_all=False)]

    def post(self, request, user_id):
        target_user = get_object_or_404(User, pk=user_id)
        serializer = AssignEmployeeRolesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        role_ids = list(dict.fromkeys(serializer.validated_data['role_ids']))
        notes = serializer.validated_data.get('notes', '')
        reason = serializer.validated_data.get('reason', '')

        roles_by_id = {r.id: r for r in Role.objects.filter(id__in=role_ids)}
        missing_ids = [rid for rid in role_ids if rid not in roles_by_id]
        if missing_ids:
            return Response(
                {'error': f"Unknown role IDs: {', '.join(map(str, missing_ids))}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        meta = _request_meta(request)

        # Anti-escalation pre-check before splitting into direct vs maker-checker approval
        from .rbac import _block_escalation
        if request.user.pk == target_user.pk and not is_super_admin(request.user):
            try:
                _block_escalation(
                    actor=request.user,
                    message='Self-assignment of roles is prohibited.',
                    target_user=target_user,
                    **meta,
                )
            except PermissionDenied as exc:
                return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        if not is_super_admin(request.user):
            actor_perms = get_user_permissions(request.user)
            for rid in role_ids:
                r = roles_by_id[rid]
                if r.is_super_admin:
                    try:
                        _block_escalation(
                            actor=request.user,
                            message='Only a Super Admin can assign the Super Admin role.',
                            target_user=target_user,
                            target_role=r,
                            **meta,
                        )
                    except PermissionDenied as exc:
                        return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)
                r_perms = set(r.permissions.filter(is_active=True).values_list('code', flat=True))
                unheld = sorted(r_perms - actor_perms)
                if unheld:
                    try:
                        _block_escalation(
                            actor=request.user,
                            message=f"Cannot assign role '{r.name}' because it grants permissions you do not hold: {', '.join(unheld)}.",
                            target_user=target_user,
                            target_role=r,
                            changes={'unheld_permissions': unheld},
                            **meta,
                        )
                    except PermissionDenied as exc:
                        return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        elevated_rids = [rid for rid in role_ids if requires_maker_checker('elevated_role_assignment', role=roles_by_id[rid])]
        normal_rids = [rid for rid in role_ids if rid not in elevated_rids]

        pending_approvals = []
        try:
            with transaction.atomic():
                for rid in normal_rids:
                    assign_role_to_user(
                        actor=request.user,
                        target_user=target_user,
                        role=roles_by_id[rid],
                        notes=notes,
                        reason=reason,
                        **meta,
                    )
                for rid in elevated_rids:
                    role_obj = roles_by_id[rid]
                    # Validate target account eligibility upfront
                    UserRole(user=target_user, role=role_obj, is_active=True).clean()
                    ap = create_sensitive_approval_request(
                        requester=request.user,
                        action_type='elevated_role_assignment',
                        target_user=target_user,
                        target_role=role_obj,
                        payload={'user_id': target_user.id, 'role_id': role_obj.id},
                        reason=reason or notes or f'Assign elevated role {role_obj.name} to {target_user.email}',
                        **meta,
                    )
                    pending_approvals.append(SensitiveActionApprovalSerializer(ap).data)
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            from .rbac import log_rbac_event
            log_rbac_event(
                actor=request.user,
                action='escalation_blocked',
                target_user=target_user,
                changes={'attempted_role_ids': role_ids},
                reason=str(exc),
                **meta,
            )
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        target_user.refresh_from_db()
        if pending_approvals:
            return Response(
                {
                    'status': 'pending_approval',
                    'approval_required': True,
                    'message': 'Elevated role assignment requires second-party maker-checker approval.',
                    'pending_approvals': pending_approvals,
                    'employee': EmployeeWithRolesSerializer(target_user).data,
                },
                status=status.HTTP_202_ACCEPTED,
            )

        return Response(EmployeeWithRolesSerializer(target_user).data, status=status.HTTP_200_OK)


class EmployeeRevokeRoleView(APIView):
    """DELETE: Permanently revoke a role from an employee."""

    permission_classes = [require_rbac_permission('roles.manage', 'users.manage', require_all=False)]

    def delete(self, request, user_id, role_id):
        target_user = get_object_or_404(User, pk=user_id)
        role = get_object_or_404(Role, pk=role_id)
        if not UserRole.objects.filter(user=target_user, role=role).exists():
            return Response(
                {'error': 'Role assignment not found for this employee.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        reason = (request.data.get('reason') if isinstance(request.data, dict) else '') or ''
        try:
            revoke_role_from_user(
                actor=request.user,
                target_user=target_user,
                role=role,
                reason=reason,
                **_request_meta(request),
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response(EmployeeWithRolesSerializer(target_user).data, status=status.HTTP_200_OK)


class EmployeeRoleStatusView(APIView):
    """POST: Activate or deactivate an existing employee role assignment."""

    permission_classes = [require_rbac_permission('roles.manage', 'users.manage', require_all=False)]

    def post(self, request, user_id, role_id):
        target_user = get_object_or_404(User, pk=user_id)
        role = get_object_or_404(Role, pk=role_id)
        if not UserRole.objects.filter(user=target_user, role=role).exists():
            return Response(
                {'error': 'Role assignment not found for this employee.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        serializer = ToggleStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        meta = _request_meta(request)

        # H1: Reactivating an elevated role assignment requires maker-checker approval
        if data['is_active'] and requires_maker_checker('elevated_role_reactivation', role=role):
            if role.is_super_admin and not is_super_admin(request.user):
                return Response(
                    {'error': 'Only a Super Admin can reactivate Super Admin role assignments.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            if request.user.pk == target_user.pk and not is_super_admin(request.user):
                return Response(
                    {'error': 'Self-activation of roles is prohibited.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            try:
                ap = create_sensitive_approval_request(
                    requester=request.user,
                    action_type='elevated_role_reactivation',
                    target_user=target_user,
                    target_role=role,
                    payload={'user_id': target_user.id, 'role_id': role.id},
                    reason=data.get('reason', '') or f'Reactivate {role.name} for {target_user.email}',
                    **meta,
                )
            except ValidationError as exc:
                return _validation_error_response(exc)
            except PermissionDenied as exc:
                return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)
            return Response(
                {
                    'status': 'pending_approval',
                    'approval_required': True,
                    'message': 'Reactivating an elevated role assignment requires second-party maker-checker approval.',
                    'approval': SensitiveActionApprovalSerializer(ap).data,
                },
                status=status.HTTP_202_ACCEPTED,
            )

        try:
            assignment = set_user_role_active(
                actor=request.user,
                target_user=target_user,
                role=role,
                is_active=data['is_active'],
                reason=data.get('reason', ''),
                **meta,
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response(EmployeeRoleAssignmentSerializer(assignment).data, status=status.HTTP_200_OK)


# ===========================================================================
# 4. Current User Permissions
# ===========================================================================

class CurrentUserPermissionsView(APIView):
    """GET: Retrieve the authenticated user's active RBAC roles and effective permissions."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        roles = get_user_roles(user)
        permissions = sorted(get_user_permissions(user))
        return Response({
            'user_id': user.id,
            'email': user.email,
            'is_admin': is_admin_employee(user),
            'is_super_admin': is_super_admin(user),
            'roles': [
                {
                    'id': r.id,
                    'name': r.name,
                    'slug': r.slug,
                    'is_super_admin': r.is_super_admin,
                }
                for r in roles
            ],
            'permissions': permissions,
        })


# ===========================================================================
# 5. RBAC Audit Logs (Strictly Read-Only)
# ===========================================================================

class RBACAuditLogListView(generics.ListAPIView):
    """GET: Read-only, paginated, filterable RBAC audit log."""

    serializer_class = RBACAuditLogSerializer
    pagination_class = RBACPagination
    permission_classes = [require_rbac_permission('audit_logs.view', 'audit_logs.manage', require_all=False)]
    http_method_names = ['get', 'head', 'options']

    def get_queryset(self):
        qs = RBACAuditLog.objects.select_related(
            'actor', 'target_user', 'target_role', 'target_permission'
        ).order_by('-created_at', '-id')

        params = self.request.query_params

        employee = (params.get('employee') or '').strip()
        if employee:
            if employee.isdigit():
                emp_id = int(employee)
                qs = qs.filter(Q(actor_id=emp_id) | Q(target_user_id=emp_id))
            else:
                qs = qs.filter(
                    Q(actor_email__icontains=employee)
                    | Q(actor__email__icontains=employee)
                    | Q(target_user__email__icontains=employee)
                )

        actor_param = (params.get('actor') or '').strip()
        if actor_param and actor_param.isdigit():
            qs = qs.filter(actor_id=int(actor_param))

        target_user_param = (params.get('target_user') or '').strip()
        if target_user_param and target_user_param.isdigit():
            qs = qs.filter(target_user_id=int(target_user_param))

        role_param = (params.get('role') or '').strip()
        if role_param:
            if role_param.isdigit():
                qs = qs.filter(target_role_id=int(role_param))
            else:
                qs = qs.filter(target_role__slug=role_param)

        action_param = (params.get('action') or '').strip()
        if action_param:
            qs = qs.filter(action=action_param)

        date_from = (params.get('date_from') or '').strip()
        if date_from:
            d = parse_date(date_from)
            if d is not None:
                start_dt = timezone.make_aware(datetime.combine(d, time.min))
                qs = qs.filter(created_at__gte=start_dt)
            else:
                dt = parse_datetime(date_from)
                if dt is not None:
                    if timezone.is_naive(dt):
                        dt = timezone.make_aware(dt)
                    qs = qs.filter(created_at__gte=dt)

        date_to = (params.get('date_to') or '').strip()
        if date_to:
            d = parse_date(date_to)
            if d is not None:
                end_dt = timezone.make_aware(datetime.combine(d, time.max))
                qs = qs.filter(created_at__lte=end_dt)
            else:
                dt = parse_datetime(date_to)
                if dt is not None:
                    if timezone.is_naive(dt):
                        dt = timezone.make_aware(dt)
                    qs = qs.filter(created_at__lte=dt)

        return qs


# ===========================================================================
# 6. Employee Invitations (Phase 3)
# ===========================================================================

class EmployeeInvitationListCreateView(APIView):
    """GET: List employee invitations. POST: Invite an employee with one or more RBAC roles."""

    def get_permissions(self):
        if self.request.method == 'POST':
            return [require_rbac_permission('roles.manage', 'users.manage', require_all=False)()]
        return [require_rbac_permission('users.view', 'roles.view', 'roles.manage', 'users.manage', require_all=False)()]

    def get(self, request):
        # Mark expired pending invites lazily on list
        EmployeeInvitation.objects.filter(status='pending', expires_at__lte=timezone.now()).update(status='expired')

        qs = EmployeeInvitation.objects.select_related('invited_by', 'accepted_by').prefetch_related('roles').order_by('-created_at')
        status_filter = (request.query_params.get('status') or '').strip()
        if status_filter:
            qs = qs.filter(status=status_filter)
        search = (request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(email__icontains=search)

        paginator = RBACPagination()
        page = paginator.paginate_queryset(qs, request)
        serializer = EmployeeInvitationSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    def post(self, request):
        serializer = EmployeeInviteCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        meta = _request_meta(request)

        # H1: Invitations granting elevated roles require maker-checker approval
        role_ids = list(dict.fromkeys(data['role_ids']))
        roles = list(Role.objects.filter(id__in=role_ids, is_active=True))
        if len(roles) != len(role_ids):
            return Response(
                {'error': 'One or more selected roles do not exist or are inactive.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        from .rbac_phase3 import _assert_actor_can_assign_roles
        try:
            _assert_actor_can_assign_roles(request.user, roles, **meta)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        if requires_maker_checker('elevated_invitation', roles=roles):
            try:
                ap = create_sensitive_approval_request(
                    requester=request.user,
                    action_type='elevated_invitation',
                    payload={
                        'email': data['email'].strip().lower(),
                        'role_ids': role_ids,
                        'expires_in_hours': data.get('expires_in_hours', 72),
                        'notes': data.get('notes', ''),
                    },
                    reason=data.get('notes', '') or f'Invite {data["email"]} with elevated role(s)',
                    **meta,
                )
            except ValidationError as exc:
                return _validation_error_response(exc)
            except PermissionDenied as exc:
                return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)
            return Response(
                {
                    'status': 'pending_approval',
                    'approval_required': True,
                    'message': 'Inviting an employee with elevated roles requires second-party maker-checker approval.',
                    'approval': SensitiveActionApprovalSerializer(ap).data,
                },
                status=status.HTTP_202_ACCEPTED,
            )

        try:
            invitation = invite_employee(
                actor=request.user,
                email=data['email'],
                role_ids=role_ids,
                expires_in_hours=data.get('expires_in_hours', 72),
                notes=data.get('notes', ''),
                **meta,
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response(EmployeeInvitationSerializer(invitation).data, status=status.HTTP_201_CREATED)


class EmployeeInvitationResendView(APIView):
    permission_classes = [require_rbac_permission('roles.manage', 'users.manage', require_all=False)]

    def post(self, request, invitation_id):
        invitation = get_object_or_404(EmployeeInvitation, pk=invitation_id)
        expires_in_hours = request.data.get('expires_in_hours', 72)
        try:
            updated = resend_employee_invitation(
                actor=request.user,
                invitation=invitation,
                expires_in_hours=expires_in_hours,
                **_request_meta(request),
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response(EmployeeInvitationSerializer(updated).data)


class EmployeeInvitationCancelView(APIView):
    permission_classes = [require_rbac_permission('roles.manage', 'users.manage', require_all=False)]

    def post(self, request, invitation_id):
        invitation = get_object_or_404(EmployeeInvitation, pk=invitation_id)
        reason = (request.data.get('reason') if isinstance(request.data, dict) else '') or ''
        try:
            updated = cancel_employee_invitation(
                actor=request.user,
                invitation=invitation,
                reason=reason,
                **_request_meta(request),
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response(EmployeeInvitationSerializer(updated).data)


class InvitationAcceptThrottle(AnonRateThrottle):
    scope = 'invitation_accept'

    def get_rate(self):
        return '10/hour'


class EmployeeInvitationAcceptView(APIView):
    """Public single-use token acceptance endpoint for invited admin employees."""

    permission_classes = [AllowAny]
    throttle_classes = [InvitationAcceptThrottle]

    def post(self, request):
        serializer = EmployeeInviteAcceptSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            user, invitation = accept_employee_invitation(
                raw_token=data['token'],
                email=data.get('email', ''),
                username=data.get('username', ''),
                password=data.get('password', ''),
                **_request_meta(request),
            )
        except ValidationError as exc:
            return _validation_error_response(exc)

        return Response(
            {
                'message': 'Invitation accepted. Your admin account is ready.',
                'email': user.email,
                'username': user.username,
                'roles': [
                    {'id': r.id, 'name': r.name, 'slug': r.slug}
                    for r in get_user_roles(user)
                ],
                'invitation_status': invitation.status,
            },
            status=status.HTTP_200_OK,
        )


# ===========================================================================
# 7. Employee Account Status & Session Revocation (Phase 3)
# ===========================================================================

class EmployeeAccountStatusView(APIView):
    """POST: Activate/deactivate an admin employee account (revokes active sessions on deactivation)."""

    permission_classes = [require_rbac_permission('users.manage', 'roles.manage', require_all=False)]

    def post(self, request, user_id):
        target_user = get_object_or_404(User, pk=user_id)
        serializer = ToggleStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        revoke_sessions = bool(request.data.get('revoke_sessions', True))
        meta = _request_meta(request)

        # H3: Deactivating a privileged employee requires maker-checker approval,
        # while immediately revoking active sessions for instant security containment.
        if not data['is_active'] and requires_maker_checker('privileged_employee_deactivate', target_user=target_user):
            if request.user.pk == target_user.pk:
                return Response({'error': 'You cannot deactivate your own account.'}, status=status.HTTP_403_FORBIDDEN)
            if is_super_admin(target_user) and not is_super_admin(request.user):
                return Response(
                    {'error': 'Only a Super Admin can deactivate another Super Admin.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            revoked_count = 0
            if revoke_sessions:
                try:
                    revoked_count = revoke_all_employee_sessions(
                        actor=request.user,
                        target_user=target_user,
                        reason=data.get('reason', '') or 'Emergency session containment pending deactivation approval',
                        **meta,
                    )
                except PermissionDenied as exc:
                    return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)
            try:
                ap = create_sensitive_approval_request(
                    requester=request.user,
                    action_type='privileged_employee_deactivate',
                    target_user=target_user,
                    payload={'user_id': target_user.id},
                    reason=data.get('reason', '') or f'Deactivate privileged employee {target_user.email}',
                    **meta,
                )
            except ValidationError as exc:
                return _validation_error_response(exc)
            except PermissionDenied as exc:
                return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)
            return Response(
                {
                    'status': 'pending_approval',
                    'approval_required': True,
                    'message': 'Privileged employee deactivation requires second-party maker-checker approval. Active sessions were revoked immediately.',
                    'revoked_sessions_count': revoked_count,
                    'approval': SensitiveActionApprovalSerializer(ap).data,
                },
                status=status.HTTP_202_ACCEPTED,
            )

        try:
            updated_user, revoked_count = set_employee_active(
                actor=request.user,
                target_user=target_user,
                is_active=data['is_active'],
                revoke_sessions=revoke_sessions,
                reason=data.get('reason', ''),
                **meta,
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        payload = EmployeeWithRolesSerializer(updated_user).data
        payload['revoked_sessions_count'] = revoked_count
        return Response(payload)


class EmployeeSessionListView(APIView):
    """GET: List sessions/devices for a specific admin employee (never exposes tokens)."""

    permission_classes = [require_rbac_permission('users.view', 'users.manage', 'roles.manage', require_all=False)]

    def get(self, request, user_id):
        target_user = get_object_or_404(User, pk=user_id)
        sessions = UserSession.objects.filter(user=target_user).order_by('-last_active_at')
        data = []
        for s in sessions:
            row = UserSessionSerializer(s).data
            row['session_id'] = str(s.session_id)
            data.append(row)
        return Response({'user_id': target_user.id, 'email': target_user.email, 'sessions': data})


class EmployeeSessionRevokeView(APIView):
    """POST: Revoke a single active session for an admin employee."""

    permission_classes = [require_rbac_permission('users.manage', 'roles.manage', require_all=False)]

    def post(self, request, user_id, session_id):
        target_user = get_object_or_404(User, pk=user_id)
        reason = (request.data.get('reason') if isinstance(request.data, dict) else '') or ''
        try:
            session = revoke_employee_session(
                actor=request.user,
                target_user=target_user,
                session_id=session_id,
                reason=reason,
                **_request_meta(request),
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response({'message': 'Session revoked.', 'session_id': str(session.session_id), 'revoked': session.revoked})


class EmployeeSessionsRevokeAllView(APIView):
    """POST: Revoke ALL active sessions for an admin employee."""

    permission_classes = [require_rbac_permission('users.manage', 'roles.manage', require_all=False)]

    def post(self, request, user_id):
        target_user = get_object_or_404(User, pk=user_id)
        reason = (request.data.get('reason') if isinstance(request.data, dict) else '') or ''
        try:
            count = revoke_all_employee_sessions(
                actor=request.user,
                target_user=target_user,
                reason=reason,
                **_request_meta(request),
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response({'message': f'Revoked {count} active session(s).', 'revoked_count': count})


# ===========================================================================
# 8. Sensitive Action Approval Workflows (Phase 3)
# ===========================================================================

class SensitiveApprovalListCreateView(APIView):
    """GET: List maker-checker approval requests (RBAC-gated, never bare is_staff).
    POST: Submit a sensitive action request (requires action-specific RBAC permission)."""

    permission_classes = [IsAuthenticated]

    _QUEUE_VIEW_PERMISSIONS = (
        'payouts.approve',
        'payouts.manage',
        'finance.edit',
        'finance.manage',
        'settings.edit',
        'settings.manage',
        'roles.manage',
        'users.manage',
        'sellers.manage',
        'marketing.manage',
        'audit_logs.view',
    )

    def get(self, request):
        from .rbac import user_has_any_permission
        # H2: Reject bare is_staff=True accounts with zero RBAC roles
        if not is_super_admin(request.user) and not get_user_roles(request.user).exists():
            return Response(
                {'error': 'An active RBAC role is required to view approval requests.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        qs = SensitiveActionApproval.objects.select_related(
            'requested_by', 'approved_by', 'target_user', 'target_role'
        ).order_by('-created_at')

        # Approvers/auditors see the queue; other RBAC employees only see their own submitted requests
        if not is_super_admin(request.user) and not user_has_any_permission(request.user, self._QUEUE_VIEW_PERMISSIONS):
            qs = qs.filter(requested_by=request.user)

        status_filter = (request.query_params.get('status') or '').strip()
        if status_filter:
            qs = qs.filter(status=status_filter)
        action_type = (request.query_params.get('action_type') or '').strip()
        if action_type:
            qs = qs.filter(action_type=action_type)

        paginator = RBACPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(SensitiveActionApprovalSerializer(page, many=True).data)

    def post(self, request):
        # H2: Reject bare is_staff=True accounts with zero RBAC roles
        if not is_super_admin(request.user) and not get_user_roles(request.user).exists():
            return Response(
                {'error': 'An active RBAC role with appropriate permission is required to submit approval requests.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = SensitiveApprovalCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            approval = create_sensitive_approval_request(
                requester=request.user,
                action_type=data['action_type'],
                payload=data['payload'],
                reason=data.get('reason', ''),
                target_label=data.get('target_label', ''),
                **_request_meta(request),
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response(SensitiveActionApprovalSerializer(approval).data, status=status.HTTP_201_CREATED)


class SensitiveApprovalApproveView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, approval_id):
        get_object_or_404(SensitiveActionApproval, pk=approval_id)
        serializer = ApprovalDecisionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            approval = approve_sensitive_action(
                approver=request.user,
                approval_id=approval_id,
                decision_note=serializer.validated_data.get('decision_note', ''),
                **_request_meta(request),
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response(SensitiveActionApprovalSerializer(approval).data)


class SensitiveApprovalRejectView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, approval_id):
        get_object_or_404(SensitiveActionApproval, pk=approval_id)
        serializer = ApprovalDecisionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            approval = reject_sensitive_action(
                approver=request.user,
                approval_id=approval_id,
                decision_note=serializer.validated_data.get('decision_note', ''),
                **_request_meta(request),
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response(SensitiveActionApprovalSerializer(approval).data)


class SensitiveApprovalCancelView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, approval_id):
        get_object_or_404(SensitiveActionApproval, pk=approval_id)
        reason = (request.data.get('reason') if isinstance(request.data, dict) else '') or ''
        try:
            approval = cancel_sensitive_action(
                actor=request.user,
                approval_id=approval_id,
                reason=reason,
                **_request_meta(request),
            )
        except ValidationError as exc:
            return _validation_error_response(exc)
        except PermissionDenied as exc:
            return Response({'error': str(exc)}, status=status.HTTP_403_FORBIDDEN)

        return Response(SensitiveActionApprovalSerializer(approval).data)


class SafeTokenRefreshView(APIView):
    """Session-aware JWT refresh endpoint.

    Validates ``UserSession`` before issuing a new access token:
    - If the refresh token carries ``session_id``, verifies the matching ``UserSession``
      exists and is not revoked (otherwise returns 401 immediately).
    - If the refresh token is a legacy token without ``session_id``:
      allowed during the migration window (when ``JWT_REQUIRE_SESSION_ID=False``)
      so existing users are not logged out abruptly, and rejected with 401 once
      ``JWT_REQUIRE_SESSION_ID=True`` is enabled.
    """

    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        from django.conf import settings as django_settings
        from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
        from rest_framework_simplejwt.serializers import TokenRefreshSerializer
        from rest_framework_simplejwt.tokens import RefreshToken

        raw_refresh = request.data.get('refresh') if isinstance(request.data, dict) else None
        if raw_refresh:
            try:
                token = RefreshToken(raw_refresh)
            except TokenError:
                return Response({'detail': 'Token is invalid or expired.'}, status=status.HTTP_401_UNAUTHORIZED)

            session_id = token.get('session_id')
            if session_id:
                session = UserSession.objects.filter(session_id=session_id).first()
                if session is None or session.revoked:
                    return Response(
                        {'detail': 'Session has been revoked. Please sign in again.'},
                        status=status.HTTP_401_UNAUTHORIZED,
                    )
            elif getattr(django_settings, 'JWT_REQUIRE_SESSION_ID', False):
                return Response(
                    {'detail': 'Legacy session token is no longer accepted. Please sign in again.'},
                    status=status.HTTP_401_UNAUTHORIZED,
                )

        serializer = TokenRefreshSerializer(data=request.data)
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError as exc:
            raise InvalidToken(exc.args[0])
        return Response(serializer.validated_data, status=status.HTTP_200_OK)

