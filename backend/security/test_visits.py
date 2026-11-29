"""Security visit / inspection workflow: permissions, validation, lifecycle,
private photos and owner visibility."""

import io
import shutil
import tempfile
from datetime import time, timedelta

from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from accounts.models import User
from dashboard.models import Notification
from properties.models import Property

from .models import SecurityOrder, SecurityPlan, SecurityVisit, SecurityVisitPhoto

_n = iter(range(10_000))


def make_user(email, role="user"):
    return User.objects.create_user(username=email, email=email, mobile=f"+1555{next(_n):07d}",
                                    password="S3curePass!x9", is_verified=True, role=role)


def png(name="room.png"):
    buf = io.BytesIO()
    Image.new("RGB", (4, 4), "white").save(buf, "PNG")
    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class VisitWorkflowTests(TestCase):
    def setUp(self):
        self._media = tempfile.mkdtemp()
        self._ov = override_settings(MEDIA_ROOT=self._media)
        self._ov.enable()
        self.client = APIClient()
        self.owner = make_user("owner-v@example.com")
        self.stranger = make_user("stranger-v@example.com")
        self.exec = make_user("exec-v@example.com", role="security_executive")
        self.legal = make_user("legal-v@example.com", role="legal_expert")
        prop = Property.objects.create(owner=self.owner, title="Sea View", property_type="house",
                                       purpose="use", description="d", price=1, location="Beach Rd",
                                       city="Goa", state="GA", area=10)
        plan = SecurityPlan.objects.create(name="Std", plan_type="standard", price=10)
        today = timezone.localdate()
        self.order = SecurityOrder.objects.create(
            user=self.owner, property_id=prop.id, plan=plan, order_id="SEC-VIS-1", amount=10,
            status="active", payment_status="paid", start_date=today,
            end_date=today + timedelta(days=60))
        self.tomorrow = today + timedelta(days=1)

    def tearDown(self):
        self._ov.disable()
        shutil.rmtree(self._media, ignore_errors=True)

    def schedule(self, user, **overrides):
        self.client.force_authenticate(user=user)
        data = {"visit_date": str(self.tomorrow), "start_time": "10:00", "end_time": "11:00"}
        data.update(overrides)
        return self.client.post(f"/api/security/orders/{self.order.order_id}/visits/", data,
                                format="json")

    def test_only_security_team_can_schedule(self):
        for user in (self.owner, self.stranger, self.legal):
            self.assertEqual(self.schedule(user).status_code, 403)
        r = self.schedule(self.exec)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["executive_name"], self.exec.email)
        self.assertTrue(Notification.objects.filter(user=self.owner, notification_type="inspection").exists())
        self.assertTrue(any(m.to == [self.owner.email] for m in mail.outbox))

    def test_schedule_validation(self):
        today = timezone.localdate()
        cases = [
            {"end_time": "09:00"},                                   # ends before start
            {"visit_date": str(today - timedelta(days=1))},          # past
            {"visit_date": str(today + timedelta(days=90))},         # after coverage
        ]
        for case in cases:
            self.assertEqual(self.schedule(self.exec, **case).status_code, 400, case)
        self.order.status = "cancelled"
        self.order.save()
        self.assertEqual(self.schedule(self.exec).status_code, 400)

    def test_complete_requires_report_and_not_in_future(self):
        visit = SecurityVisit.objects.create(
            security_order=self.order, visit_date=timezone.localdate(),
            start_time=time(9), end_time=time(10), executive_name="E")
        self.client.force_authenticate(user=self.exec)
        url = f"/api/security/visits/{visit.id}/"
        self.assertEqual(self.client.patch(url, {"action": "complete"}, format="json").status_code, 400)
        r = self.client.patch(url, {"action": "complete", "report": "All doors locked."}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "completed")
        # finished visits cannot change state again
        self.assertEqual(self.client.patch(url, {"action": "cancel"}, format="json").status_code, 400)

        future = SecurityVisit.objects.create(
            security_order=self.order, visit_date=self.tomorrow,
            start_time=time(9), end_time=time(10), executive_name="E")
        r = self.client.patch(f"/api/security/visits/{future.id}/",
                              {"action": "complete", "report": "x"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_reschedule_and_cancel(self):
        visit_id = self.schedule(self.exec).data["id"]
        url = f"/api/security/visits/{visit_id}/"
        new_date = str(self.tomorrow + timedelta(days=2))
        r = self.client.patch(url, {"action": "reschedule", "visit_date": new_date,
                                    "start_time": "14:00", "end_time": "15:00"}, format="json")
        self.assertEqual((r.status_code, r.data["visit_date"]), (200, new_date))
        self.assertEqual(self.client.patch(url, {"action": "cancel"}, format="json").data["status"],
                         "cancelled")

    def test_photos_are_private(self):
        visit_id = self.schedule(self.exec).data["id"]
        r = self.client.post(f"/api/security/visits/{visit_id}/photos/",
                             {"image": png(), "caption": "Front door"}, format="multipart")
        self.assertEqual(r.status_code, 201, r.data)
        photo = SecurityVisitPhoto.objects.get()
        self.assertTrue(photo.image.name.startswith("visit_photos/"))
        download = f"/api/security/visit-photos/{photo.id}/download/"

        self.client.force_authenticate(user=self.owner)
        self.assertEqual(self.client.get(download).status_code, 200)
        self.client.force_authenticate(user=self.stranger)
        self.assertEqual(self.client.get(download).status_code, 404)
        self.client.force_authenticate(user=self.owner)
        self.assertEqual(self.client.post(f"/api/security/visits/{visit_id}/photos/",
                                          {"image": png()}, format="multipart").status_code, 403)

    def test_owner_sees_own_visits_with_report_and_photos_only(self):
        self.schedule(self.exec)
        self.client.force_authenticate(user=self.owner)
        rows = self.client.get("/api/security/visits/").data
        rows = rows.get("results", rows)
        self.assertEqual(len(rows), 1)
        self.assertIn("photos", rows[0])
        self.assertEqual(rows[0]["property"]["title"], "Sea View")
        self.client.force_authenticate(user=self.stranger)
        rows = self.client.get("/api/security/visits/").data
        self.assertEqual(len(rows.get("results", rows)), 0)

    def test_staff_lists(self):
        self.schedule(self.exec)
        r = self.client.get("/api/security/staff/orders/")
        self.assertEqual((r.status_code, r.data[0]["has_scheduled_visit"]), (200, True))
        self.assertEqual(self.client.get("/api/security/staff/visits/?status=scheduled").data["count"], 1)
        self.client.force_authenticate(user=self.owner)
        self.assertEqual(self.client.get("/api/security/staff/orders/").status_code, 403)
