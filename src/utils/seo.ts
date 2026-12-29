import type { Language, PublicPage, SaasPlan } from '../types';

export interface PageSeoMeta {
  title: string;
  description: string;
  breadcrumbLabel: string;
  hash: string;
}

const SITE_NAME = 'MyClass';
const DEFAULT_DESCRIPTION =
  'Manage tuition cards, QR attendance, LKR fees, day passes, student ID cards, POS receipts, and parent alerts with MyClass for Sri Lankan tuition centres.';

export const PUBLIC_PAGE_SEO: Record<PublicPage, PageSeoMeta> = {
  home: {
    title: 'MyClass — Tuition Card, QR Attendance & Class Management',
    description: DEFAULT_DESCRIPTION,
    breadcrumbLabel: 'Home',
    hash: '',
  },
  features: {
    title: 'Tuition Card Marking, Attendance & Fee Features | MyClass',
    description:
      'Explore 20+ tuition tools: QR tuition card scanning, card marker mode, day passes, LKR fee tracking, POS thermal receipts, lecturer payouts, exams, and LMS.',
    breadcrumbLabel: 'Features',
    hash: '#features',
  },
  solutions: {
    title: 'Smart QR Tuition Cards & Permanent Student IDs | MyClass',
    description:
      'Issue permanent QR, barcode, and RFID student tuition cards with no expiry. Mark attendance in seconds from any smartphone and handle per-class day passes.',
    breadcrumbLabel: 'Smart Cards',
    hash: '#solutions',
  },
  pricing: {
    title: 'Affordable Tuition Software Plans in LKR | MyClass',
    description:
      'Compare MyClass monthly and annual LKR subscription plans for Sri Lankan tutors and tuition centres. Transparent student, class, and teacher quotas.',
    breadcrumbLabel: 'Pricing',
    hash: '#pricing',
  },
  'how-it-works': {
    title: 'How Tuition Card Marking & Fee Tracking Works | MyClass',
    description:
      'Launch your tuition centre in minutes: register your institute, print QR student ID cards, mark tuition cards at the gate, and track daily LKR collections.',
    breadcrumbLabel: 'How It Works',
    hash: '#how-it-works',
  },
  about: {
    title: 'About MyClass — Built for Sri Lankan Tuition Centres',
    description:
      'Learn how MyClass helps Sri Lankan tutors, card markers, and academies run fast QR tuition card marking, reliable LKR billing, and multilingual parent portals.',
    breadcrumbLabel: 'About',
    hash: '#about',
  },
  contact: {
    title: 'Contact MyClass Support — Sri Lanka Tuition Software',
    description:
      'Contact the MyClass team for tuition card setup, QR attendance onboarding, custom academy plans, and WhatsApp or phone support across Sri Lanka.',
    breadcrumbLabel: 'Contact',
    hash: '#contact',
  },
  faq: {
    title: 'Tuition Card & QR Attendance FAQ | MyClass Sri Lanka',
    description:
      'Get answers about tuition card marking, permanent QR student ID cards, day passes, smartphone scanning, POS thermal receipts, and Sinhala/Tamil/English support.',
    breadcrumbLabel: 'FAQ',
    hash: '#faq',
  },
  privacy: {
    title: 'Privacy Policy | MyClass',
    description:
      'Read how MyClass protects student, parent, teacher, and tuition centre data with tenant isolation and non-PII QR tuition card tokens.',
    breadcrumbLabel: 'Privacy',
    hash: '#privacy',
  },
  terms: {
    title: 'Terms of Service | MyClass',
    description:
      'Review the terms of service governing MyClass tuition management, student ID cards, subscriptions, and academy accounts in Sri Lanka.',
    breadcrumbLabel: 'Terms',
    hash: '#terms',
  },
  'request-demo': {
    title: 'Request a Tuition Card & System Demo | MyClass',
    description:
      'Book a guided MyClass walkthrough covering QR tuition card marking, day passes, fee collection, student ID printing, and teacher dashboards.',
    breadcrumbLabel: 'Request Demo',
    hash: '#request-demo',
  },
};

