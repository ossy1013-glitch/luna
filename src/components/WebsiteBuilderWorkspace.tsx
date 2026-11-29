import { useEffect, useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Globe,
  Info,
  Loader2,
  Monitor,
  Rocket,
  Search,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
} from 'lucide-react';
import {
  checkSiteSlugAvailability,
  deletePublishedSiteRecord,
  getAuthHeaders,
  savePublishedSiteRecord,
} from '../lib/firebase';
import { triggerBlobDownload } from '../lib/exportHelper';
import type { LanguageCode, PublishedSite, SiteFile } from '../types/luna';

interface WebsiteBuilderWorkspaceProps {
  uid: string | null;
  emailVerified: boolean;
  language: LanguageCode;
  publishedSites: PublishedSite[];
  onRequireAuth: () => void;
}

interface DomainCheckResult {
  domain: string;
  validFormat: boolean;
  slug: string;
  dnsRegistered: boolean;
  hasActiveWebsiteRecords: boolean;
  slugTakenInLuna: boolean;
  statusMessage: string;
}

const SITE_PRESETS = [
  'Modern coffee roastery with online bean shop, story page & wholesale inquiry',
  'Boutique AI software agency with case studies, pricing plans & booking page',
  'Architectural interior design studio portfolio with project gallery & consultation',
];

