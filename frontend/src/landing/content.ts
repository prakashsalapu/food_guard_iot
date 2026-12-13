import {
  Building2,
  HandHeart,
  PackageCheck,
  Search,
  Truck,
  Radio,
} from 'lucide-react';

export const navigation = [
  ['home', 'Home'],
  ['how-it-works', 'How It Works'],
  ['features', 'Features'],
  ['technology', 'Technology'],
  ['impact', 'Our Impact'],
  ['faq', 'FAQ'],
] as const;

export const steps = [
  {
    title: 'Donate food',
    text: 'Publish a surplus lot with its quantity, pickup location, allergens and declared use-by time.',
    Icon: HandHeart,
    screen: 'A little surplus. A new possibility.',
    detail: 'One donation · One full lot',
    status: 'Available for discovery',
  },
  {
    title: 'Discover & reserve',
    text: 'Eligible orphanages find nearby donations and reserve the full lot within their receiving capacity.',
    Icon: Search,
    screen: 'The right connection, closer to home.',
    detail: 'Nearby discovery · Capacity-aware reservation',
    status: 'Reserved for an organization',
  },
  {
    title: 'Claim a delivery',
    text: 'An available, eligible volunteer claims the reserved delivery and coordinates the pickup.',
    Icon: Truck,
    screen: 'Good intentions, put into motion.',
    detail: 'Volunteer assignment · Pickup coordination',
    status: 'Assigned to a volunteer',
  },
  {
    title: 'Collect & transport',
    text: 'The volunteer pairs a registered device, completes the pickup checklist and transports the full lot.',
    Icon: PackageCheck,
    screen: 'Every handover has a clear next step.',
    detail: 'Device pairing · Recorded pickup checklist',
    status: 'In transit',
  },
  {
    title: 'Monitor the journey',
    text: 'Planned: assigned IoT devices send environmental readings to support condition review during transport.',
    Icon: Radio,
    screen: 'More context for a considered decision.',
    detail: 'Planned telemetry · No live readings in this preview',
    status: 'Monitoring integration planned',
  },
  {
    title: 'Review & confirm',
    text: 'The recipient inspects the delivery, then confirms with an OTP when monitoring requirements are met, or records a rejection.',
    Icon: Building2,
    screen: 'A documented outcome. A complete journey.',
    detail: 'Recipient inspection · Full-lot outcome',
    status: 'Delivered or rejected after review',
  },
] as const;

export const previews = [
  {
    role: 'Donor',
    title: 'Give your surplus a next chapter.',
    subtitle:
      'Manage donations and follow each reserved lot through its journey.',
    label: 'Your donations',
    items: [
      'Cooked food · Full lot',
      'Bakery · Full lot',
      'Produce · Full lot',
    ],
    states: ['Available', 'Reserved', 'In delivery'],
  },
  {
    role: 'Orphanage',
    title: 'Discover food. Coordinate with confidence.',
    subtitle:
      'Find nearby lots, reserve within capacity and review incoming deliveries.',
    label: 'Nearby donations',
    items: ['Cooked food · Nearby', 'Bakery · Nearby', 'Produce · Nearby'],
    states: ['Available', 'Available', 'Available'],
  },
  {
    role: 'Volunteer',
    title: 'Turn a little time into meaningful support.',
    subtitle: 'Claim a task, prepare for pickup and coordinate the journey.',
    label: 'Delivery workspace',
    items: ['Delivery task', 'Pickup checklist', 'Device assignment'],
    states: ['Assigned', 'Review required', 'Paired'],
  },
  {
    role: 'Administrator',
    title: 'A clearer view of the whole network.',
    subtitle:
      'Oversee participant approvals, deliveries and registered devices.',
    label: 'Device registry',
    items: ['Registered device', 'Delivery assignment', 'Connectivity'],
    states: ['Enabled', 'Assigned', 'Unavailable'],
  },
] as const;

export const faqs = [
  [
    'What is FoodGuard?',
    'FoodGuard coordinates surplus food donations between donors, eligible orphanages and volunteers. It brings discovery, full-lot reservations, delivery tasks and device management into one platform.',
  ],
  [
    'Who can join the platform?',
    'Individuals and organizations can register as donors, orphanages or volunteers. Email verification and account approval are required for operational access; verification delivery is not yet available. Administrator accounts are provisioned separately.',
  ],
  [
    'Can an organization reserve part of a donation?',
    'Reservations are for the complete donation lot. Receiving capacity is checked in the same unit as the donation, with servings and kilograms kept separate.',
  ],
  [
    'Is live IoT monitoring available?',
    'Device registration and delivery pairing are implemented. Live MQTT telemetry, real-time monitoring updates and automated risk alerts are planned. The public previews use illustrative interfaces and contain no live readings.',
  ],
  [
    'Does monitoring guarantee that food is safe?',
    'No. Environmental readings support risk awareness and human review. They cannot certify food safety or determine whether food is suitable for consumption. Responsible handling and recipient inspection remain essential.',
  ],
  [
    'How is location information handled?',
    'Precise pickup and destination information is restricted to authorized participants. Volunteer location sharing requires consent and is limited to foreground sharing during an active delivery. Public homepage maps are schematic demonstrations.',
  ],
] as const;
