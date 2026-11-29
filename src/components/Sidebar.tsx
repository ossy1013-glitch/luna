import { useState } from 'react';
import {
  Check,
  Code2,
  Compass,
  FileSpreadsheet,
  FileSearch,
  Globe,
  Image as ImageIcon,
  Layers,
  ListTodo,
  LogIn,
  LogOut,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { LunaLogo } from './LunaLogo';
import { t } from '../i18n/translations';
import type { Conversation, LanguageCode, UserProfile, WorkspaceMode } from '../types/luna';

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
  onRenameConversation: (id: string, title: string) => void;
  onDeleteConversation: (id: string) => void;
  language: LanguageCode;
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
  onRenameConversation,
  onDeleteConversation,
  language,
  user,
  isAdmin,
  onOpenAuth,
  onOpenSettings,
  onSignOut,
}: SidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');

  const labels = t(language);

  const navItems: Array<{ id: WorkspaceMode; label: string; icon: typeof MessageSquare }> = [
    { id: 'chat', label: labels.aiChat, icon: MessageSquare },
    { id: 'research', label: labels.deepResearch, icon: Compass },
    { id: 'planning', label: labels.planningMode, icon: ListTodo },
    { id: 'coding', label: labels.codingAgent, icon: Code2 },
    { id: 'websites', label: labels.websiteBuilder, icon: Globe },
    { id: 'documents', label: labels.documentStudio, icon: FileSpreadsheet },
    { id: 'presentations', label: labels.presentationStudio, icon: Layers },
    { id: 'images', label: labels.imageStudio, icon: ImageIcon },
    { id: 'files', label: labels.fileAnalysis, icon: FileSearch },
  ];

  const filteredConversations = conversations.filter((c) =>
    c.title.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const commitRename = (id: string) => {
    if (editTitle.trim()) {
      onRenameConversation(id, editTitle.trim());
    }
    setEditingId(null);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#F1EFF6]/70 dark:bg-[#111116] border-e border-[#E4E1EE] dark:border-[#292936]">
      {/* Brand + Collapse Header */}
      <div className="flex items-center justify-between px-3.5 py-3.5 border-b border-[#E4E1EE] dark:border-[#292936]">
        <button
          type="button"
          onClick={() => {
            onSelectMode('chat');
            onNewChat();
            onCloseMobile();
          }}
          className="flex items-center gap-2 focus:outline-none"
        >
          <LunaLogo size={28} showWordmark={!collapsed} />
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Toggle sidebar"
            className="hidden lg:inline-flex p-1.5 rounded-lg text-[#777386] dark:text-[#92909F] hover:bg-white dark:hover:bg-[#191922] hover:text-[#17151F] dark:hover:text-[#F7F6FA] transition-colors"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close menu"
            className="lg:hidden p-1.5 rounded-lg text-[#777386] dark:text-[#92909F] hover:bg-white dark:hover:bg-[#191922]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* New Chat & Search */}
      <div className="p-3 space-y-2.5">
        <button
          type="button"
          onClick={() => {
            onSelectMode('chat');
            onNewChat();
            onCloseMobile();
          }}
          className={`w-full flex items-center ${collapsed ? 'justify-center px-2' : 'justify-start px-3.5'} gap-2.5 py-2.5 rounded-xl bg-[#8057DC] dark:bg-[#9670F5] text-white text-sm font-medium hover:opacity-90 transition-opacity`}
        >
          <Plus className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="whitespace-nowrap">{labels.newChat}</span>}
        </button>

        {!collapsed && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute start-3 top-2.5 text-[#777386] dark:text-[#92909F]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={labels.searchConversations}
              className="w-full ps-8 pe-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#191922] text-xs text-[#17151F] dark:text-[#F7F6FA] placeholder:text-[#777386] dark:placeholder:text-[#92909F] focus:outline-none focus:border-[#8057DC] dark:focus:border-[#9670F5]"
            />
          </div>
        )}
      </div>

      {/* Scrollable Navigation & Recent Chats */}
      <div className="flex-1 overflow-y-auto px-2.5 space-y-5 pb-4">
        <nav className="space-y-0.5" aria-label="Workspaces">
          {navItems.map((item) => {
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
                className={`w-full flex items-center ${collapsed ? 'justify-center px-2' : 'px-3'} gap-2.5 py-2 rounded-xl text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-white dark:bg-[#191922] text-[#17151F] dark:text-[#F7F6FA] shadow-xs border border-[#E4E1EE] dark:border-[#292936]'
                    : 'text-[#777386] dark:text-[#92909F] hover:bg-white/60 dark:hover:bg-[#191922]/60 hover:text-[#17151F] dark:hover:text-[#F7F6FA]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-[#8057DC] dark:text-[#9670F5]' : ''}`}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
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
              title={collapsed ? labels.adminDashboard : undefined}
              className={`w-full flex items-center ${collapsed ? 'justify-center px-2' : 'px-3'} gap-2.5 py-2 rounded-xl text-[13px] font-medium transition-colors ${
                mode === 'admin'
                  ? 'bg-white dark:bg-[#191922] text-[#17151F] dark:text-[#F7F6FA] border border-[#E4E1EE] dark:border-[#292936]'
                  : 'text-[#777386] dark:text-[#92909F] hover:bg-white/60 dark:hover:bg-[#191922]/60'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0 text-[#8057DC] dark:text-[#9670F5]" />
              {!collapsed && <span className="truncate">{labels.adminDashboard}</span>}
            </button>
          )}
        </nav>

        {/* Recent Chats */}
        {!collapsed && (
          <div>
            <div className="px-3 mb-2 text-[11px] font-semibold tracking-wide text-[#777386] dark:text-[#92909F]">
              {labels.recentChats}
            </div>
            {filteredConversations.length === 0 ? (
              <p className="px-3 py-2 text-xs text-[#777386] dark:text-[#92909F]">
                {labels.noConversations}
              </p>
            ) : (
              <div className="space-y-0.5">
                {filteredConversations.map((conv) => {
                  const isActive = conv.id === activeConversationId && mode === 'chat';
                  return (
                    <div
                      key={conv.id}
                      className={`group flex items-center justify-between gap-1 px-3 py-1.5 rounded-xl text-xs transition-colors ${
                        isActive
                          ? 'bg-white dark:bg-[#191922] text-[#17151F] dark:text-[#F7F6FA] border border-[#E4E1EE] dark:border-[#292936]'
                          : 'text-[#777386] dark:text-[#92909F] hover:bg-white/60 dark:hover:bg-[#191922]/60 hover:text-[#17151F] dark:hover:text-[#F7F6FA]'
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
                            className="flex-1 bg-transparent border-b border-[#8057DC] dark:border-[#9670F5] text-xs focus:outline-none py-0.5"
                          />
                          <button
                            type="button"
                            onClick={() => commitRename(conv.id)}
                            className="p-1 text-emerald-500"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectConversation(conv);
                              onCloseMobile();
                            }}
                            className="flex-1 text-start truncate py-0.5"
                          >
                            {conv.title}
                          </button>
                          <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              aria-label="Rename chat"
                              onClick={() => {
                                setEditingId(conv.id);
                                setEditTitle(conv.title);
                              }}
                              className="p-1 rounded hover:text-[#17151F] dark:hover:text-[#F7F6FA]"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              aria-label="Delete chat"
                              onClick={() => onDeleteConversation(conv.id)}
                              className="p-1 rounded hover:text-red-500"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer: Settings + User Profile */}
      <div className="p-3 border-t border-[#E4E1EE] dark:border-[#292936] space-y-1.5">
        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile();
          }}
          title={collapsed ? labels.settings : undefined}
          className={`w-full flex items-center ${collapsed ? 'justify-center px-2' : 'px-3'} gap-2.5 py-2 rounded-xl text-[13px] font-medium text-[#777386] dark:text-[#92909F] hover:bg-white dark:hover:bg-[#191922] hover:text-[#17151F] dark:hover:text-[#F7F6FA] transition-colors`}
        >
          <Settings className="w-4 h-4 shrink-0" />
          {!collapsed && <span>{labels.settings}</span>}
        </button>

        {user ? (
          <div
            className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between'} gap-2 px-2.5 py-2 rounded-xl bg-white dark:bg-[#191922] border border-[#E4E1EE] dark:border-[#292936]`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-lg object-cover shrink-0"
                />
              ) : (
                <div className="w-7 h-7 rounded-lg bg-[#8057DC] dark:bg-[#9670F5] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                  {user.displayName.slice(0, 1).toUpperCase()}
                </div>
              )}
              {!collapsed && (
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#17151F] dark:text-[#F7F6FA] truncate">
                    {user.displayName}
                  </div>
                  <div className="text-[11px] text-[#777386] dark:text-[#92909F] truncate">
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
                className="p-1.5 rounded-lg text-[#777386] dark:text-[#92909F] hover:text-red-500 transition-colors shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className={`w-full flex items-center ${collapsed ? 'justify-center px-2' : 'px-3'} gap-2.5 py-2 rounded-xl text-[13px] font-medium bg-white dark:bg-[#191922] border border-[#E4E1EE] dark:border-[#292936] text-[#17151F] dark:text-[#F7F6FA] hover:border-[#8057DC] dark:hover:border-[#9670F5] transition-colors`}
          >
            <LogIn className="w-4 h-4 shrink-0 text-[#8057DC] dark:text-[#9670F5]" />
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
          collapsed ? 'w-[72px]' : 'w-[268px]'
        }`}
      >
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={onCloseMobile} />
          <div className="relative w-[280px] max-w-[85vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
