'use client';

import Link from 'next/link';
import { Logo } from '@/components/logo';
import { UserNav } from '@/components/user-nav';
import {
  SidebarProvider,
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarInset,
  SidebarFooter,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { useAuth as useAppAuth } from '@/hooks/use-auth';
import { ChevronRight, PanelLeft } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useFirestore, useDoc, useMemoFirebase, useAuth } from '@/firebase';
import { doc } from 'firebase/firestore';
import { USERS } from '@/lib/schema';
import { FcmHandler } from '@/components/fcm-handler';
import { useLanguage } from '@/contexts/language-context';
import { LanguageSwitcher } from '@/components/language-switcher';
import { PageLoader } from '@/components/page-loader';
import { MobileTabBar } from '@/components/mobile-tab-bar';
import { RouteProgress } from '@/components/route-progress';
import { navGroups, adminNavItems, activeNavItem, type NavItem } from '@/components/nav-config';

type UserProfile = {
  role: string;
};

function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  const { t } = useLanguage();
  const label = t(item.labelKey);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={active}
        tooltip={label}
        className="nav-pill group/nav h-11 rounded-xl px-1.5 md:h-11"
      >
        <Link href={item.href} aria-current={active ? 'page' : undefined}>
          {/* Icon sits in its own rounded tile; it turns translucent white on the active pill */}
          <span aria-hidden className="nav-pill-icon">
            <item.icon className="h-[18px] w-[18px]" />
          </span>
          <span className="flex-1 truncate">{label}</span>
          {/* Small glowing dot marks the current page */}
          <span
            aria-hidden
            className={`mr-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sidebar-primary-foreground shadow-[0_0_8px_hsl(var(--sidebar-primary-foreground)/0.9)] transition-all duration-300 group-data-[collapsible=icon]:hidden ${
              active ? 'scale-100 opacity-100' : 'scale-0 opacity-0'
            }`}
          />
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function AuthenticatedLayoutContent({ children }: { children: React.ReactNode }) {
  const { t } = useLanguage();
  const pathname = usePathname();
  const { setOpenMobile, toggleSidebar } = useSidebar();
  const auth = useAuth();
  const firestore = useFirestore();

  const userProfileRef = useMemoFirebase(() => {
    if (!auth.currentUser?.uid || !firestore) return null;
    return doc(firestore, USERS, auth.currentUser.uid);
  }, [auth.currentUser?.uid, firestore]);

  const { data: userProfile } = useDoc<UserProfile>(userProfileRef);

  // Close the mobile menu after navigating
  useEffect(() => {
    setOpenMobile(false);
  }, [pathname, setOpenMobile]);

  const isAdmin = userProfile?.role === 'admin' || auth.currentUser?.email === 'henrychemba@gmail.com';
  const current = activeNavItem(pathname);

  return (
    <>
      <RouteProgress />
      <Sidebar variant="floating" collapsible="icon" className="native-chrome">
        <SidebarHeader className="px-3 pb-2 pt-4 group-data-[collapsible=icon]:px-1">
          <Logo />
        </SidebarHeader>
        <SidebarContent className="gap-0 px-1">
          {navGroups.map((group) => (
            <SidebarGroup key={group.labelKey}>
              <SidebarGroupLabel>{t(group.labelKey)}</SidebarGroupLabel>
              <SidebarMenu>
                {group.items.map((item) => (
                  <NavLink key={item.href} item={item} active={current?.href === item.href} />
                ))}
              </SidebarMenu>
            </SidebarGroup>
          ))}
          {isAdmin && (
            <SidebarGroup>
              <SidebarGroupLabel>{t('nav.admin')}</SidebarGroupLabel>
              <SidebarMenu>
                {adminNavItems.map((item) => (
                  <NavLink key={item.href} item={item} active={current?.href === item.href} />
                ))}
              </SidebarMenu>
            </SidebarGroup>
          )}
        </SidebarContent>
        <SidebarFooter className="p-3 group-data-[collapsible=icon]:p-2">
          <UserNav variant="card" />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset className="bg-transparent">
        <header className="native-chrome sticky top-0 z-20 border-b border-border/60 bg-card/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl supports-[backdrop-filter]:bg-card/65">
          <div className="flex h-14 items-center gap-2 px-4 sm:px-6">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleSidebar}
              className="hidden h-9 w-9 text-muted-foreground md:inline-flex"
            >
              <PanelLeft className="h-5 w-5" />
              <span className="sr-only">Toggle menu</span>
            </Button>
            {/* On phones the header carries the logo; on desktop, the page title */}
            <Logo className="md:hidden [&_h1]:text-lg" />
            {current && (
              <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm md:flex">
                <span className="text-muted-foreground">{t('app.name')}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                <span className="truncate font-medium text-foreground">{t(current.labelKey)}</span>
              </nav>
            )}
            <div className="ml-auto flex items-center gap-1">
              <LanguageSwitcher />
              <div className="md:hidden">
                <UserNav variant="avatar" />
              </div>
            </div>
          </div>
        </header>
        {/* Bottom padding leaves room for the mobile tab bar and the home indicator */}
        <div className="flex-1 p-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:p-6 sm:pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-8 lg:p-8">
          {/* Keyed by route so each page fades in on navigation */}
          <div
            key={pathname}
            className="mx-auto w-full max-w-7xl animate-in fade-in-0 slide-in-from-bottom-2 duration-300"
          >
            {children}
          </div>
        </div>
      </SidebarInset>
      <MobileTabBar />
    </>
  );
}

export default function AuthenticatedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, loading } = useAppAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [user, loading, router]);

  if (loading || !user) {
    return <PageLoader />;
  }

  return (
    <SidebarProvider>
      <AuthenticatedLayoutContent>{children}</AuthenticatedLayoutContent>
      <FcmHandler />
    </SidebarProvider>
  );
}
