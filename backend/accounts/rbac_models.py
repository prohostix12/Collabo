from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone
from django.utils.text import slugify


class RBACModule(models.TextChoices):
    PRODUCTS = 'products', 'Products'
    ORDERS = 'orders', 'Orders'
    INVENTORY = 'inventory', 'Inventory'
    FINANCE = 'finance', 'Finance'
    PAYOUTS = 'payouts', 'Payouts'
    SELLERS = 'sellers', 'Sellers'
    CUSTOMERS = 'customers', 'Customers'
    SUPPORT = 'support', 'Customer Support'
    MARKETING = 'marketing', 'Marketing'
    ANALYTICS = 'analytics', 'Analytics'
    USERS = 'users', 'Users & Employees'
    ROLES = 'roles', 'Roles & Permissions'
    SETTINGS = 'settings', 'Platform Settings'
    STORE_CONTENT = 'store_content', 'Store Content'
    AUDIT_LOGS = 'audit_logs', 'Audit Logs'


class RBACAction(models.TextChoices):
    VIEW = 'view', 'View'
    CREATE = 'create', 'Create'
    EDIT = 'edit', 'Edit'
    DELETE = 'delete', 'Delete'
    APPROVE = 'approve', 'Approve'
    EXPORT = 'export', 'Export'
    MANAGE = 'manage', 'Manage'


class Permission(models.Model):
    """Module-level and action-level permission (e.g. ``orders.approve``).

    Custom permissions can also be added without schema changes as long as they
    use a valid ``(module, action)`` pair or unique ``code``.
    """

    module = models.CharField(max_length=50, choices=RBACModule.choices, db_index=True)
    action = models.CharField(max_length=30, choices=RBACAction.choices, db_index=True)
    code = models.CharField(
        max_length=100,
        unique=True,
        db_index=True,
        help_text="Canonical permission key formatted as '<module>.<action>'.",
    )
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True, default='')
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'accounts_rbac_permission'
        ordering = ['module', 'action']
        constraints = [
            models.UniqueConstraint(
                fields=['module', 'action'],
                name='uniq_rbac_permission_module_action',
            ),
        ]
        indexes = [
            models.Index(fields=['module', 'is_active'], name='idx_rbac_perm_mod_active'),
        ]

    def clean(self):
        expected_code = f'{self.module}.{self.action}'
        if not self.code:
            self.code = expected_code
        elif self.code != expected_code:
            raise ValidationError(
                {'code': f"Permission code must match '<module>.<action>' ('{expected_code}')."}
            )
        if not self.name:
            self.name = f'{self.get_action_display()} {self.get_module_display()}'

    def save(self, *args, **kwargs):
        if not self.code and self.module and self.action:
            self.code = f'{self.module}.{self.action}'
        if not self.name and self.module and self.action:
            self.name = f'{self.get_action_display()} {self.get_module_display()}'
        self.full_clean()
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.code} ({self.name})'


