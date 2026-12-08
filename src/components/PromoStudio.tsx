import { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Film,
  Megaphone,
  Play,
  Share2,
  Target,
  TrendingUp,
} from 'lucide-react';
import type { LanguageCode } from '../types/luna';
import adSceneMonolith from '../assets/images/ad_scene_monolith_1796488518044.jpg';
import adSceneCommand from '../assets/images/ad_scene_command_1796488518337.jpg';
import adSceneSlides from '../assets/images/ad_scene_slides_1796488518300.jpg';
import adSceneResearch from '../assets/images/ad_scene_research_1796488518949.jpg';

interface PromoStudioProps {
  language: LanguageCode;
}

type VideoFormat = '16x9' | '9x16';
type PlaybookTab = 'shortform' | 'paid' | 'launch' | 'scripts';

interface StoryboardBeat {
  id: string;
  time16x9: number;
  time9x16: number;
  timestampLabel: string;
  eyebrow: string;
  headline: string;
  image: string;
}

const STORYBOARD_BEATS: StoryboardBeat[] = [
  {
    id: 'hook',
    time16x9: 0,
    time9x16: 0,
    timestampLabel: '00:00',
    eyebrow: 'Hook',
    headline: 'One workspace. Zero limits.',
    image: adSceneMonolith,
  },
  {
    id: 'models',
    time16x9: 5.5,
    time9x16: 4.5,
    timestampLabel: '00:05',
    eyebrow: 'Luna Mini & Pro',
    headline: 'Speed meets deep reasoning.',
    image: adSceneCommand,
  },
  {
    id: 'slides',
    time16x9: 11.0,
    time9x16: 9.0,
    timestampLabel: '00:11',
    eyebrow: 'Presentation Studio',
    headline: 'Export straight to Google Slides.',
    image: adSceneSlides,
  },
  {
    id: 'research',
    time16x9: 16.5,
    time9x16: 13.5,
    timestampLabel: '00:16',
    eyebrow: 'Research & Builder',
    headline: 'Live web sources to shipped work.',
    image: adSceneResearch,
  },
];

const SHORT_FORM_HOOKS = [
  {
    label: 'Pain-Point Hook (Best for TikTok & Reels)',
    text: 'Stop paying for 5 separate AI tabs. Watch one prompt turn live web research into a Google Slides deck and a live hosted site inside LUNA AI.',
  },
  {
    label: 'Speed Comparison Hook (YouTube Shorts)',
    text: 'Building an entire executive presentation from scratch used to take 3 hours. Watch LUNA AI export a formatted Google Slides deck in 15 seconds.',
  },
  {
    label: 'Founder / Builder Hook (LinkedIn & X)',
    text: 'We built one workspace where Luna Mini handles instant daily tasks, Luna Pro tackles complex code, and every deck exports straight to Google Slides.',
  },
];

const VOICEOVER_SCRIPT = `00:00 - 00:05 | Stop jumping between five disconnected AI tabs. Meet LUNA AI.
00:05 - 00:11 | Switch effortlessly between Luna Mini for instant answers and Luna Pro for deep reasoning and code.
00:11 - 00:16 | Need a deck before your next meeting? Generate structured presentations and export straight to Google Slides.
00:16 - 00:21 | Turn live web research into polished PDFs, Word documents, and hosted websites in one flow.
00:21 - 00:26 | LUNA AI. Intelligence without limits. Try Luna Mini and Luna Pro today.`;

