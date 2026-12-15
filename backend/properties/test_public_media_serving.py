"""Opt-in SERVE_PUBLIC_MEDIA: with DEBUG off, listing photos are only
reachable when the web server serves /media/ - or when this flag lets Django
serve the public folders. Private folders stay blocked either way."""

import importlib
import io

from django.core.files.storage import default_storage
from django.test import TestCase, override_settings
from django.urls import Resolver404, resolve

from .test_roles import TempMediaMixin


def _urlconf():
    import config.urls as urls

    return importlib.reload(urls)


class PublicMediaServingTests(TempMediaMixin, TestCase):
    def tearDown(self):
        super().tearDown()
        _urlconf()  # back to the module built from the real settings

    @override_settings(DEBUG=False, SERVE_PUBLIC_MEDIA=False)
    def test_off_by_default_in_production(self):
        conf = _urlconf()
        with self.assertRaises(Resolver404):
            resolve("/media/properties/2026/12/photo.jpg", urlconf=conf)

    @override_settings(DEBUG=False, SERVE_PUBLIC_MEDIA=True)
    def test_opt_in_serves_listing_photos_but_never_private_files(self):
        default_storage.save("properties/2026/12/photo.jpg", io.BytesIO(b"jpg"))
        default_storage.save("properties/2026/12/photo__w400.avif", io.BytesIO(b"avif"))
        default_storage.save("property_documents/2026/12/deed.pdf", io.BytesIO(b"%PDF-1.4"))
        conf = _urlconf()
        with override_settings(ROOT_URLCONF=conf):
            ok = self.client.get("/media/properties/2026/12/photo.jpg")
            self.assertEqual(ok.status_code, 200)
            avif = self.client.get("/media/properties/2026/12/photo__w400.avif")
            self.assertEqual(avif.status_code, 200)
            self.assertEqual(avif["Content-Type"], "image/avif")
            for path in ("/media/property_documents/2026/12/deed.pdf",
                         "/media/properties/../property_documents/2026/12/deed.pdf"):
                with self.subTest(path=path):
                    self.assertEqual(self.client.get(path).status_code, 404)
