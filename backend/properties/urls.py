from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import (
    PropertyDocumentDownloadView, PropertyEnquiryViewSet, PropertyViewSet, SiteVisitViewSet,
)


router = DefaultRouter()

router.register(
    "properties",
    PropertyViewSet,
    basename="property",
)
router.register(
    "visits",
    SiteVisitViewSet,
    basename="site-visit",
)
router.register(
    "enquiries",
    PropertyEnquiryViewSet,
    basename="property-enquiry",
)

urlpatterns = [
    # Private verification-document stream (owner / reviewer only).
    path(
        "documents/<int:doc_id>/download/",
        PropertyDocumentDownloadView.as_view(),
        name="property-document-download",
    ),
]

urlpatterns += router.urls
