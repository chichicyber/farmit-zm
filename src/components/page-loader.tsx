import { Sprout } from 'lucide-react';

/** Full-screen loading state shown while auth resolves. */
export function PageLoader() {
  return (
    <div className="flex h-screen w-full items-center justify-center bg-background">
      <div className="relative flex h-20 w-20 items-center justify-center">
        <div className="absolute inset-0 animate-spin rounded-full border-4 border-primary/15 border-t-primary" />
        <Sprout className="h-8 w-8 animate-pulse text-primary" />
      </div>
    </div>
  );
}
