"""Private listing fields never reach strangers.

Identity proof (even the masked last 4 digits), the document list and a
moderator's note belong to the owner and the review/admin team only.
"""
from django.test import TestCase
from rest_framework.test import APIClient

from .models import Property
from .tests import LIST_URL, make_user


class PrivateListingFieldsTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = make_user("owner@example.com")
        self.stranger = make_user("stranger@example.com")
        self.admin = make_user("admin@example.com", role="admin")
        self.listing = Property.objects.create(
            owner=self.owner, title="Garden flat", property_type="apartment",
            purpose="sale", description="x" * 20, price=1, location="l", city="c",
            state="s", area=1, aadhaar_last4="1234", moderation_note="Check photo",
        )
        self.url = f"{LIST_URL}{self.listing.id}/"

    def get(self, user):
        self.client.force_authenticate(user=user)
        resp = self.client.get(self.url)
        self.assertEqual(resp.status_code, 200)
        return resp.data

    def test_anonymous_gets_no_identity_or_moderation_fields(self):
        data = self.get(None)
        self.assertNotIn("masked_aadhaar", data)
        self.assertNotIn("moderation_note", data)
        self.assertNotIn("owner", data)
        self.assertEqual(data["documents"], [])
        self.assertNotIn("1234", str(data))

    def test_other_signed_in_user_gets_none_either(self):
        data = self.get(self.stranger)
        self.assertNotIn("masked_aadhaar", data)
        self.assertNotIn("moderation_note", data)
        self.assertNotIn("1234", str(data))

    def test_owner_sees_masked_digits_and_moderation_note(self):
        data = self.get(self.owner)
        self.assertEqual(data["masked_aadhaar"], "•••• 1234")
        self.assertEqual(data["moderation_note"], "Check photo")

    def test_admin_sees_them_too(self):
        data = self.get(self.admin)
        self.assertEqual(data["masked_aadhaar"], "•••• 1234")
        self.assertEqual(data["moderation_note"], "Check photo")