function slugifyDomainInput(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\.com$/i, '-com')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function WebsiteBuilderWorkspace({
  uid,
  emailVerified,
  language,
  publishedSites,
  onRequireAuth,
}: WebsiteBuilderWorkspaceProps) {
  const [prompt, setPrompt] = useState('');
  const [brandName, setBrandName] = useState('');
  const [desiredDomain, setDesiredDomain] = useState('');
  const [siteType, setSiteType] = useState('Business & SaaS');
  const [useWebSearch, setUseWebSearch] = useState(true);

  const [siteTitle, setSiteTitle] = useState('');
  const [siteDescription, setSiteDescription] = useState('');
  const [siteSlug, setSiteSlug] = useState('');
  const [files, setFiles] = useState<SiteFile[]>([]);
  const [activeFilePath, setActiveFilePath] = useState('index.html');
  const [previewPage, setPreviewPage] = useState('index.html');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [activeTab, setActiveTab] = useState<'preview' | 'code' | 'domain'>('preview');

  const [generating, setGenerating] = useState(false);
  const [refining, setRefining] = useState(false);
  const [refinePrompt, setRefinePrompt] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [checkingDomain, setCheckingDomain] = useState(false);
  const [domainCheck, setDomainCheck] = useState<DomainCheckResult | null>(null);
  const [liveUrl, setLiveUrl] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [error, setError] = useState('');
  const [statusNote, setStatusNote] = useState('');

  // Handle relative multi-page link clicks inside srcDoc preview iframe
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data && typeof event.data === 'object' && event.data.type === 'luna-preview-nav') {
        const target = String(event.data.href || '').replace(/^\.\//, '');
        if (files.some((f) => f.path.toLowerCase() === target.toLowerCase())) {
          setPreviewPage(target);
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [files]);

  const htmlPages = useMemo(
    () => files.filter((f) => f.path.toLowerCase().endsWith('.html')),
    [files],
  );

  const activeFile = useMemo(
    () => files.find((f) => f.path === activeFilePath) || files[0] || null,
    [files, activeFilePath],
  );

  const previewHtml = useMemo(() => {
    if (files.length === 0) return '';
    const pageFile =
      files.find((f) => f.path.toLowerCase() === previewPage.toLowerCase()) ||
      files.find((f) => f.path.toLowerCase() === 'index.html');
    if (!pageFile) return '';

    const cssContent = files
      .filter((f) => f.path.toLowerCase().endsWith('.css'))
      .map((f) => f.content)
      .join('\n');
    const jsContent = files
      .filter((f) => f.path.toLowerCase().endsWith('.js'))
      .map((f) => f.content)
      .join('\n');

    const navBridgeScript = `<script>
document.addEventListener('click', function(e) {
  var a = e.target && e.target.closest ? e.target.closest('a') : null;
  if (!a) return;
  var href = a.getAttribute('href') || '';
  if (href && !href.startsWith('http') && !href.startsWith('#') && !href.startsWith('mailto:') && href.endsWith('.html')) {
    e.preventDefault();
    window.parent.postMessage({ type: 'luna-preview-nav', href: href }, '*');
  }
});
</script>`;

    let html = pageFile.content;
    html = html.replace(/<link[^>]+rel=["']stylesheet["'][^>]*href=["'](?:\.\/)?styles\.css["'][^>]*>/gi, '');
    html = html.replace(/<script[^>]+src=["'](?:\.\/)?app\.js["'][^>]*><\/script>/gi, '');

    const styleTag = `<style>\n${cssContent}\n</style>`;
    const scriptTag = `<script>\n${jsContent}\n</script>\n${navBridgeScript}`;

    html = html.includes('</head>') ? html.replace('</head>', `${styleTag}</head>`) : `${styleTag}${html}`;
    html = html.includes('</body>') ? html.replace('</body>', `${scriptTag}</body>`) : `${html}${scriptTag}`;
    return html;
  }, [files, previewPage]);

  const originHost = typeof window !== 'undefined' ? window.location.origin : '';
  const previewLiveUrl = siteSlug ? `${originHost}/sites/${siteSlug}/` : '';

  const handleCheckDomain = async (domainInput?: string) => {
    const raw = (domainInput ?? desiredDomain).trim();
    if (!raw) return;
    setCheckingDomain(true);
    setError('');
    try {
      const res = await fetch('/api/websites/domain-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: raw }),
      });
      const data = (await res.json()) as DomainCheckResult & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Domain check failed.');
      const slugCheck = await checkSiteSlugAvailability(data.slug, uid);
      setDomainCheck({ ...data, slugTakenInLuna: !slugCheck.available });
      setDesiredDomain(data.domain);
      if (!siteSlug) setSiteSlug(data.slug);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Domain check error.');
    } finally {
      setCheckingDomain(false);
    }
  };

  const handleGenerateWebsite = async () => {
    if (!prompt.trim() || generating) return;
    setGenerating(true);
    setError('');
    setStatusNote('');
    setLiveUrl('');
    try {
      const res = await fetch('/api/websites/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          brandName,
          desiredDomain,
          siteType,
          language,
          useWebSearch,
        }),
      });
      const data = (await res.json()) as {
        title?: string;
        description?: string;
        suggestedSlug?: string;
        suggestedDomain?: string;
        files?: SiteFile[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Website generation failed.');

      const generatedFiles = data.files || [];
      setSiteTitle(data.title || brandName || 'LUNA Site');
      setSiteDescription(data.description || prompt.trim());
      setSiteSlug(data.suggestedSlug || slugifyDomainInput(data.suggestedDomain || data.title || 'luna-site'));
      if (data.suggestedDomain && !desiredDomain.trim()) {
        setDesiredDomain(data.suggestedDomain);
      }
      setFiles(generatedFiles);
      setPreviewPage('index.html');
      setActiveFilePath('index.html');
      setActiveTab('preview');
      setStatusNote(`Generated ${generatedFiles.length} website files. Review live preview or publish free.`);

      if (data.suggestedDomain) {
        void handleCheckDomain(data.suggestedDomain);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build website.');
    } finally {
      setGenerating(false);
    }
  };

  const handleRefineWebsite = async () => {
    if (!refinePrompt.trim() || files.length === 0 || refining) return;
    setRefining(true);
    setError('');
    try {
      const res = await fetch('/api/gemini/coding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: `Update this multi-page website cleanly: ${refinePrompt.trim()}. Keep relative links (index.html, about.html, services.html, contact.html, styles.css, app.js).`,
          projectName: siteTitle || 'LUNA Website',
          actionMode: 'build',
          files: files.map((f) => ({ path: f.path, language: f.language, content: f.content })),
        }),
      });
      const data = (await res.json()) as {
        summary?: string;
        fileChanges?: Array<{ path: string; language: string; action: string; content: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Refinement failed.');

      const changes = data.fileChanges || [];
      if (changes.length > 0) {
        let next = [...files];
        for (const ch of changes) {
          if (ch.action === 'delete') {
            next = next.filter((f) => f.path !== ch.path);
          } else {
            const lang: SiteFile['language'] = ch.path.endsWith('.css')
              ? 'css'
              : ch.path.endsWith('.js')
                ? 'javascript'
                : ch.path.endsWith('.json')
                  ? 'json'
                  : ch.path.endsWith('.html')
                    ? 'html'
                    : 'text';
            const exists = next.some((f) => f.path === ch.path);
            if (exists) {
              next = next.map((f) => (f.path === ch.path ? { path: ch.path, language: lang, content: ch.content } : f));
            } else {
              next.push({ path: ch.path, language: lang, content: ch.content });
            }
          }
        }
        setFiles(next);
        setStatusNote(data.summary || `Updated ${changes.length} file(s).`);
        setRefinePrompt('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Website refinement error.');
    } finally {
      setRefining(false);
    }
  };

  const handlePublishLive = async () => {
    if (files.length === 0 || publishing) return;
    if (!uid || !emailVerified) {
      onRequireAuth();
      return;
    }

    const cleanSlug = slugifyDomainInput(siteSlug || desiredDomain || siteTitle || 'luna-site');
    if (cleanSlug.length < 3) {
      setError('Site URL slug must be at least 3 characters (letters, numbers, hyphens).');
      return;
    }

    const cleanDomain = desiredDomain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/.*$/, '');

    // Keep CNAME file synced with desiredDomain
    let filesToPublish = [...files];
    if (cleanDomain) {
      const idx = filesToPublish.findIndex((f) => f.path === 'CNAME');
      if (idx >= 0) {
        filesToPublish[idx] = { path: 'CNAME', language: 'text', content: `${cleanDomain}\n` };
      } else {
        filesToPublish.push({ path: 'CNAME', language: 'text', content: `${cleanDomain}\n` });
      }
      setFiles(filesToPublish);
    }

    setPublishing(true);
    setError('');
    try {
      const payload: PublishedSite = {
        slug: cleanSlug,
        title: siteTitle || cleanSlug,
        description: siteDescription || prompt.slice(0, 300),
        customDomain: cleanDomain,
        siteType,
        files: filesToPublish,
      };
      await savePublishedSiteRecord(payload, uid);

      const headers = await getAuthHeaders();
      const res = await fetch('/api/websites/publish', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { liveUrl?: string; slug?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Server publish activation failed.');

      setSiteSlug(data.slug || cleanSlug);
      setLiveUrl(data.liveUrl || `${originHost}/sites/${cleanSlug}/`);
      setActiveTab('domain');
      setStatusNote('Website is live! Open your free LUNA URL or connect your .com DNS.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publishing failed.');
    } finally {
      setPublishing(false);
    }
  };

  const handleDownloadZip = async () => {
    if (files.length === 0) return;
    const zip = new JSZip();
    files.forEach((f) => zip.file(f.path, f.content));
    const blob = await zip.generateAsync({ type: 'blob' });
    const slug = slugifyDomainInput(siteSlug || siteTitle || 'luna-website');
    triggerBlobDownload(blob, `${slug || 'luna-website'}.zip`);
  };

  const handleCopyUrl = async () => {
    const url = liveUrl || previewLiveUrl;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Clipboard blocked in some iframe contexts
    }
  };

  const handleLoadSavedSite = (site: PublishedSite) => {
    setSiteTitle(site.title);
    setSiteDescription(site.description);
    setSiteSlug(site.slug);
    setDesiredDomain(site.customDomain || '');
    setSiteType(site.siteType || 'Business & SaaS');
    setFiles(site.files || []);
    setPreviewPage('index.html');
    setActiveFilePath('index.html');
    setLiveUrl(`${originHost}/sites/${site.slug}/`);
    setActiveTab('preview');
    setStatusNote(`Loaded "${site.title}" from your cloud sites.`);
  };

  const handleDeleteSavedSite = async (slug: string) => {
    if (!uid || !emailVerified) return;
    try {
      await deletePublishedSiteRecord(slug);
      const headers = await getAuthHeaders();
      await fetch(`/api/websites/${encodeURIComponent(slug)}`, { method: 'DELETE', headers }).catch(() => {});
      if (siteSlug === slug) setLiveUrl('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete site.');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-5">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-semibold text-[#17151F] dark:text-[#F7F6FA]">
              Website Builder & Free Hosting
            </h1>
            <p className="text-sm text-[#777386] dark:text-[#92909F]">
              Generate complete multi-page websites, publish instantly for free, and connect a .com domain or free subdomain.
            </p>
          </div>
          {files.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadZip}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] text-xs font-medium hover:border-[#8057DC]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .ZIP</span>
              </button>
              <button
                type="button"
                onClick={handlePublishLive}
                disabled={publishing}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#8057DC] dark:bg-[#9670F5] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                {publishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Rocket className="w-3.5 h-3.5" />}
                <span>{publishing ? 'Publishing...' : liveUrl ? 'Update Live Site' : 'Publish Live Free'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Website Generator Controls */}
        <div className="rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#777386] dark:text-[#92909F] mb-1">
                Brand / Site Name
              </label>
              <input
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="e.g. Aurora Roasters"
                className="w-full px-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm focus:outline-none focus:border-[#8057DC]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#777386] dark:text-[#92909F] mb-1">
                Website Category
              </label>
              <select
                value={siteType}
                onChange={(e) => setSiteType(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm focus:outline-none focus:border-[#8057DC]"
              >
                <option value="Business & SaaS">Business & SaaS</option>
                <option value="E-Commerce Store">E-Commerce Store</option>
                <option value="Portfolio & Agency">Portfolio & Agency</option>
                <option value="Restaurant & Local">Restaurant & Local</option>
                <option value="Blog & Editorial">Blog & Editorial</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#777386] dark:text-[#92909F] mb-1">
                Target .com Domain (Optional)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={desiredDomain}
                  onChange={(e) => setDesiredDomain(e.target.value)}
                  placeholder="mybrand.com"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm focus:outline-none focus:border-[#8057DC]"
                />
                <button
                  type="button"
                  onClick={() => handleCheckDomain()}
                  disabled={checkingDomain || !desiredDomain.trim()}
                  className="px-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-xs font-medium hover:border-[#8057DC] disabled:opacity-50 whitespace-nowrap"
                >
                  {checkingDomain ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Check .com'}
                </button>
              </div>
            </div>
          </div>

          {domainCheck && (
            <div className="flex items-start gap-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] px-3.5 py-2.5 text-xs">
              <Search className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#8057DC] dark:text-[#B8A0FF]" />
              <div className="space-y-0.5">
                <span className="font-medium text-[#17151F] dark:text-[#F7F6FA]">
                  {domainCheck.statusMessage}
                </span>
                <div className="text-[#777386] dark:text-[#92909F]">
                  Instant LUNA Hosting Path:{' '}
                  <span className="font-mono text-[#8057DC] dark:text-[#B8A0FF]">
                    /sites/{domainCheck.slug}/
                  </span>
                </div>
              </div>
            </div>
          )}

          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder="Describe your full website: pages, sections, visual style, features (e.g. hero showcase, pricing calculator, gallery, booking form)..."
            className="w-full p-3 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm focus:outline-none focus:border-[#8057DC]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {SITE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setPrompt(preset)}
                  className="px-2.5 py-1 rounded-lg border border-[#E4E1EE] dark:border-[#292936] text-xs text-[#777386] dark:text-[#92909F] hover:text-[#17151F] dark:hover:text-[#F7F6FA] text-start"
                >
                  {preset.slice(0, 48)}...
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs text-[#777386] dark:text-[#92909F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useWebSearch}
                  onChange={(e) => setUseWebSearch(e.target.checked)}
                  className="accent-[#8057DC]"
                />
                <span>Web facts & real photos</span>
              </label>

              <button
                type="button"
                onClick={handleGenerateWebsite}
                disabled={generating || !prompt.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#8057DC] dark:bg-[#9670F5] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50"
              >
                {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{generating ? 'Building Full Website...' : 'Build Full Website'}</span>
              </button>
            </div>
          </div>

          {error && (
            <div className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
              {error}
            </div>
          )}

          {statusNote && !error && (
            <div className="text-xs text-[#8057DC] dark:text-[#B8A0FF] bg-[#8057DC]/10 border border-[#8057DC]/25 rounded-xl p-3">
              {statusNote}
            </div>
          )}
        </div>

        {/* Workspace Viewer & Domain Manager */}
        {files.length > 0 && (
          <div className="rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] overflow-hidden">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#09090D]">
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'preview', label: 'Live Preview', icon: Eye },
                    { id: 'code', label: `Code & Files (${files.length})`, icon: Code2 },
                    { id: 'domain', label: 'Free Hosting & .com Domain', icon: Globe },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                        activeTab === tab.id
                          ? 'bg-white dark:bg-[#191922] text-[#17151F] dark:text-[#F7F6FA] border border-[#E4E1EE] dark:border-[#292936]'
                          : 'text-[#777386] dark:text-[#92909F]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {activeTab === 'preview' && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 bg-white dark:bg-[#111116] border border-[#E4E1EE] dark:border-[#292936] rounded-lg p-0.5">
                    {htmlPages.map((pg) => (
                      <button
                        key={pg.path}
                        type="button"
                        onClick={() => setPreviewPage(pg.path)}
                        className={`px-2 py-1 rounded-md text-[11px] font-mono ${
                          previewPage === pg.path
                            ? 'bg-[#8057DC] text-white'
                            : 'text-[#777386] dark:text-[#92909F] hover:text-[#17151F] dark:hover:text-[#F7F6FA]'
                        }`}
                      >
                        {pg.path}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 bg-white dark:bg-[#111116] border border-[#E4E1EE] dark:border-[#292936] rounded-lg p-0.5">
                    {(
                      [
                        { id: 'desktop', icon: Monitor },
                        { id: 'tablet', icon: Tablet },
                        { id: 'mobile', icon: Smartphone },
                      ] as const
                    ).map((vp) => {
                      const VIcon = vp.icon;
                      return (
                        <button
                          key={vp.id}
                          type="button"
                          onClick={() => setViewport(vp.id)}
                          aria-label={vp.id}
                          className={`p-1.5 rounded-md ${
                            viewport === vp.id
                              ? 'bg-[#F1EFF6] dark:bg-[#191922] text-[#8057DC] dark:text-[#B8A0FF]'
                              : 'text-[#777386]'
                          }`}
                        >
                          <VIcon className="w-3.5 h-3.5" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Preview Tab */}
            {activeTab === 'preview' && (
              <div className="p-4 bg-[#F1EFF6]/60 dark:bg-[#09090D] flex justify-center">
                <iframe
                  title="LUNA Website Preview"
                  sandbox="allow-scripts allow-forms"
                  srcDoc={previewHtml}
                  className={`h-[540px] rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-white transition-all ${
                    viewport === 'mobile'
                      ? 'w-[390px]'
                      : viewport === 'tablet'
                        ? 'w-[768px]'
                        : 'w-full'
                  }`}
                />
              </div>
            )}

            {/* Code & Files Tab */}
            {activeTab === 'code' && (
              <div className="grid grid-cols-1 md:grid-cols-12 min-h-[480px]">
                <div className="md:col-span-3 border-b md:border-b-0 md:border-e border-[#E4E1EE] dark:border-[#292936] p-3 space-y-1 bg-[#FAF9FC] dark:bg-[#09090D]">
                  {files.map((f) => (
                    <button
                      key={f.path}
                      type="button"
                      onClick={() => setActiveFilePath(f.path)}
                      className={`w-full text-start px-3 py-1.5 rounded-lg text-xs font-mono truncate ${
                        activeFile?.path === f.path
                          ? 'bg-white dark:bg-[#191922] text-[#8057DC] dark:text-[#B8A0FF] border border-[#E4E1EE] dark:border-[#292936]'
                          : 'text-[#777386] dark:text-[#92909F] hover:text-[#17151F] dark:hover:text-[#F7F6FA]'
                      }`}
                    >
                      {f.path}
                    </button>
                  ))}
                </div>
                <div className="md:col-span-9 flex flex-col">
                  <div className="px-4 py-2 border-b border-[#E4E1EE] dark:border-[#292936] text-xs font-mono text-[#777386]">
                    {activeFile?.path}
                  </div>
                  <textarea
                    value={activeFile?.content || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFiles((prev) =>
                        prev.map((f) => (f.path === activeFile?.path ? { ...f, content: val } : f)),
                      );
                    }}
                    spellCheck={false}
                    className="flex-1 min-h-[440px] w-full p-4 bg-transparent font-mono text-xs leading-relaxed focus:outline-none resize-none"
                  />
                </div>
              </div>
            )}

            {/* Free Hosting & .com Domain Tab */}
            {activeTab === 'domain' && (
              <div className="p-5 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-[#E4E1EE] dark:border-[#292936] p-4 space-y-3">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#8057DC] dark:text-[#B8A0FF]">
                      1. Free Instant LUNA Cloud Hosting
                    </div>
                    <div>
                      <label className="block text-xs text-[#777386] dark:text-[#92909F] mb-1">
                        Live URL Slug
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-[#777386] truncate">/sites/</span>
                        <input
                          type="text"
                          value={siteSlug}
                          onChange={(e) => setSiteSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                          className="flex-1 px-3 py-1.5 rounded-lg border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] font-mono text-xs"
                        />
                      </div>
                    </div>

                    {liveUrl ? (
                      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-2">
                        <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          Live Now
                        </div>
                        <div className="text-xs font-mono break-all text-[#17151F] dark:text-[#F7F6FA]">
                          {liveUrl}
                        </div>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <a
                            href={liveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#8057DC] text-white text-xs font-medium"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Open Live Site</span>
                          </a>
                          <button
                            type="button"
                            onClick={handleCopyUrl}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E1EE] dark:border-[#292936] text-xs font-medium"
                          >
                            {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copiedUrl ? 'Copied' : 'Copy URL'}</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-xs text-[#777386] dark:text-[#92909F]">
                          Publish to activate your free live multi-page link at{' '}
                          <span className="font-mono">/sites/{siteSlug || 'your-site'}/</span>.
                        </p>
                        <button
                          type="button"
                          onClick={handlePublishLive}
                          disabled={publishing}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#8057DC] text-white text-xs font-semibold"
                        >
                          {publishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Rocket className="w-3.5 h-3.5" />}
                          <span>Publish Live Free</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-[#E4E1EE] dark:border-[#292936] p-4 space-y-3">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#8057DC] dark:text-[#B8A0FF]">
                      2. Custom .com Domain & Free Hosting Guide
                    </div>
                    <div className="flex items-start gap-2 text-xs text-[#777386] dark:text-[#92909F]">
                      <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#8057DC]" />
                      <span>
                        Top-level <strong>.com</strong> domains are issued by ICANN registrars (~$10–$12/yr, or included free with student packs like GitHub Education). Static hosting and subdomains (LUNA <code className="font-mono">/sites/</code>, Cloudflare Pages <code className="font-mono">*.pages.dev</code>, GitHub Pages <code className="font-mono">*.github.io</code>, Netlify <code className="font-mono">*.netlify.app</code>) are 100% free.
                      </span>
                    </div>

                    <div className="rounded-lg bg-[#FAF9FC] dark:bg-[#191922] border border-[#E4E1EE] dark:border-[#292936] p-3 text-xs space-y-1.5">
                      <div className="font-semibold">Connect {desiredDomain || 'yourbrand.com'}:</div>
                      <div>1. Download your <strong>.ZIP</strong> bundle (already includes a <code className="font-mono">CNAME</code> file).</div>
                      <div>2. Deploy free on Cloudflare Pages, Netlify Drop, or GitHub Pages — or publish on LUNA above.</div>
                      <div>
                        3. At your domain registrar DNS, add a <code className="font-mono">CNAME</code> record pointing{' '}
                        <code className="font-mono">{desiredDomain || 'www.yourbrand.com'}</code> to your host.
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Bottom AI Refinement Bar */}
            <div className="p-3 border-t border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#09090D] flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={refinePrompt}
                onChange={(e) => setRefinePrompt(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleRefineWebsite()}
                placeholder="Ask LUNA to refine this website (e.g. Add a dark-mode toggle and pricing FAQ accordion)..."
                className="flex-1 px-3.5 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] text-xs focus:outline-none focus:border-[#8057DC]"
              />
              <button
                type="button"
                onClick={handleRefineWebsite}
                disabled={refining || !refinePrompt.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#8057DC] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                {refining ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{refining ? 'Updating Site...' : 'Update Website'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Saved Cloud Websites */}
        {publishedSites.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-[#777386] dark:text-[#92909F]">
              Your Published Websites
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {publishedSites.map((site) => (
                <div
                  key={site.slug}
                  className="p-4 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-semibold truncate">{site.title}</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedSite(site.slug)}
                        title="Delete site"
                        className="text-[#777386] hover:text-red-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="mt-1 text-xs font-mono text-[#8057DC] dark:text-[#B8A0FF] truncate">
                      /sites/{site.slug}/
                    </div>
                    {site.customDomain && (
                      <div className="text-[11px] text-[#777386] dark:text-[#92909F] truncate">
                        Domain: {site.customDomain}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleLoadSavedSite(site)}
                      className="flex-1 py-1.5 px-3 rounded-lg border border-[#E4E1EE] dark:border-[#292936] text-xs font-medium hover:border-[#8057DC]"
                    >
                      Edit Site
                    </button>
                    <a
                      href={`/sites/${site.slug}/`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 py-1.5 px-3 rounded-lg bg-[#8057DC]/10 text-[#8057DC] dark:text-[#B8A0FF] text-xs font-medium"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Visit</span>
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
