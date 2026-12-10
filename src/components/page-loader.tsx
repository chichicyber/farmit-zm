'use client';

import { Sprout } from 'lucide-react';
import { useLanguage } from '@/contexts/language-context';
import { IndeterminateBar } from '@/components/loading';

/** Full-screen splash shown while sign-in resolves, styled like a native app's launch screen. */
export function PageLoader() {
  const { t } = useLanguage();
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[100dvh] w-full flex-col items-center justify-center gap-6 bg-background px-6 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]"
    >
      <div className="relative flex h-24 w-24 items-center justify-center animate-in fade-in-0 zoom-in-90 duration-500">
        <span className="absolute inset-0 animate-ping-soft rounded-[28px] bg-primary/25" />
        <span className="relative flex h-24 w-24 items-center justify-center rounded-[28px] bg-gradient-to-br from-primary to-[hsl(124_43%_28%)] text-primary-foreground shadow-lift">
          <Sprout className="h-12 w-12" strokeWidth={2.2} />
        </span>
      </div>
      <div className="flex flex-col items-center gap-1 animate-in fade-in-0 slide-in-from-bottom-2 duration-700">
        <p className="font-headline text-2xl font-bold tracking-tight text-foreground">{t('app.name')}</p>
        <p className="text-sm text-muted-foreground">{t('loading.app')}</p>
      </div>
      <IndeterminateBar className="w-40" />
    </div>
  );
}
