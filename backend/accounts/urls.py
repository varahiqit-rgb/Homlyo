from django.urls import path

from rest_framework_simplejwt.views import TokenRefreshView

from .views import (
    EmailChangeConfirmView,
    EmailChangeRequestView,
    LoginView,
    LogoutAPIView,
    MeView,
    MobileLoginRequestView,
    MobileLoginVerifyView,
    OTPChannelsView,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    PasswordResetVerifyOTPView,
    PhoneChangeConfirmView,
    PhoneChangeRequestView,
    RegisterView,
    ResendOTPView,
    ResendPhoneOTPView,
    VerifyOTPView,
    VerifyPhoneOTPView,
)

urlpatterns = [
    path("register/", RegisterView.as_view(), name="register"),
    path("verify-otp/", VerifyOTPView.as_view(), name="verify-otp"),
    path("resend-otp/", ResendOTPView.as_view(), name="resend-otp"),
    # Registration step 2: SMS code to the mobile number.
    path("verify-phone-otp/", VerifyPhoneOTPView.as_view(), name="verify-phone-otp"),
    path("resend-phone-otp/", ResendPhoneOTPView.as_view(), name="resend-phone-otp"),

    path("login/", LoginView.as_view(), name="login"),
    # Sign in with a verified mobile number and a one-time code (SMS or WhatsApp).
    path("login/otp/request/", MobileLoginRequestView.as_view(), name="login-otp-request"),
    path("login/otp/verify/", MobileLoginVerifyView.as_view(), name="login-otp-verify"),
    # Which phone-code channels (sms / whatsapp) can deliver right now.
    path("otp-channels/", OTPChannelsView.as_view(), name="otp-channels"),
    path("logout/", LogoutAPIView.as_view(), name="logout"),
    path("token/refresh/", TokenRefreshView.as_view(), name="token-refresh"),

    path("me/", MeView.as_view(), name="me"),
    path("email-change/", EmailChangeRequestView.as_view(), name="email-change"),
    path(
        "email-change/confirm/",
        EmailChangeConfirmView.as_view(),
        name="email-change-confirm",
    ),

    path("phone/", PhoneChangeRequestView.as_view(), name="phone-change"),
    path("phone/confirm/", PhoneChangeConfirmView.as_view(), name="phone-change-confirm"),

    path("password-reset/", PasswordResetRequestView.as_view(), name="password-reset"),
    path(
        "password-reset/verify-otp/",
        PasswordResetVerifyOTPView.as_view(),
        name="password-reset-verify-otp",
    ),
    path(
        "password-reset/confirm/",
        PasswordResetConfirmView.as_view(),
        name="password-reset-confirm",
    ),
]
