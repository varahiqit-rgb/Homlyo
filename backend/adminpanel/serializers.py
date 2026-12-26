"""Read-only projections for the Admin Dashboard.

Data minimisation: never exposed here - password hashes, OTP / reset-token
tables, JWTs, payment signatures / idempotency keys / raw gateway payloads,
enquiry source IPs or login IPs. Phone numbers are masked in list views and
shown in full only on a single record's detail view.
"""

from rest_framework import serializers

from accounts.models import User
from dashboard.models import Enquiry
from payments.models import PaymentRefund, PaymentTransaction
from properties.models import Property, PropertyDocument


def mask_phone(value):
    """+91******3210 - enough to recognise, not enough to call."""
    value = (value or "").strip()
    if len(value) <= 6:
        return "*" * len(value)
    return f"{value[:3]}{'*' * (len(value) - 7)}{value[-4:]}"


class OwnerMiniSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()
    email = serializers.EmailField()


# ------------------------------------------------------------------ users
class AdminUserListSerializer(serializers.ModelSerializer):
    mobile = serializers.SerializerMethodField()
    property_count = serializers.IntegerField(read_only=True, default=0)
    can_access_admin_panel = serializers.BooleanField(read_only=True)

    class Meta:
        model = User
        fields = [
            "id", "name", "email", "mobile", "phone_country", "role",
            "is_active", "is_verified", "email_verified", "phone_verified",
            "is_superuser", "can_access_admin_panel",
            "date_joined", "last_login", "property_count",
        ]
        read_only_fields = fields

    def get_mobile(self, obj):
        return mask_phone(obj.mobile)


class AdminUserDetailSerializer(AdminUserListSerializer):
    mobile = serializers.CharField(read_only=True)
    email_verified_at = serializers.DateTimeField(read_only=True)
    phone_verified_at = serializers.DateTimeField(read_only=True)
    stats = serializers.SerializerMethodField()
    recent_properties = serializers.SerializerMethodField()

    class Meta(AdminUserListSerializer.Meta):
        fields = AdminUserListSerializer.Meta.fields + [
            "email_verified_at", "phone_verified_at", "timezone", "stats",
            "recent_properties",
        ]
        read_only_fields = fields

    def get_stats(self, obj):
        from django.utils import timezone

        from accounts.models import LoginAttempt
        from memberships.models import UserMembership
        from security.models import SecurityOrder

        since = timezone.now() - timezone.timedelta(days=1)
        active = (
            UserMembership.objects.filter(user=obj, status="active")
            .select_related("plan").order_by("-started_at").first()
        )
        return {
            "properties": obj.properties.count(),
            "protection_orders": SecurityOrder.objects.filter(user=obj).count(),
            "payments_captured": obj.payment_transactions.filter(status="captured").count(),
            "failed_logins_24h": LoginAttempt.objects.filter(
                user=obj, successful=False, created_at__gte=since
            ).count(),
            "membership": active.plan.name if active else None,
        }

    def get_recent_properties(self, obj):
        rows = obj.properties.order_by("-created_at").prefetch_related("documents")[:5]
        return [
            {
                "id": p.id, "title": p.title, "city": p.city,
                "verification_status": p.verification_status,
                "created_at": p.created_at,
                # Type and review status only (admin follow-up: which required
                # documents are missing or need correction). No file name, path
                # or download link - those stay on the property detail views.
                "documents": [
                    {"doc_type": d.doc_type, "status": d.status} for d in p.documents.all()
                ],
            }
            for p in rows
        ]


class AdminUserUpdateSerializer(serializers.Serializer):
    """Only these two fields are writable. Anything else in the request
    body (is_superuser, is_staff, email, ...) is ignored."""

    role = serializers.ChoiceField(choices=[c for c, _ in User.ROLE_CHOICES], required=False)
    is_active = serializers.BooleanField(required=False)

    def validate(self, attrs):
        if not attrs:
            raise serializers.ValidationError("Provide 'role' and/or 'is_active'.")
        return attrs


# ------------------------------------------------------------- properties
class AdminPropertyListSerializer(serializers.ModelSerializer):
    owner = serializers.SerializerMethodField()
    document_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Property
        fields = [
            "id", "title", "property_type", "purpose", "price", "city", "state",
            "status", "is_verified", "verification_status", "owner",
            "document_count", "created_at", "updated_at",
        ]
        read_only_fields = fields

    def get_owner(self, obj):
        if obj.owner is None:
            return None
        return {"id": obj.owner.id, "name": obj.owner.name, "email": obj.owner.email}


class AdminDocumentSerializer(serializers.ModelSerializer):
    download_path = serializers.SerializerMethodField()

    class Meta:
        model = PropertyDocument
        fields = [
            "id", "doc_type", "original_name", "status", "reviewer_note",
            "created_at", "reviewed_at", "download_path",
        ]
        read_only_fields = fields

    def get_download_path(self, obj):
        # Served only through the authenticated, permission-checked endpoint.
        return f"/api/properties/documents/{obj.id}/download/"


