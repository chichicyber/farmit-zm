'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Tractor, HeartPulse, Rabbit, LayoutGrid, type LucideIcon } from 'lucide-react';
import { useSidebar } from '@/components/ui/sidebar';
import { useLanguage } from '@/contexts/language-context';
import { activeNavItem } from '@/components/nav-config';
import { cn } from '@/lib/utils';

const tabs: { href: string; labelKey: string; icon: LucideIcon }[] = [
  { href: '/dashboard', labelKey: 'nav.home', icon: Home },
  { href: '/crops', labelKey: 'nav.tab.crops', icon: Tractor },
  { href: '/farm-doctor', labelKey: 'nav.farmDoctor', icon: HeartPulse },
  { href: '/animals', labelKey: 'nav.tab.animals', icon: Rabbit },
];

/** Native-style bottom tab bar, shown on phones only. "More" opens the full menu. */
export function MobileTabBar() {
  const pathname = usePathname();
  const { t } = useLanguage();
  const { openMobile, setOpenMobile } = useSidebar();
  const activeHref = activeNavItem(pathname)?.href;

  return (
    <nav
      aria-label="Main"
      className="native-chrome fixed inset-x-0 bottom-0 z-30 border-t border-border/70 bg-card/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl supports-[backdrop-filter]:bg-card/70 md:hidden"
    >
      <ul className="mx-auto grid h-16 max-w-md grid-cols-5 items-stretch px-1">
        {tabs.map((tab) => {
          const active = activeHref === tab.href;
          const isDoctor = tab.href === '/farm-doctor';
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors active:scale-95',
                  active ? 'text-primary' : 'text-muted-foreground'
                )}
              >
                {isDoctor ? (
                  // Raised centre action, like a native FAB
                  <span
                    className={cn(
                      '-mt-6 mb-0.5 flex h-12 w-12 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow-lift ring-4 ring-background transition-transform',
                      active && 'scale-105'
                    )}
                  >
                    <tab.icon className="h-6 w-6" />
                  </span>
                ) : (
                  <span
                    className={cn(
                      'flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-200',
                      active && 'bg-primary/10'
                    )}
                  >
                    <tab.icon className={cn('h-5 w-5', active && 'stroke-[2.5]')} />
                  </span>
                )}
                <span className="max-w-full truncate px-1">{t(tab.labelKey)}</span>
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={() => setOpenMobile(!openMobile)}
            aria-expanded={openMobile}
            className={cn(
              'flex h-full w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors active:scale-95',
              openMobile ? 'text-primary' : 'text-muted-foreground'
            )}
          >
            <span
              className={cn(
                'flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-200',
                openMobile && 'bg-primary/10'
              )}
            >
              <LayoutGrid className="h-5 w-5" />
            </span>
            <span>{t('nav.more')}</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}
