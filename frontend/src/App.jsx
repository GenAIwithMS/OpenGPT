import React, { useState, useEffect, useRef, useLayoutEffect, lazy, Suspense } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import SearchPalette, { searchActionIcons } from './components/SearchPalette';
import { OPEN_SETTINGS_EVENT } from './components/ModelPicker';
import MessageList from './components/MessageList';
import MessageInput from './components/MessageInput';
import ConfirmationModal from './components/ConfirmationModal';
import CodeView from './components/CodeView';
import SettingsModal from './components/settings/SettingsModal';
import { useSettings } from './hooks/useSettings';
import { getPreferences } from './lib/preferences';
import { useShortcuts } from './lib/shortcuts';
import { notifyFinished } from './lib/notify';
import { useThreads } from './hooks/useThreads';
import { useProjects } from './hooks/useProjects';
import { useAgentSessions } from './hooks/useAgentSessions';
import AgentView from './components/agent/AgentView';
import ProjectView, { NewProjectDialog, ProjectSettingsDialog } from './components/projects/ProjectView';
import { useChat } from './hooks/useChat';
import { useCodeWorkspace } from './hooks/useCodeWorkspace';
import { agentService, chatService, projectService } from './services/api';
import { buildAttachmentPreview, removeThreadAttachments } from './lib/attachmentPreview';
import { Folder, X } from 'lucide-react';
import Logo from './components/Logo';

// Only needed for deep research, so it loads on first use.
const ResearchPanel = lazy(() => import('./components/ResearchPanel'));

const ERROR_TOAST_MS = 6000;

// Derive the active thread id from the URL path:
//   /                 -> new chat
//   /chat             -> new chat
//   /chat/new         -> new chat
//   /chat/<threadId>  -> that thread
function threadIdFromPath(pathname) {
  const path = pathname.replace(/\/+$/, '');
  if (path === '' || path === '/chat' || path === '/chat/new') return null;
  const m = path.match(/^\/chat\/(.+)$/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    // Malformed escape like /chat/%E0: treat it as a new chat.
    return null;
  }
}