const AD_CAPTIONS = {
  tiktok: `Still switching between 5 AI tabs? LUNA AI puts fast chat (Luna Mini), deep reasoning (Luna Pro), live web research, PDF/Word generation, and 1-click Google Slides export in one workspace.\n\nTry it free via the link in bio and comment "LUNA" for the workflow guide.`,
  linkedin: `Teams lose hours copying outputs from chat windows into slide decks, docs, and code editors.\n\nLUNA AI unifies:\n- Luna Mini & Luna Pro for fast and deep work\n- Presentation Studio with direct Google Slides and PPTX export\n- Live Web Research cited into executive PDFs and Word documents\n- Website Builder with instant hosting\n\nWatch the 26-second launch film and try your first workflow free.`,
  productHunt: `Hey makers! We built LUNA AI so you never have to duct-tape separate tools for chat, deep web research, coding, slide decks, and website publishing.\n\nKey highlights:\n1. Dual speed/depth routing with Luna Mini and Luna Pro\n2. Direct Google Slides + PPTX export from one prompt\n3. Live web-grounded PDF & Word document generation\n4. Built-in sandboxed code runner and one-click website hosting\n\nWe would love your feedback on which workflow saves your team the most time.`,
};

export function PromoStudio({ language }: PromoStudioProps) {
  const isArabic = language === 'ar';
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [format, setFormat] = useState<VideoFormat>('16x9');
  const [activeTab, setActiveTab] = useState<PlaybookTab>('shortform');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const videoSrc =
    format === '16x9' ? '/promo/luna-ai-launch-16x9.mp4' : '/promo/luna-ai-reels-9x16.mp4';
  const downloadFilename =
    format === '16x9' ? 'luna-ai-launch-16x9.mp4' : 'luna-ai-reels-9x16.mp4';

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const jumpToBeat = (beat: StoryboardBeat) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = format === '16x9' ? beat.time16x9 : beat.time9x16;
    el.play().catch(() => {});
  };

  return (
    <div className="h-full overflow-y-auto bg-[#FFFFFF] dark:bg-[#121215]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Header Row */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#E6E5EE] dark:border-[#24242E] pb-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs text-[#666474] dark:text-[#9492A2]">
              <span>Launch Commercial</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">16:9 (26s)</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">9:16 Reels (22s)</span>
              <span aria-hidden="true">·</span>
              <span>H.264 MP4 with Audio</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#14131A] dark:text-[#F2F2F6]">
              {isArabic ? 'فيديو الإعلان وخطة التسويق لـ LUNA AI' : 'LUNA AI Advertising Video & Growth Kit'}
            </h1>
            <p className="text-sm text-[#595766] dark:text-[#9D9BAD] max-w-2xl">
              {isArabic
                ? 'شاهد وحمّل فيديو الإعلان بدقة عالية بصيغتي العرض الأفقي والعمودي، واستخدم خطة النشر والسيناريوهات الجاهزة أدناه.'
                : 'Preview and download both ready-to-run MP4 commercial cuts, jump between storyboard scenes, and copy your launch campaign playbook.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href="/promo/luna-ai-launch-16x9.mp4"
              download="luna-ai-launch-16x9.mp4"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#7C52DC] hover:bg-[#6B42CB] text-white text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download 16:9 MP4</span>
            </a>
            <a
              href="/promo/luna-ai-reels-9x16.mp4"
              download="luna-ai-reels-9x16.mp4"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] hover:border-[#7C52DC]/60 dark:hover:border-[#9670F5]/60 text-[#14131A] dark:text-[#F2F2F6] text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-[#7C52DC] dark:text-[#9670F5]" />
              <span>Download 9:16 Reels MP4</span>
            </a>
          </div>
        </div>

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Video Player & Storyboard */}
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#24242E] bg-[#F7F7F9] dark:bg-[#18181D] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#ECEBF2] dark:bg-[#121215] border border-[#E6E5EE] dark:border-[#24242E]">
                  <button
                    type="button"
                    onClick={() => setFormat('16x9')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                      format === '16x9'
                        ? 'bg-white dark:bg-[#22222B] text-[#14131A] dark:text-[#F2F2F6] shadow-xs'
                        : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                    }`}
                  >
                    16:9 Widescreen Ad
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormat('9x16')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 ${
                      format === '9x16'
                        ? 'bg-white dark:bg-[#22222B] text-[#14131A] dark:text-[#F2F2F6] shadow-xs'
                        : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                    }`}
                  >
                    9:16 Reels & Shorts
                  </button>
                </div>

                <a
                  href={videoSrc}
                  download={downloadFilename}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#7C52DC] dark:text-[#A483F8] hover:underline whitespace-nowrap shrink-0"
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Save active cut</span>
                </a>
              </div>

              <div className="rounded-xl overflow-hidden bg-[#07070D] border border-[#24242E] flex items-center justify-center">
                <video
                  ref={videoRef}
                  key={videoSrc}
                  src={videoSrc}
                  poster={adSceneMonolith}
                  controls
                  playsInline
                  preload="metadata"
                  className={
                    format === '16x9'
                      ? 'w-full aspect-video object-contain bg-[#07070D]'
                      : 'h-[460px] sm:h-[520px] aspect-[9/16] object-contain bg-[#07070D]'
                  }
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#666474] dark:text-[#9492A2]">
                <span>
                  {format === '16x9'
                    ? 'Recommended for YouTube Ads, LinkedIn Video, X/Twitter, Product Hunt, and Hero embeds'
                    : 'Recommended for TikTok Spark Ads, Instagram Reels, and YouTube Shorts'}
                </span>
                <span className="tabular-nums font-mono">
                  {format === '16x9' ? '1280x720 · 30fps · AAC' : '720x1280 · 30fps · AAC'}
                </span>
              </div>
            </div>

            {/* Interactive Storyboard Keyframes */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-[#14131A] dark:text-[#F2F2F6]">
                  Commercial Storyboard Beats
                </h2>
                <span className="text-xs text-[#666474] dark:text-[#9492A2]">
                  Click any scene to jump in video
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {STORYBOARD_BEATS.map((beat) => (
                  <button
                    key={beat.id}
                    type="button"
                    onClick={() => jumpToBeat(beat)}
                    className="group text-start rounded-xl border border-[#E6E5EE] dark:border-[#24242E] bg-white dark:bg-[#18181D] hover:border-[#7C52DC]/60 dark:hover:border-[#9670F5]/60 overflow-hidden transition-colors duration-150"
                  >
                    <div className="relative aspect-video bg-[#0C0C0F] overflow-hidden">
                      {!failedImages[beat.id] ? (
                        <img
                          src={beat.image}
                          alt={beat.headline}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [beat.id]: true }))
                          }
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#18181D] to-[#261E3D]">
                          <Play className="w-5 h-5 text-[#A483F8]" />
                        </div>
                      )}
                    </div>
                    <div className="p-2.5 space-y-0.5">
                      <div className="text-[11px] text-[#7C52DC] dark:text-[#A483F8] font-medium tabular-nums">
                        {beat.timestampLabel} · {beat.eyebrow}
                      </div>
                      <div className="text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] line-clamp-2">
                        {beat.headline}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right: How to Advertise LUNA AI Playbook */}
          <div className="lg:col-span-5 rounded-2xl border border-[#E6E5EE] dark:border-[#24242E] bg-[#F7F7F9] dark:bg-[#18181D] p-4 sm:p-5 space-y-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-[#7C52DC] dark:text-[#A483F8]">
                <Megaphone className="w-3.5 h-3.5" />
                <span>Go-To-Market Playbook</span>
              </div>
              <h2 className="font-display text-lg font-semibold text-[#14131A] dark:text-[#F2F2F6]">
                How to Advertise LUNA AI
              </h2>
            </div>

            {/* Channel Tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-1 p-1 rounded-xl bg-[#ECEBF2] dark:bg-[#121215] border border-[#E6E5EE] dark:border-[#24242E]">
              <button
                type="button"
                onClick={() => setActiveTab('shortform')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                  activeTab === 'shortform'
                    ? 'bg-white dark:bg-[#22222B] text-[#14131A] dark:text-[#F2F2F6] shadow-xs'
                    : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                }`}
              >
                01. Short-Form Video
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('paid')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                  activeTab === 'paid'
                    ? 'bg-white dark:bg-[#22222B] text-[#14131A] dark:text-[#F2F2F6] shadow-xs'
                    : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                }`}
              >
                02. Paid Ads & SEO
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('launch')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                  activeTab === 'launch'
                    ? 'bg-white dark:bg-[#22222B] text-[#14131A] dark:text-[#F2F2F6] shadow-xs'
                    : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                }`}
              >
                03. Launch & Creators
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('scripts')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                  activeTab === 'scripts'
                    ? 'bg-white dark:bg-[#22222B] text-[#14131A] dark:text-[#F2F2F6] shadow-xs'
                    : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                }`}
              >
                04. Ad Copy & Voiceover
              </button>
            </div>

            {/* Tab Content */}
            {activeTab === 'shortform' && (
              <div className="space-y-4 text-sm text-[#353342] dark:text-[#D4D2E0]">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 font-medium text-[#14131A] dark:text-[#F2F2F6]">
                    <TrendingUp className="w-4 h-4 text-[#7C52DC] dark:text-[#9670F5]" />
                    <span>Win the First 3 Seconds (TikTok, Reels, Shorts)</span>
                  </div>
                  <p className="text-xs text-[#595766] dark:text-[#9D9BAD] leading-relaxed">
                    Lead with a relatable problem ("paying for 5 separate AI apps") and immediately show LUNA exporting a finished Google Slides deck or live website. Post the 9:16 video 4 to 5 times weekly using different 3-second opening hooks.
                  </p>
                </div>

                <div className="space-y-2.5">
                  {SHORT_FORM_HOOKS.map((hook, idx) => {
                    const cid = `hook-${idx}`;
                    return (
                      <div
                        key={cid}
                        className="rounded-xl border border-[#E6E5EE] dark:border-[#24242E] bg-white dark:bg-[#121215] p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#7C52DC] dark:text-[#A483F8]">
                            {hook.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyText(cid, hook.text)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#595766] dark:text-[#9D9BAD] hover:text-[#14131A] dark:hover:text-[#F2F2F6] shrink-0"
                          >
                            {copiedId === cid ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-500" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                        <p className="text-xs leading-relaxed text-[#14131A] dark:text-[#F2F2F6]">
                          {hook.text}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'paid' && (
              <div className="space-y-4 text-xs leading-relaxed text-[#353342] dark:text-[#D4D2E0]">
                <div className="rounded-xl border border-[#E6E5EE] dark:border-[#24242E] bg-white dark:bg-[#121215] p-3.5 space-y-2">
                  <div className="flex items-center gap-2 font-medium text-[#14131A] dark:text-[#F2F2F6]">
                    <Target className="w-4 h-4 text-[#7C52DC] dark:text-[#9670F5]" />
                    <span>Recommended Starter Budget Allocation</span>
                  </div>
                  <div className="space-y-1.5 tabular-nums">
                    <div className="flex justify-between py-1 border-b border-[#E6E5EE] dark:border-[#24242E]">
                      <span>50% · TikTok Spark & Meta Reels Retargeting</span>
                      <span className="font-medium text-[#14131A] dark:text-[#F2F2F6]">9:16 Video</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[#E6E5EE] dark:border-[#24242E]">
                      <span>30% · Google Search High-Intent Keywords</span>
                      <span className="font-medium text-[#14131A] dark:text-[#F2F2F6]">Exact Match</span>
                    </div>
                    <div className="flex justify-between py-1">
                      <span>20% · LinkedIn / YouTube Pre-Roll Demos</span>
                      <span className="font-medium text-[#14131A] dark:text-[#F2F2F6]">16:9 Video</span>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-[#E6E5EE] dark:border-[#24242E] bg-white dark:bg-[#121215] p-3.5 space-y-2">
                  <div className="font-medium text-[#14131A] dark:text-[#F2F2F6]">
                    High-Intent Search Keywords to Target
                  </div>
                  <p className="text-[#595766] dark:text-[#9D9BAD]">
                    Target people actively trying to complete deliverables rather than generic "AI chat" terms:
                  </p>
                  <ul className="space-y-1 text-[#14131A] dark:text-[#F2F2F6] list-disc ps-4">
                    <li>AI presentation maker to Google Slides</li>
                    <li>All in one AI workspace for research and coding</li>
                    <li>Turn research into formatted PDF and Word reports</li>
                    <li>AI website builder with instant hosting</li>
                  </ul>
                </div>
              </div>
            )}

            {activeTab === 'launch' && (
              <div className="space-y-3.5 text-xs leading-relaxed text-[#353342] dark:text-[#D4D2E0]">
                <div className="rounded-xl border border-[#E6E5EE] dark:border-[#24242E] bg-white dark:bg-[#121215] p-3.5 space-y-1.5">
                  <div className="flex items-center gap-2 font-medium text-[#14131A] dark:text-[#F2F2F6]">
                    <Share2 className="w-3.5 h-3.5 text-[#7C52DC] dark:text-[#9670F5]" />
                    <span>01. Micro-Creator Seeding (10k - 100k followers)</span>
                  </div>
                  <p className="text-[#595766] dark:text-[#9D9BAD]">
                    Partner with 10 productivity, student, and developer creators on YouTube Shorts and TikTok. Have them film one real workflow: asking Luna Mini a question, building a Google Slides deck, and deploying a site in under 60 seconds.
                  </p>
                </div>

                <div className="rounded-xl border border-[#E6E5EE] dark:border-[#24242E] bg-white dark:bg-[#121215] p-3.5 space-y-1.5">
                  <div className="font-medium text-[#14131A] dark:text-[#F2F2F6]">
                    02. Product Hunt & AI Directory Launch
                  </div>
                  <p className="text-[#595766] dark:text-[#9D9BAD]">
                    Upload the 16:9 Launch MP4 as your Product Hunt gallery video, let visitors test guest chat with zero sign-up wall, and list LUNA on Futurepedia, There&apos;s An AI For That, and Toolify.
                  </p>
                </div>

                <div className="rounded-xl border border-[#E6E5EE] dark:border-[#24242E] bg-white dark:bg-[#121215] p-3.5 space-y-1.5">
                  <div className="font-medium text-[#14131A] dark:text-[#F2F2F6]">
                    03. Built-in Viral Loop Inside Shared Outputs
                  </div>
                  <p className="text-[#595766] dark:text-[#9D9BAD]">
                    Every hosted website, exported deck, and shared research report introduces new viewers to LUNA AI organically—encourage users to share their hosted pages and live slide links on LinkedIn and X.
                  </p>
                </div>
              </div>
            )}

            {activeTab === 'scripts' && (
              <div className="space-y-3">
                {[
                  { id: 'vo', title: '26s Commercial Voiceover Script', body: VOICEOVER_SCRIPT },
                  { id: 'tt', title: 'TikTok & Reels Ad Caption', body: AD_CAPTIONS.tiktok },
                  { id: 'li', title: 'LinkedIn & YouTube Ad Copy', body: AD_CAPTIONS.linkedin },
                  { id: 'ph', title: 'Product Hunt Maker Comment', body: AD_CAPTIONS.productHunt },
                ].map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[#E6E5EE] dark:border-[#24242E] bg-white dark:bg-[#121215] p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#7C52DC] dark:text-[#A483F8]">
                        {item.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText(item.id, item.body)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#595766] dark:text-[#9D9BAD] hover:text-[#14131A] dark:hover:text-[#F2F2F6] shrink-0"
                      >
                        {copiedId === item.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-500" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#14131A] dark:text-[#F2F2F6]">
                      {item.body}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
