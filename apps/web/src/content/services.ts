/** What the services' own pages said on the date below. Check them again before changing it. */
export const SERVICES_CHECKED = '2026-12-23';

export const SERVICES = [
  {
    name: 'Sealhand',
    largest: '25 MB, or 50 MB with a free account',
    kept: '24 hours, or 7 days with an account',
    source: null,
  },
  {
    name: 'Wormhole',
    largest: '5 GB. Larger files go straight from browser to browser',
    kept: '24 hours',
    source: 'https://wormhole.app/faq',
  },
  {
    name: 'Bitwarden Send',
    largest: 'Files need a paid plan, then 500 MB',
    kept: 'Up to 31 days',
    source: 'https://bitwarden.com/help/about-send/',
  },
  {
    name: 'Proton Drive',
    largest: 'Any size within 5 GB of free storage',
    kept: 'Until you stop sharing, or a date you set',
    source: 'https://proton.me/drive/file-sharing',
  },
] as const;
