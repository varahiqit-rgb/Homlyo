"""End-to-end journey through the public API, across every service and role.

Owner registers (OTP from the e-mail) -> lists a property -> uploads a
document -> legal expert approves -> owner requests an assessment ->
security executive completes it -> owner orders + pays (sandbox) ->
security executive schedules and completes a visit with a photo -> owner
sees the report -> admin refunds -> protection is revoked and a late
payment webhook cannot re-activate it. Also: a buyer contacts the owner.
"""

import hashlib
import hmac
import io
import json
import re
import shutil
import tempfile
from datetime import timedelta

from django.core import mail
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from accounts.models import User
from security.models import SecurityPlan

SETTINGS = dict(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    PAYMENTS={"PROVIDER": "mock", "MODE": "test", "CURRENCY": "INR",
              "MOCK_SECRET": "journey-secret", "RAZORPAY_KEY_ID": "",
              "RAZORPAY_KEY_SECRET": "", "RAZORPAY_WEBHOOK_SECRET": ""},
)


def staff(email, role):
    return User.objects.create_user(username=email, email=email, mobile=None,
                                    password="S3curePass!x9", is_verified=True, role=role)


@override_settings(**SETTINGS)
class FullJourneyTest(TestCase):
    def setUp(self):
        cache.clear()
        self._media = tempfile.mkdtemp()
        self._ov = override_settings(MEDIA_ROOT=self._media)
        self._ov.enable()
        self.legal = staff("legal-j@example.com", "legal_expert")
        self.sec = staff("sec-j@example.com", "security_executive")
        self.admin = staff("admin-j@example.com", "admin")
        SecurityPlan.objects.create(name="Standard", plan_type="standard", price=1999,
                                    duration_months=3)

    def tearDown(self):
        self._ov.disable()
        shutil.rmtree(self._media, ignore_errors=True)

    def as_(self, user):
        c = APIClient()
        c.force_authenticate(user=user)
        return c

    def test_owner_journey_across_all_services(self):
        anon = APIClient()

        # -- register + verify by OTP e-mail + sign in (real JWT) -----------
        # E-mail-only registration (REGISTRATION_REQUIRE_PHONE_VERIFICATION
        # off, the default): the e-mail code completes it, no SMS is sent and
        # the stored number stays unverified.
        from accounts.sms import outbox

        outbox.clear()
        r = anon.post("/api/accounts/register/", {
            "name": "Priya Owner", "email": "priya@example.com", "mobile": "+919800011122",
            "password": "Journey!Pass2026"}, format="json")
        self.assertEqual(r.status_code, 200)
        code = re.search(r"\b(\d{6})\b", mail.outbox[-1].body).group(1)
        self.assertEqual(anon.post("/api/accounts/verify-otp/",
                                   {"email": "priya@example.com", "otp": code},
                                   format="json").status_code, 200)
        self.assertEqual(outbox, [])
        login = anon.post("/api/accounts/login/", {"email": "priya@example.com",
                                                   "password": "Journey!Pass2026"}, format="json")
        self.assertEqual(login.status_code, 200)
        owner_client = APIClient()
        owner_client.credentials(HTTP_AUTHORIZATION=f"Bearer {login.data['access']}")
        owner = User.objects.get(email="priya@example.com")
        self.assertEqual((owner.mobile, owner.is_verified, owner.phone_verified),
                         ("+919800011122", True, False))

        # -- Marketplace: list a property --------------------------------
        r = owner_client.post("/api/properties/properties/", {
            "title": "Journey Villa", "property_type": "villa", "purpose": "sale",
            "description": "Garden villa", "price": "9500000", "location": "MG Road",
            "city": "Pune", "state": "MH", "bedrooms": 3, "bathrooms": 2, "area": "2000"},
            format="json")
        self.assertEqual(r.status_code, 201, r.data)
        pid = r.data["id"]

        # a buyer contacts the owner (relay, no contact details exchanged)
        buyer = staff("buyer-j@example.com", "user")
        r = self.as_(buyer).post(f"/api/properties/properties/{pid}/contact/",
                                 {"message": "Is the villa still available?"}, format="json")
        self.assertEqual(r.status_code, 200)

        # -- Verification: upload + legal approval ---------------------------
        doc = SimpleUploadedFile("deed.pdf", b"%PDF-1.4 journey", content_type="application/pdf")
        r = owner_client.post(f"/api/properties/properties/{pid}/documents/",
                              {"doc_type": "ownership", "file": doc}, format="multipart")
        self.assertEqual(r.status_code, 201)
        # Verification is opt-in (Phase 4): the legal team can't act until
        # the owner requests it, with the required documents uploaded.
        r = self.as_(self.legal).post(f"/api/properties/properties/{pid}/verify/",
                                      {"action": "approve"}, format="json")
        self.assertEqual(r.status_code, 400)
        addr = SimpleUploadedFile("tax.pdf", b"%PDF-1.4 address", content_type="application/pdf")
        r = owner_client.post(f"/api/properties/properties/{pid}/documents/",
                              {"doc_type": "address_proof", "file": addr}, format="multipart")
        self.assertEqual(r.status_code, 201)
        r = owner_client.post(f"/api/properties/properties/{pid}/request-verification/",
                              {"confirm": True}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["verification_status"], "pending")
        r = self.as_(self.legal).post(f"/api/properties/properties/{pid}/verify/",
                                      {"action": "approve"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(owner_client.get(f"/api/properties/properties/{pid}/").data["is_verified"])

        # -- Protection: assessment by the security team -----------------
        r = owner_client.post("/api/security/assessments/", {"property_id": pid}, format="json")
        self.assertEqual(r.status_code, 201)
        aid = r.data["id"]
        sec = self.as_(self.sec)
        plan_id = SecurityPlan.objects.get().id
        sec.post(f"/api/security/assessments/{aid}/decision/",
                 {"decision": "start"}, format="json")
        r = sec.post(f"/api/security/assessments/{aid}/decision/", {
            "decision": "complete", "eligibility": "eligible", "recommended_plan": plan_id},
            format="json")
        self.assertEqual(r.data["status"], "completed")

        # -- order + sandbox payment ---------------------------------------
        r = owner_client.post("/api/security/orders/", {"property_id": pid, "plan_id": plan_id},
                              format="json")
        self.assertEqual(r.status_code, 201)
        order_id = r.data["order_id"]
        r = owner_client.post(f"/api/security/orders/{order_id}/payment/", {}, format="json")
        self.assertEqual(r.data["order"]["payment_status"], "paid")
        self.assertTrue(owner_client.get("/api/security/eligible-properties/").data[0]["has_active_security"])

        # -- visit: schedule, photo, complete --------------------------------
        r = sec.post(f"/api/security/orders/{order_id}/visits/", {
            "visit_date": str(timezone.localdate()), "start_time": "09:00", "end_time": "10:00"},
            format="json")
        self.assertEqual(r.status_code, 201, r.data)
        vid = r.data["id"]
        buf = io.BytesIO()
        Image.new("RGB", (4, 4)).save(buf, "PNG")
        sec.post(f"/api/security/visits/{vid}/photos/",
                 {"image": SimpleUploadedFile("gate.png", buf.getvalue(), content_type="image/png")},
                 format="multipart")
        sec.patch(f"/api/security/visits/{vid}/",
                  {"action": "complete", "report": "Gate and locks in good condition."},
                  format="json")
        visits = owner_client.get("/api/security/visits/").data
        visits = visits.get("results", visits)
        self.assertEqual(visits[0]["report"], "Gate and locks in good condition.")
        photo_url = visits[0]["photos"][0]["download_url"]
        self.assertEqual(owner_client.get(photo_url.replace("http://testserver", "")).status_code, 200)

        # -- refund by an admin, then a late webhook ------------------------
        r = self.as_(self.admin).post("/api/payments/refunds/", {"reference": order_id},
                                      format="json")
        self.assertEqual(r.status_code, 201, r.data)
        txn = owner.payment_transactions.get(status="captured")
        body = json.dumps({"id": "late-1", "event": "payment.captured",
                           "provider_order_id": txn.provider_order_id,
                           "payment_id": "late", "amount": "1999.00"}).encode()
        anon.generic("POST", "/api/payments/webhook/", body, content_type="application/json",
                     HTTP_X_HOMLYO_SIGNATURE=hmac.new(b"journey-secret", body,
                                                      hashlib.sha256).hexdigest())
        self.assertFalse(owner_client.get("/api/security/eligible-properties/").data[0]["has_active_security"])
        rows = owner_client.get("/api/payments/mine/").data
        rows = rows.get("results", rows)
        self.assertEqual(rows[0]["refund_status"], "processed")

        # -- dashboard + notifications reflect the journey -------------------
        summary = owner_client.get("/api/dashboard/summary/").data
        self.assertEqual(summary["properties"]["approved"], 1)
        titles = [n["title"] for n in owner_client.get("/api/dashboard/notifications/").data["results"]]
        for expected in ("Property approved", "Security visit completed", "Refund initiated"):
            self.assertIn(expected, titles)
        self.assertTrue(timezone.now() - timedelta(minutes=5) < owner.date_joined)
