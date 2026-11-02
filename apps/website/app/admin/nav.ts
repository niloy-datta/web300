export type Tab =
  | 'overview' | 'analytics' | 'hero' | 'sections' | 'pagecopy'
  | 'services' | 'trading' | 'value' | 'network' | 'company'
  | 'team' | 'testimonials' | 'partners' | 'careers'
  | 'insights' | 'media'
  | 'settings' | 'history' | 'integrations';

export type NavItem =
{
  id: Tab;
  icon: string;
  label: string;
  /** One plain sentence shown under the page title. */
  hint: string;
  /** Public page that shows this content, so the owner can check the result. */
  site?: string;
};

export type NavGroup =
{ title: string; items: NavItem[] };

/** The whole admin menu lives here. Add or rename a section in one place. */
export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Start',
    items: [
      { id: 'overview', icon: '◈', label: 'Overview', hint: 'See what needs attention and jump to any task.', site: '' },
      { id: 'analytics', icon: '▤', label: 'Visitor Analytics', hint: 'Real visits, locations, pages and actions from people who accepted analytics.' },
    ],
  },
  {
    title: 'Home page',
    items: [
      { id: 'hero', icon: '▣', label: 'Hero & slideshow', hint: 'The big banner, headline and photo slideshow at the top of the home page.', site: '' },
      { id: 'pagecopy', icon: '✎', label: 'Page text', hint: 'Menu labels, process steps, “why choose us” and form headings.', site: '' },
      { id: 'sections', icon: '☷', label: 'Show or hide sections', hint: 'Turn whole sections of the website on or off.', site: '' },
    ],
  },
  {
    title: 'What we offer',
    items: [
      { id: 'services', icon: '◫', label: 'Services', hint: 'The freight and logistics services shown on the website.', site: 'services/' },
      { id: 'value', icon: '✦', label: 'Value-added services', hint: 'Specialist extras such as sourcing, inspection and special freight.', site: 'services/' },
      { id: 'trading', icon: '◇', label: 'Trading products', hint: 'Steel, chemicals and trucks, including the full product list.', site: 'trading-products/' },
      { id: 'network', icon: '◎', label: 'Global coverage', hint: 'How SHL supports shipments around the world.', site: 'coverage/' },
    ],
  },
  {
    title: 'People & trust',
    items: [
      { id: 'company', icon: '⌂', label: 'About the company', hint: 'The company story and key strengths.', site: 'about/' },
      { id: 'team', icon: '♧', label: 'Team members', hint: 'Add, edit, reorder or hide people on the Team page.', site: 'team/' },
      { id: 'testimonials', icon: '❞', label: 'Testimonials', hint: 'Approved customer quotations only.', site: 'testimonials/' },
      { id: 'partners', icon: '◈', label: 'Partners & brands', hint: 'Logos shown in the “trusted by” strip.', site: '' },
      { id: 'careers', icon: '♟', label: 'Careers', hint: 'Open vacancies and the recruitment introduction.', site: 'careers/' },
    ],
  },
  {
    title: 'News & files',
    items: [
      { id: 'insights', icon: '✎', label: 'News & insights', hint: 'Write and publish articles for the Insights page.', site: 'insights/' },
      { id: 'media', icon: '▦', label: 'Photo library', hint: 'Upload photos and copy their path into any photo field.' },
    ],
  },
  {
    title: 'Settings',
    items: [
      { id: 'settings', icon: '⚙', label: 'Brand & contact', hint: 'Company tagline, contact details, social links and search description.', site: 'contact/' },
      { id: 'history', icon: '↺', label: 'Version history', hint: 'Go back to an earlier version of the website.' },
      { id: 'integrations', icon: '?', label: 'Help & publishing', hint: 'How publishing works and where customer enquiries go.' },
    ],
  },
];

export const TABS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);
