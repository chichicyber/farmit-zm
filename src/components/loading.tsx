'use client';

/**
 * Shared loading indicators, so every wait in the app looks and feels the same:
 *   - <AIThinking>     while Farm Doctor / Farmit Smart prepare an answer
 *   - <VoiceStatus>    while recording or transcribing a voice question
 *   - <TypingDots>     small inline "working" dots
 *   - <PageSkeleton>   placeholder layout while a page's data loads
 */

import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { useLanguage } from '@/contexts/language-context';
import { cn } from '@/lib/utils';

export function TypingDots({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn('inline-flex items-center gap-1', className)}>
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          className="h-1.5 w-1.5 animate-dot-bounce rounded-full bg-current"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  );
}

/** Thin bar sliding across, for waits with no known length. */
export function IndeterminateBar({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('h-1 w-full overflow-hidden rounded-full bg-primary/10', className)}>
      <div className="h-full w-full origin-left animate-progress-slide rounded-full bg-gradient-to-r from-primary to-accent" />
    </div>
  );
}

/**
 * The answer card's loading state: a glowing AI badge, a status line that moves through
 * the steps of the work, a progress bar and placeholder lines where the answer will appear.
 * Free models can take 10–30 s, so after a while it says so instead of looking stuck.
 */
export function AIThinking({ withPhoto = false, className }: { withPhoto?: boolean; className?: string }) {
  const { t } = useLanguage();
  const steps = withPhoto
    ? ['loading.ai.photo1', 'loading.ai.photo2', 'loading.ai.write']
    : ['loading.ai.text1', 'loading.ai.text2', 'loading.ai.write'];
  const [step, setStep] = useState(0);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timers = [
      setTimeout(() => setStep(1), 2500),
      setTimeout(() => setStep(2), 6000),
      setTimeout(() => setSlow(true), 15000),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);

  const message = slow ? t('loading.ai.slow') : t(steps[step]);

  return (
    <div role="status" aria-live="polite" className={cn('space-y-5', className)}>
      <div className="flex items-center gap-3">
        <span className="relative flex h-10 w-10 shrink-0 items-center justify-center">
          <span className="absolute inset-0 animate-ping-soft rounded-full bg-primary/30" />
          <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-primary to-accent text-primary-foreground shadow-lift">
            <Sparkles className="h-5 w-5 animate-pulse" />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          {/* Keyed so each new step fades in */}
          <p key={message} className="flex items-center gap-2 text-sm font-medium text-foreground animate-in fade-in-0 slide-in-from-bottom-1 duration-300">
            <span className="truncate">{message}</span>
            <TypingDots className="text-primary" />
          </p>
          <IndeterminateBar className="mt-2" />
        </div>
      </div>
      <div className="space-y-3">
        <Skeleton className="h-5 w-2/5" />
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-11/12" />
        <Skeleton className="h-3.5 w-4/5" />
        <Skeleton className="mt-5 h-5 w-1/3" />
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-3/4" />
      </div>
    </div>
  );
}

/** Banner under the question box while the mic is on or the recording is being transcribed. */
export function VoiceStatus({ recording, transcribing }: { recording: boolean; transcribing: boolean }) {
  const { t } = useLanguage();
  if (!recording && !transcribing) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex items-center gap-3 rounded-xl border px-3 py-2.5 text-sm animate-in fade-in-0 slide-in-from-top-1 duration-200',
        recording ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-primary/20 bg-primary/5 text-primary'
      )}
    >
      {recording ? (
        <span aria-hidden className="flex h-5 items-center gap-[3px]">
          {[0, 200, 400, 100, 300].map((delay, i) => (
            <span
              key={i}
              className="h-full w-[3px] origin-center animate-voice-bar rounded-full bg-current"
              style={{ animationDelay: `${delay}ms` }}
            />
          ))}
        </span>
      ) : (
        <TypingDots />
      )}
      <span className="font-medium">{recording ? t('loading.listening') : t('loading.transcribing')}</span>
    </div>
  );
}

/** Generic page placeholder: title, a row of stat cards and a content block. */
export function PageSkeleton() {
  const { t } = useLanguage();
  return (
    <div role="status" aria-label={t('loading.page')} className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Skeleton className="h-12 w-12 rounded-xl" />
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-64 max-w-[60vw]" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-3 rounded-xl border bg-card p-5 shadow-soft">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-8 w-16" />
          </div>
        ))}
      </div>
      <div className="space-y-3 rounded-xl border bg-card p-5 shadow-soft">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-[220px] w-full" />
      </div>
    </div>
  );
}