class AdminPropertyDetailSerializer(AdminPropertyListSerializer):
    documents = AdminDocumentSerializer(many=True, read_only=True)
    owner = serializers.SerializerMethodField()

    class Meta(AdminPropertyListSerializer.Meta):
        fields = AdminPropertyListSerializer.Meta.fields + [
            "description", "location", "locality", "pincode", "bedrooms",
            "bathrooms", "area", "rejection_reason", "verified_at", "documents",
        ]
        read_only_fields = fields

    def get_owner(self, obj):
        # Single-record view (audited in AdminPropertyDetailView.get): the
        # full mobile is returned so an administrator can follow up with the
        # owner. List endpoints (AdminPropertyListSerializer) carry no mobile.
        owner = obj.owner
        if owner is None:
            return None
        return {
            "id": owner.id, "name": owner.name, "email": owner.email,
            "mobile": owner.mobile or "",
            "phone_country": owner.phone_country or "",
            "email_verified": owner.email_verified,
            "phone_verified": owner.phone_verified,
            "is_verified": owner.is_verified,
            "is_active": owner.is_active,
        }


class AdminPropertyUpdateSerializer(serializers.Serializer):
    """Listing state only. Verification decisions go through the existing,
    audited /api/properties/properties/{id}/verify/ state machine."""

    status = serializers.ChoiceField(choices=[c for c, _ in Property.STATUS_CHOICES])


# ---------------------------------------------------------------- owners
class OwnerVerificationSerializer(serializers.ModelSerializer):
    mobile = serializers.SerializerMethodField()
    property_count = serializers.IntegerField(read_only=True)
    verified_property_count = serializers.IntegerField(read_only=True)
    identity_docs = serializers.IntegerField(read_only=True)
    identity_docs_verified = serializers.IntegerField(read_only=True)
    ownership_docs = serializers.IntegerField(read_only=True)
    ownership_docs_verified = serializers.IntegerField(read_only=True)

    class Meta:
        model = User
        fields = [
            "id", "name", "email", "mobile", "is_active", "is_verified",
            "email_verified", "phone_verified", "date_joined",
            "property_count", "verified_property_count",
            "identity_docs", "identity_docs_verified",
            "ownership_docs", "ownership_docs_verified",
        ]
        read_only_fields = fields

    def get_mobile(self, obj):
        return mask_phone(obj.mobile)


# -------------------------------------------------------------- payments
class AdminTransactionSerializer(serializers.ModelSerializer):
    """No signature_digest, idempotency_key or raw_response - ever."""

    reference = serializers.CharField(read_only=True)
    kind = serializers.CharField(read_only=True)
    user = serializers.SerializerMethodField()
    refund_status = serializers.SerializerMethodField()

    class Meta:
        model = PaymentTransaction
        fields = [
            "id", "reference", "kind", "user", "provider", "mode",
            "provider_order_id", "provider_payment_id", "amount", "currency",
            "status", "error_reason", "refund_status",
            "created_at", "updated_at", "captured_at",
        ]
        read_only_fields = fields

    def get_user(self, obj):
        return {"id": obj.user_id, "name": obj.user.name, "email": obj.user.email}

    def get_refund_status(self, obj):
        refunds = list(obj.refunds.all())
        return refunds[0].status if refunds else None


class AdminRefundMiniSerializer(serializers.ModelSerializer):
    requested_by = serializers.CharField(source="requested_by.email", default=None)

    class Meta:
        model = PaymentRefund
        fields = [
            "id", "amount", "currency", "status", "reason", "error_reason",
            "provider_refund_id", "requested_by", "created_at", "processed_at",
        ]
        read_only_fields = fields


class AdminTransactionDetailSerializer(AdminTransactionSerializer):
    refunds = AdminRefundMiniSerializer(many=True, read_only=True)

    class Meta(AdminTransactionSerializer.Meta):
        fields = AdminTransactionSerializer.Meta.fields + ["refunds"]
        read_only_fields = fields


# ------------------------------------------------------------- enquiries
class AdminEnquirySerializer(serializers.ModelSerializer):
    """source_ip is deliberately omitted."""

    interest_display = serializers.CharField(source="get_interest_display", read_only=True)

    class Meta:
        model = Enquiry
        fields = [
            "id", "full_name", "phone", "email", "interest", "interest_display",
            "message", "status", "created_at",
        ]
        read_only_fields = fields


class AdminEnquiryListSerializer(AdminEnquirySerializer):
    """List view: phone masked, message truncated. Full values on detail."""

    phone = serializers.SerializerMethodField()
    message = serializers.SerializerMethodField()

    def get_phone(self, obj):
        return mask_phone(obj.phone)

    def get_message(self, obj):
        text = obj.message or ""
        return text if len(text) <= 160 else text[:157] + "..."


class AdminEnquiryUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=[c for c, _ in Enquiry.STATUS_CHOICES])
