import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';

export interface HostedSiteFile {
  path: string;
  language: 'html' | 'css' | 'javascript' | 'json' | 'text';
  content: string;
}

export interface HostedSiteRecord {
  slug: string;
  title: string;
  description: string;
  customDomain?: string;
  siteType?: string;
  files: HostedSiteFile[];
  updatedAt: string;
}

const CACHE_FILE = '/tmp/luna-published-sites.json';
const sitesBySlug = new Map<string, HostedSiteRecord>();
const slugByDomain = new Map<string, string>();

function loadDiskCache(): void {
  try {
    if (!fs.existsSync(CACHE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf-8')) as Record<string, HostedSiteRecord>;
    for (const [slug, site] of Object.entries(raw)) {
      if (site && Array.isArray(site.files)) {
        sitesBySlug.set(slug, site);
        if (site.customDomain) {
          slugByDomain.set(site.customDomain.toLowerCase(), slug);
        }
      }
    }
  } catch {
    // Ignore corrupt temp cache
  }
}

function persistDiskCache(): void {
  try {
    const obj: Record<string, HostedSiteRecord> = {};
    for (const [slug, site] of sitesBySlug.entries()) {
      obj[slug] = site;
    }
    fs.writeFileSync(CACHE_FILE, JSON.stringify(obj), 'utf-8');
  } catch {
    // Ignore disk write issues
  }
}

loadDiskCache();

export function normalizeSiteSlug(raw: string): string {
  const cleaned = (raw || '')
    .toLowerCase()
    .replace(/\.com$/i, '-com')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (cleaned.length >= 3) return cleaned;
  return `luna-site-${Date.now().toString(36).slice(-4)}`;
}

export function isValidSiteSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(slug);
}

export function normalizeCustomDomain(raw: string): string {
  const cleaned = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .slice(0, 120);
  if (!cleaned) return '';
  if (!cleaned.includes('.')) {
    const label = cleaned.replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    return label ? `${label}.com` : '';
  }
  return cleaned;
}

export function isValidDomainName(domain: string): boolean {
  return /^[a-z0-9][a-z0-9.-]{1,116}\.[a-z]{2,12}$/.test(domain);
}

export function upsertHostedSiteCache(site: HostedSiteRecord): HostedSiteRecord {
  const cleanSlug = normalizeSiteSlug(site.slug);
  const cleanDomain = site.customDomain ? normalizeCustomDomain(site.customDomain) : '';
  const safeFiles: HostedSiteFile[] = (site.files || []).slice(0, 16).map((f) => ({
    path: String(f.path || 'index.html').replace(/^\/+/, '').replace(/\.\./g, '').slice(0, 120),
    language: f.language || 'html',
    content: String(f.content || '').slice(0, 180000),
  }));

  const existing = sitesBySlug.get(cleanSlug);
  if (existing?.customDomain && existing.customDomain !== cleanDomain) {
    slugByDomain.delete(existing.customDomain.toLowerCase());
  }

  const normalized: HostedSiteRecord = {
    slug: cleanSlug,
    title: (site.title || cleanSlug).slice(0, 140),
    description: (site.description || '').slice(0, 500),
    customDomain: isValidDomainName(cleanDomain) ? cleanDomain : undefined,
    siteType: (site.siteType || 'website').slice(0, 40),
    files: safeFiles,
    updatedAt: site.updatedAt || new Date().toISOString(),
  };

  sitesBySlug.set(cleanSlug, normalized);
  if (normalized.customDomain) {
    slugByDomain.set(normalized.customDomain.toLowerCase(), cleanSlug);
  }
  persistDiskCache();
  return normalized;
}

export function removeHostedSiteCache(slug: string): void {
  const cleanSlug = normalizeSiteSlug(slug);
  const existing = sitesBySlug.get(cleanSlug);
  if (existing?.customDomain) {
    slugByDomain.delete(existing.customDomain.toLowerCase());
  }
  sitesBySlug.delete(cleanSlug);
  persistDiskCache();
}

interface FirestoreConfig {
  apiKey?: string;
  projectId?: string;
  firestoreDatabaseId?: string;
}

function readFirebaseConfig(): FirestoreConfig | null {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    return JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as FirestoreConfig;
  } catch {
    return null;
  }
}

