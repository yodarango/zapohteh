import { useState, useEffect, useRef } from "react";
import { Portal, Select } from "@ds";
import { API_GET_CHAT } from "@constants";
import { ChatPanel } from "./ChatPanel";

const MIN_W = 300;
const MIN_H = 360;
const STORAGE_KEY = "chatWidgetSize";
const conversationKey = (topic) => `chatConversation:${topic}`;
const savedConversation = (topic) => {
  try { return localStorage.getItem(conversationKey(topic)) || ""; } catch { return ""; }
};

// Floating assistant: a bubble anchored to the bottom-right corner that opens a
// resizable chat window. Rendered through a Portal so it is never clipped by
// parent overflow and always floats above the page content.
export const ChatWidget = ({ topic }) => {
  const [open, setOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [usage, setUsage] = useState({ status: "loading" });
  const [totalUsage, setTotalUsage] = useState(null);
  const [selectedConversation, setSelectedConversation] = useState(() => ({ topic, id: savedConversation(topic) }));
  const [models, setModels] = useState([]);
  const [model, setModel] = useState("");
  const [modelStatus, setModelStatus] = useState("loading");
  const [modelAttempt, setModelAttempt] = useState(0);
  const [chatBusy, setChatBusy] = useState(false);
  const chatRef = useRef(null);
  const modelChanged = (value) => { setUsage({ status: value ? "loading" : "no-model", model: value }); setModel(value); };
  const [size, setSize] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved && saved.width && saved.height) return saved;
    } catch {
      // ignore malformed stored size
    }
    return { width: 380, height: 520 };
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(size));
  }, [size]);

  useEffect(() => { setUsage({ status: "loading" }); }, [topic]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setModelStatus("loading");
    fetch(`${API_GET_CHAT}/models`, { headers: { Authorization: "Bearer " + localStorage.getItem("auth") }, signal: controller.signal })
      .then(async (res) => {
        const result = await res.json();
        if (!res.ok || !result.success || !Array.isArray(result.data)) throw new Error("Could not load models");
        const ids = result.data.map((item) => item.id).filter((id) => typeof id === "string" && id);
        setModels(ids);
        setModel((current) => ids.includes(current) ? current : ids.includes("gpt-6-luna") ? "gpt-6-luna" : ids.includes("luna-6") ? "luna-6" : "");
        setModelStatus("ready");
      })
      .catch((err) => { if (err.name !== "AbortError") { setModelStatus("error"); setModel(""); setModels([]); } });
    return () => controller.abort();
  }, [open, modelAttempt]);
  const modelUsage = usage.model === model ? usage : { status: model ? "loading" : "no-model" };
  const percent = modelUsage.contextWindow > 0 && Number.isFinite(modelUsage.inputTokens) ? modelUsage.inputTokens / modelUsage.contextWindow * 100 : null;
  const usageMessage = percent == null
    ? modelUsage.status === "error" ? "Token count unavailable" : modelUsage.status === "unknown-limit" ? `${modelUsage.inputTokens.toLocaleString()} input tokens · context limit unavailable` : modelUsage.status === "no-model" ? "Select a model" : "Counting tokens…"
    : `${percent >= 100 ? "Context limit may be reached; requests may fail" : percent >= 80 ? `Approaching context limit (${percent.toFixed(1)}%)` : `${percent.toFixed(1)}% of context used`}${modelUsage.contextWindowEstimated ? " · 500K assumed limit" : ""}${modelUsage.status === "updating" ? " · updating…" : modelUsage.status === "error" ? " · update failed" : ""}`;

  // Anchored bottom-right, so dragging the top-left handle outward grows the
  // window: width/height increase as the pointer moves left/up.
  const startResize = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = size.width;
    const startH = size.height;

    const onMove = (ev) => {
      const maxW = Math.min(window.innerWidth - 48, 720);
      const maxH = window.innerHeight - 120;
      const nextW = Math.max(
        MIN_W,
        Math.min(maxW, startW + (startX - ev.clientX)),
      );
      const nextH = Math.max(
        MIN_H,
        Math.min(maxH, startH + (startY - ev.clientY)),
      );
      setSize({ width: nextW, height: nextH });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <Portal>
      {hasOpened && (
        <div
          className={`fixed bottom-6 right-6 z-40 flex-col overflow-hidden rounded-2xl border border-dr-border bg-dr-surface shadow-2xl ${open ? "flex" : "hidden"}`}
          style={{ width: size.width, height: size.height }}
        >
          {/* Resize handle (top-left corner) */}
          <div
            onPointerDown={startResize}
            className='absolute left-0 top-0 z-10 h-5 w-5 cursor-nwse-resize'
            aria-label='Resize chat window'
          >
            <span className='pointer-events-none absolute left-1.5 top-1.5 h-2 w-2 border-l-2 border-t-2 border-dr-text-muted' />
          </div>

          {/* Header */}
          <div className='relative border-b border-dr-border bg-dr-surface-light px-4 pb-3 pt-4'>
            <div role='progressbar' aria-label='Assistant context usage' aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent == null ? undefined : Math.min(100, Math.round(percent))} aria-valuetext={usageMessage} className='absolute inset-x-0 top-0 h-[3px] bg-dr-border'>
              {percent != null && <div className={`h-full ${percent >= 100 ? "bg-red-500" : percent >= 80 ? "bg-yellow-500" : "bg-green-500"}`} style={{ width: `${Math.min(100, percent)}%` }} />}
            </div>
            <div className='flex items-center justify-between gap-2'>
              <div className='min-w-0'>
                <span className='flex items-center gap-2 text-sm font-semibold text-dr-text'>
                  <ion-icon name='sparkles-outline' className='text-dr-accent' />
                  Assistant
                </span>
                <p role='status' className={`text-xs ${percent >= 100 ? "text-dr-danger" : percent >= 80 ? "text-yellow-700" : "text-dr-text-muted"}`} title={modelUsage.model && modelUsage.inputTokens != null ? `${modelUsage.inputTokens.toLocaleString()} input tokens · ${modelUsage.model}. Input only; the response also needs space.${modelUsage.contextWindowEstimated ? " The 500,000-token limit is an assumption, not a verified model limit." : ""}` : undefined}>{usageMessage}</p>
                {totalUsage && <p className='text-xs text-dr-text-muted' title='Sum of provider-reported input and output tokens for completed replies. Prior input is counted again when resent.'>{totalUsage.incomplete ? "At least " : ""}{totalUsage.tokens.toLocaleString()} total tokens{totalUsage.incomplete ? " · some usage unavailable" : ""}</p>}
              </div>
              <div className='flex shrink-0 items-center gap-1'>
            <button type='button' onClick={() => chatRef.current?.newConversation()} aria-label='New conversation' title='New conversation' className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-text-muted hover:bg-dr-surface'><ion-icon name='add-outline' className='text-xl' /></button>
            <button type='button' onClick={() => chatRef.current?.showHistory()} aria-label='Conversation history' title='Conversation history' className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-text-muted hover:bg-dr-surface'><ion-icon name='time-outline' className='text-xl' /></button>
            <button
              type='button'
              onClick={() => setOpen(false)}
              className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-text-muted transition-colors hover:bg-dr-surface'
              aria-label='Close chat'
            >
              <ion-icon name='close-outline' className='text-xl'></ion-icon>
            </button>
              </div>
            </div>
            <Select aria-label='Assistant model' value={model} onChange={modelChanged} options={models.map((id) => ({ value: id, label: id }))} placeholder={modelStatus === "loading" ? "Loading models…" : "Select a model"} disabled={modelStatus !== "ready" || chatBusy} className='mt-2 w-full' />
            {modelStatus === "error" && <p role='alert' className='mt-1 text-xs text-dr-danger'>Could not load OpenAI models. <button type='button' onClick={() => setModelAttempt((attempt) => attempt + 1)} className='underline'>Retry</button></p>}
            {modelStatus === "ready" && models.length === 0 && <p role='status' className='mt-1 text-xs text-dr-text-muted'>No models are available to this account.</p>}
          </div>

          {/* Chat body */}
          <div className='min-h-0 flex-1 overflow-hidden p-4'>
            <ChatPanel key={topic} ref={chatRef} topic={topic} model={model} onBusyChange={setChatBusy} initialConversationId={selectedConversation.topic === topic ? selectedConversation.id : savedConversation(topic)} onConversationChange={(id) => { try { localStorage.setItem(conversationKey(topic), id); } catch { /* Storage may be unavailable. */ } setSelectedConversation({ topic, id }); }} onUsageChange={setUsage} onTotalUsageChange={setTotalUsage} visible={open} />
          </div>
        </div>
      )}
      {!open && (
        <button
          type='button'
          onClick={() => { setHasOpened(true); setOpen(true); }}
          className='fixed bottom-6 right-6 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-dr-accent text-white shadow-lg transition-transform hover:scale-105'
          aria-label='Open assistant'
        >
          <ion-icon
            name='chatbubble-ellipses-outline'
            className='text-2xl'
          ></ion-icon>
        </button>
      )}
    </Portal>
  );
};
