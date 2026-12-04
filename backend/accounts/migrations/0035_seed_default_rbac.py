from django.db import migrations

from accounts.rbac_defaults import DEFAULT_ACTIONS, DEFAULT_MODULES, DEFAULT_ROLES


def seed_default_rbac(apps, schema_editor):
    Permission = apps.get_model('accounts', 'Permission')
    Role = apps.get_model('accounts', 'Role')
    RolePermission = apps.get_model('accounts', 'RolePermission')
    User = apps.get_model('accounts', 'User')
    UserRole = apps.get_model('accounts', 'UserRole')

    # 1. Seed canonical module x action permissions idempotently
    permission_by_code = {}
    for module_key, module_label in DEFAULT_MODULES:
        for action_key, action_label in DEFAULT_ACTIONS:
            code = f'{module_key}.{action_key}'
            perm, _ = Permission.objects.get_or_create(
                code=code,
                defaults={
                    'module': module_key,
                    'action': action_key,
                    'name': f'{action_label} {module_label}',
                    'description': f'Allows user to {action_label.lower()} {module_label.lower()}.',
                    'is_active': True,
                },
            )
            permission_by_code[code] = perm

    all_permissions = list(permission_by_code.values())

    # 2. Seed the 9 default system roles and their least-privilege permission mappings
    super_admin_role = None
    for role_spec in DEFAULT_ROLES:
        role, _ = Role.objects.get_or_create(
            slug=role_spec['slug'],
            defaults={
                'name': role_spec['name'],
                'description': role_spec['description'],
                'is_system': role_spec['is_system'],
                'is_super_admin': role_spec['is_super_admin'],
                'is_active': True,
            },
        )
        if role_spec['is_super_admin']:
            super_admin_role = role

        target_perms = (
            all_permissions
            if role_spec['permissions'] == '*'
            else [permission_by_code[code] for code in role_spec['permissions'] if code in permission_by_code]
        )

        for perm in target_perms:
            RolePermission.objects.get_or_create(role=role, permission=perm)

    # 3. Assign existing active Django superusers to the Super Admin role (non-destructive)
    if super_admin_role is not None:
        for su in User.objects.filter(is_superuser=True, is_active=True):
            UserRole.objects.get_or_create(
                user=su,
                role=super_admin_role,
                defaults={
                    'is_active': True,
                    'notes': 'Auto-assigned during initial RBAC migration for existing superuser.',
                },
            )


def reverse_seed_default_rbac(apps, schema_editor):
    Permission = apps.get_model('accounts', 'Permission')
    Role = apps.get_model('accounts', 'Role')
    RolePermission = apps.get_model('accounts', 'RolePermission')
    UserRole = apps.get_model('accounts', 'UserRole')

    default_slugs = [r['slug'] for r in DEFAULT_ROLES]
    default_codes = [
        f'{module_key}.{action_key}'
        for module_key, _ in DEFAULT_MODULES
        for action_key, _ in DEFAULT_ACTIONS
    ]

    # Remove seeded mappings and system roles (historical model bypasses custom delete guard)
    seeded_roles = Role.objects.filter(slug__in=default_slugs, is_system=True)
    UserRole.objects.filter(role__in=seeded_roles).delete()
    RolePermission.objects.filter(role__in=seeded_roles).delete()
    seeded_roles.delete()

    # Remove seeded permissions that are not referenced by any custom roles
    Permission.objects.filter(code__in=default_codes).exclude(
        permission_roles__isnull=False
    ).delete()


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0034_rbac_models'),
    ]

    operations = [
        migrations.RunPython(seed_default_rbac, reverse_seed_default_rbac),
    ]

