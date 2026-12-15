import {
  Box,
  ClipboardList,
  CircleAlert,
  Gauge,
  HandHeart,
  History,
  LayoutDashboard,
  MapPin,
  PackageCheck,
  Radio,
  Truck,
  Users,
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
      'Manage participant accounts and suspensions.',
    ),
    item('Food donations', 'donations', HandHeart, 'Inspect all donated food lots.'),
    item('Food requests', 'requests', ClipboardList, 'Review reservations and allocation.'),
    item('Volunteers', 'volunteers', Users, 'Find registered volunteers.'),
    item('Deliveries', 'deliveries', Truck, 'Follow delivery lifecycle and custody.'),
    item('Notifications', 'notifications', Gauge, 'View your administrative inbox.'),
    item('Monitoring and alerts', 'monitoring', CircleAlert, 'Telemetry and incident monitoring will be available with IoT integration.'),
    item('Settings', 'settings', Users, 'Review account settings and profile.'),
    item(
      'IoT devices',
      'devices',
      Radio,
      'Manage device availability and review assignment history.',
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
  ],
};
export const overviewIcon = LayoutDashboard;
export function itemPath(role: Role, slug: string) {
  return `/${role.toLowerCase()}/${slug}`;
}