function readDatabaseIdFromFirebaseJson(): string | undefined {
  try {
    const fbJsonPath = path.resolve(process.cwd(), 'firebase.json');
    if (!fs.existsSync(fbJsonPath)) return undefined;
    const parsed = JSON.parse(fs.readFileSync(fbJsonPath, 'utf-8')) as {
      firestore?: { database?: string };
    };
    return parsed?.firestore?.database;
  } catch {
    return undefined;
  }
}

interface FirestoreValue {
  stringValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

export async function fetchSiteFromFirestore(slug: string): Promise<HostedSiteRecord | null> {
  if (!isValidSiteSlug(slug)) return null;
  const cfg = readFirebaseConfig();
  if (!cfg?.projectId || !cfg?.apiKey) return null;
  const dbId = cfg.firestoreDatabaseId || readDatabaseIdFromFirebaseJson() || '(default)';
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/published_sites/${encodeURIComponent(slug)}?key=${encodeURIComponent(cfg.apiKey)}`;

  try {
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const docData = (await res.json()) as { fields?: Record<string, FirestoreValue> };
    const fields = docData.fields;
    if (!fields) return null;

    const rawFiles = fields.files?.arrayValue?.values || [];
    const files: HostedSiteFile[] = rawFiles
      .map((item) => {
        const f = item.mapValue?.fields;
        if (!f) return null;
        return {
          path: f.path?.stringValue || 'index.html',
          language: (f.language?.stringValue as HostedSiteFile['language']) || 'html',
          content: f.content?.stringValue || '',
        };
      })
      .filter((x): x is HostedSiteFile => Boolean(x && x.path));

    if (files.length === 0) return null;
    return upsertHostedSiteCache({
      slug: fields.slug?.stringValue || slug,
      title: fields.title?.stringValue || slug,
      description: fields.description?.stringValue || '',
      customDomain: fields.customDomain?.stringValue || undefined,
      siteType: fields.siteType?.stringValue || 'website',
      files,
      updatedAt: new Date().toISOString(),
    });
  } catch {
    return null;
  }
}

export async function getHostedSite(slug: string): Promise<HostedSiteRecord | null> {
  if (!isValidSiteSlug(slug)) return null;
  const cached = sitesBySlug.get(slug);
  if (cached) return cached;
  return fetchSiteFromFirestore(slug);
}

export function getSlugByCustomDomain(hostname: string): string | null {
  const cleanHost = (hostname || '').toLowerCase().replace(/^www\./, '').split(':')[0];
  if (!cleanHost) return null;
  return slugByDomain.get(cleanHost) || null;
}

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.html':
    case '.htm':
      return 'text/html; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.js':
    case '.mjs':
      return 'application/javascript; charset=utf-8';
    case '.json':
      return 'application/json; charset=utf-8';
    case '.svg':
      return 'image/svg+xml; charset=utf-8';
    default:
      return 'text/plain; charset=utf-8';
  }
}

export async function serveHostedSiteRequest(
  slug: string,
  requestedFilePath: string,
  req: Request,
  res: Response,
): Promise<boolean> {
  const site = await getHostedSite(slug);
  if (!site) return false;

  // Ensure trailing slash when loading site root so relative links (about.html, styles.css) resolve cleanly
  if (
    requestedFilePath === '' &&
    req.originalUrl &&
    !req.originalUrl.split('?')[0].endsWith('/') &&
    req.baseUrl === '' &&
    req.path.startsWith('/sites/')
  ) {
    res.redirect(302, `${req.path}/`);
    return true;
  }

  let relPath = (requestedFilePath || 'index.html')
    .replace(/^\/+/, '')
    .split('?')[0]
    .trim();
  if (!relPath) relPath = 'index.html';
  if (relPath.includes('..') || relPath.length > 120) {
    res.status(400).send('Invalid file path.');
    return true;
  }

  let file = site.files.find((f) => f.path.toLowerCase() === relPath.toLowerCase());
  if (!file && !relPath.includes('.')) {
    file =
      site.files.find((f) => f.path.toLowerCase() === `${relPath.toLowerCase()}.html`) ||
      site.files.find((f) => f.path.toLowerCase() === 'index.html');
  }
  if (!file) {
    res.status(404).send('Page not found on this LUNA hosted website.');
    return true;
  }

  const contentType = getContentType(file.path);
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=60');
  if (contentType.startsWith('text/html')) {
    // Isolate user-generated website scripts in an opaque sandbox origin so they cannot access LUNA auth storage
    res.setHeader(
      'Content-Security-Policy',
      'sandbox allow-scripts allow-forms allow-popups allow-modals',
    );
  }
  res.status(200).send(file.content);
  return true;
}

export async function checkDomainDns(rawDomain: string): Promise<{
  domain: string;
  validFormat: boolean;
  slug: string;
  dnsRegistered: boolean;
  hasActiveWebsiteRecords: boolean;
  slugTakenInLuna: boolean;
  statusMessage: string;
}> {
  const domain = normalizeCustomDomain(rawDomain);
  const validFormat = isValidDomainName(domain);
  const slug = normalizeSiteSlug(domain || rawDomain);

  if (!validFormat) {
    return {
      domain: rawDomain.trim(),
      validFormat: false,
      slug,
      dnsRegistered: false,
      hasActiveWebsiteRecords: false,
      slugTakenInLuna: false,
      statusMessage: 'Enter a valid domain such as mybrand.com.',
    };
  }

  const existingInLuna = await getHostedSite(slug);
  const slugTakenInLuna = Boolean(existingInLuna);

  try {
    const [nsRes, aRes] = await Promise.all([
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=NS`, {
        signal: AbortSignal.timeout(3500),
      }),
      fetch(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=A`, {
        signal: AbortSignal.timeout(3500),
      }),
    ]);

    const nsJson = nsRes.ok
      ? ((await nsRes.json()) as { Status?: number; Answer?: unknown[]; Authority?: unknown[] })
      : {};
    const aJson = aRes.ok
      ? ((await aRes.json()) as { Status?: number; Answer?: unknown[] })
      : {};

    const hasNs = Array.isArray(nsJson.Answer) && nsJson.Answer.length > 0;
    const hasA = Array.isArray(aJson.Answer) && aJson.Answer.length > 0;
    const dnsRegistered = hasNs || hasA || nsJson.Status === 0;
    const hasActiveWebsiteRecords = hasA;

    const isFirebaseDomain = domain.endsWith('.web.app') || domain.endsWith('.firebaseapp.com');
    const firebaseSiteId = domain.replace(/\.(web\.app|firebaseapp\.com)$/, '');

    const statusMessage = isFirebaseDomain
      ? dnsRegistered
        ? `${domain} is already taken on Firebase Hosting. Try another site ID like ${firebaseSiteId}-site.web.app.`
        : `${domain} looks available! Create Site ID "${firebaseSiteId}" in Firebase Console → Hosting → Add another site (free .web.app domain), then deploy the .ZIP.`
      : dnsRegistered
        ? hasActiveWebsiteRecords
          ? `${domain} already has active DNS/website records. If you own it, point a CNAME record to connect it.`
          : `${domain} has existing DNS registration (NS records found).`
        : `No active DNS records found for ${domain} (NXDOMAIN). Ready to claim as a free LUNA site URL now, and check with a domain registrar if you want to purchase ${domain}.`;

    return {
      domain,
      validFormat: true,
      slug,
      dnsRegistered,
      hasActiveWebsiteRecords,
      slugTakenInLuna,
      statusMessage,
    };
  } catch {
    return {
      domain,
      validFormat: true,
      slug,
      dnsRegistered: false,
      hasActiveWebsiteRecords: false,
      slugTakenInLuna,
      statusMessage: `Live DNS check timed out, but LUNA site slug /sites/${slug}/ is ready.`,
    };
  }
}
