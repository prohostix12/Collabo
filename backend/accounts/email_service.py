"""
Email service for sending approval notifications
"""
from django.core.mail import send_mail
from django.template.loader import render_to_string
from django.conf import settings
import logging

logger = logging.getLogger(__name__)


def send_welcome_email(user):
    """Send welcome email to a newly registered user."""
    try:
        name = user.first_name or user.username
        subject = '👋 Welcome to Collabo!'
        message = f"""
Hi {name}!

Welcome to Collabo — your one-stop marketplace for smart shopping and earning! 🎉

Your account is now ready. Here's what you can do:
✓ Browse thousands of products
✓ Earn rewards on every purchase
✓ Share products and earn commissions
✓ Track your orders in real time

You've received 10 reward points as a welcome bonus!

Start shopping: https://collabokart.com

Happy Shopping,
Team Collabo
        """.strip()

        html_message = f"""
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Welcome to Collabo</title>
</head>
<body style="margin:0;padding:0;background-color:#F4F7F7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0C2538;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F4F7F7;padding:36px 16px;">
    <tr>
      <td align="center">
        <!-- Main Container -->
        <table role="presentation" width="540" cellspacing="0" cellpadding="0" border="0" style="max-width:540px;width:100%;background-color:#FFFFFF;border-radius:18px;overflow:hidden;border:1px solid #E2ECEC;box-shadow:0 8px 28px rgba(11,53,59,0.06);">
          <!-- Thin Collabo Brand Accent Bar -->
          <tr>
            <td style="height:4px;background:linear-gradient(90deg,#0B353B 0%,#1B6B6B 55%,#F26B3A 100%);font-size:0;line-height:0;">&nbsp;</td>
          </tr>

          <!-- Clean Brand Header -->
          <tr>
            <td style="padding:32px 36px 20px 36px;">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:24px;">
                <tr>
                  <td valign="middle" style="padding-right:9px;">
                    <img src="https://collabokart.com/favicon-192.png" alt="Collabo" width="26" height="26" style="display:block;border:0;width:26px;height:26px;" />
                  </td>
                  <td valign="middle" style="font-size:19px;font-weight:800;color:#0B353B;letter-spacing:-0.4px;">
                    Collabo
                  </td>
                </tr>
              </table>

              <h1 style="margin:0 0 10px 0;font-size:24px;line-height:1.3;font-weight:800;color:#0C2538;letter-spacing:-0.3px;">
                Welcome to Collabo, {name}
              </h1>
              <p style="margin:0;font-size:14.5px;line-height:1.6;color:#526575;">
                Your account is all set. Discover trending products, earn rewards on every purchase, and share what you love.
              </p>
            </td>
          </tr>

          <!-- Innovative Digital Wallet Bonus Pass -->
          <tr>
            <td style="padding:6px 36px 24px 36px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:linear-gradient(135deg,#0B353B 0%,#135562 100%);border-radius:14px;">
                <tr>
                  <td style="padding:18px 20px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                      <tr>
                        <td valign="middle">
                          <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:1.1px;color:#8ED6D1;margin-bottom:4px;">
                            Welcome Bonus Credited
                          </div>
                          <div style="font-size:16px;font-weight:800;color:#FFFFFF;line-height:1.3;">
                            10 Reward Points in your wallet
                          </div>
                        </td>
                        <td align="right" valign="middle" width="84">
                          <div style="display:inline-block;padding:8px 14px;border-radius:10px;background-color:#F26B3A;color:#FFFFFF;font-size:14px;font-weight:800;letter-spacing:0.2px;white-space:nowrap;">
                            +10 PTS
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Simple 3-Point Checklist -->
          <tr>
            <td style="padding:0 36px 26px 36px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top:1px solid #EEF4F4;padding-top:18px;">
                <tr>
                  <td style="padding:6px 0;font-size:13.5px;color:#334155;line-height:1.5;">
                    <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background-color:#1B6B6B;margin-right:10px;vertical-align:middle;"></span>
                    Shop curated products across top categories
                  </td>
                </tr>
                <tr>
                  <td style="padding:6px 0;font-size:13.5px;color:#334155;line-height:1.5;">
                    <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background-color:#F26B3A;margin-right:10px;vertical-align:middle;"></span>
                    Earn rewards &amp; share products for referral commissions
                  </td>
                </tr>
                <tr>
                  <td style="padding:6px 0;font-size:13.5px;color:#334155;line-height:1.5;">
                    <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background-color:#1B6B6B;margin-right:10px;vertical-align:middle;"></span>
                    Track your orders live from checkout to doorstep
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Single Clean CTA -->
          <tr>
            <td style="padding:0 36px 32px 36px;">
              <a href="https://collabokart.com" style="display:inline-block;padding:13px 30px;background-color:#F26B3A;color:#FFFFFF !important;text-decoration:none;border-radius:11px;font-weight:700;font-size:14px;letter-spacing:0.1px;">
                Start Shopping &rarr;
              </a>
            </td>
          </tr>

          <!-- Minimal Standard Footer -->
          <tr>
            <td style="background-color:#F9FBFB;border-top:1px solid #EDF3F3;padding:18px 36px;">
              <p style="margin:0 0 4px 0;font-size:12px;color:#64748B;line-height:1.5;">
                Need help? Reply or write to <a href="mailto:support@collabo.co.in" style="color:#1B6B6B;font-weight:600;text-decoration:none;">support@collabo.co.in</a>
              </p>
              <p style="margin:0;font-size:11.5px;color:#94A3B8;">
                Team Collabo &bull; <a href="https://collabokart.com" style="color:#94A3B8;text-decoration:none;">collabokart.com</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
        """.strip()

        send_mail(
            subject=subject,
            message=message,
            from_email=settings.DEFAULT_FROM_EMAIL or 'Collabo <collaboproh@gmail.com>',
            recipient_list=[user.email],
            html_message=html_message,
            fail_silently=False,
        )
        logger.info(f"Welcome email sent to {user.email}")
        return True
    except Exception as e:
        logger.error(f"Failed to send welcome email to {user.email}: {str(e)}")
        return False


