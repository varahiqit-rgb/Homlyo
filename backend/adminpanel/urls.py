"""Admin Dashboard API routes - all under /api/admin/ (see config/urls.py)."""

from django.urls import path

from . import views

urlpatterns = [
    path("me/", views.AdminMeView.as_view(), name="admin-me"),
    path("overview/", views.AdminOverviewView.as_view(), name="admin-overview"),

    path("users/", views.AdminUserListView.as_view(), name="admin-users"),
    path("users/<int:pk>/", views.AdminUserDetailView.as_view(), name="admin-user-detail"),

    path("properties/", views.AdminPropertyListView.as_view(), name="admin-properties"),
    path("properties/<int:pk>/", views.AdminPropertyDetailView.as_view(),
         name="admin-property-detail"),

    path("verifications/properties/", views.AdminVerificationQueueView.as_view(),
         name="admin-verification-queue"),
    path("verifications/owners/", views.AdminOwnerVerificationView.as_view(),
         name="admin-owner-verification"),

    path("payments/transactions/", views.AdminTransactionListView.as_view(),
         name="admin-transactions"),
    path("payments/transactions/<int:pk>/", views.AdminTransactionDetailView.as_view(),
         name="admin-transaction-detail"),

    path("enquiries/", views.AdminEnquiryListView.as_view(), name="admin-enquiries"),
    path("enquiries/<int:pk>/", views.AdminEnquiryDetailView.as_view(),
         name="admin-enquiry-detail"),

    path("reports/", views.AdminReportView.as_view(), name="admin-reports"),
    path("reports/export/", views.AdminReportExportView.as_view(), name="admin-reports-export"),

    path("system/", views.AdminSystemView.as_view(), name="admin-system"),
]