function upsertMeta(selector: string, attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel: string, href: string): void {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function applyRobotsMeta(indexable: boolean): void {
  if (typeof document === 'undefined') return;
  const content = indexable
    ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
    : 'noindex, nofollow';
  upsertMeta('meta[name="robots"]', 'name', 'robots', content);
  upsertMeta('meta[name="googlebot"]', 'name', 'googlebot', content);
}

export function applyPublicPageSeo(params: {
  page: PublicPage;
  language: Language;
  plans: SaasPlan[];
  faqs: Array<{ q: string; a: string }>;
}): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const meta = PUBLIC_PAGE_SEO[params.page] || PUBLIC_PAGE_SEO.home;
  const origin = window.location.origin;
  const basePath = window.location.pathname || '/';
  const canonicalUrl = `${origin}${basePath}${meta.hash}`;
  const ogImageUrl = `${origin}/og-image.jpg`;

  document.documentElement.lang = params.language === 'si' ? 'si' : params.language === 'ta' ? 'ta' : 'en';
  document.title = meta.title;

  upsertMeta('meta[name="description"]', 'name', 'description', meta.description);
  upsertMeta('meta[property="og:title"]', 'property', 'og:title', meta.title);
  upsertMeta('meta[property="og:description"]', 'property', 'og:description', meta.description);
  upsertMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
  upsertMeta('meta[property="og:image"]', 'property', 'og:image', ogImageUrl);
  upsertMeta('meta[property="og:site_name"]', 'property', 'og:site_name', SITE_NAME);
  upsertMeta('meta[name="twitter:card"]', 'name', 'twitter:card', 'summary_large_image');
  upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', meta.title);
  upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', meta.description);
  upsertMeta('meta[name="twitter:image"]', 'name', 'twitter:image', ogImageUrl);
  upsertLink('canonical', canonicalUrl);
  applyRobotsMeta(true);

  const publicPlans = params.plans.filter((p) => p.active !== false);
  const offers = publicPlans.map((plan) => ({
    '@type': 'Offer',
    name: plan.name,
    description: plan.audience || `${plan.name} tuition management plan`,
    price: String(Math.max(0, Number(plan.monthlyPriceValue) || 0)),
    priceCurrency: 'LKR',
    availability: 'https://schema.org/InStock',
    url: `${origin}${basePath}#pricing`,
  }));

  const graph: Array<Record<string, unknown>> = [
    {
      '@type': 'Organization',
      name: SITE_NAME,
      url: origin,
      logo: ogImageUrl,
      areaServed: { '@type': 'Country', name: 'Sri Lanka' },
      knowsLanguage: ['en', 'si', 'ta'],
    },
    {
      '@type': 'WebSite',
      name: SITE_NAME,
      alternateName: 'MyClass Tuition Card & Class Management',
      url: origin,
      inLanguage: ['en', 'si', 'ta'],
    },
    {
      '@type': 'SoftwareApplication',
      name: SITE_NAME,
      url: canonicalUrl,
      image: ogImageUrl,
      applicationCategory: 'EducationalApplication',
      operatingSystem: 'All',
      inLanguage: ['en', 'si', 'ta'],
      description: meta.description,
      featureList: [
        'Tuition Card Marking & QR Attendance Scanner',
        'Permanent Student ID Cards with No Expiry',
        'Per-Class Day Pass Activation',
        'Monthly & Partial LKR Fee Collection',
        '58mm, 80mm Thermal & A4 POS Receipts',
        'Lecturer Commission Payouts & Analytics',
        'Sinhala, Tamil & English Parent & Student Portals',
      ],
      ...(offers.length > 0 ? { offers } : {}),
    },
    {
      '@type': 'FAQPage',
      mainEntity: params.faqs.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.a,
        },
      })),
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: `${origin}${basePath}`,
        },
        ...(params.page !== 'home'
          ? [
              {
                '@type': 'ListItem',
                position: 2,
                name: meta.breadcrumbLabel,
                item: canonicalUrl,
              },
            ]
          : []),
      ],
    },
  ];

  const scriptId = 'myclass-dynamic-ld-json';
  let script = document.getElementById(scriptId) as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = scriptId;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': graph,
  });
}
