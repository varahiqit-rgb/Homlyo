from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("saved-searches", views.SavedSearchViewSet, basename="saved-search")
router.register("callbacks", views.CallbackRequestViewSet, basename="callback")

urlpatterns = [
    path("professional/", views.MyProfessionalProfileView.as_view(), name="my-professional"),
    path("professional/documents/", views.MyProfessionalDocumentsView.as_view(),
         name="my-professional-documents"),
    path("professional/documents/<int:doc_id>/", views.MyProfessionalDocumentDeleteView.as_view(),
         name="my-professional-document"),
    path("professional/documents/<int:doc_id>/download/",
         views.ProfessionalDocumentDownloadView.as_view(), name="professional-document-download"),
    path("professionals/<int:pk>/", views.PublicProfessionalView.as_view(), name="public-professional"),

    path("admin/professionals/", views.AdminProfessionalListView.as_view(), name="admin-professionals"),
    path("admin/professionals/<int:pk>/", views.AdminProfessionalReviewView.as_view(),
         name="admin-professional-review"),
    path("admin/listing-reports/", views.AdminListingReportListView.as_view(),
         name="admin-listing-reports"),
    path("admin/listing-reports/<int:pk>/", views.AdminListingReportDetailView.as_view(),
         name="admin-listing-report"),
    path("admin/callbacks/", views.AdminCallbackListView.as_view(), name="admin-callbacks"),
    path("admin/callbacks/<int:pk>/", views.AdminCallbackDetailView.as_view(), name="admin-callback"),
] + router.urls
