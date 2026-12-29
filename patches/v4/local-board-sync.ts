import type { AgentContextState, AgentEvent } from "@openbot/contracts/ipc";
import { useCallback, useSyncExternalStore } from "react";

// Expo Router groups keep the route name as the penultimate segment for dynamic screens.
export function boardRouteVisible(segments: readonly string[]) {
  return segments.at(-1) === "connected" || ["chat", "channel", "task", "browser"].includes(segments.at(-2) ?? "");
}
export type BoardOutcome = "completed" | "failed" | "stopped" | "limited" | "background";
const ready = new Set<string>();
const states = new Map<string, Readonly<Record<string, BoardOutcome>>>();
const contexts = new Map<string, Readonly<Record<string, AgentContextState>>>();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
function notify() { for (const listener of listeners) listener(); }
export function setLocalBoardSync(serverId: string, synced: boolean) {
  if (synced) ready.add(serverId);
  else {
    ready.delete(serverId);
    states.delete(serverId);
    contexts.delete(serverId);
  }
  notify();
}
export function applyLocalBoardEvent(serverId: string, event: AgentEvent) {
  if (event.type === "runtime-snapshot") {
    const next: Record<string, BoardOutcome> = {};
    for (const item of event.snapshot.failedTurns) next[item.agentId] = "failed";
    for (const item of event.snapshot.subagentTurns ?? []) next[item.agentId] = "background";
    for (const item of event.snapshot.usageLimits ?? []) next[item.agentId] = "limited";
    states.set(serverId, next);
    contexts.set(serverId, Object.fromEntries((event.snapshot.contextStates ?? []).map((state) => [state.agentId, state])));
    ready.add(serverId);
    notify();
    return;
  }
  const previous = states.get(serverId) ?? {};
  let id: string | undefined;
  let result: BoardOutcome | undefined;
  if (event.type === "turn-started") id = event.agentId;
  else if (event.type === "usage-limit-reached") { id = event.agentId; result = "limited"; }
  else if (event.type === "turn-completed" && !event.continues) {
    id = event.agentId;
    if (previous[id] === "limited") return;
    if (event.status === "completed") result = "completed";
    else if (event.status === "failed") result = "failed";
    else if (["cancelled", "canceled", "interrupted", "stopped"].includes(event.status)) result = "stopped";
  }
  else if (event.type === "error" && event.agentId) { id = event.agentId; result = "failed"; }
  if (id === undefined || (previous[id] === result)) return;
  const next = { ...previous };
  if (result) next[id] = result;
  else delete next[id];
  states.set(serverId, next);
  notify();
}
export function getLocalBoardContext(serverId: string, agentId: string) { return contexts.get(serverId)?.[agentId]; }
export function contextUsageRatio(state: AgentContextState | undefined): number | null {
  const usage = state?.usage;
  return usage && Number.isFinite(usage.usedTokens) && Number.isFinite(usage.windowTokens) && usage.windowTokens > 0
    ? Math.min(1, Math.max(0, usage.usedTokens / usage.windowTokens)) : null;
}
export function useLocalBoardContext(serverId: string, agentId: string): AgentContextState | undefined {
  const read = useCallback(() => getLocalBoardContext(serverId, agentId), [serverId, agentId]);
  return useSyncExternalStore(subscribe, read, read);
}
export function getLocalBoardSync(serverId: string) { return ready.has(serverId); }
export function getLocalBoardOutcome(serverId: string, agentId: string) { return states.get(serverId)?.[agentId]; }
export function useLocalBoardSync(serverId: string): boolean {
  const read = useCallback(() => getLocalBoardSync(serverId), [serverId]);
  return useSyncExternalStore(subscribe, read, read);
}
export function useLocalBoardOutcome(serverId: string, agentId: string): BoardOutcome | undefined {
  const read = useCallback(() => getLocalBoardOutcome(serverId, agentId), [serverId, agentId]);
  return useSyncExternalStore(subscribe, read, read);
}
