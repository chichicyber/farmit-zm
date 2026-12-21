'use client';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SidebarMenu, SidebarMenuItem, SidebarMenuButton, useSidebar } from '@/components/ui/sidebar';
import { useAuth as useAppAuth } from '@/hooks/use-auth';
import { ChevronsUpDown, LogOut, User as UserIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useFirestore, useDoc, useMemoFirebase, useAuth } from '@/firebase';
import { doc } from 'firebase/firestore';
import { USERS } from '@/lib/schema';
import { useLanguage } from '@/contexts/language-context';

type UserProfile = {
  firstName: string;
  lastName: string;
  email: string;
  role: string;
};

/**
 * Account menu. `card` (sidebar footer) shows avatar, name and email;
 * `avatar` (mobile header) shows just the avatar.
 */
export function UserNav({ variant = 'card' }: { variant?: 'card' | 'avatar' }) {
  const { t } = useLanguage();
  const { user, logout } = useAppAuth();
  const auth = useAuth();
  const router = useRouter();
  const firestore = useFirestore();
  const { isMobile } = useSidebar();

  const userProfileRef = useMemoFirebase(() => {
    if (!auth.currentUser?.uid || !firestore) return null;
    return doc(firestore, USERS, auth.currentUser.uid);
  }, [auth.currentUser?.uid, firestore]);

  const { data: userProfile } = useDoc<UserProfile>(userProfileRef);

  const handleLogout = async () => {
    await logout();
    router.push('/login');
  };

  const displayName =
    userProfile?.firstName
      ? `${userProfile.firstName} ${userProfile.lastName ?? ''}`.trim()
      : user?.displayName ?? t('roles.user');

  const initials = userProfile?.firstName
    ? `${userProfile.firstName[0]}${userProfile.lastName?.[0] ?? ''}`.toUpperCase()
    : user?.email?.[0]?.toUpperCase();

  const roleLabel = userProfile?.role ? t(`roles.${userProfile.role}`) : null;

  const avatar = (size: string) => (
    <Avatar className={`${size} ring-2 ring-primary/15`}>
      <AvatarImage src={user?.photoURL ?? ''} alt={displayName} />
      <AvatarFallback className="bg-primary/10 font-semibold text-primary">
        {initials ?? <UserIcon className="h-4 w-4" />}
      </AvatarFallback>
    </Avatar>
  );

  const menu = (
    <DropdownMenuContent
      className="w-60 rounded-xl"
      side={variant === 'card' && !isMobile ? 'right' : 'bottom'}
      align="end"
      sideOffset={8}
    >
      <DropdownMenuLabel className="font-normal">
        <div className="flex items-center gap-3">
          {avatar('h-9 w-9')}
          <div className="flex min-w-0 flex-col">
            <p className="truncate text-sm font-semibold">{displayName}</p>
            <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
          </div>
        </div>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem>
          <UserIcon className="mr-2 h-4 w-4" />
          <span>{t('userNav.profile')}</span>
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        onClick={handleLogout}
        className="text-destructive focus:bg-destructive/10 focus:text-destructive"
      >
        <LogOut className="mr-2 h-4 w-4" />
        <span>{t('userNav.logOut')}</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  );

  if (variant === 'avatar') {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-10 w-10 rounded-full p-0">
            {avatar('h-9 w-9')}
            <span className="sr-only">{displayName}</span>
          </Button>
        </DropdownMenuTrigger>
        {menu}
      </DropdownMenu>
    );
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              tooltip={displayName}
              className="rounded-xl border border-sidebar-border/70 bg-background/60 data-[state=open]:bg-sidebar-accent group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:bg-transparent"
            >
              {avatar('h-8 w-8')}
              <div className="grid min-w-0 flex-1 text-left leading-tight">
                <span className="truncate text-sm font-semibold">{displayName}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {roleLabel ?? user?.email}
                </span>
              </div>
              <ChevronsUpDown className="ml-auto h-4 w-4 text-muted-foreground" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          {menu}
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
