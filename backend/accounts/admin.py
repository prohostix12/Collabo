from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.utils import timezone
from .models import (
    CompanyProfile,
    EmployeeInvitation,
    InfluencerProfile,
    Permission,
    RBACAuditLog,
    Role,
    RolePermission,
    SensitiveActionApproval,
    User,
    UserRole,
)

@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = ('email', 'username', 'user_type', 'approval_status', 'is_approved', 'is_verified', 'is_active', 'created_at')
    list_filter = ('user_type', 'approval_status', 'is_approved', 'is_verified', 'is_active', 'created_at')
    search_fields = ('email', 'username')
    ordering = ('-created_at',)
    actions = ['approve_influencers', 'reject_influencers']
    
    fieldsets = BaseUserAdmin.fieldsets + (
        ('Additional Info', {'fields': ('user_type', 'phone', 'is_verified')}),
        ('Approval System', {'fields': ('is_approved', 'approval_status', 'approved_at', 'approved_by', 'rejection_reason')}),
    )
    
    readonly_fields = ('approved_at', 'approved_by', 'created_at')
    
    def approve_influencers(self, request, queryset):
        """Admin action to approve selected influencers"""
        influencers = queryset.filter(user_type='influencer')
        count = 0
        for user in influencers:
            user.is_approved = True
            user.approval_status = 'approved'
            user.approved_at = timezone.now()
            user.approved_by = request.user
            user.rejection_reason = ''
            user.save()
            count += 1
        
        self.message_user(request, f'{count} influencer(s) approved successfully.')
    approve_influencers.short_description = 'Approve selected influencers'
    
    def reject_influencers(self, request, queryset):
        """Admin action to reject selected influencers"""
        influencers = queryset.filter(user_type='influencer')
        count = 0
        for user in influencers:
            user.is_approved = False
            user.approval_status = 'rejected'
            user.approved_at = None
            user.approved_by = None
            user.save()
            count += 1
        
        self.message_user(request, f'{count} influencer(s) rejected.')
    reject_influencers.short_description = 'Reject selected influencers'

class InfluencerProfileAdmin(admin.ModelAdmin):
    list_display = ('user', 'category', 'followers_count', 'engagement_rate', 'rate_per_post', 'get_preferred_platforms', 'get_approval_status')
    list_filter = ('category', 'preferred_platforms', 'user__approval_status')
    search_fields = ('user__username', 'user__email', 'bio')
    raw_id_fields = ('user',)
    
    def get_preferred_platforms(self, obj):
        return ', '.join(obj.preferred_platforms) if obj.preferred_platforms else 'None'
    get_preferred_platforms.short_description = 'Preferred Platforms'
    
    def get_approval_status(self, obj):
        return obj.user.approval_status
    get_approval_status.short_description = 'Approval Status'

class CompanyProfileAdmin(admin.ModelAdmin):
    list_display = ('company_name', 'user', 'industry')
    list_filter = ('industry',)
    search_fields = ('company_name', 'user__username', 'user__email')
    raw_id_fields = ('user',)

admin.site.register(InfluencerProfile, InfluencerProfileAdmin)
admin.site.register(CompanyProfile, CompanyProfileAdmin)


class RolePermissionInline(admin.TabularInline):
    model = RolePermission
    extra = 0
    autocomplete_fields = ('permission',)
    readonly_fields = ('granted_by', 'granted_at')


@admin.register(Permission)
class PermissionAdmin(admin.ModelAdmin):
    list_display = ('code', 'name', 'module', 'action', 'is_active', 'created_at')
    list_filter = ('module', 'action', 'is_active')
    search_fields = ('code', 'name', 'description')
    ordering = ('module', 'action')


@admin.register(Role)
class RoleAdmin(admin.ModelAdmin):
    list_display = ('name', 'slug', 'is_system', 'is_super_admin', 'is_active', 'created_at')
    list_filter = ('is_system', 'is_super_admin', 'is_active')
    search_fields = ('name', 'slug', 'description')
    readonly_fields = ('created_by', 'created_at', 'updated_at')
    inlines = [RolePermissionInline]

    def has_delete_permission(self, request, obj=None):
        if obj is not None and obj.is_system:
            return False
        return super().has_delete_permission(request, obj=obj)


@admin.register(RolePermission)
class RolePermissionAdmin(admin.ModelAdmin):
    list_display = ('role', 'permission', 'granted_by', 'granted_at')
    list_filter = ('role', 'permission__module', 'permission__action')
    search_fields = ('role__name', 'permission__code')
    readonly_fields = ('granted_at',)


@admin.register(UserRole)
class UserRoleAdmin(admin.ModelAdmin):
    list_display = ('user', 'role', 'is_active', 'assigned_by', 'assigned_at', 'deactivated_at')
    list_filter = ('role', 'is_active')
    search_fields = ('user__email', 'user__username', 'role__name')
    raw_id_fields = ('user', 'assigned_by', 'deactivated_by')
    readonly_fields = ('assigned_at', 'deactivated_at')


@admin.register(RBACAuditLog)
class RBACAuditLogAdmin(admin.ModelAdmin):
    list_display = ('created_at', 'action', 'actor_email', 'target_label', 'ip_address')
    list_filter = ('action', 'created_at')
    search_fields = ('actor_email', 'target_label', 'reason')
    readonly_fields = (
        'actor',
        'actor_email',
        'action',
        'target_user',
        'target_role',
        'target_permission',
        'target_label',
        'changes',
        'reason',
        'ip_address',
        'user_agent',
        'created_at',
    )
    ordering = ('-created_at',)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(EmployeeInvitation)
class EmployeeInvitationAdmin(admin.ModelAdmin):
    list_display = ('email', 'status', 'invited_by', 'expires_at', 'accepted_at', 'created_at')
    list_filter = ('status', 'created_at')
    search_fields = ('email',)
    exclude = ('token_hash',)
    readonly_fields = ('invited_by', 'accepted_by', 'accepted_at', 'cancelled_by', 'cancelled_at', 'created_at', 'updated_at')


@admin.register(SensitiveActionApproval)
class SensitiveActionApprovalAdmin(admin.ModelAdmin):
    list_display = ('id', 'action_type', 'status', 'requested_by', 'approved_by', 'executed', 'created_at')
    list_filter = ('action_type', 'status', 'executed', 'created_at')
    search_fields = ('target_label', 'reason')
    readonly_fields = ('requested_by', 'approved_by', 'decided_at', 'executed', 'executed_at', 'execution_result', 'created_at', 'updated_at')