// /project/<id> -> that project's page (its chats, instructions and files).
function projectIdFromPath(pathname) {
  const m = pathname.replace(/\/+$/, '').match(/^\/project\/([^/]+)$/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

// /code and /code/... show the coding agent screen instead of the chat.
const isCodePath = (pathname) => /^\/code(\/|$)/.test(pathname);

// /code/<sessionId> -> that coding session; /code -> the Code landing page.
function codeSessionIdFromPath(pathname) {
  const m = pathname.replace(/\/+$/, '').match(/^\/code\/([^/]+)$/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

// /agent and /agent/<sessionId> show the Agent page.
const isAgentPath = (pathname) => /^\/agent(\/|$)/.test(pathname);
function agentSessionIdFromPath(pathname) {
  const m = pathname.replace(/\/+$/, '').match(/^\/agent\/([^/]+)$/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

const TempChatIcon = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="lucide lucide-message-circle-dashed lucide-message-circle-dashed"
    {...props}
  >
    <path d="M10.1 2.182a10 10 0 0 1 3.8 0" />
    <path d="M13.9 21.818a10 10 0 0 1-3.8 0" />
    <path d="M17.609 3.72a10 10 0 0 1 2.69 2.7" />
    <path d="M2.182 13.9a10 10 0 0 1 0-3.8" />
    <path d="M20.28 17.61a10 10 0 0 1-2.7 2.69" />
    <path d="M21.818 10.1a10 10 0 0 1 0 3.8" />
    <path d="M3.721 6.391a10 10 0 0 1 2.7-2.69" />
    <path d="m6.163 21.117-2.906.85a1 1 0 0 1-1.236-1.169l.965-2.98" />
  </svg>
);

const TempChatCheckedIcon = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="lucide lucide-message-circle-dashed-check lucide-message-circle-dashed-check"
    {...props}
  >
    <path d="M10.1 2.182a10 10 0 0 1 3.8 0" />
    <path d="M13.9 21.818a10 10 0 0 1-3.8 0" />
    <path d="M17.609 3.72a10 10 0 0 1 2.69 2.7" />
    <path d="M2.182 13.9a10 10 0 0 1 0-3.8" />
    <path d="M20.28 17.61a10 10 0 0 1-2.7 2.69" />
    <path d="M21.818 10.1a10 10 0 0 1 0 3.8" />
    <path d="M3.721 6.391a10 10 0 0 1 2.7-2.69" />
    <path d="m6.163 21.117-2.906.85a1 1 0 0 1-1.236-1.169l.965-2.98" />
    <path d="m8.5 12 2.2 2.2 4.8-4.8" />
  </svg>
);

// Welcome headings for an empty chat; one is picked at random each time
const GREETINGS = [
  'How can I help you today?',
  'What are you working on?',
  "What's on your mind today?",
  'Where should we begin?',
  'What would you like to explore?',
  'Ready when you are.',
  'What can I do for you?',
  'How can I make your day easier?',
  "Let's figure it out together.",
  'What shall we dive into?',
];

const randomGreeting = (current) => {
  const options = GREETINGS.filter((g) => g !== current);
  return options[Math.floor(Math.random() * options.length)];
};

/**
 * The whole app: reads the URL (`/chat`, `/chat/<id>`, `/project/<id>`, `/code`,
 * `/code/<id>`, `?temporary-chat=true`) and lays out the sidebar, the chat, project or Code page, the
 * settings popup, the search window and the keyboard shortcuts. Chat state
 * comes from `useChat`, the thread list from `useThreads`, the Code page's
 * workspace from `useCodeWorkspace`, and settings from `useSettings`.
 */
function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlThreadId = threadIdFromPath(location.pathname);
  const urlProjectId = projectIdFromPath(location.pathname);
  const isCodeView = isCodePath(location.pathname);
  const codeSessionId = isCodeView ? codeSessionIdFromPath(location.pathname) : null;
  const code = useCodeWorkspace(isCodeView);
  const isAgentView = isAgentPath(location.pathname);
  const agentSessionId = isAgentView ? agentSessionIdFromPath(location.pathname) : null;
  const agent = useAgentSessions(isAgentView);
  const [agentSessionToDelete, setAgentSessionToDelete] = useState(null);
  const appSettings = useSettings();
  // Which settings page is open (null: the popup is closed).
  const [settingsSection, setSettingsSection] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  // Other parts of the UI can open a settings page (e.g. the model menu's "Change").
  useEffect(() => {
    const onOpen = (e) => setSettingsSection(e.detail || 'general');
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
  }, []);
  const [codeSessionToDelete, setCodeSessionToDelete] = useState(null);
  // Temporary mode is driven by the `?temporary-chat=true` URL query param, so
  // it survives refreshes and is shareable. A temp chat is never persisted.
  const tempFromUrl = searchParams.get('temporary-chat') === 'true';
  const [currentThreadId, setCurrentThreadId] = useState(urlThreadId || null);
  // Temporary chat mode: the conversation lives only in the current session and
  // is never added to the persisted sidebar history. Initialized from the URL.
  const [isTempChat, setIsTempChat] = useState(tempFromUrl);
  // Set right before navigating to a freshly created thread so useChat skips
  // its backend reload (the messages were just streamed into the UI).
  const skipLoadRef = useRef(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [threadToDelete, setThreadToDelete] = useState(null);
  const [appError, setAppError] = useState(null);

  const {
    threads,
    loading: threadsLoading,
    error: threadsError,
    fetchThreads,
    updateThreadTitle,
    clearError: clearThreadsError,
  } = useThreads();

  // Projects: chats grouped with shared instructions and files.
  const { projects, fetchProjects, createProject } = useProjects();
  // The New project dialog: false, or {moveThreadId} (a chat to move into the new project, or null).
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState(null);
  const [projectSettingsId, setProjectSettingsId] = useState(null);
  // Bumped when a project's chats change, so its open page reloads.
  const [projectRefresh, setProjectRefresh] = useState(0);

  // Keep the active thread in sync with the URL (deep links, back/forward).
  useEffect(() => {
    const id = urlThreadId || null;
    setCurrentThreadId((prev) => (prev === id ? prev : id));
  }, [urlThreadId]);

  // Called when the backend creates a brand-new thread (first message in a
  // "New Chat"). Silently updates the URL without interrupting the user.
  // In temporary-chat mode this is a no-op so the chat never becomes a
  // persisted thread in the sidebar/history.
  const handleThreadCreated = (id) => {
    if (isTempChat) return;
    skipLoadRef.current = true;
    setCurrentThreadId(id);
    navigate(`/chat/${encodeURIComponent(id)}`, { replace: true });
    fetchThreads();
  };

  const {
    messages,
    loading: chatLoading,
    error: chatError,
    clearError: clearChatError,
    sendMessage,
    regenerate,
    editMessage,
    updateReport,
    replaceMessage,
    reset: resetChat,
    streamingProgress,
    stop,
  } = useChat(currentThreadId, handleThreadCreated, skipLoadRef, isTempChat);

  // The open project: its page, or the project of the open chat.
  const currentThread = threads.find((t) => t.thread_id === currentThreadId);
  const currentProjectId = urlProjectId || currentThread?.project_id || null;
  const currentProject = projects.find((p) => p.id === currentProjectId) || null;

  // `action` 'newChat' puts the cursor in the project page's message box.
  const handleOpenProject = (id, action = null) => {
    setIsSidebarOpen(false);
    setPendingAttachments([]);
    setResearchPanel(null);
    navigate(`/project/${encodeURIComponent(id)}`, action ? { state: { projectAction: action } } : undefined);
  };

  const handlePinThread = async (threadId, pinned) => {
    try {
      await chatService.pinThread(threadId, pinned);
      await fetchThreads();
    } catch (e) {
      setAppError(e.message || 'Could not pin the chat.');
    }
  };

  const handlePinProject = async (id, pinned) => {
    try {
      await projectService.pin(id, pinned);
      await fetchProjects();
    } catch (e) {
      setAppError(e.message || 'Could not pin the project.');
    }
  };

  const handleRenameProject = async (id, name) => {
    try {
      await projectService.update(id, { name });
      await fetchProjects();
      setProjectRefresh((n) => n + 1);
    } catch (e) {
      setAppError(e.message || 'Could not rename the project.');
    }
  };

  // From "Move to project > New project" the chat moves into the new project
  // and stays open; otherwise the new project's page opens.
  const handleCreateProject = async (name) => {
    const moveThreadId = newProjectOpen?.moveThreadId;
    const project = await createProject(name);
    if (moveThreadId) await handleMoveThread(moveThreadId, project.id);
    else handleOpenProject(project.id);
  };

  const handleMoveThread = async (threadId, projectId) => {
    try {
      await chatService.moveThread(threadId, projectId);
      await Promise.all([fetchThreads(), fetchProjects()]);
      setProjectRefresh((n) => n + 1);
    } catch (e) {
      setAppError(e.message || 'Could not move the chat.');
    }
  };

  const confirmDeleteProject = async () => {
    const project = projectToDelete;
    try {
      await projectService.remove(project.id);
      threads.filter((t) => t.project_id === project.id).forEach((t) => removeThreadAttachments(t.thread_id));
      setProjectToDelete(null);
      if (currentProjectId === project.id) {
        setCurrentThreadId(null);
        navigate('/chat');
      }
      await Promise.all([fetchThreads(), fetchProjects()]);
    } catch (e) {
      setProjectToDelete(null);
      setAppError(e.message || 'Could not delete the project.');
    }
  };

  // The first message on a project's page: create the chat in the project,
  // open it and send. Returns false when nothing was sent.
  const handleProjectSend = async (message, tools = [], attachments = []) => {
    let created;
    try {
      created = await chatService.createThread(urlProjectId);
    } catch (e) {
      setAppError(e.message || 'Could not start the chat.');
      return false;
    }
    const id = created.thread_id;
    setUploadingAttachment(true);
    setPendingAttachments([]);
    try {
      const sending = sendMessage(message, tools, id, attachments);
      // The chat already shows the message: don't reload it from the server.
      skipLoadRef.current = true;
      setIsTempChat(false);
      setCurrentThreadId(id);
      navigate(`/chat/${encodeURIComponent(id)}`);
      const sent = await sending;
      fetchThreads();
      fetchProjects();
      return sent !== false;
    } catch (error) {
      console.error('Error sending message with attachments:', error);
      setPendingAttachments(error.remainingAttachments || attachments);
      return false;
    } finally {
      setUploadingAttachment(false);
    }
  };

  // Deep research side panel: which message it shows and which view
  // ('activity' while the agent works, 'report' to review the result). It
  // opens by itself when a run starts, moves to the report once that is being
  // written, and can be reopened from the cards in the message.
  const [researchPanel, setResearchPanel] = useState(null);
  const researchMessage = researchPanel ? messages[researchPanel.index] : null;
  const runningResearchIndex = messages.findIndex(
    (m) => m.streaming && m.tool_used === 'deep_research'
  );
  const reportStarted = runningResearchIndex !== -1 && !!messages[runningResearchIndex].content;

  useEffect(() => {
    if (runningResearchIndex !== -1) {
      setResearchPanel({ index: runningResearchIndex, view: reportStarted ? 'report' : 'activity' });
    }
  }, [runningResearchIndex, reportStarted]);

  const handleOpenResearch = (index, view) => {
    setResearchPanel((open) =>
      open && open.index === index && open.view === view ? null : { index, view }
    );
  };

  // Centered layout (welcome heading + input in the middle of the viewport)
  // only when the conversation has no messages yet. Driven purely by message
  // count so it resets on new/temp chat and matches a refresh of an existing chat.
  const centered = messages.length === 0;

  // A fresh greeting every time the empty (welcome) screen comes up
  const [greeting, setGreeting] = useState(() => randomGreeting());
  useEffect(() => {
    if (centered) setGreeting((current) => randomGreeting(current));
  }, [centered, currentThreadId]);

  // Smoothly slide the input between the centered (empty) and bottom states by
  // translating it up from the bottom. Only `transform` is animated so there is
  // no layout shift or snap.
  const chatSectionRef = useRef(null);
  const inputBlockRef = useRef(null);
  const [slideUp, setSlideUp] = useState(0);
  const [inputHeight, setInputHeight] = useState(0);

  // The slide is animated only after the first measurement on screen, so the
  // input doesn't glide into place when the chat page appears (e.g. coming
  // back from the Code page).
  const [slideReady, setSlideReady] = useState(false);

  useLayoutEffect(() => {
    const block = inputBlockRef.current;
    const section = chatSectionRef.current;
    // Not on screen (the Code page is showing): measure again when it returns.
    if (!block || !section) {
      setSlideReady(false);
      return undefined;
    }
    const measure = () => {
      // The scroll area reserves the input's height at the bottom, keeping the
      // last message visible above the absolute input.
      const blockH = block.offsetHeight;
      setInputHeight(blockH);
      setSlideUp(centered ? Math.max(0, section.clientHeight / 2 - blockH / 2) : 0);
    };
    measure();
    // The window or the input's height can change while nothing else does.
    const observer = new ResizeObserver(measure);
    observer.observe(section);
    observer.observe(block);
    const frame = requestAnimationFrame(() => setSlideReady(true));
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [centered, isCodeView, messages.length, isTempChat, chatLoading, uploadingAttachment]);

  const handleNewThread = () => {
    // New chat stays client-side until the first message is sent; the backend
    // then creates the thread and the URL is updated silently. Clearing the
    // temporary-chat query param exits temp mode.
    // Also stops a first reply that is still streaming in a new chat.
    resetChat();
    setCurrentThreadId(null);
    const temporary = getPreferences().temporary_by_default; // General setting
    setIsTempChat(temporary);
    setIsSidebarOpen(false);
    setPendingAttachments([]);
    setResearchPanel(null);
    navigate(temporary ? '/chat?temporary-chat=true' : '/chat');
  };

  // A reply finished while OpenGPT was in another tab: notify (General settings).
  const wasLoadingRef = useRef(false);
  useEffect(() => {
    if (wasLoadingRef.current && !chatLoading) {
      notifyFinished('OpenGPT', 'Your reply is ready.');
      // A chat started on a project page is listed once its first reply is saved.
      if (currentThreadId && !isTempChat && !threads.some((t) => t.thread_id === currentThreadId)) fetchThreads();
    }
    wasLoadingRef.current = chatLoading;
  }, [chatLoading]);

  // Toggle temporary (session-only) chat mode. When On, the conversation is
  // never persisted to the sidebar history; when Off, chats are saved normally.
  // The toggle only appears on the New Chat screen, so we reset any active
  // thread and return to a fresh new chat when toggling.
  const toggleTempChat = () => {
    const next = !isTempChat;
    setIsTempChat(next);
    setCurrentThreadId(null);
    setIsSidebarOpen(false);
    setResearchPanel(null);
    // Reflect temp mode in the URL so it survives refresh and is shareable.
    navigate(next ? '/chat?temporary-chat=true' : '/chat');
  };

  const handleOpenAgent = () => {
    setIsSidebarOpen(false);
    setResearchPanel(null);
    navigate('/agent');
  };

  const handleOpenCode = () => {
    setIsSidebarOpen(false);
    setResearchPanel(null);
    navigate('/code');
  };

  const handleThreadSelect = (threadId) => {
    setIsTempChat(false);
    setCurrentThreadId(threadId);
    setIsSidebarOpen(false);
    setPendingAttachments([]);
    setResearchPanel(null);
    navigate(`/chat/${encodeURIComponent(threadId)}`);
  };

  const handleThreadDelete = (threadId) => {
    setThreadToDelete(threadId);
    setDeleteModalOpen(true);
  };

  const confirmDeleteThread = async () => {
    if (!threadToDelete) return;
    
    try {
      // Call the delete API
      await chatService.deleteThread(threadToDelete);
      removeThreadAttachments(threadToDelete);

      // If deleting current thread, switch to another or go to new chat
      if (threadToDelete === currentThreadId) {
        const remainingThreads = threads.filter(t => t.thread_id !== threadToDelete);
        if (remainingThreads.length > 0) {
          const nextId = remainingThreads[0].thread_id;
          setCurrentThreadId(nextId);
          navigate(`/chat/${encodeURIComponent(nextId)}`);
        } else {
          setCurrentThreadId(null);
          navigate('/chat');
        }
      }
      
      // Refresh threads list (and project chat counts)
      await fetchThreads();
      fetchProjects();
      setProjectRefresh((n) => n + 1);
      
      // Close modal and reset state
      setDeleteModalOpen(false);
      setThreadToDelete(null);
    } catch (error) {
      console.error('Error deleting thread:', error);
      setAppError(`Failed to delete chat: ${error.message}`);
      setDeleteModalOpen(false);
      setThreadToDelete(null);
    }
  };

  const cancelDeleteThread = () => {
    setDeleteModalOpen(false);
    setThreadToDelete(null);
  };

  // Returns false when the message was not sent, so the input keeps the prompt.
  const handleSendMessage = async (message, tools = [], attachments = []) => {
    // Attachment flow: the user's message (with its attachments)
    // is shown instantly and the document(s) are uploaded together with the
    // prompt so the backend processes them as one request. Attachments are
    // cleared only after a successful send.
    if (attachments.length > 0 && isTempChat) {
      alert('Document upload is not available in Temporary Chat.');
      return false;
    }

    const pending = attachments;
    // Optimistically hand the message + attachments to the chat hook, which
    // renders the user message immediately and uploads the docs itself.
    try {
      setUploadingAttachment(true);
      // The previews move into the chat with the message, so clear them from
      // the input right away (restored below if the send fails).
      setPendingAttachments([]);
      const sent = await sendMessage(message, tools, null, pending);
      // Refresh threads so a newly created chat (and updated titles) show in the
      // sidebar — skipped for temporary chats, which must not be persisted.
      if (sent && !isTempChat) fetchThreads();
      return sent !== false;
    } catch (error) {
      // The upload failed (the error toast shows why). Put back the files that
      // were not uploaded; the input restores the prompt.
      console.error('Error sending message with attachments:', error);
      setPendingAttachments(error.remainingAttachments || pending);
      return false;
    } finally {
      setUploadingAttachment(false);
    }
  };

  // Add a file as a pending attachment (shown as a chip). It is only uploaded
  // when the message is sent, matching ChatGPT's behavior.
  const handleAddAttachment = (file) => {
    if (isTempChat) {
      alert('Document upload is not available in Temporary Chat.');
      return;
    }
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setPendingAttachments((prev) => [...prev, { id, file, previewLoading: true }]);
    // Build the preview (PDF first page / text snippet) in the background and
    // fill it into the card once ready.
    buildAttachmentPreview(file).then((preview) => {
      setPendingAttachments((prev) =>
        prev.map((a) => (a.id === id ? { ...a, preview, previewLoading: false } : a))
      );
    });
  };

  const handleRemoveAttachment = (id) => {
    setPendingAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  const toggleSidebar = () => {
    setIsSidebarOpen(!isSidebarOpen);
  };

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const toggleSidebarCollapse = () => {
    setIsSidebarCollapsed((c) => !c);
  };

  // A new temporary (session-only) chat: Ctrl/Cmd+Shift+U or the search window.
  const startTemporaryChat = () => {
    setSettingsSection(null);
    resetChat();
    setCurrentThreadId(null);
    setIsTempChat(true);
    setIsSidebarOpen(false);
    setPendingAttachments([]);
    setResearchPanel(null);
    navigate('/chat?temporary-chat=true');
  };

  // Keyboard shortcuts (listed in Settings > Shortcuts; see lib/shortcuts.js).
  const isDesktop = () => window.innerWidth >= 1024;
  useShortcuts({
    newChat: () => { setSettingsSection(null); handleNewThread(); },
    temporaryChat: startTemporaryChat,
    openCode: () => { setSettingsSection(null); handleOpenCode(); },
    searchChats: () => {
      setSettingsSection(null);
      setSearchOpen((open) => !open);
    },
    toggleSidebar: () => (isDesktop() ? toggleSidebarCollapse() : setIsSidebarOpen((open) => !open)),
    focusInput: () => {
      setSettingsSection(null);
      // The chat or Code page message box (the last enabled one on the page).
      const boxes = [...document.querySelectorAll('textarea')].filter((t) => !t.disabled && t.offsetParent);
      boxes[boxes.length - 1]?.focus();
    },
    openSettings: () => setSettingsSection((open) => (open ? null : 'general')),
    showShortcuts: () => setSettingsSection('shortcuts'),
  });

  // One error toast; it closes by itself after a few seconds.
  const toastError = appError || chatError || threadsError;
  const dismissError = () => {
    setAppError(null);
    clearChatError();
    clearThreadsError();
  };
  useEffect(() => {
    if (!toastError) return;
    const timer = setTimeout(dismissError, ERROR_TOAST_MS);
    return () => clearTimeout(timer);
  }, [toastError]);

  // Keep temp mode in sync with the URL (refresh, back/forward, shared links).
  useEffect(() => {
    setIsTempChat(tempFromUrl);
  }, [tempFromUrl]);

  return (
    <div className="flex h-screen bg-chat-bg text-white overflow-hidden">
      {/* Sidebar */}
      {/* On the Code page the sidebar lists the project's coding sessions. */}
      <Sidebar
        threads={isCodeView
          ? code.sessions.map((s) => ({ thread_id: s.id, title: s.title }))
          : isAgentView
            ? agent.sessions.map((s) => ({ thread_id: s.id, title: s.title }))
            : threads.filter((t) => !t.project_id)}
        currentThreadId={isCodeView ? codeSessionId : isAgentView ? agentSessionId : currentThreadId}
        onThreadSelect={isCodeView
          ? (id) => { setIsSidebarOpen(false); navigate(`/code/${encodeURIComponent(id)}`); }
          : isAgentView
            ? (id) => { setIsSidebarOpen(false); navigate(`/agent/${encodeURIComponent(id)}`); }
            : handleThreadSelect}
        onNewThread={handleNewThread}
        onThreadRename={isCodeView
          ? (id, title) => code.renameSession(id, title).catch((e) => setAppError(e.message))
          : isAgentView
            ? (id, title) => agentService.rename(id, title).then(agent.refresh).catch((e) => setAppError(e.message))
            : updateThreadTitle}
        onThreadDelete={isCodeView ? setCodeSessionToDelete : isAgentView ? setAgentSessionToDelete : handleThreadDelete}
        listLabel={isCodeView ? (code.project ? `Sessions · ${code.project.name}` : 'Sessions')
          : isAgentView ? 'Agent sessions' : 'Recents'}
        emptyText={isCodeView ? (code.project ? 'No sessions yet' : 'Open a folder to start')
          : isAgentView ? 'No tasks yet' : 'No chats yet'}
        isSidebarOpen={isSidebarOpen}
        toggleSidebar={toggleSidebar}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapse}
        isCodeActive={isCodeView}
        onOpenCode={handleOpenCode}
        isAgentActive={isAgentView}
        onOpenAgent={handleOpenAgent}
        agentNeedsYou={agent.needsYou}
        displayName={appSettings.displayName}
        onOpenSettings={(section) => { setIsSidebarOpen(false); setSettingsSection(section); }}
        onOpenSearch={() => { setIsSidebarOpen(false); setSearchOpen(true); }}
        projects={isCodeView || isAgentView ? null : projects}
        currentProjectId={currentProjectId}
        onOpenProject={handleOpenProject}
        onNewProject={(moveThreadId = null) => { setIsSidebarOpen(false); setNewProjectOpen({ moveThreadId }); }}
        projectThreads={threads.filter((t) => t.project_id)}
        onNewProjectChat={(id) => handleOpenProject(id, 'newChat')}
        onProjectSettings={(id) => { setIsSidebarOpen(false); setProjectSettingsId(id); }}
        onRenameProject={handleRenameProject}
        onDeleteProject={setProjectToDelete}
        onPinProject={handlePinProject}
        onPinThread={isCodeView || isAgentView ? null : handlePinThread}
        onMoveThread={isCodeView || isAgentView ? null : handleMoveThread}
      />

      {projectSettingsId && (
        <ProjectSettingsDialog
          projectId={projectSettingsId}
          onClose={() => setProjectSettingsId(null)}
          onChanged={() => { fetchProjects(); setProjectRefresh((n) => n + 1); }}
        />
      )}

      {newProjectOpen && (
        <NewProjectDialog onClose={() => setNewProjectOpen(false)} onCreate={handleCreateProject} />
      )}

      {searchOpen && (
        <SearchPalette
          threads={threads}
          onClose={() => setSearchOpen(false)}
          onOpenChat={handleThreadSelect}
          onOpenProject={(id) => { code.setProject(id); navigate('/code'); }}
          onOpenSession={(projectId, id) => { code.setProject(projectId); navigate(`/code/${encodeURIComponent(id)}`); }}
          actions={[
            { id: 'new', title: 'New chat', icon: searchActionIcons.MessageCirclePlus, run: handleNewThread },
            { id: 'temporary', title: 'Temporary chat', icon: searchActionIcons.MessageCircleDashed,
              run: startTemporaryChat },
            { id: 'code', title: 'OpenGPT Code', icon: searchActionIcons.Code2, run: handleOpenCode },
            { id: 'agent', title: 'Agent', icon: searchActionIcons.Bot, run: handleOpenAgent },
            { id: 'settings', title: 'Settings', icon: searchActionIcons.Settings, run: () => setSettingsSection('general') },
          ]}
        />
      )}

      {settingsSection && (
        <SettingsModal
          section={settingsSection}
          onSectionChange={setSettingsSection}
          onClose={() => setSettingsSection(null)}
          settings={appSettings.settings}
          save={appSettings.save}
          displayName={appSettings.displayName}
          error={appSettings.error}
        />
      )}

      {isCodeView ? (
        <CodeView
          sessionId={codeSessionId}
          status={code.status}
          workspace={code}
          onSessionCreated={(id) => { navigate(`/code/${encodeURIComponent(id)}`); code.refreshSessions(); }}
        />
      ) : isAgentView ? (
        <AgentView
          sessionId={agentSessionId}
          onCreated={(id) => { navigate(`/agent/${encodeURIComponent(id)}`); agent.refresh(); }}
          onChanged={agent.refresh}
        />
      ) : urlProjectId ? (
        <main className="flex-1 min-w-0 flex flex-col h-screen relative pt-14 lg:pt-0">
          <ProjectView
            projectId={urlProjectId}
            onSendMessage={handleProjectSend}
            onAddAttachment={handleAddAttachment}
            onRemoveAttachment={handleRemoveAttachment}
            pendingAttachments={pendingAttachments}
            uploadingAttachment={uploadingAttachment}
            disabled={uploadingAttachment}
            onOpenChat={handleThreadSelect}
            onChanged={fetchProjects}
            onDelete={setProjectToDelete}
            refreshKey={projectRefresh}
            action={location.state?.projectAction}
            actionKey={location.key}
          />
        </main>
      ) : (
      /* Main Chat Area */
      <main className="flex-1 min-w-0 flex flex-col h-screen relative">
          {/* Header — spans the full width, above both the chat and the research panel */}
          <div className="flex-shrink-0 px-4 pt-4 pb-2 lg:py-3 bg-chat-bg">
            {/* pl-12 and 40px height: beside and centred on the mobile menu button (fixed at top left) */}
            <div className="flex min-h-[40px] lg:min-h-[32px] items-center justify-between pl-12 lg:pl-0">
              {/* The sidebar already shows the name on desktop; show it here only when the sidebar is a rail */}
              <div className="flex min-w-0 items-center gap-3">
                <Logo className={`h-5 shrink-0 text-white ${isSidebarCollapsed ? '' : 'lg:hidden'}`} />
                {/* A chat in a project: the project's name, back to its page */}
                {currentProject && currentThreadId && (
                  <button
                    type="button"
                    onClick={() => handleOpenProject(currentProject.id)}
                    className="flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1 text-sm text-gray-300 hover:bg-white/[0.04] hover:text-white"
                  >
                    <Folder size={15} className="shrink-0" />
                    <span className="truncate">{currentProject.name}</span>
                  </button>
                )}
              </div>
              {/* Temporary chat toggle — only on the New Chat screen.
                  Once a temp chat has messages, it can't be toggled off
                  (start a new chat to leave temp mode). */}
              {!currentThreadId && (
                <button
                  onClick={() => { if (messages.length === 0) toggleTempChat(); }}
                  disabled={isTempChat && messages.length > 0}
                  title={isTempChat && messages.length > 0 ? "This chat won't appear in your chat history" : 'Temporary chat'}
                  className={`
                    flex items-center gap-1.5 px-2 py-1.5 rounded-xl text-sm font-medium transition-colors
                    ${isTempChat
                      ? 'text-yellow-200 hover:bg-white/[0.04]'
                      : 'text-gray-300 hover:text-white hover:bg-white/[0.04]'}
                    ${isTempChat && messages.length > 0 ? 'cursor-not-allowed' : ''}
                  `}
                >
                  {isTempChat ? <TempChatCheckedIcon width={16} height={16} /> : <TempChatIcon width={16} height={16} />}
                  {isTempChat && messages.length > 0 && <span>Temporary Chat</span>}
                </button>
              )}
            </div>
          </div>

        <div className="flex-1 min-h-0 flex">
          {/* Chat Section */}
          <div ref={chatSectionRef} className="flex-1 min-w-0 flex flex-col relative">
          {/* Messages — scrolling area. Collapses to height 0 while centered so
              the input can occupy the full viewport; present otherwise. When not
              centered it reserves bottom space for the absolute input so the
              last message stays fully visible (no overlap / broken scroll). */}
          <div
            className={`flex-1 min-h-0 ${centered ? 'h-0 overflow-hidden' : 'block overflow-y-auto'}`}
            style={{ paddingBottom: centered ? 0 : inputHeight }}
          >
            <MessageList
              messages={messages}
              loading={chatLoading}
              streaming={streamingProgress?.isStreaming}
              streamingProgress={streamingProgress}
              onRegenerate={regenerate}
              onEditMessage={editMessage}
              onReplaceMessage={replaceMessage}
              onOpenResearch={handleOpenResearch}
              openResearch={researchPanel}
            />
          </div>

          {/* Input — single instance. Anchored to the bottom and slid upward
              (translateY) to center it when the conversation is empty. Because
              only `transform` animates, the move is smooth with no layout shift.
              `centered` is driven purely by message count, so it resets on
              new/temp chat and matches a refresh (existing chats load messages
              -> bottom; empty chats -> centered). */}
          <div
            ref={inputBlockRef}
            className={`absolute inset-x-0 bottom-0 z-20 px-4 pb-4 ${
              slideReady ? 'transition-transform duration-300 ease-out' : ''
            } ${centered ? '' : 'bg-chat-bg'}`}
            style={{ transform: centered ? `translateY(-${slideUp}px)` : 'translateY(0)' }}
          >
            {/* Messages scroll under the input: the full-width background hides
                them, and this fade softens the top edge (no hard line or box). */}
            {!centered && (
              <div aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 -top-8 h-8 bg-gradient-to-t from-chat-bg to-transparent" />
            )}
            {/* Welcome heading — only above a centered, empty conversation */}
            <div
              className={`
                w-full max-w-3xl mx-auto text-center mb-6
                transition-all duration-200
                ${centered ? 'opacity-100 mb-6' : 'opacity-0 h-0 mb-0 overflow-hidden pointer-events-none'}
              `}
            >
              {isTempChat ? (
                <>
                  <h1 className="text-2xl font-bold text-gray-100">Temporary Chat</h1>
                  <p className="mt-2 text-sm text-gray-400 max-w-md mx-auto">
                    This chat won't appear in history or be used to train our models
                  </p>
                </>
              ) : (
                <h1 className="text-2xl font-bold text-gray-100">{greeting}</h1>
              )}
            </div>

            <div className="w-full max-w-3xl mx-auto">
              <MessageInput
                onSendMessage={handleSendMessage}
                onAddAttachment={handleAddAttachment}
                onRemoveAttachment={handleRemoveAttachment}
                onStop={stop}
                disabled={chatLoading || uploadingAttachment}
                pendingAttachments={pendingAttachments}
                uploadingAttachment={uploadingAttachment}
              />
            </div>
          </div>

        </div>

        {/* Deep research side panel (report review + activity) */}
        {researchMessage?.research && (
          <Suspense fallback={null}>
          <ResearchPanel
            key={researchPanel.index}
            message={researchMessage}
            view={researchPanel.view}
            onViewChange={(view) => setResearchPanel((open) => (open ? { ...open, view } : open))}
            onClose={() => setResearchPanel(null)}
            onSaveReport={(content) => updateReport(researchPanel.index, content)}
          />
          </Suspense>
        )}
        </div>
      </main>
      )}

      {/* Error toast (chat and Code page) */}
          {toastError && (
            <div
              role="alert"
              className="fixed bottom-20 right-4 z-50 flex max-w-sm items-start gap-2 bg-red-600 text-white pl-4 pr-2 py-2 rounded-lg shadow-lg"
            >
              <span className="flex-1 text-sm break-words">{toastError}</span>
              <button
                type="button"
                onClick={dismissError}
                aria-label="Dismiss error"
                title="Dismiss"
                className="shrink-0 p-0.5 rounded hover:bg-white/20 transition-colors"
              >
                <X size={16} />
              </button>
            </div>
          )}

      {/* Delete a coding session */}
      <ConfirmationModal
        isOpen={Boolean(codeSessionToDelete)}
        onClose={() => setCodeSessionToDelete(null)}
        onConfirm={async () => {
          const id = codeSessionToDelete;
          setCodeSessionToDelete(null);
          try {
            await code.deleteSession(id);
            if (id === codeSessionId) navigate('/code');
          } catch (e) {
            setAppError(e.message || 'Could not delete the session.');
          }
        }}
        title="Delete Session"
        message="Delete this coding session and its history? Files the agent changed in the project stay as they are."
        confirmText="Delete"
        cancelText="Cancel"
        danger={true}
      />

      {/* Delete an agent session */}
      <ConfirmationModal
        isOpen={Boolean(agentSessionToDelete)}
        onClose={() => setAgentSessionToDelete(null)}
        onConfirm={async () => {
          const id = agentSessionToDelete;
          setAgentSessionToDelete(null);
          try {
            await agentService.remove(id);
            agent.refresh();
            if (id === agentSessionId) navigate('/agent');
          } catch (e) {
            setAppError(e.message || 'Could not delete the session.');
          }
        }}
        title="Delete Session"
        message="Delete this agent session and its history? Changes it already made in your apps stay as they are."
        confirmText="Delete"
        cancelText="Cancel"
        danger={true}
      />

      {/* Delete a project */}
      <ConfirmationModal
        isOpen={Boolean(projectToDelete)}
        onClose={() => setProjectToDelete(null)}
        onConfirm={confirmDeleteProject}
        title="Delete Project"
        message={projectToDelete
          ? `Delete "${projectToDelete.name}"? Its ${projectToDelete.threads?.length ?? projectToDelete.chats ?? 0} chat(s), instructions and files are deleted too. This can't be undone.`
          : ''}
        confirmText="Delete"
        cancelText="Cancel"
        danger={true}
      />

      {/* Delete Confirmation Modal */}
      <ConfirmationModal
        isOpen={deleteModalOpen}
        onClose={cancelDeleteThread}
        onConfirm={confirmDeleteThread}
        title="Delete Chat"
        message="Are you sure you want to delete this chat? This action cannot be undone and will permanently remove all messages and uploaded documents."
        confirmText="Delete"
        cancelText="Cancel"
        danger={true}
      />
    </div>
  );
}

export default App;
