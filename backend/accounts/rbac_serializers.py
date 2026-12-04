"""DRF serializers for Collabo RBAC Admin APIs.

Strictly excludes passwords, tokens, and sensitive personal data.
"""

from django.contrib.auth import get_user_model
from rest_framework import serializers

from .rbac import get_user_permissions, is_super_admin
from .rbac_models import (
    EmployeeInvitation,
    Permission,
    RBACAuditLog,
    Role,
    SensitiveActionApproval,
    UserRole,
)

User = get_user_model()


class PermissionSerializer(serializers.ModelSerializer):
    module_display = serializers.CharField(source='get_module_display', read_only=True)
    action_display = serializers.CharField(source='get_action_display', read_only=True)

    class Meta:
        model = Permission
        fields = (
            'id',
            'code',
            'module',
            'module_display',
            'action',
            'action_display',
            'name',
            'description',
            'is_active',
        )
        read_only_fields = fields


class RoleSummarySerializer(serializers.ModelSerializer):
    permissions_count = serializers.SerializerMethodField()
    assigned_employees_count = serializers.SerializerMethodField()

    class Meta:
        model = Role
        fields = (
            'id',
            'name',
            'slug',
            'description',
            'is_system',
            'is_super_admin',
            'is_active',
            'permissions_count',
            'assigned_employees_count',
            'created_at',
            'updated_at',
        )
        read_only_fields = fields

    def get_permissions_count(self, obj):
        if obj.is_super_admin:
            return Permission.objects.filter(is_active=True).count()
        return obj.permissions.filter(is_active=True).count()

    def get_assigned_employees_count(self, obj):
        return obj.user_assignments.filter(is_active=True, user__is_active=True).count()


class RoleDetailSerializer(RoleSummarySerializer):
    permissions = serializers.SerializerMethodField()

    class Meta(RoleSummarySerializer.Meta):
        fields = RoleSummarySerializer.Meta.fields + ('permissions',)
        read_only_fields = fields

    def get_permissions(self, obj):
        if obj.is_super_admin:
            qs = Permission.objects.filter(is_active=True).order_by('module', 'action')
        else:
            qs = obj.permissions.filter(is_active=True).order_by('module', 'action')
        return PermissionSerializer(qs, many=True).data


class RoleCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100, required=True)
    slug = serializers.SlugField(max_length=100, required=False, allow_blank=True, default='')
    description = serializers.CharField(required=False, allow_blank=True, default='')
    permission_codes = serializers.ListField(
        child=serializers.CharField(max_length=100),
        required=False,
        default=list,
    )
    reason = serializers.CharField(required=False, allow_blank=True, default='')

    def validate_name(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError('Role name cannot be blank.')
        if Role.objects.filter(name__iexact=cleaned).exists():
            raise serializers.ValidationError('A role with this name already exists.')
        return cleaned


class RoleUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    reason = serializers.CharField(required=False, allow_blank=True, default='')

    def validate_name(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError('Role name cannot be blank.')
        role = self.context.get('role')
        qs = Role.objects.filter(name__iexact=cleaned)
        if role is not None:
            qs = qs.exclude(pk=role.pk)
        if qs.exists():
            raise serializers.ValidationError('A role with this name already exists.')
        return cleaned


class ToggleStatusSerializer(serializers.Serializer):
    is_active = serializers.BooleanField(required=True)
    reason = serializers.CharField(required=False, allow_blank=True, default='')


class RolePermissionsMutationSerializer(serializers.Serializer):
    permission_codes = serializers.ListField(
        child=serializers.CharField(max_length=100),
        allow_empty=False,
        required=True,
    )
    reason = serializers.CharField(required=False, allow_blank=True, default='')


class EmployeeRoleAssignmentSerializer(serializers.ModelSerializer):
    role_id = serializers.IntegerField(source='role.id', read_only=True)
    role_name = serializers.CharField(source='role.name', read_only=True)
    role_slug = serializers.CharField(source='role.slug', read_only=True)
    role_is_active = serializers.BooleanField(source='role.is_active', read_only=True)
    is_super_admin = serializers.BooleanField(source='role.is_super_admin', read_only=True)
    assigned_by_email = serializers.SerializerMethodField()

    class Meta:
        model = UserRole
        fields = (
            'id',
            'role_id',
            'role_name',
            'role_slug',
            'role_is_active',
            'is_super_admin',
            'is_active',
            'assigned_by_email',
            'assigned_at',
            'deactivated_at',
            'notes',
        )
        read_only_fields = fields

    def get_assigned_by_email(self, obj):
        return obj.assigned_by.email if obj.assigned_by_id else None


class EmployeeWithRolesSerializer(serializers.ModelSerializer):
    """Safe employee representation — never exposes password, tokens, phone, or personal data."""

    is_super_admin = serializers.SerializerMethodField()
    role_assignments = EmployeeRoleAssignmentSerializer(source='user_roles', many=True, read_only=True)
    effective_permissions_count = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            'id',
            'email',
            'username',
            'user_type',
            'is_active',
            'is_staff',
            'is_super_admin',
            'role_assignments',
            'effective_permissions_count',
            'created_at',
        )
        read_only_fields = fields

    def get_is_super_admin(self, obj):
        return is_super_admin(obj)

    def get_effective_permissions_count(self, obj):
        return len(get_user_permissions(obj))


class AssignEmployeeRolesSerializer(serializers.Serializer):
    role_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=False,
        required=True,
    )
    notes = serializers.CharField(required=False, allow_blank=True, default='')
    reason = serializers.CharField(required=False, allow_blank=True, default='')


