'use client';

import dynamic from 'next/dynamic';
import { Skeleton } from '@/components/ui/skeleton';

// Leaflet needs the browser's window, so the map only renders on the client.
const AnimalMap = dynamic(() => import('@/components/animal-map'), {
  ssr: false,
  loading: () => (
    <div className="flex flex-col gap-6">
      <div className="space-y-2">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-5 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 lg:order-2">
          <Skeleton className="h-[60vh] lg:h-[72vh] w-full" />
        </div>
        <div className="flex flex-col gap-6 lg:order-1">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
      </div>
    </div>
  ),
});

export default function AnimalMapPage() {
  return <AnimalMap />;
}
