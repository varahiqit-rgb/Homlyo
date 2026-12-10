from django.contrib import admin
from django.utils import timezone

from accounts.security import log_security_event
from emails import events as email_events

from .models import ListingReport, Property, PropertyDocument, PropertyEnquiry, SiteVisit


class PropertyDocumentInline(admin.TabularInline):
    model = PropertyDocument
    extra = 0
    readonly_fields = ("original_name", "created_at", "reviewed_at")
    fields = ("doc_type", "file", "original_name", "status", "reviewer_note",
              "created_at", "reviewed_at")


@admin.register(Property)
class PropertyAdmin(admin.ModelAdmin):
    list_display = (
        "title", "owner", "property_type", "purpose", "price", "city",
        "status", "is_verified", "verification_status", "created_at",
    )
    list_filter = (
        "property_type", "purpose", "status", "is_verified", "verification_status",
    )
    search_fields = ("title", "location", "city", "state", "owner__email")
    list_select_related = ("owner",)
    autocomplete_fields = ("owner",)
    readonly_fields = ("verified_at", "created_at", "updated_at")
    ordering = ("-created_at",)
    actions = ("approve_selected", "reject_selected")
    inlines = (PropertyDocumentInline,)

    # Bulk actions go through the same side effects as the API decision
    # (owner e-mail + in-app notification + audit log), one property at a
    # time, and skip rows whose current state does not allow the decision.

    @admin.action(description="Approve & verify selected properties")
    def approve_selected(self, request, queryset):
        done = skipped = 0
        for prop in queryset.select_related("owner"):
            if prop.verification_status not in ("pending", "in_review"):
                skipped += 1
                continue
            prop.is_verified = True
            prop.verification_status = "approved"
            prop.rejection_reason = ""
            prop.verified_at = timezone.now()
            prop.save(update_fields=[
                "is_verified", "verification_status", "rejection_reason",
                "verified_at", "updated_at",
            ])
            prop.documents.exclude(status="needs_correction").update(status="verified")
            email_events.send_property_approved(prop)
            _notify(prop.owner, "Property approved",
                    f'"{prop.title}" has been verified and is now live.')
            log_security_event("property_verify", request=request, user=request.user,
                               property_id=prop.id, decision="approve", via="django_admin")
            done += 1
        self.message_user(request, f"{done} property(ies) approved, {skipped} skipped.")

    @admin.action(description="Reject selected properties")
    def reject_selected(self, request, queryset):
        reason = "Rejected by the HOMLYO verification team."
        done = skipped = 0
        for prop in queryset.select_related("owner"):
            if prop.verification_status not in ("pending", "in_review", "approved"):
                skipped += 1
                continue
            prop.is_verified = False
            prop.verification_status = "rejected"
            prop.rejection_reason = prop.rejection_reason or reason
            prop.verified_at = None
            prop.save(update_fields=[
                "is_verified", "verification_status", "rejection_reason",
                "verified_at", "updated_at",
            ])
            email_events.send_property_rejected(prop, reason=prop.rejection_reason)
            _notify(prop.owner, "Property not approved",
                    f'"{prop.title}" was not approved. Reason: {prop.rejection_reason}')
            log_security_event("property_verify", request=request, user=request.user,
                               property_id=prop.id, decision="reject", via="django_admin")
            done += 1
        self.message_user(request, f"{done} property(ies) rejected, {skipped} skipped.")


def _notify(user, title, message):
    if user is None:
        return
    from dashboard.models import Notification

    Notification.objects.create(
        user=user, title=title, message=message, notification_type="property",
    )


@admin.register(PropertyEnquiry)
class PropertyEnquiryAdmin(admin.ModelAdmin):
    """Oversight of stored marketplace enquiries. The message and parties
    are read-only here: an enquiry is a record of what was sent."""

    list_display = ("id", "property_title", "sender", "recipient", "status", "created_at")
    list_filter = ("status",)
    search_fields = ("property_title", "message", "sender__email", "recipient__email")
    list_select_related = ("sender", "recipient")
    readonly_fields = ("property", "property_title", "sender", "recipient", "message",
                       "read_at", "created_at", "updated_at")


@admin.register(ListingReport)
class ListingReportAdmin(admin.ModelAdmin):
    list_display = ("id", "property_title", "reason", "status", "created_at")
    list_filter = ("status", "reason")
    readonly_fields = ("property", "property_title", "reporter", "reason", "details", "created_at")


@admin.register(SiteVisit)
class SiteVisitAdmin(admin.ModelAdmin):
    list_display = ("id", "property_title", "preferred_date", "preferred_slot", "status")
    list_filter = ("status",)
    readonly_fields = ("property", "property_title", "visitor", "owner", "created_at")
