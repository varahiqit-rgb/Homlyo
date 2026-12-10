"""Homlyo-2 Phase 3: stored enquiries, Property Finder filters, owner
privacy, My Properties status updates, dashboard overview and saved
properties.
"""

from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from dashboard.models import Notification, SavedProperty

from .models import Property, PropertyEnquiry
from .test_categories import make_property
from .tests import EMAIL_OVERRIDE, LIST_URL, make_user

ENQ_URL = "/api/properties/enquiries/"
SUMMARY_URL = "/api/dashboard/summary/"
SAVED_URL = "/api/dashboard/saved-properties/"


def contact_url(pk):
    return f"{LIST_URL}{pk}/contact/"


@override_settings(**EMAIL_OVERRIDE)
class EnquiryPersistenceTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = make_user("enq-owner@example.com")
        self.owner.name = "Olivia Owner"
        self.owner.save()
        self.buyer = make_user("enq-buyer@example.com")
        self.buyer.name = "Bharat Buyer"
        self.buyer.save()
        self.stranger = make_user("enq-stranger@example.com")
        self.admin = make_user("enq-admin@example.com", role="admin")
        self.listing = make_property(self.owner, "Lake view flat")

    def send(self, user=None, message="Is this flat still available?"):
        self.client.force_authenticate(user or self.buyer)
        return self.client.post(contact_url(self.listing.id), {"message": message}, format="json")

    def list_as(self, user, **params):
        self.client.force_authenticate(user)
        resp = self.client.get(ENQ_URL, params)
        self.assertEqual(resp.status_code, 200, resp.data)
        return resp.data["results"]

    # -- persistence ------------------------------------------------------
    def test_contact_stores_an_enquiry_and_keeps_notification_and_email(self):
        resp = self.send()
        self.assertEqual(resp.status_code, 200, resp.data)
        enquiry = PropertyEnquiry.objects.get()
        self.assertEqual(resp.data["enquiry_id"], enquiry.id)
        self.assertEqual(enquiry.sender, self.buyer)
        self.assertEqual(enquiry.recipient, self.owner)
        self.assertEqual(enquiry.property, self.listing)
        self.assertEqual(enquiry.property_title, "Lake view flat")
        self.assertEqual(enquiry.status, "new")
        self.assertEqual(Notification.objects.filter(user=self.owner).count(), 1)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("/enquiries", mail.outbox[0].body + str(mail.outbox[0].alternatives))

    def test_invalid_or_own_listing_enquiries_are_not_stored(self):
        self.assertEqual(self.send(message="hi").status_code, 400)
        self.assertEqual(self.send(user=self.owner).status_code, 400)
        self.client.force_authenticate(None)
        resp = self.client.post(contact_url(self.listing.id), {"message": "Hello there"}, format="json")
        self.assertIn(resp.status_code, (401, 403))
        self.assertEqual(PropertyEnquiry.objects.count(), 0)

    def test_enquiry_survives_listing_deletion(self):
        self.send()
        self.listing.delete()
        rows = self.list_as(self.buyer)
        self.assertEqual(len(rows), 1)
        self.assertIsNone(rows[0]["property"])
        self.assertEqual(rows[0]["property_title"], "Lake view flat")

    def test_sender_name_never_falls_back_to_email(self):
        self.buyer.name = ""
        self.buyer.save()
        self.send()
        note = Notification.objects.get(user=self.owner)
        self.assertNotIn("enq-buyer@example.com", note.message)
        row = self.list_as(self.owner)[0]
        self.assertEqual(row["sender_name"], "HOMLYO member")

    # -- visibility -------------------------------------------------------
    def test_sender_and_recipient_see_it_with_direction(self):
        self.send()
        received = self.list_as(self.owner)
        sent = self.list_as(self.buyer)
        self.assertEqual([r["direction"] for r in received], ["received"])
        self.assertEqual([r["direction"] for r in sent], ["sent"])
        self.assertEqual(received[0]["sender_name"], "Bharat Buyer")
        self.assertEqual(sent[0]["recipient_name"], "Olivia Owner")

    def test_payload_has_no_contact_details(self):
        self.send()
        row = self.list_as(self.owner)[0]
        blob = str(row)
        for secret in ("enq-buyer@example.com", "enq-owner@example.com",
                       self.buyer.mobile, self.owner.mobile):
            self.assertNotIn(secret, blob)
        self.assertNotIn("owner", row["property"])

    def test_other_users_cannot_list_or_open_someone_elses_enquiry(self):
        self.send()
        enquiry = PropertyEnquiry.objects.get()
        self.assertEqual(self.list_as(self.stranger), [])
        self.client.force_authenticate(self.stranger)
        self.assertEqual(self.client.get(f"{ENQ_URL}{enquiry.id}/").status_code, 404)
        self.assertEqual(
            self.client.patch(f"{ENQ_URL}{enquiry.id}/", {"status": "closed"}, format="json").status_code,
            404,
        )

    def test_box_filter(self):
        self.send()
        other_listing = make_property(self.buyer, "Buyer's own plot", property_type="plot")
        self.client.force_authenticate(self.owner)
        self.client.post(contact_url(other_listing.id), {"message": "Interested in your plot"}, format="json")
        self.assertEqual([r["direction"] for r in self.list_as(self.buyer, box="sent")], ["sent"])
        self.assertEqual([r["direction"] for r in self.list_as(self.buyer, box="received")], ["received"])
        self.assertEqual(len(self.list_as(self.buyer)), 2)

    def test_status_and_search_filters(self):
        self.send(message="Is parking included?")
        self.send(message="Can I visit on Sunday?")
        PropertyEnquiry.objects.filter(message__startswith="Can").update(status="closed")
        self.assertEqual(len(self.list_as(self.owner, status="closed")), 1)
        self.assertEqual(len(self.list_as(self.owner, q="parking")), 1)
        self.assertEqual(len(self.list_as(self.owner, q="lake view")), 2)

    def test_unauthenticated_is_rejected(self):
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(ENQ_URL).status_code, (401, 403))

    # -- status changes ----------------------------------------------------
    def test_recipient_can_mark_read_and_closed(self):
        self.send()
        enquiry = PropertyEnquiry.objects.get()
        self.client.force_authenticate(self.owner)
        resp = self.client.patch(f"{ENQ_URL}{enquiry.id}/", {"status": "read"}, format="json")
        self.assertEqual(resp.status_code, 200, resp.data)
        enquiry.refresh_from_db()
        self.assertEqual(enquiry.status, "read")
        self.assertIsNotNone(enquiry.read_at)
        resp = self.client.patch(f"{ENQ_URL}{enquiry.id}/", {"status": "closed"}, format="json")
        self.assertEqual(resp.data["status"], "closed")

    def test_sender_cannot_change_status(self):
        self.send()
        enquiry = PropertyEnquiry.objects.get()
        self.client.force_authenticate(self.buyer)
        resp = self.client.patch(f"{ENQ_URL}{enquiry.id}/", {"status": "closed"}, format="json")
        self.assertEqual(resp.status_code, 403)
        enquiry.refresh_from_db()
        self.assertEqual(enquiry.status, "new")

    def test_only_status_is_writable(self):
        self.send()
        enquiry = PropertyEnquiry.objects.get()
        self.client.force_authenticate(self.owner)
        resp = self.client.patch(
            f"{ENQ_URL}{enquiry.id}/",
            {"status": "read", "message": "rewritten", "property_title": "x"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        enquiry.refresh_from_db()
        self.assertEqual(enquiry.message, "Is this flat still available?")
        self.assertEqual(enquiry.property_title, "Lake view flat")

    def test_invalid_status_and_no_delete_or_create(self):
        self.send()
        enquiry = PropertyEnquiry.objects.get()
        self.client.force_authenticate(self.owner)
        self.assertEqual(
            self.client.patch(f"{ENQ_URL}{enquiry.id}/", {"status": "deleted"}, format="json").status_code,
            400,
        )
        self.assertEqual(self.client.delete(f"{ENQ_URL}{enquiry.id}/").status_code, 405)
        self.assertEqual(self.client.post(ENQ_URL, {"message": "x"}, format="json").status_code, 405)

    # -- admin ---------------------------------------------------------------
    def test_admin_scope_all_and_non_admin_refused(self):
        self.send()
        self.assertEqual(len(self.list_as(self.admin, scope="all")), 1)
        self.assertEqual(self.list_as(self.admin), [])  # own box only by default
        self.client.force_authenticate(self.buyer)
        self.assertEqual(self.client.get(ENQ_URL, {"scope": "all"}).status_code, 403)

    def test_admin_can_update_status(self):
        self.send()
        enquiry = PropertyEnquiry.objects.get()
        self.client.force_authenticate(self.admin)
        resp = self.client.patch(f"{ENQ_URL}{enquiry.id}/?scope=all", {"status": "closed"}, format="json")
        self.assertEqual(resp.status_code, 200, resp.data)

    def test_counts(self):
        self.send()
        self.send(message="Second question here")
        PropertyEnquiry.objects.filter(message__startswith="Second").update(status="read")
        self.client.force_authenticate(self.owner)
        self.assertEqual(
            self.client.get(f"{ENQ_URL}counts/").data,
            {"received": 2, "received_new": 1, "sent": 0},
        )
        self.client.force_authenticate(self.stranger)
        self.assertEqual(
            self.client.get(f"{ENQ_URL}counts/").data,
            {"received": 0, "received_new": 0, "sent": 0},
        )


@override_settings(**EMAIL_OVERRIDE)
class PropertyFinderFilterTests(TestCase):
    """Category-specific filters used by the Property Finder."""

    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.owner = make_user("finder-owner@example.com")
        mk = lambda title, **f: make_property(self.owner, title, **f)  # noqa: E731
        self.flat1 = mk("1BHK flat", bedrooms=1, bathrooms=1, price=2_500_000, area=550)
        self.flat2 = mk("2BHK flat", bedrooms=2, bathrooms=2, price=5_500_000, area=1000)
        self.villa4 = mk("4BHK villa", property_type="villa", bedrooms=4, bathrooms=4,
                         price=25_000_000, area=3200, in_gated_community=True,
                         project_name="Palm Meadows")
        self.office = mk("Office floor", property_type="office", purpose="lease",
                         price=150_000, area=2400)
        self.shop = mk("High street shop", property_type="shop", purpose="rent",
                       price=60_000, area=400, status="rented")
        self.plot = mk("Corner plot", property_type="plot", price=3_000_000, area=1200)
        self.farm = mk("Farm land", property_type="agricultural_land", price=9_000_000, area=43560)
        self.tower = mk("Sky tower 3BHK", bedrooms=3, bathrooms=3, price=9_500_000, area=1600,
                        is_new_project=True, project_name="Sky Tower Phase 2")

    def ids(self, **params):
        resp = self.client.get(LIST_URL, {"page_size": 50, **params})
        self.assertEqual(resp.status_code, 200, resp.data)
        return [row["id"] for row in resp.data["results"]]

    def assertSet(self, params, expected):
        self.assertEqual(set(self.ids(**params)), {p.id for p in expected}, params)

    def test_multiple_property_types(self):
        self.assertSet({"property_type": "office,shop"}, [self.office, self.shop])
        self.assertSet({"category": "plots", "property_type": "agricultural_land"}, [self.farm])

    def test_unknown_property_type_matches_nothing(self):
        self.assertSet({"property_type": "castle"}, [])

    def test_bedroom_range_and_bathrooms(self):
        self.assertSet({"min_bedrooms": 2, "max_bedrooms": 3}, [self.flat2, self.tower])
        self.assertSet({"min_bedrooms": 4}, [self.villa4])
        self.assertSet({"min_bathrooms": 3}, [self.villa4, self.tower])

    def test_area_and_budget(self):
        self.assertSet({"category": "plots", "min_area": 1000, "max_area": 2000}, [self.plot])
        self.assertSet({"category": "buy", "min_price": 5_000_000, "max_price": 10_000_000},
                       [self.flat2, self.farm, self.tower])

    def test_commercial_with_purpose(self):
        self.assertSet({"category": "commercial", "purpose": "lease"}, [self.office])

    def test_project_name_filter_and_search(self):
        self.assertSet({"category": "new_projects", "project": "sky tower"}, [self.tower])
        self.assertSet({"category": "gated", "project": "palm"}, [self.villa4])
        self.assertSet({"q": "Palm Meadows"}, [self.villa4])

    def test_availability_status(self):
        self.assertSet({"category": "commercial", "status": "available"}, [self.office])
        self.assertSet({"status": "rented"}, [self.shop])

    def test_invalid_numbers_are_ignored(self):
        everything = set(self.ids())
        for params in ({"min_price": "abc"}, {"max_area": "-5"}, {"min_bedrooms": "two"},
                       {"min_price": "NaN"}, {"max_price": "Infinity"}, {"status": "lost"}):
            self.assertEqual(set(self.ids(**params)), everything, params)

    def test_sorting(self):
        self.assertEqual(self.ids(category="plots", ordering="area_desc"), [self.farm.id, self.plot.id])
        self.assertEqual(self.ids(category="plots", ordering="area_asc"), [self.plot.id, self.farm.id])
        self.assertEqual(self.ids(category="buy", ordering="price_asc")[0], self.flat1.id)
        self.assertEqual(self.ids(category="buy", ordering="price_desc")[0], self.villa4.id)

    def test_pagination_page_size_and_stable_pages(self):
        first = self.client.get(LIST_URL, {"page_size": 3}).data
        self.assertEqual(first["count"], 8)
        self.assertEqual(len(first["results"]), 3)
        seen = []
        page = 1
        while True:
            data = self.client.get(LIST_URL, {"page_size": 3, "page": page}).data
            seen += [r["id"] for r in data["results"]]
            if not data["next"]:
                break
            page += 1
        self.assertEqual(len(seen), 8)
        self.assertEqual(len(set(seen)), 8)

    def test_page_size_is_capped(self):
        for i in range(55):
            make_property(self.owner, f"Bulk {i}")
        self.assertEqual(len(self.client.get(LIST_URL, {"page_size": 500}).data["results"]), 50)

    def test_legacy_use_purpose_still_reachable(self):
        legacy = make_property(self.owner, "Old personal use house", purpose="use", property_type="house")
        self.assertSet({"purpose": "use"}, [legacy])
        self.assertNotIn(legacy.id, self.ids(category="buy"))


@override_settings(**EMAIL_OVERRIDE)
class OwnerPrivacyTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = make_user("priv-owner@example.com")
        self.owner.name = "Private Owner"
        self.owner.save()
        self.visitor = make_user("priv-visitor@example.com")
        self.reviewer = make_user("priv-legal@example.com", role="legal_expert")
        self.listing = make_property(self.owner, "Quiet cottage", property_type="house")

    def fetch(self, user, detail=False):
        self.client.force_authenticate(user)
        if detail:
            return self.client.get(f"{LIST_URL}{self.listing.id}/").data
        return self.client.get(LIST_URL).data["results"][0]

    def test_visitors_and_anonymous_never_get_owner_identity(self):
        for user in (None, self.visitor):
            for detail in (False, True):
                data = self.fetch(user, detail)
                self.assertNotIn("owner", data)
                self.assertNotIn("Private Owner", str(data))
                self.assertNotIn("priv-owner@example.com", str(data))

    def test_owner_and_reviewer_still_get_it(self):
        for user in (self.owner, self.reviewer):
            for detail in (False, True):
                self.assertEqual(self.fetch(user, detail)["owner"]["name"], "Private Owner")


@override_settings(**EMAIL_OVERRIDE)
class MyPropertiesManagementTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = make_user("mine-owner@example.com")
        self.other = make_user("mine-other@example.com")
        self.admin = make_user("mine-admin@example.com", role="admin")
        self.mine = make_property(self.owner, "My verified flat", is_verified=True,
                                  verification_status="approved")
        self.theirs = make_property(self.other, "Their flat")

    def test_mine_lists_only_own_listings(self):
        self.client.force_authenticate(self.owner)
        rows = self.client.get(LIST_URL, {"mine": "1"}).data["results"]
        self.assertEqual([r["id"] for r in rows], [self.mine.id])
        self.assertTrue(rows[0]["is_owner"])

    def test_status_only_update_keeps_verification(self):
        self.client.force_authenticate(self.owner)
        resp = self.client.patch(f"{LIST_URL}{self.mine.id}/", {"status": "sold"}, format="json")
        self.assertEqual(resp.status_code, 200, resp.data)
        self.mine.refresh_from_db()
        self.assertEqual(self.mine.status, "sold")
        self.assertTrue(self.mine.is_verified)
        self.assertEqual(self.mine.verification_status, "approved")

    def test_content_edit_still_resends_for_review(self):
        self.client.force_authenticate(self.owner)
        resp = self.client.patch(f"{LIST_URL}{self.mine.id}/", {"price": "999999"}, format="json")
        self.assertEqual(resp.status_code, 200, resp.data)
        self.mine.refresh_from_db()
        self.assertFalse(self.mine.is_verified)
        self.assertEqual(self.mine.verification_status, "pending")

    def test_other_user_cannot_change_or_delete(self):
        self.client.force_authenticate(self.other)
        self.assertEqual(
            self.client.patch(f"{LIST_URL}{self.mine.id}/", {"status": "sold"}, format="json").status_code,
            403,
        )
        self.assertEqual(self.client.delete(f"{LIST_URL}{self.mine.id}/").status_code, 403)
        self.mine.refresh_from_db()
        self.assertEqual(self.mine.status, "available")

    def test_admin_can_manage_any_listing(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(
            self.client.patch(f"{LIST_URL}{self.theirs.id}/", {"status": "rented"}, format="json").status_code,
            200,
        )
        self.assertEqual(self.client.delete(f"{LIST_URL}{self.theirs.id}/").status_code, 204)

    def test_owner_can_delete_own(self):
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.delete(f"{LIST_URL}{self.mine.id}/").status_code, 204)
        self.assertFalse(Property.objects.filter(pk=self.mine.id).exists())

    def test_invalid_status_rejected(self):
        self.client.force_authenticate(self.owner)
        resp = self.client.patch(f"{LIST_URL}{self.mine.id}/", {"status": "gone"}, format="json")
        self.assertEqual(resp.status_code, 400)


@override_settings(**EMAIL_OVERRIDE)
class DashboardOverviewTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = make_user("dash-user@example.com")
        self.other = make_user("dash-other@example.com")
        self.other.name = "Asha"
        self.other.save()
        self.sale = make_property(self.user, "Sale flat")
        self.lease = make_property(self.user, "Lease office", purpose="lease",
                                  property_type="office", status="rented")
        make_property(self.user, "Legacy home", purpose="use", property_type="house")
        self.their = make_property(self.other, "Their villa", property_type="villa")
        make_property(self.other, "Their plot", property_type="plot")

    def summary(self, user):
        self.client.force_authenticate(user)
        resp = self.client.get(SUMMARY_URL)
        self.assertEqual(resp.status_code, 200, resp.data)
        return resp.data

    def test_counts_are_scoped_to_the_user(self):
        PropertyEnquiry.objects.create(property=self.sale, property_title=self.sale.title,
                                       sender=self.other, recipient=self.user, message="Hello?")
        PropertyEnquiry.objects.create(property=self.their, property_title=self.their.title,
                                       sender=self.user, recipient=self.other, message="Hi!",
                                       status="read")
        SavedProperty.objects.create(user=self.user, property_id=self.their.id)
        SavedProperty.objects.create(user=self.other, property_id=self.sale.id)

        data = self.summary(self.user)
        self.assertEqual(data["properties"]["total"], 3)
        self.assertEqual(data["listings"]["by_purpose"], {"sale": 1, "rent": 0, "lease": 1, "use": 1})
        self.assertEqual(data["listings"]["by_status"], {"available": 2, "sold": 0, "rented": 1})
        self.assertEqual(data["enquiries"], {"received": 1, "received_new": 1, "sent": 1})
        self.assertEqual(data["saved"], {"total": 1})

    def test_recent_activity_is_real_and_newest_first(self):
        from datetime import timedelta

        from django.utils import timezone

        enquiry = PropertyEnquiry.objects.create(
            property=self.sale, property_title=self.sale.title,
            sender=self.other, recipient=self.user, message="Hello?")
        saved = SavedProperty.objects.create(user=self.user, property_id=self.their.id)
        now = timezone.now()
        PropertyEnquiry.objects.filter(pk=enquiry.pk).update(created_at=now + timedelta(minutes=1))
        SavedProperty.objects.filter(pk=saved.pk).update(created_at=now + timedelta(minutes=2))
        activity = self.summary(self.user)["recent_activity"]
        types = [a["type"] for a in activity]
        self.assertEqual(types[0], "property_saved")
        self.assertIn("enquiry_received", types)
        self.assertEqual(types.count("listing_created"), 3)
        stamps = [a["at"] for a in activity]
        self.assertEqual(stamps, sorted(stamps, reverse=True))
        received = next(a for a in activity if a["type"] == "enquiry_received")
        self.assertEqual(received["detail"], "Enquiry from Asha")
        self.assertNotIn("dash-other@example.com", str(activity))

    def test_new_user_has_empty_overview(self):
        newbie = make_user("dash-new@example.com")
        data = self.summary(newbie)
        self.assertEqual(data["properties"]["total"], 0)
        self.assertEqual(data["recent_activity"], [])
        self.assertEqual(data["enquiries"], {"received": 0, "received_new": 0, "sent": 0})

    def test_orphaned_saved_row_is_labelled(self):
        # Deleting a listing already removes saved rows (properties.signals);
        # an orphan from before that cleanup is labelled, never invented.
        SavedProperty.objects.create(user=self.user, property_id=987654)
        saved = [a for a in self.summary(self.user)["recent_activity"] if a["type"] == "property_saved"]
        self.assertIsNone(saved[0]["property_id"])
        self.assertIn("no longer available", saved[0]["title"])

    def test_requires_login(self):
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(SUMMARY_URL).status_code, (401, 403))


@override_settings(**EMAIL_OVERRIDE)
class SavedPropertiesTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = make_user("saved-user@example.com")
        self.other = make_user("saved-other@example.com")
        owner = make_user("saved-owner@example.com")
        self.a = make_property(owner, "Saved A", is_new_project=True, project_name="Nova")
        self.b = make_property(owner, "Saved B")

    def test_save_list_and_remove(self):
        self.client.force_authenticate(self.user)
        resp = self.client.post(SAVED_URL, {"property_id": self.a.id}, format="json")
        self.assertEqual(resp.status_code, 201, resp.data)
        rows = self.client.get(SAVED_URL).data["results"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["property"]["title"], "Saved A")
        self.assertEqual(rows[0]["property"]["project_name"], "Nova")
        self.assertNotIn("owner", rows[0]["property"])
        self.assertEqual(self.client.delete(f"{SAVED_URL}{rows[0]['id']}/").status_code, 204)
        self.assertEqual(self.client.get(SAVED_URL).data["count"], 0)

    def test_duplicate_and_missing_property_rejected(self):
        self.client.force_authenticate(self.user)
        self.client.post(SAVED_URL, {"property_id": self.a.id}, format="json")
        self.assertEqual(self.client.post(SAVED_URL, {"property_id": self.a.id}, format="json").status_code, 400)
        self.assertEqual(self.client.post(SAVED_URL, {"property_id": 999999}, format="json").status_code, 400)

    def test_users_only_see_and_remove_their_own(self):
        row = SavedProperty.objects.create(user=self.other, property_id=self.b.id)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.get(SAVED_URL).data["count"], 0)
        self.assertEqual(self.client.delete(f"{SAVED_URL}{row.id}/").status_code, 404)
        self.assertTrue(SavedProperty.objects.filter(pk=row.id).exists())

    def test_deleting_a_listing_removes_it_from_saved(self):
        self.client.force_authenticate(self.user)
        self.client.post(SAVED_URL, {"property_id": self.b.id}, format="json")
        self.b.delete()
        self.assertEqual(self.client.get(SAVED_URL).data["count"], 0)

    def test_page_size_param_is_capped_at_100(self):
        owner = make_user("saved-bulk@example.com")
        for i in range(105):
            SavedProperty.objects.create(user=self.user, property_id=make_property(owner, f"B{i}").id)
        self.client.force_authenticate(self.user)
        self.assertEqual(len(self.client.get(SAVED_URL).data["results"]), 20)
        self.assertEqual(len(self.client.get(SAVED_URL, {"page_size": 500}).data["results"]), 100)

    def test_orphaned_row_has_null_property(self):
        SavedProperty.objects.create(user=self.user, property_id=987654)
        self.client.force_authenticate(self.user)
        rows = self.client.get(SAVED_URL).data["results"]
        self.assertIsNone(rows[0]["property"])
