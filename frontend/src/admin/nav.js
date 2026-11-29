import {
  BadgeCheck,
  BarChart3,
  Building2,
  CreditCard,
  Inbox,
  LayoutDashboard,
  Settings,
  Users,
} from "lucide-react";

// Keys are App.jsx page keys; paths mirror them (/admin/users ...).
export const ADMIN_NAV = [
  { key: "admin/dashboard", label: "Overview", icon: LayoutDashboard },
  { key: "admin/users", label: "Users", icon: Users, group: "Manage" },
  { key: "admin/properties", label: "Properties", icon: Building2 },
  { key: "admin/verifications", label: "Verifications", icon: BadgeCheck },
  { key: "admin/payments", label: "Payments", icon: CreditCard, group: "Business" },
  { key: "admin/enquiries", label: "Enquiries", icon: Inbox },
  { key: "admin/reports", label: "Reports", icon: BarChart3 },
  { key: "admin/settings", label: "Settings", icon: Settings, group: "Account" },
];