class RBACAuditLogSerializer(serializers.ModelSerializer):
    action_display = serializers.CharField(source='get_action_display', read_only=True)
    actor_id = serializers.IntegerField(read_only=True)
    target_user_id = serializers.IntegerField(read_only=True)
    target_user_email = serializers.SerializerMethodField()
    target_role_id = serializers.IntegerField(read_only=True)
    target_role_slug = serializers.SerializerMethodField()
    target_permission_code = serializers.SerializerMethodField()
    # Plain CharField avoids DRF 3.14 + Django 5.1 IPAddressField validator unpacking crash
    ip_address = serializers.CharField(read_only=True)

    class Meta:
        model = RBACAuditLog
        fields = (
            'id',
            'action',
            'action_display',
            'actor_id',
            'actor_email',
            'target_user_id',
            'target_user_email',
            'target_role_id',
            'target_role_slug',
            'target_permission_code',
            'target_label',
            'changes',
            'reason',
            'ip_address',
            'created_at',
        )
        read_only_fields = fields

    def get_target_user_email(self, obj):
        return obj.target_user.email if obj.target_user_id else None

    def get_target_role_slug(self, obj):
        return obj.target_role.slug if obj.target_role_id else None

    def get_target_permission_code(self, obj):
        return obj.target_permission.code if obj.target_permission_id else None


class EmployeeInvitationSerializer(serializers.ModelSerializer):
    """Never exposes ``token_hash`` or any raw token."""

    invited_by_email = serializers.SerializerMethodField()
    accepted_by_email = serializers.SerializerMethodField()
    roles = serializers.SerializerMethodField()
    is_expired = serializers.BooleanField(read_only=True)

    class Meta:
        model = EmployeeInvitation
        fields = (
            'id',
            'email',
            'status',
            'is_expired',
            'roles',
            'invited_by_email',
            'accepted_by_email',
            'expires_at',
            'accepted_at',
            'cancelled_at',
            'notes',
            'created_at',
        )
        read_only_fields = fields

    def get_invited_by_email(self, obj):
        return obj.invited_by.email if obj.invited_by_id else None

    def get_accepted_by_email(self, obj):
        return obj.accepted_by.email if obj.accepted_by_id else None

    def get_roles(self, obj):
        return [{'id': r.id, 'name': r.name, 'slug': r.slug} for r in obj.roles.all()]


class EmployeeInviteCreateSerializer(serializers.Serializer):
    email = serializers.EmailField(required=True)
    role_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=False,
        required=True,
    )
    expires_in_hours = serializers.IntegerField(min_value=1, max_value=720, required=False, default=72)
    notes = serializers.CharField(required=False, allow_blank=True, default='')


class EmployeeInviteAcceptSerializer(serializers.Serializer):
    token = serializers.CharField(required=True, write_only=True)
    email = serializers.EmailField(required=False, allow_blank=True, default='')
    username = serializers.CharField(max_length=150, required=False, allow_blank=True, default='')
    password = serializers.CharField(min_length=8, required=False, allow_blank=True, write_only=True, default='')


class SensitiveActionApprovalSerializer(serializers.ModelSerializer):
    action_type_display = serializers.CharField(source='get_action_type_display', read_only=True)
    requested_by_id = serializers.IntegerField(read_only=True)
    requested_by_email = serializers.SerializerMethodField()
    approved_by_email = serializers.SerializerMethodField()
    target_user_email = serializers.SerializerMethodField()
    target_role_name = serializers.SerializerMethodField()
    payload = serializers.SerializerMethodField()

    class Meta:
        model = SensitiveActionApproval
        fields = (
            'id',
            'action_type',
            'action_type_display',
            'status',
            'requested_by_id',
            'requested_by_email',
            'approved_by_email',
            'target_user_email',
            'target_role_name',
            'target_object_id',
            'target_label',
            'payload',
            'reason',
            'decision_note',
            'decided_at',
            'executed',
            'executed_at',
            'execution_result',
            'created_at',
        )
        read_only_fields = fields

    def get_requested_by_email(self, obj):
        return obj.requested_by.email if obj.requested_by_id else None

    def get_approved_by_email(self, obj):
        return obj.approved_by.email if obj.approved_by_id else None

    def get_target_user_email(self, obj):
        return obj.target_user.email if obj.target_user_id else None

    def get_target_role_name(self, obj):
        return obj.target_role.name if obj.target_role_id else None

    def get_payload(self, obj):
        raw = dict(obj.payload or {})
        for secret_key in ('password', 'new_password', 'password_hash', 'token', 'token_hash'):
            if secret_key in raw:
                raw[secret_key] = '[REDACTED]'
        return raw


class SensitiveApprovalCreateSerializer(serializers.Serializer):
    action_type = serializers.ChoiceField(choices=[c[0] for c in SensitiveActionApproval.ACTION_TYPE_CHOICES])
    payload = serializers.DictField(required=True)
    reason = serializers.CharField(required=False, allow_blank=True, default='')
    target_label = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')


class ApprovalDecisionSerializer(serializers.Serializer):
    decision_note = serializers.CharField(required=False, allow_blank=True, default='')


