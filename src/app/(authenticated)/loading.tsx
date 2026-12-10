import { PageSkeleton } from '@/components/loading';

/** Shown inside the app frame while the next page's code downloads (slow mobile networks). */
export default function Loading() {
  return <PageSkeleton />;
}
