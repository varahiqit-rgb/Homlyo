// ============================================================
// HOMLYO - NOTIFICATION API
// ============================================================

import {
  apiGet,
  apiPatch,
} from "./api";


// ============================================================
// GET NOTIFICATIONS
// ============================================================
//
// GET:
// /api/dashboard/notifications/
//
// ============================================================

export const getNotifications = async () => {

  return apiGet(
    "/api/dashboard/notifications/"
  );

};


// ============================================================
// MARK ONE NOTIFICATION AS READ
// ============================================================
//
// Backend URL:
//
// /api/dashboard/notifications/<id>/read/
//
// ============================================================

export const markNotificationAsRead = async (
  notificationId
) => {

  if (!notificationId) {

    throw new Error(
      "Notification ID is required."
    );

  }


  return apiPatch(
    `/api/dashboard/notifications/${notificationId}/read/`
  );

};


// ============================================================
// MARK ALL NOTIFICATIONS AS READ
// ============================================================
//
// Backend:
//
// PATCH /api/dashboard/notifications/read-all/  (POST is also accepted)
//
// ============================================================

export const markAllNotificationsAsRead =
  async () => {

    return apiPatch(
      "/api/dashboard/notifications/read-all/",
      {}
    );

  };