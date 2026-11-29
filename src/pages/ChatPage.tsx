import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileText,
  Info,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  createChatConversation,
  deleteChatConversation,
  fetchChatConversations,
  fetchSavedChatAgents,
  sendChatMessage,
} from '../services/api';
import type {
  ChatConversationMessage,
  ChatConversationRecord,
  NavSectionId,
  SavedAgentProjectGroup,
  SavedAgentVersionOption,
} from '../types/agent';
import { formatDateTime, formatStageLabel } from '../utils/format';

const MAX_MESSAGE_CHARS = 4000;

interface ChatPageProps {
  selectedProjectId: string | null;
  onSelectProject: (projectId: string) => void;
  onNavigate: (section: NavSectionId) => void;
  onProjectsChanged: () => void;
}

function sourceLabel(source: SavedAgentVersionOption['source']): string {
  switch (source) {
    case 'optimized':
      return 'Optimized';
    case 'manual_edit':
      return 'Manual Edit';
    case 'section_regenerated':
      return 'Section Regenerated';
    default:
      return 'Generated';
  }
}

export function ChatPage({
  selectedProjectId,
  onSelectProject,
  onNavigate,
  onProjectsChanged,
}: ChatPageProps) {
  const [agents, setAgents] = useState<SavedAgentProjectGroup[]>([]);
  const [loadingAgents, setLoadingAgents] = useState(true);
  const [agentsError, setAgentsError] = useState<string | null>(null);

  const [activeProjectId, setActiveProjectId] = useState<string | null>(selectedProjectId);
  const [activeVersionNum, setActiveVersionNum] = useState<number | null>(null);

  const [conversations, setConversations] = useState<ChatConversationRecord[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);

  const [showAgentInfo, setShowAgentInfo] = useState(false);
  const [expandedSourcesByMsg, setExpandedSourcesByMsg] = useState<Record<string, boolean>>({});
  const [expandedToolsByMsg, setExpandedToolsByMsg] = useState<Record<string, boolean>>({});

  const [draftInput, setDraftInput] = useState('');
  const [sending, setSending] = useState(false);
  const [creatingConv, setCreatingConv] = useState(false);
  const [deletingConvId, setDeletingConvId] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const loadAgents = useCallback(async () => {
    setLoadingAgents(true);
    setAgentsError(null);
    try {
      const list = await fetchSavedChatAgents();
      setAgents(list);
      setActiveProjectId((current) => {
        if (current && list.some((a) => a.projectId === current)) {
          return current;
        }
        if (selectedProjectId && list.some((a) => a.projectId === selectedProjectId)) {
          return selectedProjectId;
        }
        return list[0]?.projectId ?? null;
      });
    } catch (err) {
      setAgentsError(
        err instanceof Error ? err.message : 'Failed to load saved ForgeAI agents.'
      );
    } finally {
      setLoadingAgents(false);
    }
  }, [selectedProjectId]);

  useEffect(() => {
    void loadAgents();
  }, [loadAgents]);

  const prevSelectedProjectPropRef = useRef<string | null>(selectedProjectId);

  // Sync when TopBar switches project
  useEffect(() => {
    if (
      selectedProjectId &&
      selectedProjectId !== prevSelectedProjectPropRef.current &&
      agents.some((a) => a.projectId === selectedProjectId)
    ) {
      prevSelectedProjectPropRef.current = selectedProjectId;
      setActiveProjectId(selectedProjectId);
      setActiveVersionNum(null);
      setActiveConversationId(null);
      setChatError(null);
    }
  }, [selectedProjectId, agents]);

  const activeGroup: SavedAgentProjectGroup | null = useMemo(
    () => agents.find((a) => a.projectId === activeProjectId) ?? null,
    [agents, activeProjectId]
  );

  // Pick default version whenever activeGroup changes
  useEffect(() => {
    if (!activeGroup || activeGroup.versions.length === 0) {
      setActiveVersionNum(null);
      return;
    }
    setActiveVersionNum((current) => {
      if (current && activeGroup.versions.some((v) => v.version === current)) {
        return current;
      }
      if (
        activeGroup.savedDefaultVersion &&
        activeGroup.versions.some((v) => v.version === activeGroup.savedDefaultVersion)
      ) {
        return activeGroup.savedDefaultVersion;
      }
      return activeGroup.versions[0].version;
    });
  }, [activeGroup]);

  const activeVersion: SavedAgentVersionOption | null = useMemo(() => {
    if (!activeGroup) return null;
    return (
      activeGroup.versions.find((v) => v.version === activeVersionNum) ??
      activeGroup.versions[0] ??
      null
    );
  }, [activeGroup, activeVersionNum]);

  // Load conversations strictly scoped to (projectId, agentVersion)
  const loadConversations = useCallback(
    async (projectId: string, version: number) => {
      setLoadingConversations(true);
      setChatError(null);
      try {
        const list = await fetchChatConversations(projectId, version);
        setConversations(list);
        setActiveConversationId((current) =>
          current && list.some((c) => c.conversationId === current)
            ? current
            : list[0]?.conversationId ?? null
        );
      } catch (err) {
        setChatError(
          err instanceof Error ? err.message : 'Failed to load saved conversations.'
        );
        setConversations([]);
        setActiveConversationId(null);
      } finally {
        setLoadingConversations(false);
      }
    },
    []
  );

  useEffect(() => {
    if (activeGroup && activeVersion) {
      void loadConversations(activeGroup.projectId, activeVersion.version);
    } else {
      setConversations([]);
      setActiveConversationId(null);
    }
  }, [activeGroup, activeVersion, loadConversations]);

  const activeConversation: ChatConversationRecord | null = useMemo(
    () =>
      conversations.find((c) => c.conversationId === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConversation?.messages.length, sending]);

  const handleSelectProjectAgent = (projectId: string) => {
    setActiveProjectId(projectId);
    setActiveVersionNum(null);
    setActiveConversationId(null);
    setChatError(null);
    onSelectProject(projectId);
  };

  const handleSelectVersion = (verNum: number) => {
    setActiveVersionNum(verNum);
    setActiveConversationId(null);
    setChatError(null);
  };

  const handleNewConversation = async () => {
    if (!activeGroup || !activeVersion || !activeVersion.valid) return;
    setCreatingConv(true);
    setChatError(null);
    try {
      const res = await createChatConversation(activeGroup.projectId, activeVersion.version);
      setConversations((prev) => [res.conversation, ...prev]);
      setActiveConversationId(res.conversation.conversationId);
      onProjectsChanged();
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : 'Failed to start new conversation.'
      );
    } finally {
      setCreatingConv(false);
    }
  };

  const handleDeleteConversation = async (conversationId: string) => {
    if (!activeGroup) return;
    setDeletingConvId(conversationId);
    setChatError(null);
    try {
      await deleteChatConversation(activeGroup.projectId, conversationId);
      setConversations((prev) => {
        const next = prev.filter((c) => c.conversationId !== conversationId);
        if (activeConversationId === conversationId) {
          setActiveConversationId(next[0]?.conversationId ?? null);
        }
        return next;
      });
      onProjectsChanged();
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : 'Failed to delete conversation.'
      );
    } finally {
      setDeletingConvId(null);
    }
  };

  const handleSendMessage = async (overrideMessage?: string) => {
    if (!activeGroup || !activeVersion) return;
    const text = (overrideMessage ?? draftInput).trim();
    if (!text) return;
    if (text.length > MAX_MESSAGE_CHARS) {
      setChatError(`Message exceeds ${MAX_MESSAGE_CHARS} characters.`);
      return;
    }
    if (!activeVersion.valid) {
      setChatError(
        `Agent v${activeVersion.version} has validation errors and cannot execute.`
      );
      return;
    }

    setSending(true);
    setChatError(null);
    if (!overrideMessage) {
      setDraftInput('');
    }

    try {
      const res = await sendChatMessage(activeGroup.projectId, {
        agentVersion: activeVersion.version,
        message: text,
        conversationId: activeConversation?.conversationId ?? null,
      });

      setConversations((prev) => {
        const exists = prev.some(
          (c) => c.conversationId === res.conversation.conversationId
        );
        const next = exists
          ? prev.map((c) =>
              c.conversationId === res.conversation.conversationId
                ? res.conversation
                : c
            )
          : [res.conversation, ...prev];
        return [...next].sort(
          (a, b) =>
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
      });
      setActiveConversationId(res.conversation.conversationId);
      onProjectsChanged();
    } catch (err) {
      if (!overrideMessage) {
        setDraftInput(text);
      }
      setChatError(
        err instanceof Error ? err.message : 'Failed to execute agent chat message.'
      );
    } finally {
      setSending(false);
    }
  };

  if (loadingAgents) {
    return (
      <div className="max-w-6xl mx-auto py-12 flex items-center justify-center gap-2.5 text-sm text-slate-600">
        <Loader2 className="w-4 h-4 animate-spin text-[#1E3A8A]" />
        <span>Loading saved agents...</span>
      </div>
    );
  }

  if (agentsError) {
    return (
      <div className="max-w-4xl mx-auto bg-white border border-red-200 rounded-xl p-6 text-sm text-red-700">
        {agentsError}
      </div>
    );
  }

  if (agents.length === 0) {
    return (
      <div className="max-w-4xl mx-auto bg-white border border-slate-200 rounded-xl p-10 text-center">
        <div className="w-12 h-12 rounded-xl bg-slate-100 text-[#1E3A8A] flex items-center justify-center mx-auto mb-3">
          <Bot className="w-6 h-6" />
        </div>
        <h2 className="text-base font-semibold text-slate-900">
          No generated agents available to chat with yet
        </h2>
        <p className="mt-1.5 text-sm text-slate-600 max-w-lg mx-auto">
          Build and save at least one agent definition in Agent Builder before launching the Generic Agent Chat Runner.
        </p>
        <div className="mt-5 flex justify-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('create')}
            className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Create Agent
          </button>
          <button
            type="button"
            onClick={() => onNavigate('builder')}
            className="px-4 py-2 rounded-lg bg-[#1E3A8A] text-white text-sm font-medium hover:bg-[#1E40AF]"
          >
            Open Agent Builder
          </button>
        </div>
      </div>
    );
  }

  const def = activeVersion?.definition;
  const selectedTools = def?.tools.filter((t) => t.selected) ?? [];
  const unselectedTools = def?.tools.filter((t) => !t.selected) ?? [];

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Header & Agent/Version Selectors */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
              Chat with Agent
            </h1>
            <p className="mt-0.5 text-xs text-slate-600">
              Generic runtime executing the selected agent’s saved system prompt, retrieval config, selected tools, and output contract.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Project / Agent Selector */}
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-slate-600">Saved Agent Project</span>
              <select
                value={activeGroup?.projectId ?? ''}
                onChange={(e) => handleSelectProjectAgent(e.target.value)}
                aria-label="Select saved agent"
                className="h-9 min-w-[220px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 focus:outline-none focus:bg-white focus:border-[#1E3A8A]"
              >
                {agents.map((grp) => (
                  <option key={grp.projectId} value={grp.projectId}>
                    {grp.versions[0]?.definition.agentName || grp.projectName} ({grp.projectName})
                  </option>
                ))}
              </select>
            </label>

            {/* Agent Version Selector */}
            {activeGroup && (
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-slate-600">Agent Version</span>
                <select
                  value={activeVersion?.version ?? ''}
                  onChange={(e) => handleSelectVersion(Number(e.target.value))}
                  aria-label="Select agent version"
                  className="h-9 min-w-[200px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 focus:outline-none focus:bg-white focus:border-[#1E3A8A]"
                >
                  {activeGroup.versions.map((ver) => (
                    <option key={ver.version} value={ver.version}>
                      v{ver.version} · {sourceLabel(ver.source)}
                      {ver.isSavedDefault ? ' (Default)' : ''}
                      {!ver.valid ? ' [Invalid]' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <button
              type="button"
              onClick={() => setShowAgentInfo((v) => !v)}
              className="mt-4 inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Info className="w-3.5 h-3.5 text-[#1E3A8A]" />
              <span>{showAgentInfo ? 'Hide Agent Config' : 'Inspect Agent Config'}</span>
            </button>
          </div>
        </div>

        {/* Active Agent Summary Strip */}
        {activeGroup && activeVersion && def && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5 max-w-3xl">
              <p className="font-semibold text-slate-900">
                {def.agentName} · v{activeVersion.version} ({sourceLabel(activeVersion.source)})
              </p>
              <p className="text-slate-600">{activeGroup.agentPurpose}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-slate-600 tabular-nums">
              <span>Stage: {formatStageLabel(activeGroup.projectStage)}</span>
              <span>·</span>
              <span>
                {activeGroup.parsedDocumentCount}/{activeGroup.documentCount} parsed docs
              </span>
              <span>·</span>
              <span
                className={
                  activeVersion.valid
                    ? 'text-emerald-700 font-semibold'
                    : 'text-red-700 font-semibold'
                }
              >
                {activeVersion.valid ? 'Valid Definition' : 'Invalid Definition'}
              </span>
            </div>
          </div>
        )}

        {/* Invalid Agent Warning */}
        {activeVersion && !activeVersion.valid && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
            <div>
              <p className="font-semibold">
                Agent v{activeVersion.version} definition is invalid and cannot execute:
              </p>
              <ul className="mt-1 space-y-0.5">
                {activeVersion.validationErrors.map((err, i) => (
                  <li key={i}>• {err}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* Collapsible Dynamic Configuration Panel */}
        {showAgentInfo && activeGroup && activeVersion && def && (
          <div className="pt-4 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
              <p className="font-semibold text-slate-900">System Prompt Scope</p>
              <p className="text-slate-700">{def.systemPrompt.agentRoleAndIdentity}</p>
              <p className="font-medium text-slate-800 pt-1">Must Answer:</p>
              <ul className="text-slate-600 space-y-0.5">
                {def.systemPrompt.mustAnswerTopics.slice(0, 4).map((t, i) => (
                  <li key={i}>• {t}</li>
                ))}
              </ul>
              <p className="font-medium text-slate-800 pt-1">Must Refuse:</p>
              <ul className="text-slate-600 space-y-0.5">
                {def.systemPrompt.mustRefuseTopics.slice(0, 4).map((t, i) => (
                  <li key={i}>• {t}</li>
                ))}
              </ul>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
              <p className="font-semibold text-slate-900">Retrieval Settings</p>
              <p className="font-mono text-slate-700">
                method: {def.knowledgeConfig.retrievalMethod}
              </p>
              <p className="font-mono text-slate-700">
                chunkSize: {def.knowledgeConfig.chunkSize} · overlap:{' '}
                {def.knowledgeConfig.chunkOverlap}
              </p>
              <p className="font-mono text-slate-700">
                topK: {def.knowledgeConfig.topK} · threshold:{' '}
                {def.knowledgeConfig.similarityThreshold}
              </p>
              <p className="font-medium text-slate-800 pt-1">
                Project Documents ({activeGroup.documentNames.length}):
              </p>
              <ul className="text-slate-600 space-y-0.5">
                {activeGroup.documentNames.length === 0 ? (
                  <li>None uploaded</li>
                ) : (
                  activeGroup.documentNames.map((n) => <li key={n}>• {n}</li>)
                )}
              </ul>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
              <p className="font-semibold text-slate-900">Runtime Tool Permissions</p>
              <p className="font-medium text-emerald-700">
                Selected &amp; Enabled ({selectedTools.length}):
              </p>
              <ul className="text-slate-700 space-y-0.5">
                {selectedTools.length === 0 ? (
                  <li className="text-slate-500">None</li>
                ) : (
                  selectedTools.map((t) => (
                    <li key={t.id}>
                      • {t.toolName} <span className="font-mono text-[10px]">({t.id})</span>
                    </li>
                  ))
                )}
              </ul>
              <p className="font-medium text-slate-600 pt-1">
                Disabled / Blocked ({unselectedTools.length}):
              </p>
              <ul className="text-slate-500 space-y-0.5">
                {unselectedTools.map((t) => (
                  <li key={t.id}>• {t.toolName}</li>
                ))}
              </ul>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
              <p className="font-semibold text-slate-900">Output Contract</p>
              <p className="text-slate-700">
                <span className="font-medium">Format:</span>{' '}
                {def.outputContract.expectedOutputFormat}
              </p>
              <p className="text-slate-700">
                <span className="font-medium">Citation:</span>{' '}
                {def.outputContract.citationFormat}
              </p>
              <p className="text-slate-700">
                <span className="font-medium">Refusal:</span>{' '}
                {def.outputContract.refusalFormat}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Main Split Chat Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Conversation Sidebar (Strictly Scoped to Project + Agent Version) */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Conversations</h2>
              <p className="text-[11px] text-slate-500 font-mono">
                Scoped to v{activeVersion?.version ?? '?'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleNewConversation}
              disabled={creatingConv || !activeVersion?.valid}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1E3A8A] text-white text-xs font-medium hover:bg-[#1E40AF] disabled:opacity-50"
            >
              {creatingConv ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>New</span>
            </button>
          </div>

          <div className="max-h-[460px] overflow-y-auto divide-y divide-slate-100">
            {loadingConversations ? (
              <div className="p-4 text-xs text-slate-500 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Loading history...</span>
              </div>
            ) : conversations.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                No saved conversations for this agent version yet. Send a message below to start one.
              </div>
            ) : (
              conversations.map((conv) => {
                const isSelected = conv.conversationId === activeConversation?.conversationId;
                return (
                  <div
                    key={conv.conversationId}
                    className={`p-3 flex items-start justify-between gap-2 transition-colors ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveConversationId(conv.conversationId)}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="text-xs font-medium text-slate-900 truncate">
                        {conv.title}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                        {conv.messages.length} msgs · {formatDateTime(conv.updatedAt)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteConversation(conv.conversationId)}
                      disabled={deletingConvId === conv.conversationId}
                      aria-label={`Delete conversation ${conv.title}`}
                      className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Active Chat Thread */}
        <section className="lg:col-span-9 bg-white border border-slate-200 rounded-xl flex flex-col min-h-[540px]">
          {/* Thread Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <MessageSquare className="w-4 h-4 text-[#1E3A8A] shrink-0" />
              <span className="text-sm font-semibold text-slate-900 truncate">
                {activeConversation
                  ? activeConversation.title
                  : `${def?.agentName ?? 'Agent'} v${activeVersion?.version ?? ''} — New Session`}
              </span>
            </div>

            {activeConversation && (
              <button
                type="button"
                onClick={() => handleDeleteConversation(activeConversation.conversationId)}
                disabled={deletingConvId === activeConversation.conversationId}
                className="text-xs font-medium text-slate-600 hover:text-red-600 px-2.5 py-1 rounded-md border border-slate-200 hover:border-red-200"
              >
                Clear Conversation
              </button>
            )}
          </div>

          {/* Messages Viewport */}
          <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[520px] bg-slate-50/40">
            {!activeConversation || activeConversation.messages.length === 0 ? (
              <div className="py-6 space-y-5">
                <div className="text-center max-w-lg mx-auto">
                  <p className="text-sm font-semibold text-slate-900">
                    Ask {def?.agentName} (v{activeVersion?.version})
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Answers are grounded strictly in <span className="font-medium">{activeGroup?.projectName}</span>’s uploaded documents and configured runtime tools.
                  </p>
                </div>

                {activeGroup && activeGroup.suggestedQuestions.length > 0 && (
                  <div className="max-w-2xl mx-auto space-y-2">
                    <p className="text-xs font-medium text-slate-500 text-center">
                      Suggested questions from uploaded documents
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {activeGroup.suggestedQuestions.map((q) => (
                        <button
                          key={q}
                          type="button"
                          disabled={sending || !activeVersion?.valid}
                          onClick={() => handleSendMessage(q)}
                          className="text-left p-3 rounded-lg border border-slate-200 bg-white hover:border-[#1E3A8A] text-xs text-slate-700 transition-colors disabled:opacity-50"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              activeConversation.messages.map((msg: ChatConversationMessage) => {
                const isUser = msg.role === 'user';
                const sourcesCount = msg.sourcesRetrieved?.length ?? 0;
                const toolsCount = msg.toolsUsed?.length ?? 0;
                const showSources = Boolean(expandedSourcesByMsg[msg.id]);
                const showTools = Boolean(expandedToolsByMsg[msg.id]);

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-xl px-4 py-3 text-sm ${
                        isUser
                          ? 'bg-[#1E3A8A] text-white'
                          : 'bg-white border border-slate-200 text-slate-900'
                      }`}
                    >
                      <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>

                      {!isUser && (
                        <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center gap-3 text-slate-600">
                            <span className="font-mono text-[11px] text-slate-400">
                              {formatDateTime(msg.timestamp)}
                            </span>

                            {msg.citedDocumentNames && msg.citedDocumentNames.length > 0 && (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                <FileText className="w-3.5 h-3.5" />
                                Cited: {msg.citedDocumentNames.join(', ')}
                              </span>
                            )}

                            {msg.unavailabilityNoted && (
                              <span className="text-amber-700 font-medium">
                                Information unavailable / out-of-scope noted
                              </span>
                            )}

                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSourcesByMsg((prev) => ({
                                  ...prev,
                                  [msg.id]: !showSources,
                                }))
                              }
                              className="inline-flex items-center gap-1 font-medium text-[#1E3A8A] hover:underline"
                            >
                              {showSources ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                              <span>Sources Retrieved ({sourcesCount})</span>
                            </button>

                            {toolsCount > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedToolsByMsg((prev) => ({
                                    ...prev,
                                    [msg.id]: !showTools,
                                  }))
                                }
                                className="inline-flex items-center gap-1 font-medium text-slate-700 hover:underline"
                              >
                                <Wrench className="w-3 h-3" />
                                <span>Tools Executed ({toolsCount})</span>
                              </button>
                            )}
                          </div>

                          {/* Expandable Retrieved Chunks */}
                          {showSources && (
                            <div className="space-y-2 pt-1">
                              {sourcesCount === 0 ? (
                                <p className="text-slate-500">
                                  No chunks exceeded similarity threshold for this query.
                                </p>
                              ) : (
                                msg.sourcesRetrieved!.map((chunk) => (
                                  <div
                                    key={chunk.chunkId}
                                    className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-1"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-600">
                                      <span className="font-semibold text-slate-800">
                                        {chunk.documentName}
                                        {typeof chunk.pageNumber === 'number'
                                          ? ` · Page ${chunk.pageNumber}`
                                          : ''}
                                      </span>
                                      <span>
                                        {chunk.chunkId} · score {chunk.score.toFixed(3)}
                                      </span>
                                    </div>
                                    <p className="text-slate-700 whitespace-pre-wrap">
                                      {chunk.snippet}
                                    </p>
                                  </div>
                                ))
                              )}
                            </div>
                          )}

                          {/* Expandable Tool Execution Logs */}
                          {showTools && toolsCount > 0 && (
                            <div className="space-y-2 pt-1">
                              {msg.toolsUsed!.map((tool, tIdx) => (
                                <div
                                  key={`${tool.toolId}-${tIdx}`}
                                  className={`border rounded-lg p-2.5 space-y-1 font-mono text-[11px] ${
                                    tool.status === 'error'
                                      ? 'bg-red-50 border-red-200 text-red-900'
                                      : 'bg-slate-50 border-slate-200 text-slate-800'
                                  }`}
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="font-semibold inline-flex items-center gap-1">
                                      <Cpu className="w-3 h-3" />
                                      {tool.toolName} ({tool.toolId})
                                    </span>
                                    <span className="uppercase">{tool.status}</span>
                                  </div>
                                  <p className="text-slate-600 break-all">
                                    Input: {JSON.stringify(tool.input)}
                                  </p>
                                  <p className="break-all">
                                    Output: {JSON.stringify(tool.output)}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {sending && (
              <div className="flex items-center gap-2 text-xs text-slate-600 bg-white border border-slate-200 rounded-xl px-4 py-3 w-fit">
                <Loader2 className="w-4 h-4 animate-spin text-[#1E3A8A]" />
                <span>Retrieving project documents &amp; running agent...</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Error Banner */}
          {chatError && (
            <div className="mx-5 mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{chatError}</span>
            </div>
          )}

          {/* Input Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendMessage();
            }}
            className="p-4 border-t border-slate-200 space-y-2"
          >
            <div className="flex gap-2.5 items-end">
              <textarea
                rows={2}
                value={draftInput}
                maxLength={MAX_MESSAGE_CHARS}
                disabled={sending || !activeVersion?.valid}
                onChange={(e) => setDraftInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendMessage();
                  }
                }}
                placeholder={
                  activeVersion?.valid
                    ? `Ask ${def?.agentName ?? 'the agent'} a question... (Enter to send, Shift+Enter for new line)`
                    : 'Selected agent definition is invalid and cannot receive messages.'
                }
                className="flex-1 resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#1E3A8A] disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sending || !draftInput.trim() || !activeVersion?.valid}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-[#1E3A8A] text-white text-sm font-medium hover:bg-[#1E40AF] disabled:opacity-50 shrink-0"
              >
                {sending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>Send</span>
              </button>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>
                Project isolation enabled: only documents in “{activeGroup?.projectName}” are accessible.
              </span>
              <span className="font-mono tabular-nums">
                {draftInput.length.toLocaleString()} / {MAX_MESSAGE_CHARS.toLocaleString()} chars
              </span>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
