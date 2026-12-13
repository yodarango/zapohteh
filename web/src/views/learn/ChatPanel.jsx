import { useState, useEffect, useRef, useImperativeHandle } from "react";
import { marked } from "marked";
import { Button, TextArea } from "@ds";
import { API_GET_CHAT, API_POST_CHAT } from "@constants";
import { useAppContext } from "@views/context/appContextProvider";

const CopyMessageButton = ({ content }) => {
  const { showToast } = useAppContext();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimeout(timerRef.current);
    };
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(content || "");
      if (!mountedRef.current) return;
      clearTimeout(timerRef.current);
      setCopied(true);
      timerRef.current = setTimeout(() => setCopied(false), 3000);
    } catch {
      if (mountedRef.current) showToast({ type: "danger", message: "Could not copy message to clipboard" });
    }
  };

  return <div className='mt-1 flex justify-end'>
    <button type='button' onClick={copy} aria-label={copied ? "Message copied" : "Copy message"} title={copied ? "Copied" : "Copy message"} className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-black/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-dr-accent ${copied ? "text-dr-success" : "opacity-50 hover:opacity-100"}`}>
      <ion-icon name={copied ? "checkmark-outline" : "copy-outline"} className='text-base' aria-hidden='true' />
    </button>
    <span className='sr-only' role='status'>{copied ? "Message copied to clipboard" : ""}</span>
  </div>;
};

export const ChatPanel = ({ topic, model, onBusyChange, initialConversationId, onConversationChange, onUsageChange, onTotalUsageChange, visible = true, ref }) => {
  const { showToast } = useAppContext();
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [retry, setRetry] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [historyError, setHistoryError] = useState("");
  const [conversationId, setConversationId] = useState(initialConversationId);
  const [showingHistory, setShowingHistory] = useState(false);
  const [conversations, setConversations] = useState([]);
  const [conversationsLoading, setConversationsLoading] = useState(false);
  const [conversationsError, setConversationsError] = useState("");
  const [usageAttempt, setUsageAttempt] = useState(0);
  const [usageFailed, setUsageFailed] = useState(false);
  const [conversationsAttempt, setConversationsAttempt] = useState(0);
  const messagesContainerRef = useRef(null);
  const pendingSend = useRef(false);
  const conversationRef = useRef(conversationId);
  conversationRef.current = conversationId;

  const newConversation = () => {
    if (pendingSend.current) { showToast({ type: "danger", message: "Wait for the current reply before switching conversations." }); return; }
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    setInput("");
    setRetry(false);
    setShowingHistory(false);
    onUsageChange({ status: "loading" });
    setHistoryLoaded(false);
    conversationRef.current = id;
    onConversationChange(id);
    setConversationId(id);
  };

  useImperativeHandle(ref, () => ({
    newConversation,
    showHistory: () => { if (pendingSend.current) showToast({ type: "danger", message: "Wait for the current reply before switching conversations." }); else setShowingHistory((current) => !current); },
  }));

  const authHeaders = () => ({
    Authorization: "Bearer " + localStorage.getItem("auth"),
  });

  useEffect(() => {
    let cancelled = false;
    const requestedConversation = conversationId;
    setHistoryLoaded(false);
    setHistoryError("");
    setMessages([]);
    (async () => {
      try {
        const res = await fetch(
          `${API_GET_CHAT}?course=${encodeURIComponent(topic)}&conversationId=${encodeURIComponent(conversationId)}`,
          { headers: authHeaders() },
        );
        const result = await res.json();
        if (!res.ok || !result.success || !Array.isArray(result.data)) throw new Error(result.errors || result.error || "Could not load chat history");
        if (!cancelled && conversationRef.current === requestedConversation) {
          setMessages(result.data);
          setHistoryLoaded(true);
        }
      } catch (err) {
        if (!cancelled && conversationRef.current === requestedConversation) {
          setHistoryError(err.message || "Could not load chat history");
          showToast({ type: "danger", message: err.message || "Could not load chat history" });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [topic, conversationId, showToast, onUsageChange, historyAttempt]);

  useEffect(() => {
    if (!showingHistory) return;
    const controller = new AbortController();
    setConversationsLoading(true);
    setConversationsError("");
    fetch(`${API_GET_CHAT}/conversations?course=${encodeURIComponent(topic)}`, { headers: authHeaders(), signal: controller.signal })
      .then(async (res) => { const result = await res.json(); if (!res.ok || !result.success || !Array.isArray(result.data)) throw new Error(result.errors || result.error || "Could not load conversations"); setConversations(result.data); })
      .catch((err) => { if (err.name !== "AbortError") setConversationsError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setConversationsLoading(false); });
    return () => controller.abort();
  }, [topic, showingHistory, conversationsAttempt]);

  useEffect(() => {
    if (!historyLoaded) {
      onTotalUsageChange(null);
      return;
    }
    const replies = messages.filter((message) => message.role === "assistant");
    onTotalUsageChange({
      tokens: replies.reduce((sum, message) => sum + (Number.isFinite(message.totalTokens) ? message.totalTokens : 0), 0),
      incomplete: replies.some((message) => !Number.isFinite(message.totalTokens)),
    });
  }, [messages, historyLoaded, onTotalUsageChange]);

  useEffect(() => {
    if (!historyLoaded || loading || !model) return;
    const controller = new AbortController();
    onUsageChange((current) => current.model === model && current.contextWindow > 0 ? { ...current, status: "updating" } : { status: "loading" });
    const timer = setTimeout(async () => {
      let timedOut = false;
      const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 12000);
      try {
        const res = await fetch(`${API_POST_CHAT}/tokens`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify({ course: topic, chapter: "generic", content: input.trim(), conversationId, model }),
          signal: controller.signal,
        });
        const result = await res.json();
        if (!res.ok || !result.success || !result.data || !Number.isFinite(result.data.inputTokens)) throw new Error("Token count unavailable");
        if (controller.signal.aborted) {
          if (timedOut) { setUsageFailed(true); onUsageChange((current) => ({ ...current, model, status: "error" })); }
          return;
        }
        setUsageFailed(false);
        onUsageChange({ status: result.data.contextWindow > 0 ? "ready" : "unknown-limit", ...result.data });
      } catch (err) {
        if (err.name !== "AbortError" || timedOut) { setUsageFailed(true); onUsageChange((current) => ({ ...current, model, status: "error" })); }
      } finally {
        clearTimeout(timeout);
      }
    }, 700);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [topic, conversationId, model, input, messages, historyLoaded, loading, onUsageChange, usageAttempt]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages, showingHistory, visible]);

  const send = async () => {
    if (!input.trim() || pendingSend.current || loading || !historyLoaded || !model) return;
    const draft = input;
    const trimmed = draft.trim();
    const userMsg = {
      role: "user",
      chapter: "generic",
      content: trimmed,
      id: `pending-${Date.now()}`,
    };
    pendingSend.current = true;
    onBusyChange(true);
    setLoading(true);
    setRetry(false);
    setInput("");
    setMessages((prev) => [...prev, userMsg]);
    try {
      const res = await fetch(API_POST_CHAT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({
          course: topic,
          chapter: "generic",
          conversationId,
          model,
          content: trimmed,
        }),
      });
      const result = await res.json();
      if (!res.ok || result.errors || result.error || !result.success || !result.data) {
        throw new Error(String(result.errors || result.error || "AI request failed"));
      }
      const assistantMsg = result.data;
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setMessages((prev) => prev.filter((message) => message.id !== userMsg.id));
      setInput(draft);
      setRetry(true);
      showToast({
        type: "danger",
        message: err.message || "AI request failed",
      });
    } finally {
      pendingSend.current = false;
      onBusyChange(false);
      setLoading(false);
    }
  };

  return (
    <div className='flex h-full flex-col'>
      {showingHistory ? <div className='min-h-0 flex-1 overflow-y-auto'>
        <h3 className='mb-3 text-sm font-semibold text-dr-text'>Previous conversations</h3>
        {conversationsLoading && <p role='status' className='text-sm text-dr-text-muted'>Loading conversations…</p>}
        {conversationsError && <p role='alert' className='text-sm text-dr-danger'>{conversationsError} <button type='button' className='underline' onClick={() => setConversationsAttempt((attempt) => attempt + 1)}>Retry</button></p>}
        {!conversationsLoading && !conversationsError && !conversations.length && <p className='text-sm text-dr-text-muted'>No previous conversations yet.</p>}
        <ul className='space-y-2'>{conversations.map((item) => <li key={item.id || "legacy"}><button type='button' onClick={() => { setInput(""); setRetry(false); if (item.id !== conversationId) { conversationRef.current = item.id; setHistoryLoaded(false); setConversationId(item.id); onConversationChange(item.id); onUsageChange({ status: "loading" }); } setShowingHistory(false); }} className='w-full rounded-xl border border-dr-border p-3 text-left text-sm hover:border-dr-accent'><span className='block truncate font-medium'>{item.title}</span><span className='mt-1 block text-xs text-dr-text-muted'>{new Date(item.updatedAt).toLocaleString()}</span></button></li>)}</ul>
        <button type='button' onClick={() => setShowingHistory(false)} className='mt-4 text-sm text-dr-accent'>Back to conversation</button>
      </div> : <>
      <div
        ref={messagesContainerRef}
        className='mb-3 min-h-0 flex-1 overflow-y-auto'
      >
        {historyError && <p role='alert' className='mb-3 text-sm text-dr-danger'>{historyError} <button type='button' className='underline' onClick={() => setHistoryAttempt((attempt) => attempt + 1)}>Retry</button></p>}
        {!historyError && historyLoaded && messages.length === 0 && <p className='text-sm text-dr-text-muted'>Start a conversation about this lesson.</p>}
        {messages.map((msg, idx) => (
            <div
              key={msg.id || idx}
              className={`mb-2 rounded-xl px-3 py-2 text-sm ${
                msg.role === "user"
                  ? "bg-dr-accent-light text-dr-accent"
                  : "bg-dr-surface-light text-dr-text"
              }`}
            >
              <p className='text-xs font-medium opacity-75'>
                {msg.role === "user" ? "You" : "AI"}
                {msg.chapter && msg.chapter !== "generic" && (
                  <span className='ml-1'>· {msg.chapter}</span>
                )}
              </p>
              <div
                className='research-content mt-0.5 text-sm'
                dangerouslySetInnerHTML={{
                  __html: marked.parse(msg.content || "", { async: false }),
                }}
              />
              <CopyMessageButton content={msg.content} />
            </div>
          ))}
      </div>

      <div className='flex flex-col gap-2'>
        {usageFailed && <p role='alert' className='text-xs text-dr-danger'>Could not update token usage. <button type='button' onClick={() => setUsageAttempt((attempt) => attempt + 1)} className='underline'>Retry</button></p>}
        <TextArea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={loading}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder='Ask a question...'
          minRows={1}
          maxHeight={160}
          className='text-sm'
        />
        <Button
          primary
          className='w-full'
          onClick={send}
          disabled={!historyLoaded || loading || !input.trim() || !model}
          isLoading={loading}
          loadingColor='white'
        >
          {retry ? "Retry" : "Send"}
        </Button>
      </div>
      </>}
    </div>
  );
};
