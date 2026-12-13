import {
  Activity,
  Bell,
  Box,
  ChartNoAxesCombined,
  ClipboardList,
  Gauge,
  HandHeart,
  History,
  LayoutDashboard,
  MapPin,
  PackageCheck,
  Radio,
  Recycle,
  ShieldCheck,
  Truck,
  Users,
  Utensils,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '../auth/contracts';
export type NavigationItem = {
  label: string;
  slug: string;
  icon: LucideIcon;
  description: string;
};
const item = (
  label: string,
  slug: string,
  icon: LucideIcon,
  description: string,
): NavigationItem => ({ label, slug, icon, description });
export const navigation: Record<Role, NavigationItem[]> = {
  ADMIN: [
    item(
      'User management',
      'users',
      Users,
      'Manage participant accounts and approvals.',
    ),
    item(
      'Account verifications',
      'verifications',
      ShieldCheck,
      'Review account verification status.',
    ),
    item(
      'Donations',
      'donations',
      HandHeart,
      'View donation activity and statistics.',
    ),
    item(
      'Deliveries',
      'deliveries',
      Truck,
      'Review delivery activity and statistics.',
    ),
    item(
      'Device registry',
      'devices',
      Radio,
      'Manage device availability and review assignment history.',
    ),
    item(
      'Risk alerts',
      'alerts',
      Activity,
      'Review alerts and required follow-up.',
    ),
    item(
      'Waste management',
      'waste',
      Recycle,
      'Review recorded waste and outcomes.',
    ),
    item(
      'Distribution analytics',
      'analytics',
      ChartNoAxesCombined,
      'Explore distribution by unit.',
    ),
    item(
      'System activity',
      'activity',
      ClipboardList,
      'Review operational activity.',
    ),
  ],
  DONOR: [
    item(
      'Incoming food requests',
      'requests',
      ClipboardList,
      'Review allocations for your food lots.',
    ),
    item(
      'Create donation',
      'create-donation',
      HandHeart,
      'Create a food donation.',
    ),
    item(
      'My donations',
      'donations',
      Box,
      'Manage your donations and active listings.',
    ),
    item(
      'Delivery tracking',
      'deliveries',
      Truck,
      'Follow assigned deliveries.',
    ),
    item(
      'Donation history',
      'history',
      History,
      'Review previous donation outcomes.',
    ),
    item('Notifications', 'notifications', Bell, 'View account notifications.'),
  ],
  ORPHANAGE: [
    item(
      'Allocated donations',
      'allocated',
      PackageCheck,
      'View your active reservations.',
    ),
    item('Nearby food', 'nearby', MapPin, 'Discover eligible food nearby.'),
    item(
      'Food requests',
      'requests',
      ClipboardList,
      'Review your food requests.',
    ),
    item(
      'Incoming deliveries',
      'deliveries',
      Truck,
      'Follow incoming deliveries.',
    ),
    item(
      'Received donations',
      'received',
      PackageCheck,
      'Review received donations.',
    ),
    item(
      'Donation history',
      'history',
      History,
      'Review your donation history.',
    ),
    item('Notifications', 'notifications', Bell, 'View account notifications.'),
  ],
  VOLUNTEER: [
    item(
      'Available tasks',
      'tasks',
      ClipboardList,
      'Find delivery tasks when available.',
    ),
    item(
      'Active delivery',
      'delivery',
      Truck,
      'View delivery progress and custody.',
    ),
    item(
      'Device monitoring',
      'monitoring',
      Gauge,
      'View assigned device readings and alerts.',
    ),
    item(
      'Delivery history',
      'history',
      History,
      'Review your completed deliveries.',
    ),
    item('Notifications', 'notifications', Bell, 'View account notifications.'),
  ],
};
export const overviewIcon = LayoutDashboard;
export const mealIcon = Utensils;
export function itemPath(role: Role, slug: string) {
  return `/${role.toLowerCase()}/${slug}`;
}
