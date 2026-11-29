"""Shared base for every Admin Dashboard view.

* ``IsPlatformAdmin`` on every endpoint (views may only ADD permissions).
* ``admin`` throttle scope (THROTTLE_ADMIN).
* Every refused request - no/invalid/expired token, inactive account, or
  an authenticated non-admin - is written to the security audit log.
"""

from rest_framework.exceptions import AuthenticationFailed, NotAuthenticated, PermissionDenied
from rest_framework.pagination import PageNumberPagination
from rest_framework.views import APIView

from accounts.security import log_security_event

from .permissions import IsPlatformAdmin


class AdminPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


class AdminAccessLogMixin:
    def handle_exception(self, exc):
        if isinstance(exc, (NotAuthenticated, AuthenticationFailed, PermissionDenied)):
            request = getattr(self, "request", None)
            user = getattr(request, "_user", None) if request is not None else None
            log_security_event(
                "admin_access",
                request=request,
                user=user,
                outcome="denied",
                reason=type(exc).__name__,
                method=getattr(request, "method", "-"),
                path=getattr(request, "path", "-"),
            )
        return super().handle_exception(exc)

    def get_permissions(self):
        # Views may add stricter classes but can never drop IsPlatformAdmin.
        perms = list(super().get_permissions())
        if not any(isinstance(p, IsPlatformAdmin) for p in perms):
            perms.insert(0, IsPlatformAdmin())
        return perms


class AdminAPIView(AdminAccessLogMixin, APIView):
    permission_classes = [IsPlatformAdmin]
    throttle_scope = "admin"

    def paginate(self, queryset, serializer_class, **ctx):
        paginator = AdminPagination()
        page = paginator.paginate_queryset(queryset, self.request, view=self)
        data = serializer_class(page, many=True, context={"request": self.request, **ctx}).data
        return paginator.get_paginated_response(data)
