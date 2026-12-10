from django.urls import path

from .views import (
    SecurityPlanListView,
    MySecurityListView,
    PropertySecurityCreateView,
    PropertySecurityDetailView,
    InspectionListView,

    ProfileView,
    ChangePasswordView,

    SavedPropertyListCreateView,
    SavedPropertyDeleteView,

    NotificationListView,
    NotificationReadView,
    NotificationReadAllView,

    OrderListCreateView,
    OrderDetailView,

    EnquiryCreateView,
    DashboardSummaryView,
    PropertyServicesView,
)


urlpatterns = [

    path(
        "property-services/",
        PropertyServicesView.as_view(),
        name="dashboard-property-services",
    ),

    # ========================================================
    # PUBLIC ENQUIRY (Home Page contact form)
    # ========================================================

    path(
        "enquiries/",
        EnquiryCreateView.as_view(),
        name="enquiries",
    ),

    # ========================================================
    # DASHBOARD SUMMARY  (Properties / Verification / Secure Property)
    # ========================================================

    path(
        "summary/",
        DashboardSummaryView.as_view(),
        name="dashboard-summary",
    ),


    # ========================================================
    # SECURITY PLANS
    # ========================================================

    path(
        "security-plans/",
        SecurityPlanListView.as_view(),
        name="security-plans"
    ),

    # ========================================================
    # PROPERTY SECURITY
    # ========================================================

    path(
        "my-security/",
        MySecurityListView.as_view(),
        name="my-security"
    ),

    path(
        "my-security/create/",
        PropertySecurityCreateView.as_view(),
        name="create-security"
    ),

    path(
        "my-security/<int:id>/",
        PropertySecurityDetailView.as_view(),
        name="security-detail"
    ),

    # ========================================================
    # INSPECTIONS
    # ========================================================

    path(
        "inspections/",
        InspectionListView.as_view(),
        name="inspections"
    ),

    # ========================================================
    # PROFILE
    # ========================================================

    path(
        "profile/",
        ProfileView.as_view(),
        name="profile"
    ),

    path(
        "change-password/",
        ChangePasswordView.as_view(),
        name="change-password"
    ),

    # ========================================================
    # SAVED PROPERTIES
    # ========================================================

    path(
        "saved-properties/",
        SavedPropertyListCreateView.as_view(),
        name="saved-properties"
    ),

    path(
        "saved-properties/<int:id>/",
        SavedPropertyDeleteView.as_view(),
        name="delete-saved-property"
    ),

    # ========================================================
    # NOTIFICATIONS
    # ========================================================

    path(
        "notifications/",
        NotificationListView.as_view(),
        name="notifications"
    ),

    path(
        "notifications/<int:id>/read/",
        NotificationReadView.as_view(),
        name="read-notification"
    ),

    path(
        "notifications/read-all/",
        NotificationReadAllView.as_view(),
        name="read-all-notifications"
    ),

    # ========================================================
    # ORDERS
    #
    # Uses security.SecurityOrder
    # ========================================================

    path(
        "orders/",
        OrderListCreateView.as_view(),
        name="orders"
    ),

    path(
        "orders/<int:id>/",
        OrderDetailView.as_view(),
        name="order-detail"
    ),
]