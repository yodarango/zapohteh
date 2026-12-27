/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { Select } from "@ds";
import { API_GET_CHAT } from "@constants";
import { getAuthToken } from "@utils";
import { ChatPanel } from "./ChatPanel";

const conversationKey = (topic) => `chatConversation:${topic}`;
const savedConversation = (topic) => {
  try { return localStorage.getItem(conversationKey(topic)) || ""; } catch { return ""; }
};

// Shared assistant state used by both the floating ChatWidget and the centered
// ChatModal so a book's chat surface is identical no matter how it is opened.
export function useAssistantChat({ topic, bookId, visible }) {
  const scope = bookId ? `book:${bookId}` : topic;
  const [usage, setUsage] = useState({ status: "loading" });
  const [selectedConversation, setSelectedConversation] = useState(() => ({ topic: scope, id: savedConversation(scope) }));
  const [models, setModels] = useState([]);
  const [model, setModel] = useState("");
  const [modelStatus, setModelStatus] = useState("loading");
  const [modelAttempt, setModelAttempt] = useState(0);
  const [chatBusy, setChatBusy] = useState(false);
  const chatRef = useRef(null);

  const modelChanged = (value) => { setUsage({ status: value ? "loading" : "no-model", model: value }); setModel(value); };

  useEffect(() => { setUsage({ status: "loading" }); }, [scope]);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    setModelStatus("loading");
    fetch(`${API_GET_CHAT}/models`, { headers: { Authorization: "Bearer " + getAuthToken() }, signal: controller.signal })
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
  }, [visible, modelAttempt]);

  const modelUsage = usage.model === model ? usage : { status: model ? "loading" : "no-model" };
  const percent = modelUsage.contextWindow > 0 && Number.isFinite(modelUsage.inputTokens) ? modelUsage.inputTokens / modelUsage.contextWindow * 100 : null;
  const usageMessage = percent == null ? null : `${modelUsage.inputTokens.toLocaleString()} / ${modelUsage.contextWindow.toLocaleString()} tokens`;

  const onConversationChange = (id) => {
    try { localStorage.setItem(conversationKey(scope), id); } catch { /* Storage may be unavailable. */ }
    setSelectedConversation({ topic: scope, id });
  };

  return {
    scope,
    models,
    model,
    modelStatus,
    modelChanged,
    retryModels: () => setModelAttempt((attempt) => attempt + 1),
    chatBusy,
    setChatBusy,
    chatRef,
    setUsage,
    usageMessage,
    percent,
    modelUsage,
    selectedConversation,
    onConversationChange,
  };
}

// Presentational chat surface: header (usage, model picker, actions) + ChatPanel.
export function AssistantChatWindow({ chat, topic, bookId, onClose, visible = true }) {
  const { scope, models, model, modelStatus, modelChanged, retryModels, chatBusy, setChatBusy, chatRef, setUsage, usageMessage, percent, modelUsage, selectedConversation, onConversationChange } = chat;
  const initialConversationId = selectedConversation.topic === scope ? selectedConversation.id : savedConversation(scope);

  return (
    <>
      <div className='relative border-b border-dr-border bg-dr-surface-light px-4 pb-3 pt-4'>
        <div role='progressbar' aria-label='Assistant context usage' aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent == null ? undefined : Math.min(100, Math.round(percent))} aria-valuetext={usageMessage ? `${usageMessage}${modelUsage.contextWindowEstimated ? " (assumed limit)" : ""}` : undefined} className='absolute inset-x-0 top-0 h-[3px] bg-dr-border'>
          {percent != null && <div className={`h-full ${percent >= 100 ? "bg-red-500" : percent >= 80 ? "bg-yellow-500" : "bg-green-500"}`} style={{ width: `${Math.min(100, percent)}%` }} />}
        </div>
        <div className='flex items-center justify-between gap-2'>
          <div className='min-w-0'>
            <span className='flex items-center gap-2 text-sm font-semibold text-dr-text'>
              <ion-icon name='sparkles-outline' className='text-dr-accent' />
              Assistant
            </span>
            {usageMessage && <p role='status' className={`text-xs ${percent >= 100 ? "text-dr-danger" : percent >= 80 ? "text-yellow-700" : "text-dr-text-muted"}`}>{usageMessage}</p>}
          </div>
          <div className='flex shrink-0 items-center gap-1'>
            <button type='button' onClick={() => chatRef.current?.newConversation()} aria-label='New conversation' title='New conversation' className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-text-muted hover:bg-dr-surface'><ion-icon name='add-outline' className='text-xl' /></button>
            <button type='button' onClick={() => chatRef.current?.showHistory()} aria-label='Conversation history' title='Conversation history' className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-text-muted hover:bg-dr-surface'><ion-icon name='time-outline' className='text-xl' /></button>
            <button type='button' onClick={onClose} className='flex h-8 w-8 items-center justify-center rounded-lg text-dr-text-muted transition-colors hover:bg-dr-surface' aria-label='Close chat'>
              <ion-icon name='close-outline' className='text-xl'></ion-icon>
            </button>
          </div>
        </div>
        <Select aria-label='Assistant model' value={model} onChange={modelChanged} options={models.map((id) => ({ value: id, label: id }))} placeholder={modelStatus === "loading" ? "Loading models…" : "Select a model"} disabled={modelStatus !== "ready" || chatBusy} className='mt-2 w-full' />
        {modelStatus === "error" && <p role='alert' className='mt-1 text-xs text-dr-danger'>Could not load OpenAI models. <button type='button' onClick={retryModels} className='underline'>Retry</button></p>}
        {modelStatus === "ready" && models.length === 0 && <p role='status' className='mt-1 text-xs text-dr-text-muted'>No models are available to this account.</p>}
      </div>
      <div className='min-h-0 flex-1 overflow-hidden p-4'>
        <ChatPanel key={scope} ref={chatRef} topic={topic} bookId={bookId} model={model} onBusyChange={setChatBusy} initialConversationId={initialConversationId} onConversationChange={onConversationChange} onUsageChange={setUsage} visible={visible} />
      </div>
    </>
  );
}
