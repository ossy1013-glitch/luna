import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Compass,
  FileSearch,
  FileText,
  Film,
  Globe,
  Image as ImageIcon,
  Layers,
  ListTodo,
  LogIn,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  Wrench,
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
  isAdmin: boolean;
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
  theme,
  onToggleTheme,
  user,
  isAdmin,
  onOpenAuth,
  onOpenSettings,
  onSignOut,
}: SidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [toolsOpen, setToolsOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const collapsedToolsRef = useRef<HTMLDivElement>(null);

  const labels = t(language);

  const tools: Array<{ id: WorkspaceMode; label: string; icon: typeof Code2 }> = [
    { id: 'coding', label: labels.codingAgent, icon: Code2 },
    { id: 'documents', label: labels.documentStudio, icon: FileText },
    { id: 'presentations', label: labels.presentationStudio, icon: Layers },
    { id: 'research', label: labels.deepResearch, icon: Compass },
    { id: 'images', label: labels.imageStudio, icon: ImageIcon },
    { id: 'websites', label: labels.websiteBuilder, icon: Globe },
    { id: 'planning', label: labels.planningMode, icon: ListTodo },
    { id: 'files', label: labels.fileAnalysis, icon: FileSearch },
    { id: 'promo', label: labels.promoStudio, icon: Film },
  ];

  useEffect(() => {
    if (!collapsed || !toolsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (collapsedToolsRef.current && !collapsedToolsRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    };
    const onEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setToolsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onEscape);
    };
  }, [collapsed, toolsOpen]);

  const { pinnedConversations, recentConversations } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matches = conversations.filter(
      (c) =>
        !q ||
        c.title.toLowerCase().includes(q) ||
        (c.lastMessagePreview || '').toLowerCase().includes(q),
    );
    return {
      pinnedConversations: matches.filter((c) => c.pinned),
      recentConversations: matches.filter((c) => !c.pinned),
    };
  }, [conversations, searchQuery]);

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
        className={`group flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-[10px] text-[13px] transition-colors duration-150 ${
          isActive
            ? 'bg-white dark:bg-[#1E1E25] text-[#14131A] dark:text-[#F2F2F6] border border-[#E6E5EE] dark:border-[#2A2A34]'
            : 'text-[#595766] dark:text-[#9D9BAD] hover:bg-[#ECEBF2] dark:hover:bg-[#18181D] hover:text-[#14131A] dark:hover:text-[#F2F2F6] border border-transparent'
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
              className="flex-1 min-w-0 bg-transparent border-b border-[#7C52DC] dark:border-[#9670F5] text-xs focus:outline-none py-0.5 text-[#14131A] dark:text-[#F2F2F6]"
            />
            <button
              type="button"
              onClick={() => commitRename(conv.id)}
              aria-label="Save title"
              className="p-1 text-emerald-600 dark:text-emerald-400 shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              title={conv.title}
              onClick={() => {
                onSelectConversation(conv);
                onCloseMobile();
              }}
              className="flex-1 flex items-center gap-2 text-start min-w-0 py-0.5 cursor-pointer"
            >
              {conv.pinned && (
                <Pin className="w-3 h-3 shrink-0 text-[#7C52DC] dark:text-[#9670F5]" />
              )}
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
                className={`p-1 rounded-md hover:bg-[#E6E5EE]/80 dark:hover:bg-[#2A2A34] transition-colors ${
                  conv.pinned
                    ? 'text-[#7C52DC] dark:text-[#9670F5]'
                    : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                }`}
              >
                {conv.pinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
              </button>
              <button
                type="button"
                aria-label="Rename chat"
                title="Rename"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingId(conv.id);
                  setEditTitle(conv.title);
                }}
                className="p-1 rounded-md text-[#666474] dark:text-[#9492A2] hover:bg-[#E6E5EE]/80 dark:hover:bg-[#2A2A34] hover:text-[#14131A] dark:hover:text-[#F2F2F6]"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                aria-label="Delete chat"
                title="Delete"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteConversation(conv.id);
                }}
                className="p-1 rounded-md text-[#666474] dark:text-[#9492A2] hover:bg-red-500/10 hover:text-red-500"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  const isDarkTheme =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark'));

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#F7F7F9] dark:bg-[#0C0C0F] border-e border-[#E6E5EE] dark:border-[#22222B]">
      {/* Brand & Sidebar Collapse */}
      <div className="h-12 shrink-0 flex items-center justify-between px-3">
        <button
          type="button"
          onClick={() => {
            onSelectMode('chat');
            onNewChat();
            onCloseMobile();
          }}
          className="flex items-center gap-2 rounded-lg focus:outline-none"
        >
          <LunaLogo size={24} showWordmark={!collapsed} />
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:inline-flex p-1.5 rounded-[10px] text-[#666474] dark:text-[#9492A2] hover:bg-[#ECEBF2] dark:hover:bg-[#18181D] hover:text-[#14131A] dark:hover:text-[#F2F2F6] transition-colors duration-150"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="lg:hidden p-1.5 rounded-[10px] text-[#666474] dark:text-[#9492A2] hover:bg-[#ECEBF2] dark:hover:bg-[#18181D]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Primary Actions: New Chat, Search, and Single Tools Menu */}
      <div className="px-2.5 pt-1 pb-2.5 space-y-1.5">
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
          } gap-2.5 py-2 rounded-[10px] border border-[#E6E5EE] dark:border-[#24242E] bg-white dark:bg-[#16161B] hover:border-[#7C52DC]/60 dark:hover:border-[#9670F5]/60 text-[13px] font-medium text-[#14131A] dark:text-[#F2F2F6] transition-colors duration-150`}
        >
          <Plus className="w-4 h-4 shrink-0 text-[#7C52DC] dark:text-[#9670F5]" />
          {!collapsed && <span className="truncate">{labels.newChat}</span>}
        </button>

        {collapsed ? (
          <button
            type="button"
            onClick={() => {
              onToggleCollapse();
              setTimeout(() => searchInputRef.current?.focus(), 160);
            }}
            title={labels.searchConversations}
            aria-label={labels.searchConversations}
            className="w-full flex items-center justify-center px-2 py-2 rounded-[10px] text-[#666474] dark:text-[#9492A2] hover:bg-[#ECEBF2] dark:hover:bg-[#18181D] hover:text-[#14131A] dark:hover:text-[#F2F2F6] transition-colors duration-150"
          >
            <Search className="w-4 h-4" />
          </button>
        ) : (
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute start-3 top-2.5 text-[#666474] dark:text-[#9492A2]" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={labels.searchConversations}
              aria-label={labels.searchConversations}
              className="w-full ps-8 pe-7 py-2 rounded-[10px] border border-transparent hover:border-[#E6E5EE] dark:hover:border-[#24242E] focus:border-[#7C52DC] dark:focus:border-[#9670F5] bg-[#ECEBF2]/75 dark:bg-[#16161B] text-xs text-[#14131A] dark:text-[#F2F2F6] placeholder:text-[#666474] dark:placeholder:text-[#9492A2] focus:outline-none transition-colors duration-150"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute end-2 top-2 p-0.5 rounded text-[#666474] hover:text-[#14131A] dark:hover:text-[#F2F2F6]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Collapsed Desktop Icon-Rail Tools Popover */}
        {collapsed && (
          <div className="relative" ref={collapsedToolsRef}>
            <button
              type="button"
              onClick={() => setToolsOpen((o) => !o)}
              aria-expanded={toolsOpen}
              title={labels.tools}
              aria-label={labels.tools}
              className={`w-full flex items-center justify-center px-2 py-2 rounded-[10px] text-[13px] font-medium transition-colors duration-150 ${
                mode !== 'chat' || toolsOpen
                  ? 'bg-[#EDE7FA]/80 dark:bg-[#231C38] text-[#7C52DC] dark:text-[#C4AEFF]'
                  : 'text-[#4B4958] dark:text-[#A3A1B0] hover:bg-[#ECEBF2] dark:hover:bg-[#18181D] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
              }`}
            >
              <Wrench className="w-4 h-4 shrink-0" />
            </button>

            {toolsOpen && (
              <div className="absolute start-full top-0 ms-2 w-52 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] shadow-xl p-1.5 z-40 space-y-0.5">
                {tools.map((item) => {
                  const Icon = item.icon;
                  const active = mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectMode(item.id);
                        setToolsOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 ${
                        active
                          ? 'bg-[#EDE7FA] dark:bg-[#261E3D] text-[#7C52DC] dark:text-[#C4AEFF]'
                          : 'text-[#4B4958] dark:text-[#C5C3D1] hover:bg-[#F1F0F6] dark:hover:bg-[#202027]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0 text-[#7C52DC] dark:text-[#9670F5]" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectMode('admin');
                      setToolsOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 ${
                      mode === 'admin'
                        ? 'bg-[#EDE7FA] dark:bg-[#261E3D] text-[#7C52DC] dark:text-[#C4AEFF]'
                        : 'text-[#4B4958] dark:text-[#C5C3D1] hover:bg-[#F1F0F6] dark:hover:bg-[#202027]'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[#7C52DC] dark:text-[#9670F5]" />
                    <span className="truncate">{labels.adminDashboard}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Scrollable Tools & Conversation History */}
      <div className="flex-1 overflow-y-auto px-2.5 space-y-4 pb-3">
        {!collapsed && (
          <div>
            <div className="px-2.5 mb-1 text-[11px] font-medium text-[#666474] dark:text-[#7E7C8F]">
              {labels.tools}
            </div>
            <nav className="space-y-0.5" aria-label={labels.tools}>
              {tools.map((item) => {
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
                    className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-[10px] text-[13px] transition-colors duration-150 ${
                      active
                        ? 'bg-white dark:bg-[#1E1E25] text-[#7C52DC] dark:text-[#C4AEFF] font-medium border border-[#E6E5EE] dark:border-[#2A2A34]'
                        : 'text-[#595766] dark:text-[#9D9BAD] hover:bg-[#ECEBF2] dark:hover:bg-[#18181D] hover:text-[#14131A] dark:hover:text-[#F2F2F6] border border-transparent'
                    }`}
                  >
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        active ? 'text-[#7C52DC] dark:text-[#9670F5]' : ''
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    onSelectMode('admin');
                    onCloseMobile();
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-[10px] text-[13px] transition-colors duration-150 ${
                    mode === 'admin'
                      ? 'bg-white dark:bg-[#1E1E25] text-[#7C52DC] dark:text-[#C4AEFF] font-medium border border-[#E6E5EE] dark:border-[#2A2A34]'
                      : 'text-[#595766] dark:text-[#9D9BAD] hover:bg-[#ECEBF2] dark:hover:bg-[#18181D] hover:text-[#14131A] dark:hover:text-[#F2F2F6] border border-transparent'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[#7C52DC] dark:text-[#9670F5]" />
                  <span className="truncate">{labels.adminDashboard}</span>
                </button>
              )}
            </nav>
          </div>
        )}
        {!collapsed && pinnedConversations.length > 0 && (
          <div>
            <div className="px-2.5 mb-1 text-[11px] font-medium text-[#666474] dark:text-[#7E7C8F]">
              {labels.pinnedChats}
            </div>
            <div className="space-y-0.5">{pinnedConversations.map(renderConversationRow)}</div>
          </div>
        )}

        {!collapsed && (
          <div>
            <div className="px-2.5 mb-1 text-[11px] font-medium text-[#666474] dark:text-[#7E7C8F]">
              {labels.recentChats}
            </div>
            {pinnedConversations.length === 0 && recentConversations.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-[#666474] dark:text-[#7E7C8F]">
                {searchQuery ? 'No matching conversations' : labels.noConversations}
              </p>
            ) : recentConversations.length === 0 ? (
              <p className="px-2.5 py-1.5 text-xs text-[#666474] dark:text-[#7E7C8F]">
                All conversations are pinned above.
              </p>
            ) : (
              <div className="space-y-0.5">{recentConversations.map(renderConversationRow)}</div>
            )}
          </div>
        )}
      </div>

      {/* Footer: Theme Toggle, Settings & Account */}
      <div className="p-2.5 border-t border-[#E6E5EE] dark:border-[#22222B] space-y-1">
        <button
          type="button"
          onClick={onToggleTheme}
          title={isDarkTheme ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label="Toggle theme"
          className={`w-full flex items-center ${
            collapsed ? 'justify-center px-2' : 'justify-between px-2.5'
          } gap-2.5 py-1.5 rounded-[10px] text-[13px] text-[#595766] dark:text-[#9D9BAD] hover:bg-[#ECEBF2] dark:hover:bg-[#18181D] hover:text-[#14131A] dark:hover:text-[#F2F2F6] transition-colors duration-150`}
        >
          <span className="inline-flex items-center gap-2.5">
            {isDarkTheme ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
            {!collapsed && <span>{isDarkTheme ? 'Light mode' : 'Dark mode'}</span>}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile();
          }}
          title={collapsed ? labels.settings : undefined}
          className={`w-full flex items-center ${
            collapsed ? 'justify-center px-2' : 'px-2.5'
          } gap-2.5 py-1.5 rounded-[10px] text-[13px] text-[#595766] dark:text-[#9D9BAD] hover:bg-[#ECEBF2] dark:hover:bg-[#18181D] hover:text-[#14131A] dark:hover:text-[#F2F2F6] transition-colors duration-150`}
        >
          <Settings className="w-4 h-4 shrink-0" />
          {!collapsed && <span>{labels.settings}</span>}
        </button>

        {user ? (
          <div
            className={`flex items-center ${
              collapsed ? 'justify-center p-1.5' : 'justify-between px-2.5 py-1.5'
            } gap-2 rounded-[10px] hover:bg-[#ECEBF2]/70 dark:hover:bg-[#18181D] transition-colors duration-150`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover shrink-0"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-[#7C52DC] dark:bg-[#9670F5] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                  {user.displayName.slice(0, 1).toUpperCase()}
                </div>
              )}
              {!collapsed && (
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] truncate">
                    {user.displayName}
                  </div>
                  <div className="text-[11px] text-[#666474] dark:text-[#7E7C8F] truncate">
                    {user.email}
                  </div>
                </div>
              )}
            </div>
            {!collapsed && (
              <button
                type="button"
                onClick={onSignOut}
                title={labels.signOut}
                aria-label={labels.signOut}
                className="p-1.5 rounded-lg text-[#666474] dark:text-[#9492A2] hover:bg-red-500/10 hover:text-red-500 transition-colors duration-150 shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onOpenAuth();
              onCloseMobile();
            }}
            title={collapsed ? labels.signIn : undefined}
            className={`w-full flex items-center ${
              collapsed ? 'justify-center px-2' : 'px-2.5'
            } gap-2.5 py-2 rounded-[10px] text-[13px] font-medium border border-[#E6E5EE] dark:border-[#24242E] bg-white dark:bg-[#16161B] text-[#14131A] dark:text-[#F2F2F6] hover:border-[#7C52DC]/60 dark:hover:border-[#9670F5]/60 transition-colors duration-150`}
          >
            <LogIn className="w-4 h-4 shrink-0 text-[#7C52DC] dark:text-[#9670F5]" />
            {!collapsed && <span>{labels.signIn}</span>}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 ${
          collapsed ? 'w-[60px]' : 'w-[256px]'
        }`}
      >
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onCloseMobile} />
          <div className="relative w-[272px] max-w-[85vw] h-full z-10 shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}
