// Notify every mounted representation after the server commits linked changes.
export function notifyLinkedCompletion(targets, completed, source = {}) {
  for (const target of targets || []) {
    const initiating = target.kind === source.kind && String(target.id) === String(source.id);
    const detail = initiating ? { ...source, ...target, completed } : { ...target, completed, started: target.kind === "book" ? completed : false };
    window.dispatchEvent(new CustomEvent("asset-completion-saved", { detail }));
  }
}

export function notifyLinkedRefresh(targets) {
  window.dispatchEvent(new CustomEvent("linked-status-refresh", { detail: { targets: targets || [] } }));
}

export function isLinkedTarget(targets, kind, id) {
  return targets?.some((target) => target.kind === kind && String(target.id) === String(id));
}