class Role(models.Model):
    """Named RBAC role assignable to one or more admin employees.

    Built-in roles (Super Admin, Product Manager, etc.) are marked
    ``is_system=True`` so their slugs and core identity cannot be deleted or
    tampered with. Custom roles have ``is_system=False`` and fully configurable
    permissions.
    """

    name = models.CharField(max_length=100, unique=True)
    slug = models.SlugField(max_length=100, unique=True, db_index=True)
    description = models.TextField(blank=True, default='')
    is_system = models.BooleanField(
        default=False,
        help_text='System-seeded roles cannot be deleted or have their slug changed.',
    )
    is_super_admin = models.BooleanField(
        default=False,
        db_index=True,
        help_text='Grants full access to all active permissions by default.',
    )
    is_active = models.BooleanField(default=True, db_index=True)
    permissions = models.ManyToManyField(
        Permission,
        through='RolePermission',
        related_name='roles',
        blank=True,
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='rbac_roles_created',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'accounts_rbac_role'
        ordering = ['-is_super_admin', '-is_system', 'name']
        indexes = [
            models.Index(fields=['is_active', 'is_super_admin'], name='idx_rbac_role_active_sa'),
        ]

    def clean(self):
        if not self.name or not self.name.strip():
            raise ValidationError({'name': 'Role name cannot be blank.'})
        self.name = self.name.strip()
        if not self.slug:
            self.slug = slugify(self.name)
        else:
            self.slug = slugify(self.slug)

        if not self.slug:
            raise ValidationError({'slug': 'Role slug could not be derived from name.'})

        if self.pk:
            previous = Role.objects.filter(pk=self.pk).first()
            if previous is not None:
                if previous.is_system and self.slug != previous.slug:
                    raise ValidationError({'slug': 'System role slugs cannot be modified.'})
                if previous.is_system and not self.is_system:
                    raise ValidationError({'is_system': 'System role flag cannot be removed.'})
                if previous.is_super_admin != self.is_super_admin:
                    raise ValidationError(
                        {'is_super_admin': 'Cannot toggle super admin status on an existing role.'}
                    )
                if previous.is_super_admin and not self.is_active:
                    other_active_sa = (
                        Role.objects.filter(is_super_admin=True, is_active=True)
                        .exclude(pk=self.pk)
                        .exists()
                    )
                    if not other_active_sa:
                        raise ValidationError(
                            {'is_active': 'Cannot deactivate the only active Super Admin role.'}
                        )

    def save(self, *args, **kwargs):
        if not self.slug and self.name:
            self.slug = slugify(self.name)
        self.full_clean()
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        if self.is_system:
            raise ValidationError('System roles cannot be deleted; deactivate them instead.')
        return super().delete(*args, **kwargs)

    def __str__(self):
        status = 'Active' if self.is_active else 'Inactive'
        return f'{self.name} ({status})'


class RolePermission(models.Model):
    """Explicit mapping between a Role and a Permission."""

    role = models.ForeignKey(
        Role,
        on_delete=models.CASCADE,
        related_name='role_permissions',
    )
    permission = models.ForeignKey(
        Permission,
        on_delete=models.CASCADE,
        related_name='permission_roles',
    )
    granted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='rbac_permissions_granted',
    )
    granted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'accounts_rbac_role_permission'
        ordering = ['role__name', 'permission__code']
        constraints = [
            models.UniqueConstraint(
                fields=['role', 'permission'],
                name='uniq_rbac_role_permission',
            ),
        ]

    def __str__(self):
        return f'{self.role.slug} -> {self.permission.code}'