def send_verification_email(user, link):
    """Send the one-time email-verification link to a newly registered user."""
    try:
        name = user.first_name or user.username
        subject = 'Verify your Collabo email address'
        message = (
            f"Hi {name},\n\n"
            "Thanks for signing up for Collabo! Please confirm this is your email address "
            f"by opening the link below:\n\n{link}\n\n"
            "Please verify your email to activate your account and log in.\n\n"
            "If you didn't create this account, you can ignore this email.\n\n"
            "- Team Collabo"
        )
        html_message = f"""
<!DOCTYPE html>
<html>
<head>
  <style>
    body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; margin: 0; padding: 0; }}
    .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
    .header {{ background: linear-gradient(135deg, #f97316 0%, #ea580c 100%); color: white; padding: 30px; text-align: center; border-radius: 12px 12px 0 0; }}
    .content {{ background: #fff; padding: 30px; border-radius: 0 0 12px 12px; border: 1px solid #f0f0f0; }}
    .btn {{ display: inline-block; padding: 14px 36px; background: linear-gradient(135deg, #f97316 0%, #ea580c 100%); color: white !important; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 15px; margin: 20px 0; }}
    .footer {{ text-align: center; color: #9ca3af; font-size: 12px; margin-top: 24px; }}
  </style>
</head>
<body>
  <div class="container">
    <div class="header"><h1 style="margin:0;font-size:22px;">Verify your email</h1></div>
    <div class="content">
      <p>Hi <strong>{name}</strong>,</p>
      <p>Thanks for signing up for Collabo! Please confirm this is your email address.</p>
      <center><a href="{link}" class="btn">Verify Email</a></center>
      <p style="font-size:12px;color:#9ca3af;">Please verify your email to activate your account and log in.</p>
      <div class="footer">
        <p>If you didn't create this account, you can ignore this email.</p>
        <p>- Team Collabo</p>
      </div>
    </div>
  </div>
</body>
</html>
        """.strip()

        send_mail(
            subject=subject,
            message=message,
            from_email=settings.DEFAULT_FROM_EMAIL or 'Collabo <collaboproh@gmail.com>',
            recipient_list=[user.email],
            html_message=html_message,
            fail_silently=False,
        )
        logger.info(f"Verification email sent to {user.email}")
        return True
    except Exception as e:
        logger.error(f"Failed to send verification email to {user.email}: {str(e)}")
        return False


