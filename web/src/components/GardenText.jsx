/* eslint-disable react/prop-types */
import { useEffect, useMemo, useState } from "react";
import { marked } from "marked";
import { useNavigate } from "react-router-dom";
import { API_BASE } from "@constants";
import { authHeaders, getAuthToken } from "@utils";
import { parseGardenReferences } from "../utils/gardenReferences";
import { gardenDestination } from "../utils/gardenNavigation";

// Labels remain React text nodes; neither labels nor stored Markdown are HTML.
export function GardenText({ text = "", owner = false, markdown = false, breaks = false, interactive = true }) {
  const navigate = useNavigate();
  const storedToken = getAuthToken();
  const references = useMemo(() => owner ? parseGardenReferences(text) : [], [text, owner]);
  const [resolved, setResolved] = useState({});
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState("");
  const [authToken, setAuthToken] = useState(storedToken);
  const visibleResolved = storedToken && storedToken === authToken ? resolved : {};
  useEffect(() => {
    const refresh = () => { setAuthToken(getAuthToken()); setVersion((n) => n + 1); };
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    return () => { window.removeEventListener("focus", refresh); window.removeEventListener("storage", refresh); };
  }, []);
  useEffect(() => {
    setResolved({});
    if (!references.length || !authToken) return;
    const controller = new AbortController();
    const targets = [...new Map(references.map(({ id, part }) => [`${id}|${part}`, { id, part }])).values()];
    Promise.all(Array.from({ length: Math.ceil(targets.length / 100) }, (_, i) => fetch(`${API_BASE}/garden/resolve`, { method: "POST", headers: authHeaders(), signal: controller.signal, body: JSON.stringify({ targets: targets.slice(i * 100, i * 100 + 100) }) }).then(async (response) => {
      const result = await response.json();
      if (!response.ok || !result.success || !Array.isArray(result.data)) throw new Error();
      return result.data;
    }))).then((pages) => { if (!controller.signal.aborted && getAuthToken() === authToken) setResolved(Object.fromEntries(pages.flat().map((item) => [`${item.id}|${item.part}`, item]))); }).catch(() => {});
    return () => controller.abort();
  }, [references, version, authToken]);

  const badge = (target, part, key, allowNavigation = true) => {
    const className = 'inline-block rounded-full bg-dr-accent-light px-2 py-0.5 text-xs font-semibold text-dr-accent';
    if (!target.available) return <span key={key} className={className}>Reference unavailable</span>;
    const destination = gardenDestination(target.destination);
    const open = () => {
      if (destination) navigate(destination.path, { state: destination.state });
    };
    if (interactive && allowNavigation) return <button key={key} type='button' className={className} onClick={(event) => { event.stopPropagation(); if (destination) open(); else setNotice(target.app === "bennana" ? "Open Bennana and sign in separately to view this reference." : "An exact destination is not available for this reference."); }}>{target.label} · {part}</button>;
    return <span key={key} className={className}>{target.label} · {part}</span>;
  };
  const inline = (value, key) => {
    const mentions = owner ? parseGardenReferences(value) : [];
    let previous = 0;
    const nodes = [];
    mentions.forEach((mention, index) => {
      nodes.push(value.slice(previous, mention.start));
      const target = visibleResolved[`${mention.id}|${mention.part}`];
      nodes.push(target ? badge(target, target.part_label || "reference", `${key}-${index}`) : <span key={`${key}-${index}`}>Reference unavailable</span>);
      previous = mention.end;
    });
    nodes.push(value.slice(previous));
    return nodes;
  };
  // Replace markers before Markdown lexing so their bracket syntax and escape
  // runs cannot be reinterpreted or resolved as different text by the lexer.
  let markerPrefix = "GARDENMARKERPLACEHOLDER";
  while (text.includes(markerPrefix)) markerPrefix += "X";
  let prepared = text;
  for (let i = references.length - 1; i >= 0; i--) {
    const reference = references[i];
    prepared = prepared.slice(0, reference.start) + `${markerPrefix}${i}END` + prepared.slice(reference.end);
  }
  const renderPlaceholders = (value, key, interactive = true) => {
    const pattern = new RegExp(`${markerPrefix}([0-9]+)END`, "g");
    let previous = 0;
    const nodes = [];
    for (const match of value.matchAll(pattern)) {
      const reference = references[Number(match[1])];
      if (!reference) continue;
      nodes.push(value.slice(previous, match.index));
      const target = visibleResolved[`${reference.id}|${reference.part}`];
      nodes.push(target ? badge(target, target.part_label || "reference", `${key}-${match.index}`, interactive) : <span key={`${key}-${match.index}`}>Reference unavailable</span>);
      previous = match.index + match[0].length;
    }
    nodes.push(value.slice(previous));
    return nodes;
  };
  const renderInline = (tokens, prefix, interactive = true) => (tokens || []).map((token, index) => {
    const key = `${prefix}-${index}`;
    switch (token.type) {
      case "text": return token.tokens ? <span key={key}>{renderInline(token.tokens, key, interactive)}</span> : <span key={key}>{renderPlaceholders(token.text, key, interactive)}</span>;
      case "escape": return <span key={key}>{token.text}</span>;
      case "strong": return <strong key={key}>{renderInline(token.tokens, key, interactive)}</strong>;
      case "em": return <em key={key}>{renderInline(token.tokens, key, interactive)}</em>;
      case "del": return <del key={key}>{renderInline(token.tokens, key, interactive)}</del>;
      case "codespan": return <code key={key}>{renderPlaceholders(token.text, key, interactive)}</code>;
      case "br": return <br key={key} />;
      case "link": return /^(https?:|mailto:|#)/i.test(token.href || "") ? <a key={key} href={token.href} target='_blank' rel='noopener noreferrer' className='underline'>{renderInline(token.tokens, key, false)}</a> : <span key={key}>{renderInline(token.tokens, key, interactive)}</span>;
      case "image": return <span key={key}>{renderPlaceholders(token.text || "", key)}</span>;
      default: return <span key={key}>{renderPlaceholders(token.raw || token.text || "", key)}</span>;
    }
  });
  const blocks = (tokens, prefix = "b") => tokens.map((token, index) => {
    const key = `${prefix}-${index}`;
    if (token.type === "space") return null;
    if (token.type === "paragraph" || token.type === "text") return <p key={key}>{renderInline(token.tokens || [{ type: "text", text: token.text || "" }], key)}</p>;
    if (token.type === "heading") return <p key={key}><strong>{renderInline(token.tokens, key)}</strong></p>;
    if (token.type === "blockquote") return <blockquote key={key} className='border-l-2 border-current pl-2'>{blocks(token.tokens, key)}</blockquote>;
    if (token.type === "code") return <pre key={key} className='whitespace-pre-wrap'><code>{renderPlaceholders(token.text, key)}</code></pre>;
    if (token.type === "list") { const List = token.ordered ? "ol" : "ul"; return <List key={key} className={token.ordered ? "list-decimal pl-5" : "list-disc pl-5"}>{token.items.map((item, i) => <li key={i}>{blocks(item.tokens, `${key}-${i}`)}</li>)}</List>; }
    if (token.type === "hr") return <hr key={key} />;
    return <p key={key}>{renderPlaceholders(token.raw || token.text || "", key)}</p>;
  });
  return <>{markdown ? blocks(marked.lexer(prepared, { ...marked.defaults, breaks })) : inline(text, "plain")}{notice && <span role='status' className='ml-2 text-xs text-dr-text-muted'>{notice}</span>}</>;
}