class UserRole(models.Model):
    """Assignment of an RBAC Role to an admin/staff employee.

    Supports multiple employees per role and multiple roles per employee,
    with soft activation/deactivation and full assignment provenance.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='user_roles',
    )
    role = models.ForeignKey(
        Role,
        on_delete=models.CASCADE,
        related_name='user_assignments',
    )
    is_active = models.BooleanField(default=True, db_index=True)
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='rbac_assignments_made',
    )
    assigned_at = models.DateTimeField(auto_now_add=True)
    deactivated_at = models.DateTimeField(null=True, blank=True)
    deactivated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='rbac_assignments_deactivated',
    )
    notes = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'accounts_rbac_user_role'
        ordering = ['-assigned_at']
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'role'],
                name='uniq_rbac_user_role',
            ),
        ]
        indexes = [
            models.Index(fields=['user', 'is_active'], name='idx_rbac_userrole_user_active'),
            models.Index(fields=['role', 'is_active'], name='idx_rbac_userrole_role_active'),
        ]

    def clean(self):
        if self.user_id:
            is_admin_account = (
                self.user.is_superuser
                or self.user.is_staff
                or getattr(self.user, 'user_type', None) == 'admin'
            )
            if not is_admin_account:
                raise ValidationError(
                    {
                        'user': (
                            'RBAC roles can only be assigned to admin or staff employee accounts '
                            "(user_type='admin', is_staff=True, or is_superuser=True)."
                        )
                    }
                )
        if self.role_id and self.is_active and not self.role.is_active:
            raise ValidationError(
                {'role': f"Cannot create or activate an assignment for inactive role '{self.role.name}'."}
            )

    def save(self, *args, **kwargs):
        if not self.is_active and self.deactivated_at is None:
            self.deactivated_at = timezone.now()
        elif self.is_active and self.deactivated_at is not None:
            self.deactivated_at = None
            self.deactivated_by = None
        self.full_clean()
        super().save(*args, **kwargs)

    def __str__(self):
        state = 'Active' if self.is_active else 'Inactive'
        return f'{self.user.email} -> {self.role.name} ({state})'


class RBACAuditLog(models.Model):
    """Immutable audit log for permission changes, role assignments, and sensitive admin actions.

    Complements (without duplicating) ``ApprovalAuditLog`` (influencer/seller approvals)
    and ``VariantChangeLog`` (product/variant edits).
    """

    ACTION_CHOICES = (
        ('role_created', 'Role Created'),
        ('role_updated', 'Role Updated'),
        ('role_activated', 'Role Activated'),
        ('role_deactivated', 'Role Deactivated'),
        ('role_deleted', 'Role Deleted'),
        ('permission_granted', 'Permission Granted'),
        ('permission_revoked', 'Permission Revoked'),
        ('user_role_assigned', 'User Role Assigned'),
        ('user_role_revoked', 'User Role Revoked'),
        ('user_role_activated', 'User Role Activated'),
        ('user_role_deactivated', 'User Role Deactivated'),
        ('employee_invited', 'Employee Invited'),
        ('invitation_accepted', 'Invitation Accepted'),
        ('invitation_resent', 'Invitation Resent'),
        ('invitation_cancelled', 'Invitation Cancelled'),
        ('employee_activated', 'Employee Activated'),
        ('employee_deactivated', 'Employee Deactivated'),
        ('session_revoked', 'Session Revoked'),
        ('sessions_revoked_all', 'All Employee Sessions Revoked'),
        ('approval_requested', 'Sensitive Action Requested'),
        ('approval_approved', 'Sensitive Action Approved'),
        ('approval_rejected', 'Sensitive Action Rejected'),
        ('approval_cancelled', 'Sensitive Action Cancelled'),
        ('approval_executed', 'Sensitive Action Executed'),
        ('sensitive_action', 'Sensitive Admin Action'),
        ('escalation_blocked', 'Privilege Escalation Blocked'),
    )

    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='rbac_audit_actions',
    )
    actor_email = models.EmailField(
        blank=True,
        default='',
        help_text='Snapshot of actor email preserved even if the user is later removed.',
    )
    action = models.CharField(max_length=32, choices=ACTION_CHOICES, db_index=True)
    target_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='rbac_audit_target_logs',
    )
    target_role = models.ForeignKey(
        Role,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='audit_logs',
    )
    target_permission = models.ForeignKey(
        Permission,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='audit_logs',
    )
    target_label = models.CharField(
        max_length=255,
        blank=True,
        default='',
        help_text='Human-readable snapshot of the target object.',
    )
    changes = models.JSONField(default=dict, blank=True)
    reason = models.TextField(blank=True, default='')
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'accounts_rbac_audit_log'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['action', '-created_at'], name='idx_rbac_audit_act_time'),
            models.Index(fields=['actor', '-created_at'], name='idx_rbac_audit_actor_time'),
            models.Index(fields=['target_user', '-created_at'], name='idx_rbac_audit_tgt_time'),
        ]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise ValidationError('RBACAuditLog records are immutable and cannot be modified.')
        if self.actor_id and not self.actor_email:
            self.actor_email = getattr(self.actor, 'email', '') or ''
        super().save(*args, **kwargs)

    def __str__(self):
        actor = self.actor_email or (self.actor.email if self.actor_id else 'system')
        return f'[{self.action}] {actor} -> {self.target_label or self.target_role_id or self.target_user_id}'


class EmployeeInvitation(models.Model):
    """Secure, expiring, single-use invitation for onboarding admin employees with RBAC roles.

    Only the SHA-256 hash of the raw invitation token is stored so database
    reads or logs can never leak live invitation credentials.
    """

    STATUS_CHOICES = (
        ('pending', 'Pending'),
        ('accepted', 'Accepted'),
        ('cancelled', 'Cancelled'),
        ('expired', 'Expired'),
    )

    email = models.EmailField(db_index=True)
    token_hash = models.CharField(max_length=64, unique=True, db_index=True)
    roles = models.ManyToManyField(Role, related_name='invitations')
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='employee_invitations_sent',
    )
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending', db_index=True)
    expires_at = models.DateTimeField(db_index=True)
    accepted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='employee_invitations_accepted',
    )
    accepted_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='employee_invitations_cancelled',
    )
    cancelled_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'accounts_rbac_employee_invitation'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['email', 'status'], name='idx_rbac_invite_email_status'),
        ]

    @property
    def is_expired(self) -> bool:
        return self.status == 'expired' or (self.status == 'pending' and timezone.now() >= self.expires_at)

    def __str__(self):
        return f'Invite({self.email}, {self.status})'


class SensitiveActionApproval(models.Model):
    """Maker-checker approval workflow for high-risk financial and administrative operations.

    Separates the requester from the approver, enforces single execution via
    ``executed`` + ``select_for_update()``, and preserves a complete audit trail.
    """

    ACTION_TYPE_CHOICES = (
        ('seller_payout', 'Seller Payout Processing'),
        ('wallet_payout', 'Wallet Payout Processing'),
        ('platform_commission', 'Platform Commission Rate Change'),
        ('seller_commission', 'Seller Commission Rate Change'),
        ('elevated_role_assignment', 'Elevated Employee Role Assignment'),
        ('elevated_permission_grant', 'Elevated Role Permission Grant'),
        ('elevated_invitation', 'Elevated Employee Invitation'),
        ('elevated_role_reactivation', 'Elevated Role Assignment Reactivation'),
        ('user_delete', 'User / Employee Account Deletion'),
        ('admin_password_reset', 'Privileged Employee Password Reset'),
        ('seller_suspend', 'Seller Account Suspension'),
        ('affiliate_rate_change', 'Affiliate Commission / Discount Rate Change'),
        ('privileged_employee_deactivate', 'Privileged Employee Deactivation'),
    )

    STATUS_CHOICES = (
        ('pending', 'Pending'),
        ('approved', 'Approved'),
        ('rejected', 'Rejected'),
        ('cancelled', 'Cancelled'),
    )

    action_type = models.CharField(max_length=40, choices=ACTION_TYPE_CHOICES, db_index=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending', db_index=True)
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='sensitive_approval_requests',
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sensitive_approval_decisions',
    )
    target_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sensitive_approval_targets',
    )
    target_role = models.ForeignKey(
        Role,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sensitive_approval_targets',
    )
    target_object_id = models.CharField(max_length=64, blank=True, default='')
    target_label = models.CharField(max_length=255, blank=True, default='')
    payload = models.JSONField(default=dict, blank=True)
    reason = models.TextField(blank=True, default='')
    decision_note = models.TextField(blank=True, default='')
    decided_at = models.DateTimeField(null=True, blank=True)
    executed = models.BooleanField(default=False, db_index=True)
    executed_at = models.DateTimeField(null=True, blank=True)
    execution_result = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'accounts_rbac_sensitive_approval'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['status', '-created_at'], name='idx_rbac_appr_status_time'),
            models.Index(fields=['action_type', 'status'], name='idx_rbac_appr_type_status'),
        ]

    def save(self, *args, **kwargs):
        if self.pk is not None:
            previous = SensitiveActionApproval.objects.filter(pk=self.pk).first()
            if previous is not None:
                immutable_fields = (
                    'action_type',
                    'requested_by_id',
                    'target_user_id',
                    'target_role_id',
                    'target_object_id',
                    'payload',
                )
                for field in immutable_fields:
                    if getattr(self, field) != getattr(previous, field):
                        # Allow SET_NULL on target_user_id after an approved user_delete executes
                        if field == 'target_user_id' and self.action_type == 'user_delete' and getattr(self, field) is None:
                            continue
                        raise ValidationError(
                            f"SensitiveActionApproval.{field} is immutable and cannot be modified after submission."
                        )
        super().save(*args, **kwargs)

    def __str__(self):
        return f'Approval#{self.pk} [{self.action_type}] ({self.status})'


