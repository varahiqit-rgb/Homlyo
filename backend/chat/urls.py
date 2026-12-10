from rest_framework.routers import DefaultRouter

from .views import CallViewSet, ConversationViewSet

router = DefaultRouter()
router.register("conversations", ConversationViewSet, basename="chat-conversation")
router.register("calls", CallViewSet, basename="chat-call")

urlpatterns = router.urls
