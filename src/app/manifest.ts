import type { MetadataRoute } from 'next';

/** Web app manifest: lets the site install to the home screen and open full-screen like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Farmit-ZM',
    short_name: 'Farmit',
    description: 'Your digital farming companion for Zambia.',
    start_url: '/dashboard',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#F5F5DB',
    theme_color: '#F5F5DB',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  };
}
