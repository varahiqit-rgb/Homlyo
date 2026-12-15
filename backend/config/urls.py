"""URL configuration for the HOMLYO project."""

import mimetypes
import re

from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path, re_path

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


def _is_private_media(path, document_root):
    """True when ``path`` would open a file inside a private folder.

    Compares where the file really is, not the text of the request, so
    ``./property_documents/``, ``x/../property_documents/``, a different
    letter case or a trailing dot (both ignored by Windows) cannot slip past.
    """
    import os

    root = os.path.realpath(document_root)
    target = os.path.normcase(os.path.realpath(os.path.join(root, path.replace("\\", "/").lstrip("/"))))
    for prefix in PRIVATE_MEDIA_PREFIXES:
        private = os.path.normcase(os.path.realpath(os.path.join(root, prefix)))
        if target == private or target.startswith(private + os.sep):
            return True
    return False


def serve_public_media(request, path, document_root=None):
    from django.http import Http404
    from django.views.static import serve

    if path.lstrip("/").startswith(PRIVATE_MEDIA_PREFIXES) or _is_private_media(path, document_root):
        raise Http404("Not found")
    return serve(request, path, document_root=document_root)


# Listing photos have AVIF/WebP variants; Windows and some minimal Linux
# images don't map these extensions, which would serve them as
# application/octet-stream.
mimetypes.add_type("image/avif", ".avif")
mimetypes.add_type("image/webp", ".webp")

# Serve uploaded (public) media through Django in development. In production
# the web server / object storage serves MEDIA_URL and must apply the same
# rule: never expose property_documents/. A host that can't serve /media/
# can opt in with SERVE_PUBLIC_MEDIA=True (otherwise every listing photo URL
# the API returns is a 404 and published listings show no photos).
if settings.DEBUG:
    urlpatterns += static(
        settings.MEDIA_URL, view=serve_public_media, document_root=settings.MEDIA_ROOT
    )
elif getattr(settings, "SERVE_PUBLIC_MEDIA", False):
    urlpatterns += [
        re_path(
            rf"^{re.escape(settings.MEDIA_URL.lstrip('/'))}(?P<path>.*)$",
            serve_public_media,
            {"document_root": settings.MEDIA_ROOT},
        )
    ]
