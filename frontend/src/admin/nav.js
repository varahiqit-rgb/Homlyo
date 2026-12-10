import {
  BadgeCheck,
  Briefcase,
  Flag,
  PhoneCall,
  BarChart3,
  Building2,
  CreditCard,
  Inbox,
  MessagesSquare,
  MessageSquareText,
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
  { key: "admin/professionals", label: "Agents & builders", icon: Briefcase },
  { key: "admin/listing-reports", label: "Listing reports", icon: Flag },
  { key: "admin/payments", label: "Payments", icon: CreditCard, group: "Business" },
  { key: "admin/enquiries", label: "Website enquiries", icon: Inbox },
  { key: "admin/listing-enquiries", label: "Listing enquiries", icon: MessageSquareText },
  { key: "admin/chat", label: "Support chat", icon: MessagesSquare, badge: "chat", group: "Support" },
  { key: "admin/callbacks", label: "Callback requests", icon: PhoneCall },
  { key: "admin/reports", label: "Reports", icon: BarChart3 },
  { key: "admin/settings", label: "Settings", icon: Settings, group: "Account" },
];