class ApprovalEmailService:
    """Service for sending approval-related emails"""
    
    @staticmethod
    def send_approval_email(user):
        """
        Send approval notification email to influencer
        
        Args:
            user: User object that was approved
        """
        try:
            subject = 'Your Account Has Been Approved! 🎉'
            
            # Email context
            context = {
                'user_name': user.username or user.first_name or 'Influencer',
                'login_url': f"{settings.FRONTEND_URL}/login",
                'dashboard_url': f"{settings.FRONTEND_URL}/dashboard",
                'support_email': settings.DEFAULT_FROM_EMAIL,
            }
            
            # Plain text message
            message = f"""
Hello {context['user_name']}!

Great news! Your influencer account has been approved and is now active.

You can now:
✓ Login to your dashboard
✓ Browse and apply for campaigns
✓ Connect with brands
✓ Start earning

Login here: {context['login_url']}

If you have any questions, feel free to reach out to our support team at {context['support_email']}.

Welcome to Collabo!

Best regards,
The Collabo Team
            """.strip()
            
            # HTML message (optional, for better formatting)
            html_message = f"""
<!DOCTYPE html>
<html>
<head>
    <style>
        body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
        .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
        .header {{ background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }}
        .content {{ background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px; }}
        .button {{ display: inline-block; padding: 12px 30px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; text-decoration: none; border-radius: 5px; margin: 20px 0; }}
        .features {{ background: white; padding: 20px; border-radius: 5px; margin: 20px 0; }}
        .feature {{ padding: 10px 0; }}
        .feature::before {{ content: "✓"; color: #667eea; font-weight: bold; margin-right: 10px; }}
        .footer {{ text-align: center; color: #666; font-size: 12px; margin-top: 30px; }}
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>🎉 Account Approved!</h1>
        </div>
        <div class="content">
            <p>Hello <strong>{context['user_name']}</strong>!</p>
            
            <p>Great news! Your influencer account has been approved and is now active.</p>
            
            <div class="features">
                <div class="feature">Login to your dashboard</div>
                <div class="feature">Browse and apply for campaigns</div>
                <div class="feature">Connect with brands</div>
                <div class="feature">Start earning</div>
            </div>
            
            <center>
                <a href="{context['login_url']}" class="button">Login to Dashboard</a>
            </center>
            
            <p>If you have any questions, feel free to reach out to our support team at <a href="mailto:{context['support_email']}">{context['support_email']}</a>.</p>
            
            <p><strong>Welcome to Collabo!</strong></p>
            
            <div class="footer">
                <p>Best regards,<br>The Collabo Team</p>
                <p>This is an automated message. Please do not reply to this email.</p>
            </div>
        </div>
    </div>
</body>
</html>
            """.strip()
            
            # Send email
            send_mail(
                subject=subject,
                message=message,
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                html_message=html_message,
                fail_silently=False,
            )
            
            logger.info(f"Approval email sent successfully to {user.email}")
            return True
            
        except Exception as e:
            logger.error(f"Failed to send approval email to {user.email}: {str(e)}")
            return False
    
    @staticmethod
    def send_rejection_email(user, reason=''):
        """
        Send rejection notification email to influencer
        
        Args:
            user: User object that was rejected
            reason: Reason for rejection
        """
        try:
            subject = 'Update on Your Account Application'
            
            context = {
                'user_name': user.username or user.first_name or 'Influencer',
                'reason': reason,
                'support_email': settings.DEFAULT_FROM_EMAIL,
            }
            
            message = f"""
Hello {context['user_name']},

Thank you for your interest in joining Collabo.

After reviewing your application, we regret to inform you that we are unable to approve your account at this time.

{f"Reason: {reason}" if reason else ""}

If you believe this is an error or would like to discuss this decision, please contact our support team at {context['support_email']}.

Best regards,
The Collabo Team
            """.strip()
            
            send_mail(
                subject=subject,
                message=message,
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                fail_silently=False,
            )
            
            logger.info(f"Rejection email sent successfully to {user.email}")
            return True
            
        except Exception as e:
            logger.error(f"Failed to send rejection email to {user.email}: {str(e)}")
            return False

    @staticmethod
    def send_seller_approval_email(user, store_name):
        try:
            subject = 'Your Seller Account Has Been Approved! 🎉'
            name = user.username or user.first_name or 'Seller'
            login_url = f"{settings.FRONTEND_URL}/login"
            support_email = settings.DEFAULT_FROM_EMAIL

            message = f"""
Hello {name}!

Great news! Your seller account for "{store_name}" has been approved and is now active on Collabo.

You can now:
✓ List products on the marketplace
✓ Manage your inventory and orders
✓ Track revenue and analytics
✓ Request payouts for your earnings

Login here: {login_url}

If you have any questions, reach out to us at {support_email}.

Welcome to Collabo!

Best regards,
The Collabo Team
            """.strip()

            html_message = f"""
<!DOCTYPE html>
<html>
<head>
    <style>
        body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
        .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
        .header {{ background: linear-gradient(135deg, #f97316 0%, #ea580c 100%); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }}
        .content {{ background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px; }}
        .button {{ display: inline-block; padding: 12px 30px; background: linear-gradient(135deg, #f97316 0%, #ea580c 100%); color: white; text-decoration: none; border-radius: 5px; margin: 20px 0; }}
        .features {{ background: white; padding: 20px; border-radius: 5px; margin: 20px 0; }}
        .feature {{ padding: 10px 0; }}
        .feature::before {{ content: "✓"; color: #f97316; font-weight: bold; margin-right: 10px; }}
        .store-name {{ background: #fff7ed; border: 1px solid #fed7aa; padding: 12px 20px; border-radius: 8px; font-weight: bold; text-align: center; margin: 15px 0; }}
        .footer {{ text-align: center; color: #666; font-size: 12px; margin-top: 30px; }}
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>🎉 Seller Account Approved!</h1>
        </div>
        <div class="content">
            <p>Hello <strong>{name}</strong>!</p>
            <p>Your seller account has been approved and is now active.</p>
            <div class="store-name">🏪 {store_name}</div>
            <div class="features">
                <div class="feature">List products on the marketplace</div>
                <div class="feature">Manage inventory and orders</div>
                <div class="feature">Track revenue and analytics</div>
                <div class="feature">Request payouts for your earnings</div>
            </div>
            <center><a href="{login_url}" class="button">Go to Seller Dashboard</a></center>
            <p>Questions? Contact us at <a href="mailto:{support_email}">{support_email}</a>.</p>
            <div class="footer">
                <p>Best regards,<br>The Collabo Team</p>
            </div>
        </div>
    </div>
</body>
</html>
            """.strip()

            send_mail(
                subject=subject,
                message=message,
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                html_message=html_message,
                fail_silently=False,
            )
            logger.info(f"Seller approval email sent to {user.email}")
            return True
        except Exception as e:
            logger.error(f"Failed to send seller approval email to {user.email}: {str(e)}")
            return False

    @staticmethod
    def send_seller_rejection_email(user, store_name, reason=''):
        try:
            subject = 'Update on Your Seller Application'
            name = user.username or user.first_name or 'Seller'
            support_email = settings.DEFAULT_FROM_EMAIL
            reapply_url = f"{settings.FRONTEND_URL}"

            reason_text = f"\nReason: {reason}\n" if reason else ""

            message = f"""
Hello {name},

Thank you for applying to sell on Collabo with your store "{store_name}".

After reviewing your application, we are unable to approve your seller account at this time.
{reason_text}
You can update your details and re-apply at any time by visiting: {reapply_url}

If you have questions, contact us at {support_email}.

Best regards,
The Collabo Team
            """.strip()

            html_message = f"""
<!DOCTYPE html>
<html>
<head>
    <style>
        body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
        .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
        .header {{ background: linear-gradient(135deg, #64748b 0%, #475569 100%); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }}
        .content {{ background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px; }}
        .button {{ display: inline-block; padding: 12px 30px; background: linear-gradient(135deg, #f97316 0%, #ea580c 100%); color: white; text-decoration: none; border-radius: 5px; margin: 20px 0; }}
        .reason-box {{ background: #fef2f2; border: 1px solid #fecaca; padding: 15px 20px; border-radius: 8px; margin: 15px 0; }}
        .footer {{ text-align: center; color: #666; font-size: 12px; margin-top: 30px; }}
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>Application Update</h1>
        </div>
        <div class="content">
            <p>Hello <strong>{name}</strong>,</p>
            <p>Thank you for applying to sell on Collabo with your store "<strong>{store_name}</strong>".</p>
            <p>After reviewing your application, we are unable to approve your seller account at this time.</p>
            {f'<div class="reason-box"><strong>Reason:</strong> {reason}</div>' if reason else ''}
            <p>You can update your details and re-apply at any time:</p>
            <center><a href="{reapply_url}" class="button">Update & Re-apply</a></center>
            <p>Questions? Contact us at <a href="mailto:{support_email}">{support_email}</a>.</p>
            <div class="footer">
                <p>Best regards,<br>The Collabo Team</p>
            </div>
        </div>
    </div>
</body>
</html>
            """.strip()

            send_mail(
                subject=subject,
                message=message,
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                html_message=html_message,
                fail_silently=False,
            )
            logger.info(f"Seller rejection email sent to {user.email}")
            return True
        except Exception as e:
            logger.error(f"Failed to send seller rejection email to {user.email}: {str(e)}")
            return False

    @staticmethod
    def send_seller_application_submitted_email(profile):
        """Notify all admin/staff accounts that a seller application needs review."""
        try:
            from django.contrib.auth import get_user_model
            User = get_user_model()
            admin_emails = list(
                User.objects.filter(is_staff=True).exclude(email='').values_list('email', flat=True)
            )
            if not admin_emails:
                return False

            user = profile.user
            applicant = user.first_name or user.username
            review_url = f"{settings.FRONTEND_URL}/admin-dashboard"
            subject = f'New Seller Application: {profile.store_name}'

            message = f"""
A new seller application is waiting for review.

Store: {profile.store_name}
Applicant: {applicant} ({user.email})
Tax ID: {profile.tax_id}
Submitted: {profile.updated_at.strftime('%d %b %Y, %I:%M %p')}

Review it here: {review_url}

— Collabo
            """.strip()

            html_message = f"""
<!DOCTYPE html>
<html>
<head>
    <style>
        body {{ font-family: Arial, sans-serif; line-height: 1.6; color: #333; }}
        .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
        .header {{ background: linear-gradient(135deg, #f97316 0%, #ea580c 100%); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }}
        .content {{ background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px; }}
        .button {{ display: inline-block; padding: 12px 30px; background: linear-gradient(135deg, #f97316 0%, #ea580c 100%); color: white; text-decoration: none; border-radius: 5px; margin: 20px 0; }}
        .details {{ background: white; padding: 16px 20px; border-radius: 8px; margin: 16px 0; border: 1px solid #eee; }}
        .details p {{ margin: 6px 0; font-size: 14px; }}
        .footer {{ text-align: center; color: #666; font-size: 12px; margin-top: 30px; }}
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>🔔 New Seller Application</h1>
        </div>
        <div class="content">
            <p>A seller application is waiting for review.</p>
            <div class="details">
                <p><strong>Store:</strong> {profile.store_name}</p>
                <p><strong>Applicant:</strong> {applicant} ({user.email})</p>
                <p><strong>Tax ID:</strong> {profile.tax_id}</p>
                <p><strong>Submitted:</strong> {profile.updated_at.strftime('%d %b %Y, %I:%M %p')}</p>
            </div>
            <center><a href="{review_url}" class="button">Review Application</a></center>
            <div class="footer">
                <p>Collabo Admin Notifications</p>
            </div>
        </div>
    </div>
</body>
</html>
            """.strip()

            send_mail(
                subject=subject,
                message=message,
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=admin_emails,
                html_message=html_message,
                fail_silently=False,
            )
            logger.info(f"Seller application notification sent to admins for {profile.store_name}")
            return True
        except Exception as e:
            logger.error(f"Failed to send seller application notification: {str(e)}")
            return False


def send_new_device_login_email(user, session):
    """Alert the user that their account was just accessed from a device/IP
    combination we haven't seen for them before."""
    try:
        name = user.first_name or user.username
        when = session.created_at.strftime('%d %b %Y, %I:%M %p')
        subject = 'New login to your Collabo account'
        message = (
            f"Hi {name},\n\n"
            f"We noticed a new sign-in to your Collabo account:\n\n"
            f"Device: {session.device_name}\n"
            f"Location: {session.location or 'Unknown'}\n"
            f"IP address: {session.ip_address or 'Unknown'}\n"
            f"Time: {when}\n\n"
            "If this was you, no action is needed. If you don't recognize this activity, "
            "go to Account Settings > Login & Security > Active Sessions to log that device out "
            "and change your password immediately.\n\n"
            "- Team Collabo"
        )
        send_mail(
            subject=subject,
            message=message,
            from_email=settings.DEFAULT_FROM_EMAIL or 'Collabo <collaboproh@gmail.com>',
            recipient_list=[user.email],
            fail_silently=False,
        )
        logger.info(f"New-device login email sent to {user.email}")
        return True
    except Exception as e:
        logger.error(f"Failed to send new-device login email to {user.email}: {str(e)}")
        return False
