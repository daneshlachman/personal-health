import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { API } from "../utils/api";
import { cachedFetch, setCache } from "../utils/cache";

function cleanReply(text) {
  return text
    .replace(/```(?:json)?\s*\[[\s\S]*?"log_nutrition"[\s\S]*?\]\s*```/g, "")
    .replace(/```(?:json)?\s*\{[\s\S]*?"log_nutrition"[\s\S]*?\}\s*```/g, "")
    .replace(/\[[\s\S]*?"log_nutrition"[\s\S]*?\]/g, "")
    .replace(/\{[^{}]*"log_nutrition"\s*:\s*true[^{}]*\}/g, "")
    .trim();
}

function Message({ role, content, nutritionLogged }) {
  const isUser = role === "user";
  const display = isUser ? content : cleanReply(content);

  return (
    <div className={`flex flex-col ${isUser ? "items-end" : "items-start"} mb-4`}>
      <div
        className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
          isUser
            ? "bg-brand-500 text-white rounded-br-sm"
            : "bg-white text-gray-800 shadow-sm rounded-bl-sm"
        }`}
      >
        {isUser ? (
          <p className="whitespace-pre-wrap">{display}</p>
        ) : (
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
              strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
              em: ({ children }) => <em className="italic">{children}</em>,
              ul: ({ children }) => <ul className="list-disc list-inside mb-2 space-y-0.5">{children}</ul>,
              ol: ({ children }) => <ol className="list-decimal list-inside mb-2 space-y-0.5">{children}</ol>,
              li: ({ children }) => <li className="text-sm">{children}</li>,
              table: ({ children }) => (
                <div className="overflow-x-auto my-2">
                  <table className="min-w-full text-xs border-collapse">{children}</table>
                </div>
              ),
              thead: ({ children }) => <thead className="bg-gray-50">{children}</thead>,
              th: ({ children }) => (
                <th className="border border-gray-200 px-3 py-1.5 text-left font-semibold text-gray-700">
                  {children}
                </th>
              ),
              td: ({ children }) => (
                <td className="border border-gray-200 px-3 py-1.5 text-gray-600">{children}</td>
              ),
              tr: ({ children }) => <tr className="even:bg-gray-50">{children}</tr>,
              code: ({ inline, children }) =>
                inline ? (
                  <code className="bg-gray-100 text-gray-800 rounded px-1 py-0.5 text-xs font-mono">
                    {children}
                  </code>
                ) : (
                  <pre className="bg-gray-100 rounded-lg p-3 overflow-x-auto my-2">
                    <code className="text-xs font-mono text-gray-800">{children}</code>
                  </pre>
                ),
              blockquote: ({ children }) => (
                <blockquote className="border-l-2 border-gray-300 pl-3 text-gray-500 my-2">
                  {children}
                </blockquote>
              ),
            }}
          >
            {display}
          </ReactMarkdown>
        )}
      </div>
      {nutritionLogged && (
        <span className="text-xs text-green-600 mt-1 px-1">✓ Logged in Nutrition</span>
      )}
    </div>
  );
}

const toLocalISO = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const todayISO = toLocalISO(new Date());

function dateLabel(iso) {
  if (iso === todayISO) return "Today";
  const yesterday = toLocalISO(new Date(Date.now() - 86400000));
  if (iso === yesterday) return "Yesterday";
  return new Date(iso + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export default function Chat({ active = true }) {
  const [date, setDate] = useState(todayISO);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const bottomRef = useRef(null);
  const isToday = date === todayISO;

  useEffect(() => {
    cachedFetch(
      `${API}/api/chat/history?date=${date}`,
      `chat_history_${date}`,
      setMessages,
      console.error
    );
  }, [date]);

  const prevDay = () => {
    const d = new Date(date + "T12:00:00");
    d.setDate(d.getDate() - 1);
    setDate(toLocalISO(d));
  };

  const nextDay = () => {
    const d = new Date(date + "T12:00:00");
    d.setDate(d.getDate() + 1);
    setDate(toLocalISO(d));
  };

  // Stays mounted while hidden (App), so scroll down again when the tab is opened
  useEffect(() => {
    if (active) bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, active]);

  // The server is the source of truth: it stores the question first and the answer once
  // Claude is done, even when this request is cut off (iOS suspends a backgrounded PWA,
  // or the connection drops during a long answer).
  const fetchHistory = async (d) => {
    const res = await fetch(`${API}/api/chat/history?date=${d}`);
    if (!res.ok) throw new Error(`history ${res.status}`);
    return res.json();
  };

  // The question still waiting for an answer: {id, date, text, before, startedAt}
  const pendingRef = useRef(null);
  const pollingRef = useRef(false);
  const dateRef = useRef(date);
  dateRef.current = date;

  const finish = (id, update) => {
    const p = pendingRef.current;
    if (p?.id !== id) return; // already handled (late response / poll)
    pendingRef.current = null;
    if (p.date === dateRef.current) {
      setMessages((prev) => {
        const updated = update(prev);
        setCache(`chat_history_${p.date}`, updated);
        return updated;
      });
    } else {
      // Looking at another day meanwhile: its cache gets refreshed when you go back
      fetchHistory(p.date).then((h) => setCache(`chat_history_${p.date}`, h)).catch(() => {});
    }
    setSending(false);
    sendingRef.current = false;
  };

  // Has the answer to the pending question landed on the server? Then show it.
  const checkServer = async () => {
    const p = pendingRef.current;
    if (!p) return "done";
    let history;
    try {
      history = await fetchHistory(p.date);
    } catch {
      return "unknown";
    }
    const same = history.map((m) => m.role === "user" && m.content === p.text);
    // Only a copy beyond the ones already there before sending is this question
    if (same.filter(Boolean).length <= p.before) return "missing";
    const lastUser = same.lastIndexOf(true);
    if (history.slice(lastUser + 1).some((m) => m.role === "assistant")) {
      finish(p.id, () => history);
      return "done";
    }
    return "waiting";
  };

  // After a failed request: keep "Thinking…" and poll until the answer is stored
  const waitForReply = async () => {
    if (pollingRef.current) return;
    pollingRef.current = true;
    try {
      while (pendingRef.current) {
        const { id, startedAt } = pendingRef.current;
        const state = await checkServer();
        if (state === "done") return;
        const waited = Date.now() - startedAt;
        // Question never reached the server, or no answer after 5 minutes: give up
        if ((state === "missing" && waited > 60_000) || waited > 5 * 60_000) {
          finish(id, (prev) => [
            ...prev,
            { role: "assistant", content: "Something went wrong. Please try again.", id: Date.now() + 1 },
          ]);
          return;
        }
        await new Promise((r) => setTimeout(r, 4000));
      }
    } finally {
      pollingRef.current = false;
    }
  };

  // Back in the app or on the chat tab: the request may hang without ever failing,
  // so start watching the server as well (whichever answers first wins).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (pendingRef.current) waitForReply();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  });

  useEffect(() => {
    if (active && pendingRef.current) waitForReply();
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async () => {
    const text = input.trim();
    if (!text || sending || sendingRef.current) return;
    sendingRef.current = true;
    const id = Date.now();
    const before = messages.filter((m) => m.role === "user" && m.content === text).length;
    pendingRef.current = { id, date, text, before, startedAt: id };

    setInput("");
    setSending(true);
    setMessages((prev) => {
      const updated = [...prev, { role: "user", content: text, id }];
      setCache(`chat_history_${date}`, updated);
      return updated;
    });

    try {
      const res = await fetch(`${API}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, date }),
      });
      if (!res.ok) throw new Error(`chat ${res.status}`);
      const data = await res.json();
      finish(id, (prev) => [
        ...prev,
        { role: "assistant", content: data.message, nutritionLogged: data.nutrition_logged, id: id + 1 },
      ]);
    } catch {
      waitForReply();
    }
  };

  const handleKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  return (
    <div className="flex flex-col h-full max-w-lg mx-auto">
      {/* Date nav */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-100 bg-white">
        <button onClick={prevDay} className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-500 text-lg">‹</button>
        <span className="text-sm font-semibold text-gray-700">{dateLabel(date)}</span>
        <button
          onClick={nextDay}
          disabled={isToday}
          className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-500 text-lg disabled:opacity-0"
        >›</button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="text-center text-gray-400 text-sm mt-16">
            <p className="text-3xl mb-3">💬</p>
            {isToday ? (
              <>
                <p className="font-medium text-gray-500">Chat with your health coach.</p>
                <p className="mt-2">Tell Claude what you ate, how you feel,</p>
                <p>or ask anything about your data.</p>
              </>
            ) : (
              <p className="font-medium text-gray-500">No messages on {dateLabel(date)}.</p>
            )}
          </div>
        )}
        {messages.map((m, i) => (
          <Message key={m.id ?? i} role={m.role} content={m.content} nutritionLogged={m.nutritionLogged} />
        ))}
        {sending && (
          <div className="flex justify-start mb-3">
            <div className="bg-white shadow-sm rounded-2xl rounded-bl-sm px-4 py-2.5 text-gray-400 text-sm">
              Thinking…
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-gray-100 bg-white px-4 py-3 flex gap-2">
        <textarea
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKey}
          placeholder="Ask a question…"
          className="flex-1 resize-none rounded-xl border border-gray-200 px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
          style={{ maxHeight: "120px" }}
        />
        <button
          onClick={send}
          disabled={!input.trim() || sending}
          className="bg-brand-500 text-white rounded-xl px-4 py-2 text-sm font-medium disabled:opacity-40 hover:bg-brand-600 transition-colors"
        >
          Send
        </button>
      </div>
    </div>
  );
}
