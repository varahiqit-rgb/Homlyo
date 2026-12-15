"""The owner's list (?mine=1) and the reviewers' queue say whether a rejected
verification is really "more information required" (documents marked
needs_correction), so the UI never has to guess. Public lists never carry it."""

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .models import PropertyDocument
from .test_roles import EMAIL, TempMediaMixin, make_property, make_user, pdf_upload


@override_settings(**EMAIL)
class VerificationNeedsInfoFlagTests(TempMediaMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.owner = make_user("flag-owner@example.com")
        self.legal = make_user("flag-legal@example.com", role="legal_expert")
        self.prop = make_property(self.owner, verification_status="pending")
        for kind in ("ownership", "address_proof"):
            PropertyDocument.objects.create(
                property=self.prop, doc_type=kind, file=pdf_upload(), original_name=f"{kind}.pdf",
            )

    def _mine(self):
        self.client.force_authenticate(user=self.owner)
        rows = self.client.get("/api/properties/properties/?mine=1").data
        rows = rows.get("results", rows) if isinstance(rows, dict) else rows
        return next(r for r in rows if r["id"] == self.prop.id)

    def _decide(self, action, reason="Please upload the full deed."):
        self.client.force_authenticate(user=self.legal)
        resp = self.client.post(
            f"/api/properties/properties/{self.prop.id}/verify/",
            {"action": action, "reason": reason}, format="json",
        )
        self.assertEqual(resp.status_code, 200, resp.data)

    def test_request_correction_sets_flag(self):
        self.assertFalse(self._mine()["verification_needs_info"])
        self._decide("request_correction")
        row = self._mine()
        self.assertEqual(row["verification_status"], "rejected")
        self.assertTrue(row["verification_needs_info"])

    def test_plain_rejection_does_not_set_flag(self):
        self._decide("reject", "Ownership could not be confirmed.")
        row = self._mine()
        self.assertEqual(row["verification_status"], "rejected")
        self.assertFalse(row["verification_needs_info"])

    def test_queue_carries_flag_and_public_list_does_not(self):
        self._decide("request_correction")
        self.client.force_authenticate(user=self.legal)
        rows = self.client.get("/api/properties/properties/?queue=verification").data
        rows = rows.get("results", rows) if isinstance(rows, dict) else rows
        row = next(r for r in rows if r["id"] == self.prop.id)
        self.assertTrue(row["verification_needs_info"])

        self.client.force_authenticate(user=None)
        rows = self.client.get("/api/properties/properties/").data
        rows = rows.get("results", rows) if isinstance(rows, dict) else rows
        for r in rows:
            self.assertNotIn("verification_needs_info", r)
