from django.urls import path

from .visits import (
    StaffActiveOrdersView,
    StaffVisitListView,
    VisitPhotoDownloadView,
    VisitPhotoUploadView,
    VisitScheduleView,
    VisitUpdateView,
)
from .views import (
    SecurityPlanListView,
    SecurityOrderListCreateView,
    SecurityOrderDetailView,
    SecurityVisitListView,
    SecurityOrderPaymentView,
    SecurityAssessmentListCreateView,
    SecurityAssessmentDetailView,
    SecurityAssessmentAdminListView,
    SecurityAssessmentDecisionView,
    EligiblePropertiesView,
)


urlpatterns = [

    # ========================================================
    # SECURITY PLANS
    # ========================================================

    path(
        "plans/",
        SecurityPlanListView.as_view(),
        name="security-plans"
    ),

    # ========================================================
    # SECURITY ORDERS
    # ========================================================

    path(
        "orders/",
        SecurityOrderListCreateView.as_view(),
        name="security-orders"
    ),

    path(
        "orders/<str:order_id>/",
        SecurityOrderDetailView.as_view(),
        name="security-order-detail"
    ),

    # ========================================================
    # SECURE PROPERTY - ASSESSMENTS + ELIGIBLE PROPERTIES
    # ========================================================

    path(
        "eligible-properties/",
        EligiblePropertiesView.as_view(),
        name="security-eligible-properties",
    ),

    path(
        "assessments/",
        SecurityAssessmentListCreateView.as_view(),
        name="security-assessments",
    ),

    path(
        "assessments/admin/",
        SecurityAssessmentAdminListView.as_view(),
        name="security-assessments-admin",
    ),

    path(
        "assessments/<int:id>/",
        SecurityAssessmentDetailView.as_view(),
        name="security-assessment-detail",
    ),

    path(
        "assessments/<int:id>/decision/",
        SecurityAssessmentDecisionView.as_view(),
        name="security-assessment-decision",
    ),

    # ========================================================
    # SECURITY VISITS
    # ========================================================

    path(
        "visits/",
        SecurityVisitListView.as_view(),
        name="security-visits"
    ),
    
    path(
        "orders/<str:order_id>/payment/",
        SecurityOrderPaymentView.as_view(),
    ),

    # ========================================================
    # SECURITY TEAM - VISIT / INSPECTION WORKFLOW (security/visits.py)
    # ========================================================

    path("staff/orders/", StaffActiveOrdersView.as_view(), name="security-staff-orders"),
    path("staff/visits/", StaffVisitListView.as_view(), name="security-staff-visits"),
    path("orders/<str:order_id>/visits/", VisitScheduleView.as_view(), name="security-visit-schedule"),
    path("visits/<int:id>/", VisitUpdateView.as_view(), name="security-visit-update"),
    path("visits/<int:id>/photos/", VisitPhotoUploadView.as_view(), name="security-visit-photos"),
    path("visit-photos/<int:id>/download/", VisitPhotoDownloadView.as_view(),
         name="security-visit-photo-download"),
]