"""Dynamic sitemap of public listing and area pages.

GET /sitemap-listings.xml - the frontend's build already publishes a static
sitemap.xml for the fixed public pages; this one covers what changes daily:
every publicly visible listing (/property/<id>) and every city / locality
area page (/area/<city>[_<locality>]). URLs use FRONTEND_BASE_URL.
"""

import re
from xml.sax.saxutils import escape

from django.conf import settings
from django.http import HttpResponse
from django.views.decorators.cache import cache_page
from django.views.decorators.http import require_GET

from .models import Property

MAX_URLS = 45000  # the sitemap protocol allows 50,000 per file


def _slug(value):
    return re.sub(r"[^a-z0-9]+", "-", (value or "").lower()).strip("-")


@require_GET
@cache_page(60 * 60)
def listings_sitemap(_request):
    base = settings.FRONTEND_BASE_URL.rstrip("/")
    visible = Property.objects.filter(moderation_hold=False)
    urls = []
    areas = set()
    for city, locality in visible.values_list("city", "locality").distinct():
        c = _slug(city)
        if not c:
            continue
        areas.add(f"area/{c}")
        if _slug(locality):
            areas.add(f"area/{c}_{_slug(locality)}")
    for path in sorted(areas):
        urls.append(f"<url><loc>{escape(base)}/{escape(path)}</loc><changefreq>daily</changefreq></url>")
    for pid, updated in visible.order_by("-created_at").values_list("id", "updated_at")[: MAX_URLS - len(urls)]:
        lastmod = f"<lastmod>{updated.date().isoformat()}</lastmod>" if updated else ""
        urls.append(f"<url><loc>{escape(base)}/property/{pid}</loc>{lastmod}</url>")
    body = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(urls)
        + "\n</urlset>\n"
    )
    return HttpResponse(body, content_type="application/xml; charset=utf-8")
