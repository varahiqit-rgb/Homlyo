"""URL configuration for the HOMLYO project."""

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.http import JsonResponse
from django.urls import path, include

from properties.sitemap import listings_sitemap


def healthcheck(_request):
    return JsonResponse({"status": "ok"})


urlpatterns = [
    # Django's built-in admin. Default /django-admin/ (env DJANGO_ADMIN_URL);
    # /admin/... belongs to the React Admin Dashboard (SPA routes).
    path(settings.DJANGO_ADMIN_URL, admin.site.urls),
    path("healthz/", healthcheck, name="healthz"),
    path("sitemap-listings.xml", listings_sitemap, name="sitemap-listings"),

    # Admin Dashboard API - every view requires IsPlatformAdmin.
    path("api/admin/", include("adminpanel.urls")),

    # API
    path("api/accounts/", include("accounts.urls")),
    path("api/properties/", include("properties.urls")),
    path("api/security/", include("security.urls")),
    path("api/dashboard/", include("dashboard.urls")),
    path("api/payments/", include("payments.urls")),
    path("api/memberships/", include("memberships.urls")),
    path("api/chat/", include("chat.urls")),
    path("api/marketplace/", include("marketplace.urls")),
]

# Folders under MEDIA_ROOT that must never be served as plain files. Private
# verification documents and inspection photos are only reachable through
# the authenticated /api/properties/documents/<id>/download/ and
# /api/security/visit-photos/<id>/download/ endpoints.
PRIVATE_MEDIA_PREFIXES = ("property_documents/", "visit_photos/", "professional_documents/")


def serve_public_media(request, path, document_root=None):
    from django.http import Http404
    from django.views.static import serve

    if path.lstrip("/").startswith(PRIVATE_MEDIA_PREFIXES):
        raise Http404("Not found")
    return serve(request, path, document_root=document_root)


# Serve uploaded (public) media through Django only in development. In
# production the web server / object storage serves MEDIA_URL and must apply
# the same rule: never expose property_documents/.
if settings.DEBUG:
    urlpatterns += static(
        settings.MEDIA_URL, view=serve_public_media, document_root=settings.MEDIA_ROOT
    )
