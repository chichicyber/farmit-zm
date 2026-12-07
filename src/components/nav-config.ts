import {
  Home,
  Rabbit,
  Bell,
  Tractor,
  Map,
  HeartPulse,
  Shield,
  BrainCircuit,
  type LucideIcon,
} from 'lucide-react';

export type NavItem = {
  href: string;
  labelKey: string;
  icon: LucideIcon;
};

export type NavGroup = {
  labelKey: string;
  items: NavItem[];
};

/** Sidebar sections, in display order. */
export const navGroups: NavGroup[] = [
  {
    labelKey: 'nav.group.overview',
    items: [{ href: '/dashboard', labelKey: 'nav.dashboard', icon: Home }],
  },
  {
    labelKey: 'nav.group.farm',
    items: [
      { href: '/crops', labelKey: 'nav.cropTracking', icon: Tractor },
      { href: '/animals', labelKey: 'nav.animalTracking', icon: Rabbit },
      { href: '/animals/map', labelKey: 'nav.animalMap', icon: Map },
      { href: '/reminders', labelKey: 'nav.reminders', icon: Bell },
    ],
  },
  {
    labelKey: 'nav.group.tools',
    items: [
      { href: '/farm-doctor', labelKey: 'nav.farmDoctor', icon: HeartPulse },
      { href: '/education', labelKey: 'nav.farmitSmart', icon: BrainCircuit },
    ],
  },
];

export const adminNavItems: NavItem[] = [
  { href: '/admin', labelKey: 'nav.userManagement', icon: Shield },
];

export const allNavItems: NavItem[] = [
  ...navGroups.flatMap((g) => g.items),
  ...adminNavItems,
];

/**
 * The nav item for the current path: the longest matching href wins,
 * so /animals/map highlights "Virtual Fencing" and not "Animal Tracking".
 */
export function activeNavItem(pathname: string): NavItem | undefined {
  return allNavItems
    .filter((item) => pathname === item.href || pathname.startsWith(item.href + '/'))
    .sort((a, b) => b.href.length - a.href.length)[0];
}
