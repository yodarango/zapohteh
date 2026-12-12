import { useState, useEffect, useRef } from "react";
import { marked } from "marked";
import { Button, Select, TextArea } from "@ds";
import { API_GET_CHAT, API_POST_CHAT } from "@constants";
import { useAppContext } from "@views/context/appContextProvider";

export const ChatPanel = ({ topic, chapters, onUsageChange }) => {
  const { showToast } = useAppContext();
  const [messages, setMessages] = useState([]);
  const [chapterIndex, setChapterIndex] = useState("generic");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [historyError, setHistoryError] = useState("");
  const messagesContainerRef = useRef(null);

  const chapterTitle =
    chapterIndex === "generic"
      ? "generic"
      : chapters[Number(chapterIndex)]?.title || "generic";

  const authHeaders = () => ({
    Authorization: "Bearer " + localStorage.getItem("auth"),
  });

  useEffect(() => {
    let cancelled = false;
    setHistoryLoaded(false);
    setHistoryError("");
    setMessages([]);
    (async () => {
      try {
        const res = await fetch(
          `${API_GET_CHAT}?course=${encodeURIComponent(topic)}`,
          { headers: authHeaders() },
        );
        const result = await res.json();
        if (!res.ok || !result.success || !Array.isArray(result.data)) throw new Error(result.errors || result.error || "Could not load chat history");
        if (!cancelled) {
          setMessages(result.data);
          setHistoryLoaded(true);
        }
      } catch (err) {
        if (!cancelled) {
          onUsageChange({ status: "error" });
          setHistoryError(err.message || "Could not load chat history");
          showToast({ type: "danger", message: err.message || "Could not load chat history" });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [topic, showToast, onUsageChange, historyAttempt]);

  useEffect(() => {
    if (!historyLoaded || loading) return;
    const controller = new AbortController();
    onUsageChange({ status: "loading" });
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`${API_POST_CHAT}/tokens`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify({ course: topic, chapter: chapterTitle, content: input.trim() }),
          signal: controller.signal,
        });
        const result = await res.json();
        if (!res.ok || !result.success || !result.data || !Number.isFinite(result.data.inputTokens)) throw new Error("Token count unavailable");
        onUsageChange({ status: result.data.contextWindow > 0 ? "ready" : "unknown-limit", ...result.data });
      } catch (err) {
        if (err.name !== "AbortError") onUsageChange({ status: "error" });
      }
    }, 1200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [topic, chapterTitle, input, messages, historyLoaded, loading, onUsageChange]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages]);

  const send = async () => {
    if (!input.trim() || loading || !historyLoaded) return;
    const trimmed = input.trim();
    setLoading(true);
    try {
      const res = await fetch(API_POST_CHAT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({
          course: topic,
          chapter: chapterTitle,
          content: trimmed,
        }),
      });
      const result = await res.json();
      if (!res.ok || result.errors || result.error || !result.success) {
        showToast({
          type: "danger",
          message: String(result.errors || result.error || "AI request failed"),
        });
        return;
      }
      const userMsg = {
        role: "user",
        chapter: chapterTitle,
        content: trimmed,
        id: Date.now(),
      };
      const assistantMsg = result.data;
      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setInput("");
    } catch (err) {
      showToast({
        type: "danger",
        message: err.message || "AI request failed",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className='flex h-full flex-col'>
      <div
        ref={messagesContainerRef}
        className='mb-3 min-h-0 flex-1 overflow-y-auto'
      >
        {historyError && <p role='alert' className='mb-3 text-sm text-dr-danger'>{historyError} <button type='button' className='underline' onClick={() => setHistoryAttempt((attempt) => attempt + 1)}>Retry</button></p>}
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
            </div>
          ))}
      </div>

      <div className='flex flex-col gap-2'>
        <div className='mb-3'>
          <Select
            label='Question context'
            value={chapterIndex}
            onChange={(val) => setChapterIndex(val)}
            placeholder='Select lesson context'
            options={[
              { value: "generic", label: "Full lesson" },
              ...chapters.map((c, idx) => ({
                value: String(idx),
                label: `${idx + 1}. ${c.title}`,
              })),
            ]}
          />
        </div>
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
          disabled={!historyLoaded || loading || !input.trim()}
          isLoading={loading}
          loadingColor='white'
        >
          Send
        </Button>
      </div>
    </div>
  );
};
