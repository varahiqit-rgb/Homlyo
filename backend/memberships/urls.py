from django.urls import path

from .views import (
    MembershipCheckoutCancelView,
    MembershipCheckoutDetailView,
    MembershipCheckoutDismissView,
    MembershipCheckoutInitiateView,
    MembershipCheckoutVerifyView,
    MembershipCheckoutListCreateView,
    MembershipCheckoutPaymentView,
    MembershipPlanListView,
    MyMembershipView,
)

urlpatterns = [
    path("plans/", MembershipPlanListView.as_view(), name="membership-plans"),
    path("my/", MyMembershipView.as_view(), name="my-membership"),
    path("checkout/", MembershipCheckoutListCreateView.as_view(), name="membership-checkout-list"),
    path("checkout/<str:checkout_id>/", MembershipCheckoutDetailView.as_view(), name="membership-checkout-detail"),
    path("checkout/<str:checkout_id>/payment/", MembershipCheckoutPaymentView.as_view(), name="membership-checkout-payment"),
    path("checkout/<str:checkout_id>/initiate/", MembershipCheckoutInitiateView.as_view(), name="membership-checkout-initiate"),
    path("checkout/<str:checkout_id>/verify/", MembershipCheckoutVerifyView.as_view(), name="membership-checkout-verify"),
    path("checkout/<str:checkout_id>/cancel/", MembershipCheckoutCancelView.as_view(), name="membership-checkout-cancel"),
    path("checkout/<str:checkout_id>/dismiss/", MembershipCheckoutDismissView.as_view(), name="membership-checkout-dismiss"),
]
