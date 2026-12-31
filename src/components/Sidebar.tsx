import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Check,
  Compass,
  Cpu,
  FileSearch,
  Film,
  Filter,
  FlaskConical,
  Hexagon,
  Image as ImageIcon,
  KeyRound,
  Layers,
  LayoutGrid,
  ListTodo,
  LogIn,
  LogOut,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Pin,
  PinOff,
  Scale,
  Search,
  Settings,
  SquarePen,
  Terminal,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { LunaLogo } from './LunaLogo';
import { t } from '../i18n/translations';
import type { Conversation, LanguageCode, ThemeMode, UserProfile, WorkspaceMode } from '../types/luna';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  mode: WorkspaceMode;
  onSelectMode: (mode: WorkspaceMode) => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (conv: Conversation) => void;
  onNewChat: () => void;
  onTogglePinConversation: (id: string, pinned: boolean) => void;
  onRenameConversation: (id: string, title: string) => void;
  onDeleteConversation: (id: string) => void;
  language: LanguageCode;
  theme: ThemeMode;
  onToggleTheme: () => void;
  user: UserProfile | null;
  onOpenAuth: () => void;
  onOpenSettings: () => void;
  onSignOut: () => void;
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  mode,
  onSelectMode,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onTogglePinConversation,
  onRenameConversation,
  onDeleteConversation,
  language,
  user,
  onOpenAuth,
  onOpenSettings,
  onSignOut,
}: SidebarProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [filterPinnedOnly, setFilterPinnedOnly] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const labels = t(language);

  useEffect(() => {
    if (searchOpen && !collapsed) {
      const id = window.setTimeout(() => searchInputRef.current?.focus(), 40);
      return () => window.clearTimeout(id);
    }
  }, [searchOpen, collapsed]);

  const primaryItems: Array<{
    id: WorkspaceMode;
    label: string;
    icon: typeof LayoutGrid;
  }> = [
    { id: 'arena', label: labels.arena, icon: Scale },
    { id: 'models', label: labels.models, icon: Cpu },
    { id: 'images', label: labels.images, icon: ImageIcon },
    { id: 'documents', label: labels.library, icon: LayoutGrid },
    { id: 'presentations', label: labels.presentations, icon: Layers },
    { id: 'science', label: labels.scienceQuizzes, icon: FlaskConical },
    { id: 'quran', label: labels.quranHadith, icon: BookOpen },
    { id: 'humanizer', label: labels.textHumanizer, icon: Wand2 },
    { id: 'data', label: labels.dataAnalysis, icon: BarChart3 },
    { id: 'api', label: labels.apiDocs, icon: KeyRound },
    { id: 'promo', label: labels.adStudio, icon: Film },
  ];

  const moreItems: Array<{
    id: WorkspaceMode;
    label: string;
    icon: typeof LayoutGrid;
  }> = [
    { id: 'python', label: labels.pythonCompiler, icon: Terminal },
    { id: 'research', label: labels.deepResearch, icon: Compass },
    { id: 'planning', label: labels.planningMode, icon: ListTodo },
    { id: 'files', label: labels.fileAnalysis, icon: FileSearch },
  ];

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matches = conversations.filter((c) => {
      if (filterPinnedOnly && !c.pinned) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        (c.lastMessagePreview || '').toLowerCase().includes(q)
      );
    });
    // Keep pinned at top while preserving natural flat list order
    return [...matches.filter((c) => c.pinned), ...matches.filter((c) => !c.pinned)];
  }, [conversations, searchQuery, filterPinnedOnly]);

  const commitRename = (id: string) => {
    if (editTitle.trim()) {
      onRenameConversation(id, editTitle.trim());
    }
    setEditingId(null);
  };

  const renderConversationRow = (conv: Conversation) => {
    const isActive = conv.id === activeConversationId && mode === 'chat';
    return (
      <div
        key={conv.id}
        className={`group flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors duration-150 ${
          isActive
            ? 'bg-[#E5E7EB] dark:bg-[#242426] text-[#111827] dark:text-[#FFFFFF] font-medium'
            : 'text-[#374151] dark:text-[#E2E4E9] hover:bg-[#E8EAED] dark:hover:bg-[#1E1F21]'
        }`}
      >
        {editingId === conv.id ? (
          <div className="flex items-center gap-1 w-full">
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename(conv.id);
                if (e.key === 'Escape') setEditingId(null);
              }}
              autoFocus
              className="flex-1 min-w-0 bg-transparent border-b border-[#3B5CE6] text-xs focus:outline-none py-0.5 text-[#1A1D26] dark:text-white"
            />
            <button
              type="button"
              onClick={() => commitRename(conv.id)}
              aria-label={labels.save}
              className="p-1 text-emerald-500 shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              dir="auto"
              title={conv.title}
              onClick={() => {
                onSelectConversation(conv);
                onCloseMobile();
              }}
              className="flex-1 flex items-center gap-2 text-start min-w-0 py-0.5 cursor-pointer"
            >
              {conv.pinned && <Pin className="w-3 h-3 shrink-0 text-[#7BA0FF]" />}
              <span className="truncate">{conv.title}</span>
            </button>
            <div className="opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto flex items-center gap-0.5 shrink-0 transition-opacity duration-150">
              <button
                type="button"
                aria-label={conv.pinned ? labels.unpinChat : labels.pinChat}
                title={conv.pinned ? labels.unpinChat : labels.pinChat}
                onClick={(e) => {
                  e.stopPropagation();
                  onTogglePinConversation(conv.id, !conv.pinned);
                }}
                className={`p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 ${
                  conv.pinned ? 'text-[#7BA0FF]' : 'text-[#6B7280] dark:text-[#9AA0A6]'
                }`}
              >
                {conv.pinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
              </button>
              <button
                type="button"
                aria-label={labels.rename}
                title={labels.rename}
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingId(conv.id);
                  setEditTitle(conv.title);
                }}
                className="p-1 rounded text-[#6B7280] dark:text-[#9AA0A6] hover:bg-black/10 dark:hover:bg-white/10 hover:text-[#1A1D26] dark:hover:text-white"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                aria-label={labels.delete}
                title={labels.delete}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteConversation(conv.id);
                }}
                className="p-1 rounded text-[#6B7280] dark:text-[#9AA0A6] hover:bg-red-500/15 hover:text-red-400"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  const isNewChatActive = mode === 'chat' && !activeConversationId;
  const displayName = user?.displayName || labels.guest;
  const avatarLetter = displayName.slice(0, 1).toUpperCase() || 'L';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#F3F4F6] dark:bg-[#141414] text-[#1A1D26] dark:text-[#F1F3F5] border-e border-[#E5E7EB] dark:border-white/[0.06]">
      {/* Top Header: LUNA Brand + Search + Collapse */}
      <div className="h-14 shrink-0 flex items-center justify-between px-3.5">
        <button
          type="button"
          onClick={() => {
            onSelectMode('chat');
            onNewChat();
            onCloseMobile();
          }}
          className="flex items-center gap-2 rounded-lg focus:outline-none min-w-0"
        >
          <LunaLogo size={22} showWordmark={!collapsed} />
        </button>

        {!collapsed && (
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((prev) => {
                  if (prev) setSearchQuery('');
                  return !prev;
                });
              }}
              aria-label={labels.searchConversations}
              title={labels.searchConversations}
              className={`p-2 rounded-full transition-colors duration-150 ${
                searchOpen
                  ? 'bg-black/10 dark:bg-white/10 text-[#1A1D26] dark:text-white'
                  : 'text-[#5A6375] dark:text-[#9AA0A6] hover:bg-black/5 dark:hover:bg-white/[0.07] hover:text-[#1A1D26] dark:hover:text-white'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={labels.collapseSidebar}
              title={labels.collapseSidebar}
              className="hidden lg:inline-flex p-2 rounded-full text-[#5A6375] dark:text-[#9AA0A6] hover:bg-black/5 dark:hover:bg-white/[0.07] hover:text-[#1A1D26] dark:hover:text-white transition-colors duration-150"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label={labels.closeSidebar}
              className="lg:hidden p-2 rounded-full text-[#5A6375] dark:text-[#9AA0A6] hover:bg-black/5 dark:hover:bg-white/[0.07]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Expand button when collapsed */}
      {collapsed && (
        <div className="px-2.5 pb-2 flex justify-center">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={labels.expandSidebar}
            title={labels.expandSidebar}
            className="p-2 rounded-full text-[#5A6375] dark:text-[#9AA0A6] hover:bg-black/5 dark:hover:bg-white/[0.08] hover:text-[#1A1D26] dark:hover:text-white transition-colors"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Optional inline search input toggled by top-right Search icon */}
      {!collapsed && searchOpen && (
        <div className="px-3 pb-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute start-3 top-2.5 text-[#6B7280] dark:text-[#9AA0A6]" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={labels.searchConversations}
              aria-label={labels.searchConversations}
              className="w-full ps-8 pe-7 py-1.5 rounded-full border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#1E1F22] text-xs text-[#1A1D26] dark:text-white placeholder:text-[#6B7280] dark:placeholder:text-[#9AA0A6] focus:outline-none focus:border-[#3B5CE6]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={labels.clearSearch}
                className="absolute end-2.5 top-2 text-[#6B7280] hover:text-[#1A1D26] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Scrollable Navigation & Flat History */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-5">
        {/* Primary Links */}
        <nav className="space-y-0.5 pt-1" aria-label="Primary navigation">
          <button
            type="button"
            onClick={() => {
              onSelectMode('chat');
              onNewChat();
              onCloseMobile();
            }}
            title={collapsed ? labels.newChat : undefined}
            className={`w-full flex items-center ${
              collapsed ? 'justify-center px-2' : 'px-3'
            } gap-3 py-2 rounded-full text-[13.5px] transition-colors duration-150 ${
              isNewChatActive
                ? 'bg-[#E5E7EB] dark:bg-[#232325] text-[#111827] dark:text-white font-medium'
                : 'text-[#374151] dark:text-[#E2E4E9] hover:bg-[#E8EAED] dark:hover:bg-[#1E1F21]'
            }`}
          >
            <SquarePen className="w-4 h-4 shrink-0" />
            {!collapsed && <span className="truncate">{labels.newChat}</span>}
          </button>

          {primaryItems.map((item) => {
            const Icon = item.icon;
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectMode(item.id);
                  onCloseMobile();
                }}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center ${
                  collapsed ? 'justify-center px-2' : 'px-3'
                } gap-3 py-2 rounded-full text-[13.5px] transition-colors duration-150 ${
                  active
                    ? 'bg-[#E5E7EB] dark:bg-[#232325] text-[#111827] dark:text-white font-medium'
                    : 'text-[#374151] dark:text-[#E2E4E9] hover:bg-[#E8EAED] dark:hover:bg-[#1E1F21]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              onOpenSettings();
              onCloseMobile();
            }}
            title={collapsed ? labels.customise : undefined}
            className={`w-full flex items-center ${
              collapsed ? 'justify-center px-2' : 'px-3'
            } gap-3 py-2 rounded-full text-[13.5px] text-[#374151] dark:text-[#E2E4E9] hover:bg-[#E8EAED] dark:hover:bg-[#1E1F21] transition-colors duration-150`}
          >
            <Hexagon className="w-4 h-4 shrink-0" />
            {!collapsed && <span className="truncate">{labels.customise}</span>}
          </button>

          {!collapsed && (
            <button
              type="button"
              onClick={() => setMoreOpen((o) => !o)}
              aria-expanded={moreOpen}
              className="w-full flex items-center px-3 gap-3 py-2 rounded-full text-[13.5px] text-[#374151] dark:text-[#E2E4E9] hover:bg-[#E8EAED] dark:hover:bg-[#1E1F21] transition-colors duration-150"
            >
              <MoreHorizontal className="w-4 h-4 shrink-0" />
              <span className="truncate">{moreOpen ? labels.less : labels.more}</span>
            </button>
          )}

          {!collapsed && moreOpen && (
            <div className="ps-3 space-y-0.5 pt-0.5">
              {moreItems.map((item) => {
                const Icon = item.icon;
                const active = mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectMode(item.id);
                      onCloseMobile();
                    }}
                    className={`w-full flex items-center px-3 gap-3 py-1.5 rounded-full text-[13px] transition-colors duration-150 ${
                      active
                        ? 'bg-[#E5E7EB] dark:bg-[#232325] text-[#111827] dark:text-white font-medium'
                        : 'text-[#5A6375] dark:text-[#B5B9C2] hover:bg-[#E8EAED] dark:hover:bg-[#1E1F21] hover:text-[#111827] dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </nav>

        {/* Quick Tool Shortcut */}
        {!collapsed && (
          <div className="space-y-1">
            <div className="px-3 text-[11.5px] font-medium text-[#6B7280] dark:text-[#8E939C]">
              {labels.quickTools}
            </div>
            <button
              type="button"
              onClick={() => {
                onSelectMode('python');
                onCloseMobile();
              }}
              className={`w-full flex items-center px-3 gap-3 py-1.5 rounded-full text-[13.5px] transition-colors duration-150 ${
                mode === 'python'
                  ? 'bg-[#E5E7EB] dark:bg-[#232325] text-[#111827] dark:text-white font-medium'
                  : 'text-[#374151] dark:text-[#E2E4E9] hover:bg-[#E8EAED] dark:hover:bg-[#1E1F21]'
              }`}
            >
              <Terminal className="w-4 h-4 shrink-0" />
              <span className="truncate">{labels.pythonCompiler}</span>
            </button>
          </div>
        )}

        {/* History Section ("All" + Filter toggle icon matching reference layout) */}
        {!collapsed && (
          <div className="space-y-1">
            <div className="flex items-center justify-between px-3">
              <span className="text-[11.5px] font-medium text-[#6B7280] dark:text-[#8E939C]">
                {filterPinnedOnly ? labels.pinnedChats : labels.allChats}
              </span>
              <button
                type="button"
                onClick={() => setFilterPinnedOnly((v) => !v)}
                title={filterPinnedOnly ? labels.showAllChats : labels.showPinnedChats}
                aria-label={filterPinnedOnly ? labels.showAllChats : labels.showPinnedChats}
                className={`p-1 rounded transition-colors ${
                  filterPinnedOnly
                    ? 'text-[#3B5CE6] dark:text-[#7BA0FF] bg-[#3B5CE6]/10'
                    : 'text-[#6B7280] dark:text-[#8E939C] hover:text-[#111827] dark:hover:text-white'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
              </button>
            </div>

            {filteredConversations.length === 0 ? (
              <p className="px-3 py-2 text-xs text-[#6B7280] dark:text-[#767A82]">
                {searchQuery
                  ? labels.noMatchingChats
                  : filterPinnedOnly
                    ? labels.noPinnedChats
                    : labels.noConversations}
              </p>
            ) : (
              <div className="space-y-0.5">{filteredConversations.map(renderConversationRow)}</div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Profile Row (mirrors violet initial avatar + name + Settings gear) */}
      <div className="px-3 py-2.5 shrink-0">
        {user ? (
          <div
            className={`group flex items-center ${
              collapsed ? 'justify-center' : 'justify-between'
            } gap-2 px-1 py-1 rounded-full hover:bg-black/5 dark:hover:bg-white/[0.05] transition-colors`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover shrink-0"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-[#9334E6] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                  {avatarLetter}
                </div>
              )}
              {!collapsed && (
                <span className="text-[13.5px] font-medium text-[#1A1D26] dark:text-[#F1F3F5] truncate">
                  {displayName}
                </span>
              )}
            </div>

            {!collapsed && (
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={onSignOut}
                  title={labels.signOut}
                  aria-label={labels.signOut}
                  className="opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus:opacity-100 focus:pointer-events-auto p-1.5 rounded-full text-[#6B7280] dark:text-[#9AA0A6] hover:text-red-400 transition-all"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenSettings();
                    onCloseMobile();
                  }}
                  title={labels.settings}
                  aria-label={labels.settings}
                  className="p-1.5 rounded-full text-[#5A6375] dark:text-[#C5C8CE] hover:bg-black/5 dark:hover:bg-white/[0.08] hover:text-[#1A1D26] dark:hover:text-white transition-colors"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div
            className={`flex items-center ${
              collapsed ? 'justify-center' : 'justify-between'
            } gap-2 px-1 py-1`}
          >
            <button
              type="button"
              onClick={() => {
                onOpenAuth();
                onCloseMobile();
              }}
              title={collapsed ? labels.signIn : undefined}
              className="flex items-center gap-2.5 min-w-0 text-[13.5px] font-medium text-[#1A1D26] dark:text-[#F1F3F5] hover:opacity-85 transition-opacity"
            >
              <div className="w-7 h-7 rounded-full bg-[#9334E6] text-white flex items-center justify-center shrink-0">
                <LogIn className="w-3.5 h-3.5" />
              </div>
              {!collapsed && <span className="truncate">{labels.signIn}</span>}
            </button>
            {!collapsed && (
              <button
                type="button"
                onClick={() => {
                  onOpenSettings();
                  onCloseMobile();
                }}
                title={labels.settings}
                aria-label={labels.settings}
                className="p-1.5 rounded-full text-[#5A6375] dark:text-[#C5C8CE] hover:bg-black/5 dark:hover:bg-white/[0.08] transition-colors"
              >
                <Settings className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 ${
          collapsed ? 'w-[64px]' : 'w-[260px]'
        }`}
      >
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-black/55 backdrop-blur-[2px]" onClick={onCloseMobile} />
          <div className="relative w-[272px] max-w-[85vw] h-full z-10 shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}
