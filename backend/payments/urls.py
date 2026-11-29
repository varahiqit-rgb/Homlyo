from django.urls import path

from .views import (
    MyPaymentsView,
    PaymentConfigView,
    PaymentCancelView,
    PaymentInitiateView,
    PaymentVerifyView,
    PaymentWebhookView,
    RefundListCreateView,
    SandboxPaymentView,
)

urlpatterns = [
    # Payment history for the signed-in user (read-only, scoped).
    path("mine/", MyPaymentsView.as_view(), name="payment-mine"),
    # Active provider / mode (public values only) for the checkout pages.
    path("config/", PaymentConfigView.as_view(), name="payment-config"),

    path("orders/<str:order_id>/initiate/", PaymentInitiateView.as_view(), name="payment-initiate"),
    path("orders/<str:order_id>/verify/", PaymentVerifyView.as_view(), name="payment-verify"),
    path("orders/<str:order_id>/cancel/", PaymentCancelView.as_view(), name="payment-cancel"),
    path("orders/<str:order_id>/sandbox-pay/", SandboxPaymentView.as_view(), name="payment-sandbox"),
    path("webhook/", PaymentWebhookView.as_view(), name="payment-webhook"),
    # Staff-only full refunds (orders and membership checkouts).
    path("refunds/", RefundListCreateView.as_view(), name="payment-refunds"),
]
