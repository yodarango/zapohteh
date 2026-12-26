/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { API_BASE } from "@constants";
import { useNavigate } from "react-router-dom";
import { authHeaders, getAuthToken, VICARIOUS_AUTH_TOKEN_KEY } from "@utils";
import { gardenDestination } from "../utils/gardenNavigation";

export function GardenBacklinks({ type, nativeId, onlyWhenReferenced = false }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [anchor, setAnchor] = useState(null);
  const [status, setStatus] = useState("");
  const [token, setToken] = useState(() => getAuthToken());
  const request = useRef(0);
  useEffect(() => {
    const counter = request;
    const refresh = () => {
      const current = getAuthToken();
      if (current !== token) { counter.current++; setOpen(false); setItems([]); setAnchor(null); setCursor(null); setToken(current); }
    };
    window.addEventListener("focus", refresh); window.addEventListener("storage", refresh);
    return () => { counter.current++; window.removeEventListener("focus", refresh); window.removeEventListener("storage", refresh); };
  }, [token]);
  const post = async (path, body) => {
    const response = await fetch(`${API_BASE}/garden/${path}`, { method: "POST", headers: authHeaders(), body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(response.status === 404 ? "Reference unavailable" : "Could not load references");
    return result.data;
  };
  const load = async (more = false) => {
    const seq = ++request.current;
    const owner = getAuthToken();
    setStatus("loading");
    try {
      let id = anchor;
      if (!more) {
        const result = await post("identities/lookup", { items: [{ app: "zapohteh", type, key: String(nativeId) }] });
        if (request.current !== seq || owner !== getAuthToken()) return;
        if (!result[0]?.available) { if (request.current === seq) setStatus("unavailable"); return; }
        id = result[0].id;
      }
      const result = await post("backlinks", { id, cursor: more ? cursor : null, limit: 20 });
      if (request.current !== seq || owner !== getAuthToken()) return;
      setAnchor(id); setItems((old) => more ? [...old, ...result.items] : result.items); setCursor(result.next_cursor); setStatus("ready");
    } catch (error) { if (request.current === seq) setStatus(error.message === "Reference unavailable" ? "unavailable" : "error"); }
  };
  useEffect(() => {
    if (!onlyWhenReferenced) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onlyWhenReferenced, type, nativeId]);
  const toggle = () => {
    if (open) { request.current++; setOpen(false); return; }
    setOpen(true);
    if (onlyWhenReferenced) return;
    setItems([]); setCursor(null); load();
  };
  const openSource = (destination) => {
    const target = gardenDestination(destination);
    if (target) navigate(target.path, { state: target.state });
  };
  if (localStorage.getItem(VICARIOUS_AUTH_TOKEN_KEY)) return null;
  if (onlyWhenReferenced && (status !== "ready" || !items.length)) return null;
  return <div className='mt-2 border-t border-current/10 pt-2 text-xs'>
    <button type='button' className='font-semibold text-dr-accent' aria-expanded={open} onClick={toggle}>Referenced by</button>
    {open && token && token === getAuthToken() && <div className='mt-2 space-y-2'>
      {status === "loading" && <p role='status'>Loading references…</p>}
      {status === "unavailable" && <p role='status'>Reference unavailable.</p>}
      {status === "error" && <p role='alert'>Could not load references. <button type='button' className='underline' onClick={() => load()}>Retry</button></p>}
      {status === "ready" && !items.length && <p>No references yet.</p>}
      {items.map((item, i) => <div key={`${item.id}-${item.field}-${item.target_part}-${i}`} className='break-words'>
        {item.destination ? <button type='button' onClick={() => openSource(item.destination)} className='font-semibold text-dr-accent underline'>{item.label}</button> : <span title='Exact navigation is unavailable'>{item.label}</span>}
        {` · ${item.type.replaceAll("_", " ")} · ${item.field.replaceAll("_", " ")} → ${item.target_part_label || "reference"}`}
      </div>)}
      {cursor && status === "ready" && <button type='button' className='text-dr-accent underline' onClick={() => load(true)}>More references</button>}
    </div>}
  </div>;
}