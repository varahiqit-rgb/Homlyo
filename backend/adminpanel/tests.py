"""Admin Dashboard API: access control, JWT handling, role management,
data minimisation and audit logging.

Authentication uses REAL SimpleJWT access tokens (not force_authenticate)
so the production authentication path is what is being tested.
"""

from datetime import timedelta
from unittest import mock

from django.db.models import Q
from django.test import TestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken

from accounts.models import User
from dashboard.models import Enquiry
from payments import services as payment_services
from payments.models import PaymentTransaction
from properties.models import Property, PropertyDocument
from security.models import SecurityOrder, SecurityPlan

from . import services
from .services import update_user_access

MOCK_PAYMENTS = {"PROVIDER": "mock", "MODE": "test", "CURRENCY": "INR",
                 "MOCK_SECRET": "unit-test-secret", "RAZORPAY_KEY_ID": "",
                 "RAZORPAY_KEY_SECRET": "", "RAZORPAY_WEBHOOK_SECRET": ""}
EMAIL = dict(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
_n = iter(range(100_000))


def make_user(email, role="user", **extra):
    defaults = dict(is_verified=True, email_verified=True, phone_verified=True)
    defaults.update(extra)
    return User.objects.create_user(
        username=email, email=email, mobile=f"+1777{next(_n):07d}",
        password="S3curePass!x9", role=role, **defaults,
    )


def bearer(user):
    return f"Bearer {RefreshToken.for_user(user).access_token}"


# Every admin endpoint (GET), used for the access matrix.
def admin_get_urls(ids):
    return [
        reverse("admin-me"),
        reverse("admin-overview"),
        reverse("admin-users"),
        reverse("admin-user-detail", args=[ids["user"]]),
        reverse("admin-properties"),
        reverse("admin-property-detail", args=[ids["property"]]),
        reverse("admin-verification-queue"),
        reverse("admin-owner-verification"),
        reverse("admin-transactions"),
        reverse("admin-transaction-detail", args=[ids["txn"]]),
        reverse("admin-enquiries"),
        reverse("admin-enquiry-detail", args=[ids["enquiry"]]),
        reverse("admin-reports"),
        reverse("admin-reports-export"),
        reverse("admin-system"),
    ]


@override_settings(PAYMENTS=MOCK_PAYMENTS, **EMAIL)
class AdminFixtureMixin(TestCase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.superuser = User.objects.create_superuser(
            email="root@example.com", password="S3curePass!x9", name="Root"
        )
        self.admin = make_user("admin@example.com", role="admin", name="Ada Admin")
        self.user = make_user("user@example.com", name="Uma User")
        self.legal = make_user("legal@example.com", role="legal_expert")
        self.security = make_user("sec@example.com", role="security_executive")
        self.staff_only = make_user("staff@example.com", is_staff=True)

        self.property = Property.objects.create(
            owner=self.user, title="Garden House", property_type="house", purpose="sale",
            description="d", price=100, location="l", city="Pune", state="MH", area=50,
            verification_status="pending",  # verification requested (default is not_requested)
        )
        plan = SecurityPlan.objects.create(name="Std", plan_type="standard", price=1500)
        self.order = SecurityOrder.objects.create(
            user=self.user, property_id=self.property.id, plan=plan, order_id="SEC-ADM-1",
            amount=1500, status="payment_pending", payment_status="pending",
        )
        payment_services.sandbox_pay(self.order)
        self.txn = PaymentTransaction.objects.get(order=self.order)
        self.enquiry = Enquiry.objects.create(
            full_name="Lead Person", phone="+919876543210", email="lead@example.com",
            interest="residential", message="Call me", source_ip="203.0.113.9",
        )
        self.ids = {"user": self.user.id, "property": self.property.id,
                    "txn": self.txn.id, "enquiry": self.enquiry.id}

    def as_user(self, user):
        self.client.credentials(HTTP_AUTHORIZATION=bearer(user))


# ============================================================
# ACCESS MATRIX
# ============================================================

class AdminAccessTests(AdminFixtureMixin):
    def test_anonymous_gets_401_everywhere(self):
        for url in admin_get_urls(self.ids):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 401)

    def test_non_admin_roles_get_403_everywhere(self):
        # Includes Django is_staff WITHOUT role=admin - must not qualify.
        for who in (self.user, self.legal, self.security, self.staff_only):
            self.as_user(who)
            for url in admin_get_urls(self.ids):
                with self.subTest(user=who.email, url=url):
                    self.assertEqual(self.client.get(url).status_code, 403)

    def test_admin_role_and_superuser_get_200_everywhere(self):
        for who in (self.admin, self.superuser):
            self.as_user(who)
            for url in admin_get_urls(self.ids):
                with self.subTest(user=who.email, url=url):
                    self.assertEqual(self.client.get(url).status_code, 200)

    def test_write_endpoints_refuse_non_admins(self):
        self.as_user(self.user)
        writes = [
            ("patch", reverse("admin-user-detail", args=[self.legal.id]), {"role": "user"}),
            ("patch", reverse("admin-property-detail", args=[self.property.id]), {"status": "sold"}),
            ("delete", reverse("admin-property-detail", args=[self.property.id]), None),
            ("patch", reverse("admin-enquiry-detail", args=[self.enquiry.id]), {"status": "closed"}),
        ]
        for method, url, body in writes:
            with self.subTest(method=method, url=url):
                resp = getattr(self.client, method)(url, body, format="json")
                self.assertEqual(resp.status_code, 403)
        self.property.refresh_from_db()
        self.assertEqual(self.property.status, "available")
        self.enquiry.refresh_from_db()
        self.assertEqual(self.enquiry.status, "new")

    def test_unverified_admin_is_refused(self):
        self.admin.is_verified = False
        self.admin.save(update_fields=["is_verified"])
        self.as_user(self.admin)
        self.assertEqual(self.client.get(reverse("admin-overview")).status_code, 403)

    def test_inactive_admin_token_stops_working_immediately(self):
        token = bearer(self.admin)
        self.admin.is_active = False
        self.admin.save(update_fields=["is_active"])
        self.client.credentials(HTTP_AUTHORIZATION=token)
        self.assertEqual(self.client.get(reverse("admin-overview")).status_code, 401)

    def test_role_supplied_by_client_is_ignored(self):
        self.as_user(self.user)
        url = reverse("admin-users")
        self.assertEqual(self.client.get(url + "?role=admin&is_admin=true").status_code, 403)
        self.assertEqual(
            self.client.get(url, HTTP_X_USER_ROLE="admin", HTTP_X_ROLE="admin").status_code, 403
        )
        self.assertEqual(
            self.client.patch(reverse("admin-user-detail", args=[self.user.id]),
                              {"role": "admin"}, format="json").status_code,
            403,
        )

    def test_extra_role_claim_inside_a_valid_jwt_is_ignored(self):
        token = RefreshToken.for_user(self.user).access_token
        token["role"] = "admin"
        token["is_superuser"] = True
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        self.assertEqual(self.client.get(reverse("admin-overview")).status_code, 403)

    def test_demoted_admin_loses_access_with_the_same_token(self):
        token = bearer(self.admin)
        self.client.credentials(HTTP_AUTHORIZATION=token)
        self.assertEqual(self.client.get(reverse("admin-me")).status_code, 200)
        User.objects.filter(pk=self.admin.pk).update(role="user")
        self.assertEqual(self.client.get(reverse("admin-me")).status_code, 403)

    def test_me_reports_admin_panel_flag(self):
        for who, expected in ((self.admin, True), (self.superuser, True),
                              (self.staff_only, False), (self.user, False)):
            self.as_user(who)
            data = self.client.get("/api/accounts/me/").json()
            with self.subTest(user=who.email):
                self.assertIs(data["can_access_admin_panel"], expected)
                # The existing capabilities contract is unchanged.
                self.assertNotIn("admin_panel", data["capabilities"])
        # Existing semantics: is_staff still counts as "admin" there.
        self.as_user(self.staff_only)
        self.assertTrue(self.client.get("/api/accounts/me/").json()["capabilities"]["admin"])


# ============================================================
# JWT EDGE CASES
# ============================================================

class AdminJWTTests(AdminFixtureMixin):
    url = "/api/admin/overview/"

    def test_expired_access_token(self):
        token = AccessToken.for_user(self.admin)
        token.set_exp(lifetime=-timedelta(seconds=1))
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        self.assertEqual(self.client.get(self.url).status_code, 401)

    def test_tampered_token(self):
        token = str(RefreshToken.for_user(self.user).access_token)
        header, payload, sig = token.split(".")
        forged = f"{header}.{payload}.{sig[:-2]}{'AA' if sig[-2:] != 'AA' else 'BB'}"
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {forged}")
        self.assertEqual(self.client.get(self.url).status_code, 401)

    def test_token_signed_with_another_key(self):
        import jwt

        claims = dict(RefreshToken.for_user(self.admin).access_token.payload)
        forged = jwt.encode(claims, "not-the-server-key", algorithm="HS256")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {forged}")
        self.assertEqual(self.client.get(self.url).status_code, 401)

    def test_unsigned_alg_none_token(self):
        import base64
        import json

        def b64(obj):
            return base64.urlsafe_b64encode(json.dumps(obj).encode()).rstrip(b"=").decode()

        claims = dict(RefreshToken.for_user(self.admin).access_token.payload)
        forged = f"{b64({'alg': 'none', 'typ': 'JWT'})}.{b64(claims)}."
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {forged}")
        self.assertEqual(self.client.get(self.url).status_code, 401)

    def test_refresh_token_cannot_be_used_as_access_token(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {RefreshToken.for_user(self.admin)}")
        self.assertEqual(self.client.get(self.url).status_code, 401)

    def test_garbage_and_wrong_scheme(self):
        for value in ("Bearer not-a-jwt", "Token abc", "Bearer", ""):
            self.client.credentials(HTTP_AUTHORIZATION=value)
            with self.subTest(value=value):
                self.assertEqual(self.client.get(self.url).status_code, 401)

    def test_existing_refresh_flow_still_works_for_admin(self):
        refresh = RefreshToken.for_user(self.admin)
        resp = self.client.post("/api/accounts/token/refresh/", {"refresh": str(refresh)},
                                format="json")
        self.assertEqual(resp.status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {resp.json()['access']}")
        self.assertEqual(self.client.get(self.url).status_code, 200)
        # rotated + blacklisted: the old refresh token is now rejected
        again = self.client.post("/api/accounts/token/refresh/", {"refresh": str(refresh)},
                                 format="json")
        self.assertEqual(again.status_code, 401)


# ============================================================
# ROLE MANAGEMENT
# ============================================================

class AdminRoleManagementTests(AdminFixtureMixin):
    def patch(self, actor, target, body):
        self.as_user(actor)
        return self.client.patch(reverse("admin-user-detail", args=[target.id]), body,
                                 format="json")

    def test_admin_can_assign_staff_roles(self):
        for role in ("legal_expert", "security_executive", "user"):
            resp = self.patch(self.admin, self.user, {"role": role})
            with self.subTest(role=role):
                self.assertEqual(resp.status_code, 200)
                self.user.refresh_from_db()
                self.assertEqual(self.user.role, role)

    def test_admin_cannot_grant_or_remove_admin(self):
        self.assertEqual(self.patch(self.admin, self.user, {"role": "admin"}).status_code, 403)
        other = make_user("admin2@example.com", role="admin")
        self.assertEqual(self.patch(self.admin, other, {"role": "user"}).status_code, 403)
        self.assertEqual(self.patch(self.admin, other, {"is_active": False}).status_code, 403)
        self.assertEqual(self.patch(self.admin, self.superuser, {"role": "user"}).status_code, 403)
        self.user.refresh_from_db()
        other.refresh_from_db()
        self.assertEqual(self.user.role, "user")
        self.assertEqual(other.role, "admin")
        self.assertTrue(other.is_active)

    def test_superuser_can_promote_and_demote_admins(self):
        self.assertEqual(self.patch(self.superuser, self.user, {"role": "admin"}).status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.can_access_admin_panel)
        self.assertEqual(self.patch(self.superuser, self.user, {"role": "user"}).status_code, 200)
        self.user.refresh_from_db()
        self.assertFalse(self.user.can_access_admin_panel)

    def test_self_change_is_refused(self):
        self.assertEqual(self.patch(self.admin, self.admin, {"role": "user"}).status_code, 403)
        self.assertEqual(self.patch(self.admin, self.admin, {"is_active": False}).status_code, 403)
        self.assertEqual(
            self.patch(self.superuser, self.superuser, {"is_active": False}).status_code, 403
        )
        self.admin.refresh_from_db()
        self.assertEqual(self.admin.role, "admin")

    def test_superuser_and_staff_flags_are_not_writable(self):
        resp = self.patch(self.admin, self.user, {"is_superuser": True, "is_staff": True,
                                                  "role": "legal_expert"})
        self.assertEqual(resp.status_code, 200)
        self.user.refresh_from_db()
        self.assertFalse(self.user.is_superuser)
        self.assertFalse(self.user.is_staff)

    def test_invalid_role_and_empty_body(self):
        self.assertEqual(self.patch(self.admin, self.user, {"role": "owner"}).status_code, 400)
        self.assertEqual(self.patch(self.admin, self.user, {}).status_code, 400)

    def test_deactivation_blocks_tokens_and_revokes_refresh(self):
        refresh = RefreshToken.for_user(self.user)
        access = str(refresh.access_token)
        with self.captureOnCommitCallbacks(execute=True):
            resp = self.patch(self.admin, self.user, {"is_active": False})
        self.assertEqual(resp.status_code, 200)
        outstanding = OutstandingToken.objects.filter(user=self.user)
        self.assertTrue(outstanding.exists())
        self.assertEqual(
            BlacklistedToken.objects.filter(token__in=outstanding).count(), outstanding.count()
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        self.assertEqual(self.client.get("/api/accounts/me/").status_code, 401)
        self.client.credentials()
        resp = self.client.post("/api/accounts/token/refresh/", {"refresh": str(refresh)},
                                format="json")
        self.assertEqual(resp.status_code, 401)

    def test_stale_actor_is_rechecked_inside_the_transaction(self):
        """Race: admin A and admin B demote each other at the same time.
        Whichever commits second re-reads ITSELF under the lock, finds it is
        no longer an admin, and is refused - so admins can never reach 0."""
        a = make_user("a@example.com", role="admin")
        b = make_user("b@example.com", role="admin")
        stale_b = User.objects.get(pk=b.pk)  # B's request authenticated earlier
        update_user_access(self.superuser, b.pk, role="user")  # "A" commits first
        with self.assertRaises(services.AdminActionError) as ctx:
            update_user_access(stale_b, a.pk, is_active=False)
        self.assertEqual(ctx.exception.status, 403)
        a.refresh_from_db()
        self.assertTrue(a.is_active)

    def test_last_admin_guard(self):
        target = make_user("only@example.com", role="admin")
        # Simulate "target is the only admin left" when the guard counts.
        with mock.patch.object(services, "admin_panel_q", lambda: Q(pk=target.pk)):
            with self.assertRaises(services.AdminActionError) as ctx:
                update_user_access(self.superuser, target.pk, role="user")
        self.assertEqual(ctx.exception.status, 409)
        target.refresh_from_db()
        self.assertEqual(target.role, "admin")

    def test_unknown_user_is_404(self):
        self.as_user(self.admin)
        resp = self.client.patch(reverse("admin-user-detail", args=[999999]), {"role": "user"},
                                 format="json")
        self.assertEqual(resp.status_code, 404)


# ============================================================
# DATA MINIMISATION + FEATURES
# ============================================================

class AdminDataTests(AdminFixtureMixin):
    def setUp(self):
        super().setUp()
        self.as_user(self.admin)

    def test_user_list_masks_phone_and_hides_secrets(self):
        rows = self.client.get(reverse("admin-users") + "?q=uma").json()["results"]
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertNotIn("password", row)
        self.assertIn("*", row["mobile"])
        self.assertNotEqual(row["mobile"], self.user.mobile)
        detail = self.client.get(reverse("admin-user-detail", args=[self.user.id])).json()
        self.assertEqual(detail["mobile"], self.user.mobile)
        self.assertNotIn("password", detail)

    def test_transactions_never_expose_gateway_secrets(self):
        body = self.client.get(reverse("admin-transactions")).json()
        detail = self.client.get(reverse("admin-transaction-detail", args=[self.txn.id])).json()
        for payload in (body["results"][0], detail):
            for secret in ("signature_digest", "idempotency_key", "raw_response"):
                self.assertNotIn(secret, payload)
        self.assertEqual(body["results"][0]["reference"], "SEC-ADM-1")
        self.assertEqual(body["summary"]["captured_count"], 1)

    def test_enquiries_hide_source_ip_and_mask_phone_in_list(self):
        listing = self.client.get(reverse("admin-enquiries")).json()
        row = listing["results"][0]
        self.assertNotIn("source_ip", row)
        self.assertNotEqual(row["phone"], self.enquiry.phone)
        detail = self.client.get(reverse("admin-enquiry-detail", args=[self.enquiry.id])).json()
        self.assertEqual(detail["phone"], self.enquiry.phone)
        self.assertNotIn("source_ip", detail)
        self.assertNotIn("203.0.113.9", str(listing) + str(detail))

    def test_property_detail_returns_owner_mobile_for_admin_followup(self):
        # Single-record detail: the full mobile, so the admin can follow up.
        detail = self.client.get(reverse("admin-property-detail", args=[self.property.id]))
        self.assertEqual(detail.status_code, 200)
        owner = detail.json()["owner"]
        self.assertEqual(owner["mobile"], self.user.mobile)
        self.assertIn("phone_country", owner)
        # Existing owner fields are unchanged.
        for key in ("id", "name", "email", "email_verified", "phone_verified",
                    "is_verified", "is_active"):
            self.assertIn(key, owner)

    def test_user_detail_recent_properties_carry_document_type_and_status_only(self):
        PropertyDocument.objects.create(property=self.property, doc_type="ownership",
                                        file="property_documents/secret-deed.pdf",
                                        original_name="secret-deed.pdf", status="needs_correction")
        detail = self.client.get(reverse("admin-user-detail", args=[self.user.id])).json()
        recent = next(p for p in detail["recent_properties"] if p["id"] == self.property.id)
        self.assertEqual(recent["documents"], [{"doc_type": "ownership", "status": "needs_correction"}])
        # Existing recent-property fields are unchanged.
        for key in ("id", "title", "city", "verification_status", "created_at"):
            self.assertIn(key, recent)
        # No file name, storage path or download link.
        self.assertNotIn("secret-deed", str(detail))
        self.assertNotIn("download", str(detail))
        # The user list carries no documents at all.
        rows = self.client.get(reverse("admin-users") + "?q=uma").json()["results"]
        self.assertNotIn("recent_properties", rows[0])
        self.assertNotIn("documents", rows[0])

    def test_non_admins_cannot_read_user_document_status(self):
        PropertyDocument.objects.create(property=self.property, doc_type="ownership",
                                        file="property_documents/x.pdf", status="uploaded")
        url = reverse("admin-user-detail", args=[self.user.id])
        self.client.credentials()
        self.assertEqual(self.client.get(url).status_code, 401)
        for who in (self.user, self.legal, self.security, self.staff_only):
            with self.subTest(who=who.email):
                self.as_user(who)
                resp = self.client.get(url)
                self.assertEqual(resp.status_code, 403)
                self.assertNotIn("doc_type", resp.content.decode())

    def test_property_lists_never_expose_owner_mobile(self):
        for url in (reverse("admin-properties"), reverse("admin-verification-queue")):
            with self.subTest(url=url):
                body = self.client.get(url).json()
                rows = [r for r in body["results"] if r["id"] == self.property.id]
                self.assertEqual(len(rows), 1)
                self.assertNotIn("mobile", rows[0]["owner"])
                self.assertNotIn(self.user.mobile, str(body))
        # The owner verification list keeps its masked phone.
        owners = self.client.get(reverse("admin-owner-verification")).json()["results"]
        row = next(o for o in owners if o["id"] == self.user.id)
        self.assertIn("*", row["mobile"])
        self.assertNotIn(self.user.mobile, str(owners))

    def test_public_property_endpoints_never_expose_owner_mobile(self):
        self.property.status = "available"
        self.property.save(update_fields=["status"])
        urls = ["/api/properties/properties/", f"/api/properties/properties/{self.property.id}/"]
        viewer = make_user("viewer@example.com")
        for who in (None, viewer):
            if who is None:
                self.client.credentials()
            else:
                self.as_user(who)
            for url in urls:
                with self.subTest(url=url, who=getattr(who, "email", "anonymous")):
                    resp = self.client.get(url)
                    self.assertLess(resp.status_code, 500)
                    self.assertNotIn(self.user.mobile, resp.content.decode())

    def test_non_admins_cannot_read_owner_mobile(self):
        url = reverse("admin-property-detail", args=[self.property.id])
        self.client.credentials()
        anon = self.client.get(url)
        self.assertEqual(anon.status_code, 401)
        self.assertNotIn(self.user.mobile, anon.content.decode())
        for who in (self.user, self.legal, self.security, self.staff_only):
            with self.subTest(who=who.email):
                self.as_user(who)
                resp = self.client.get(url)
                self.assertEqual(resp.status_code, 403)
                self.assertNotIn(self.user.mobile, resp.content.decode())

    def test_enquiry_status_update(self):
        url = reverse("admin-enquiry-detail", args=[self.enquiry.id])
        self.assertEqual(self.client.patch(url, {"status": "contacted"}, format="json").status_code, 200)
        self.enquiry.refresh_from_db()
        self.assertEqual(self.enquiry.status, "contacted")
        self.assertEqual(self.client.patch(url, {"status": "spam"}, format="json").status_code, 400)

    def test_property_status_update_and_delete(self):
        url = reverse("admin-property-detail", args=[self.property.id])
        resp = self.client.patch(url, {"status": "sold", "verification_status": "approved"},
                                 format="json")
        self.assertEqual(resp.status_code, 200)
        self.property.refresh_from_db()
        self.assertEqual(self.property.status, "sold")
        # Verification is only changed through the existing state machine.
        self.assertEqual(self.property.verification_status, "pending")
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertFalse(Property.objects.filter(pk=self.property.pk).exists())

    def test_property_filters_and_owner_info(self):
        body = self.client.get(reverse("admin-properties") + "?q=garden&verification_status=pending").json()
        self.assertEqual(body["count"], 1)
        self.assertEqual(body["results"][0]["owner"]["email"], self.user.email)
        self.assertEqual(self.client.get(reverse("admin-properties") + "?from=bad").status_code, 400)

    def test_owner_verification_view(self):
        PropertyDocument.objects.create(property=self.property, doc_type="identity",
                                        file="property_documents/x.pdf", status="verified")
        rows = self.client.get(reverse("admin-owner-verification")).json()["results"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["identity_docs_verified"], 1)
        verified = self.client.get(reverse("admin-owner-verification") + "?state=verified").json()
        self.assertEqual(verified["count"], 1)

    def test_admin_can_use_existing_verification_endpoint(self):
        resp = self.client.post(f"/api/properties/properties/{self.property.id}/verify/",
                                {"action": "approve"}, format="json")
        self.assertEqual(resp.status_code, 200)
        queue = self.client.get(reverse("admin-verification-queue")).json()
        self.assertEqual(queue["count"], 0)

    def test_reports_and_csv(self):
        body = self.client.get(reverse("admin-reports")).json()
        self.assertEqual(len(body["series"]), 30)
        self.assertGreaterEqual(body["totals"]["signups"], 6)
        self.assertEqual(body["totals"]["payments"], 1)
        csv_resp = self.client.get(reverse("admin-reports-export"))
        self.assertEqual(csv_resp["Content-Type"], "text/csv")
        text = csv_resp.content.decode()
        self.assertTrue(text.startswith("date,signups,listings"))
        self.assertNotIn("@", text)  # aggregates only - no personal data
        self.assertEqual(
            self.client.get(reverse("admin-reports") + "?from=2020-01-01&to=2026-01-01").status_code,
            400,
        )
        self.assertEqual(
            self.client.get(reverse("admin-reports") + "?from=2026-02-01&to=2026-01-01").status_code,
            400,
        )

    def test_system_view_has_no_secrets(self):
        body = self.client.get(reverse("admin-system")).json()
        text = str(body).lower()
        for needle in ("secret", "password", "key_id", "token"):
            self.assertNotIn(needle, text)
        self.assertEqual(body["payments"]["provider"], "mock")


# ============================================================
# AUDIT LOGGING
# ============================================================

class AdminAuditTests(AdminFixtureMixin):
    def test_denied_attempts_are_logged(self):
        with self.assertLogs("homlyo.security", level="WARNING") as logs:
            self.client.get(reverse("admin-users"))  # anonymous
            self.as_user(self.user)
            self.client.get(reverse("admin-users"))  # normal user
            self.client.credentials(HTTP_AUTHORIZATION="Bearer garbage")
            self.client.get(reverse("admin-users"))  # invalid token
        lines = [l for l in logs.output if "event=admin_access" in l]
        self.assertEqual(len(lines), 3)
        self.assertTrue(all("outcome=denied" in l for l in lines))
        self.assertTrue(any(f"user_id={self.user.id}" in l for l in lines))
        self.assertTrue(any("NotAuthenticated" in l for l in lines))
        self.assertTrue(any("reason=InvalidToken" in l for l in lines))

    def test_admin_actions_are_logged(self):
        self.as_user(self.admin)
        with self.assertLogs("homlyo.security", level="INFO") as logs:
            self.client.patch(reverse("admin-user-detail", args=[self.user.id]),
                              {"role": "legal_expert"}, format="json")
            self.client.patch(reverse("admin-enquiry-detail", args=[self.enquiry.id]),
                              {"status": "closed"}, format="json")
            self.client.patch(reverse("admin-user-detail", args=[self.user.id]),
                              {"role": "admin"}, format="json")  # refused
        out = "\n".join(logs.output)
        self.assertIn("event=admin_user_update outcome=ok", out)
        self.assertIn("role_to=legal_expert", out)
        self.assertIn("event=admin_enquiry_update outcome=ok", out)
        self.assertIn("event=admin_user_update outcome=denied", out)

    def test_property_detail_view_is_audited(self):
        # The detail view returns the owner's full mobile, so it is logged.
        self.as_user(self.admin)
        with self.assertLogs("homlyo.security", level="INFO") as logs:
            self.client.get(reverse("admin-property-detail", args=[self.property.id]))
        out = "\n".join(logs.output)
        self.assertIn("event=admin_property_view outcome=ok", out)
        self.assertIn(f"property_id={self.property.id}", out)
        self.assertIn(f"user_id={self.admin.id}", out)
        self.assertNotIn(self.user.mobile, out)


# ============================================================
# DJANGO ADMIN PATH
# ============================================================

class DjangoAdminPathTests(TestCase):
    def test_django_admin_moved_to_django_admin(self):
        self.assertEqual(reverse("admin:index"), "/django-admin/")
        resp = self.client.get("/django-admin/")
        self.assertEqual(resp.status_code, 302)  # -> login page
        self.assertIn("/django-admin/login/", resp["Location"])
        self.assertEqual(self.client.get("/admin/").status_code, 404)

    def test_path_normalisation(self):
        from config.settings import _normalise_admin_path

        self.assertEqual(_normalise_admin_path("/ops-console/"), "ops-console/")
        self.assertEqual(_normalise_admin_path(""), "django-admin/")
        self.assertEqual(_normalise_admin_path("admin"), "django-admin/")
        self.assertEqual(_normalise_admin_path("admin/x"), "django-admin/")
        self.assertEqual(_normalise_admin_path("api"), "django-admin/")
