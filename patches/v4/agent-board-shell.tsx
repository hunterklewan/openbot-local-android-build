import { router, useGlobalSearchParams, useSegments } from "expo-router";
import { useThemeColor } from "heroui-native/hooks";
import { memo, type PropsWithChildren, useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { cancelAnimation, Easing, FadeIn, FadeOut, LinearTransition, ReduceMotion, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";
import type { AgentContextState } from "@openbot/contracts/ipc";
import { BloubAvatarPreview } from "@/features/agents/components/bloub-avatar";
import { useAgentListActivity, useAgentListUnreadCount } from "@/features/workspace/components/use-agent-activity";
import { type MobileAgent, useMobileWorkspaceSelector } from "@/features/workspace/context/mobile-workspace-context";
import { agentActivityMood } from "@/features/workspace/model/agent-activity";
import { boardRouteVisible, contextUsageRatio, type BoardOutcome, useLocalBoardContext, useLocalBoardOutcome, useLocalBoardSync } from "@/features/workspace/model/local-board-sync";
import { useColumnWidth } from "@/shared/components/adaptive-split";
import { useReducedMotion } from "@/shared/lib/motion";

type BoardPhase = "waiting" | "responding" | "working" | "idle" | "stale" | BoardOutcome;
const PHASES: Record<BoardPhase, { label: string; color: string }> = {
  stale: { label: "กำลังซิงก์ / ยังไม่ทราบ", color: "#64748b" },
  waiting: { label: "รอคำตอบ / อนุมัติ", color: "#d97706" },
  responding: { label: "กำลังตอบ", color: "#0d9488" },
  working: { label: "กำลังคิด / ทำงาน", color: "#6366f1" },
  idle: { label: "พร้อมใช้งาน", color: "#64748b" },
  completed: { label: "รอบล่าสุดเสร็จแล้ว", color: "#0d9488" },
  failed: { label: "งานขัดข้อง", color: "#dc2626" },
  stopped: { label: "หยุดแล้ว", color: "#64748b" },
  limited: { label: "ติดลิมิต", color: "#d97706" },
  background: { label: "Subagent ทำงานอยู่", color: "#6366f1" },
};

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const CIRCUMFERENCE = 2 * Math.PI * 20;
function formatTokens(tokens: number): string {
  return tokens >= 1000000 ? `${(tokens / 1000000).toFixed(1)}M` : tokens >= 1000 ? `${Math.round(tokens / 1000)}K` : String(Math.round(tokens));
}
function ContextRing({ state, size = 45, ready, onDark = false }: { state: AgentContextState | undefined; size?: number; ready: boolean; onDark?: boolean }) {
  const ratio = ready ? contextUsageRatio(state) : null;
  const compacting = ready && state?.compaction?.status === "running";
  const color = ratio === null ? "#94a3b8" : ratio >= 0.90 ? "#f87171" : ratio >= 0.75 ? "#fbbf24" : "#a78bfa";
  const value = useSharedValue(ratio ?? 0);
  const reduced = useReducedMotion();
  useEffect(() => {
    value.set(reduced ? ratio ?? 0 : withTiming(ratio ?? 0, { duration: 420, easing: Easing.out(Easing.cubic) }));
  }, [ratio, reduced, value]);
  const arc = useAnimatedProps(() => ({ strokeDashoffset: CIRCUMFERENCE * (1 - value.get()) }));
  const [foreground] = useThemeColor(["foreground"]);
  const label = ratio === null ? "–" : `${state?.usage?.estimated ? "~" : ""}${Math.round(ratio * 100)}`;
  return (
    <View accessibilityLabel={ratio === null ? "Context ยังไม่มีข้อมูล" : `Context ${Math.round(ratio * 100)} เปอร์เซ็นต์`} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} viewBox="0 0 48 48" style={StyleSheet.absoluteFill}>
        <Circle cx="24" cy="24" r="20" stroke="#818cf833" strokeWidth="3.8" fill="none" />
        <AnimatedCircle cx="24" cy="24" r="20" stroke={color} strokeWidth="3.8" fill="none" strokeLinecap="round" rotation="-90" origin="24,24" strokeDasharray={[CIRCUMFERENCE, CIRCUMFERENCE]} animatedProps={arc} />
      </Svg>
      <Text style={{ color: onDark ? "#f5f3ff" : foreground, fontSize: size < 40 ? 10 : 12, fontWeight: "800", letterSpacing: -0.3 }}>{compacting ? "↻" : label}{ratio !== null && !compacting ? "%" : ""}</Text>
    </View>
  );
}
function MotionDot({ active, color, delay }: { active: boolean; color: string; delay: number }) {
  const motion = useSharedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    cancelAnimation(motion);
    motion.set(0);
    if (active && !reduced) motion.set(withDelay(delay, withRepeat(withTiming(1, { duration: 520, easing: Easing.inOut(Easing.sin) }), -1, true)));
    return () => cancelAnimation(motion);
  }, [active, delay, reduced, motion]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: -3 * motion.get() }], opacity: 0.55 + 0.45 * motion.get() }));
  return <Animated.View style={[styles.dot, { backgroundColor: color }, style]} />;
}
function WorkingDots({ active }: { active: boolean }) {
  return <View style={styles.dotsGroup}><MotionDot active={active} color="#a78bfa" delay={0}/><MotionDot active={active} color="#a78bfa" delay={130}/><MotionDot active={active} color="#a78bfa" delay={260}/></View>;
}
function ToolbarContext({ serverId, agentId, ready }: {serverId: string; agentId: string; ready: boolean}) {
  const context = useLocalBoardContext(serverId, agentId);
  return <View style={styles.toolbarContext}><ContextRing size={37} state={context} ready={ready} onDark/><Text style={styles.toolbarSmall}>CONTEXT</Text></View>;
}

/** The real event reducer owns activity. A lost connection is never rendered as idle. */
const AgentBoardRow = memo(function AgentBoardRow({ agent, ready, selected, onSelect }: {
  agent: MobileAgent;
  ready: boolean;
  selected: boolean;
  onSelect(id: string): void;
}) {
  const activity = useAgentListActivity(agent.id);
  const unread = useAgentListUnreadCount(agent.id);
  const outcome = useLocalBoardOutcome(agent.serverId, agent.id);
  const context = useLocalBoardContext(agent.serverId, agent.id);
  const running = ready && (activity?.phase === "working" || activity?.phase === "responding" || outcome === "background");
  const phase: BoardPhase = !ready ? "stale" : activity?.phase === "waiting" ? "waiting" : outcome === "limited" ? "limited" : activity?.phase ?? outcome ?? "idle";
  const label = PHASES[phase];
  const [background, foreground, muted] = useThemeColor(["background", "foreground", "muted"]);
  const reduced = useReducedMotion();
  return (
    <Animated.View layout={reduced ? undefined : LinearTransition.duration(170)}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={`${agent.name}, ${label.label}`}
        onPress={() => onSelect(agent.id)}
        style={({ pressed }) => [styles.card, { backgroundColor: background, borderColor: selected ? "#818cf8" : "#68708035", opacity: pressed ? 0.72 : 1 }]}
      >
        <BloubAvatarPreview
          agentId={agent.id}
          serverId={agent.serverId}
          hue={agent.avatarHue}
          color={agent.avatarColor}
          seed={agent.avatarSeed}
          size={44}
          animateIdle={ready}
          disconnected={!ready}
          mood={!ready ? "idle" : phase === "failed" ? "failed" : phase === "completed" ? "responded" : phase === "limited" ? "waiting" : phase === "background" ? "working" : agentActivityMood(activity)}
          rings
        />
        <View style={styles.agentText}>
          <Text style={[styles.name, { color: foreground }]} numberOfLines={1}>{agent.name}</Text>
          <Text style={[styles.model, { color: muted }]} numberOfLines={1}>{[agent.provider, agent.model].filter(Boolean).join(" · ") || agent.title || "Agent"}</Text>
          <View style={styles.statusRow}>
            <View style={[styles.dot, { backgroundColor: label.color }]} />
            <Text style={[styles.statusText, { color: label.color }]} numberOfLines={1}>{label.label}</Text>
            {running ? <WorkingDots active /> : null}
          </View>
          {ready && activity?.detail ? <Text numberOfLines={2} style={[styles.detail, { color: muted }]}>{activity.detail}</Text> : null}
        </View>
        <View style={styles.meterColumn}>
          <ContextRing state={context} ready={ready}/>
          <Text style={[styles.meterLabel, {color: muted}]}>{ready && context?.usage ? `${formatTokens(context.usage.usedTokens)}/${formatTokens(context.usage.windowTokens)}` : "CTX"}</Text>
          {unread > 0 ? <View style={styles.unread}><Text style={styles.unreadText}>{Math.min(unread, 99)}</Text></View> : null}
        </View>
      </Pressable>
    </Animated.View>
  );
});

function BoardContents({ agents, ready, selected, onSelect, onClose }: {
  agents: readonly MobileAgent[];
  ready: boolean;
  selected: string | null;
  onSelect(id: string): void;
  onClose(): void;
}) {
  const [background, foreground, muted] = useThemeColor(["background", "foreground", "muted"]);
  const insets = useSafeAreaInsets();
  const list = useMemo(() => [...agents], [agents]);
  return (
    <View style={[styles.board, { backgroundColor: background, paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 12) }]}>
      <View style={styles.header}>
        <View style={styles.agentText}>
          <Text style={styles.eyebrow}>MISSION CONTROL</Text>
          <Text style={styles.heroTitle}>Agent Board</Text>
          <Text style={[styles.subtitle, { color: ready ? "#5eead4" : "#94a3b8" }]}>{ready ? "● LIVE CONNECTED" : "○ SYNCING"} · {agents.length} bots</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="พับ Agent Board" onPress={onClose} hitSlop={10} style={styles.close}>
          <Text style={{ color: "#cbd5e1", fontSize: 20 }}>×</Text>
        </Pressable>
      </View>
      <FlatList
        data={list}
        keyExtractor={(agent) => agent.id}
        renderItem={({ item }) => <AgentBoardRow agent={item} ready={ready} selected={selected === item.id} onSelect={onSelect} />}
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={3}
        contentContainerStyle={styles.list}
        ListEmptyComponent={<Text style={[styles.empty, { color: muted }]}>{ready ? "ยังไม่มี Agent — สร้างจากหน้าหลัก" : "กำลังรอข้อมูล Agent จากเซิร์ฟเวอร์"}</Text>}
      />
      <View style={styles.footer}><Text style={[styles.subtitle, { color: muted }]}>แตะ Bot เพื่อเปิดแชต · สถานะจากเซิร์ฟเวอร์จริง</Text></View>
    </View>
  );
}

/** Mounted alongside the existing detail stack, so rotating doesn't remount a chat or its draft. */
export function AgentBoardShell({ children, enabled }: PropsWithChildren<{ enabled: boolean }>) {
  const segments = useSegments();
  const { agentId } = useGlobalSearchParams<{ agentId?: string }>();
  const detailWidth = useColumnWidth();
  const insets = useSafeAreaInsets();
  const [background, foreground] = useThemeColor(["background", "foreground"]);
  const reduced = useReducedMotion();
  const server = useMobileWorkspaceSelector((workspace) => workspace.activeServer);
  const allAgents = useMobileWorkspaceSelector((workspace) => workspace.agents);
  const agents = useMemo(() => allAgents.filter((agent) => agent.serverId === server.id), [allAgents, server.id]);
  const localReady = useLocalBoardSync(server.id);
  const ready = server.state === "online" && !server.resuming && (server.kind !== "termux" || localReady);
  const [expanded, setExpanded] = useState(true);
  const [drawer, setDrawer] = useState(false);
  const onChat = segments.at(-2) === "chat";
  const eligible = enabled && server.kind === "termux" && boardRouteVisible(segments);
  // Existing split controls the left pane; reserve only what the remaining detail can afford.
  const wide = detailWidth >= 610;
  const boardWidth = Math.min(294, Math.max(222, Math.round(detailWidth * 0.36)));
  const selected = onChat && typeof agentId === "string" ? agentId : null;
  const onSelect = useCallback((id: string) => {
    setDrawer(false);
    if (selected === id) return;
    // Same single-detail navigation contract as the stock chat list pane.
    if (router.canDismiss()) router.dismissAll();
    router.push({ pathname: "/chat/[agentId]", params: { agentId: id } });
  }, [selected]);
  const showPane = eligible && wide && expanded;
  const showDrawer = eligible && !wide && drawer;
  const open = useCallback(() => {
    if (wide) setExpanded(true);
    else setDrawer(true);
  }, [wide]);
  return (
    <View style={styles.shell}>
      <View key="detail" style={styles.detailPane}>
        {eligible ? <View style={[styles.studioBar, {paddingTop: Math.max(insets.top, 8)}]}>
          <View style={{flex: 1, minWidth: 0}}><Text style={styles.studioTitle}>OPENBOT STUDIO</Text><Text numberOfLines={1} style={styles.toolbarSmall}>{ready ? "● Agent runtime online" : "○ Syncing runtime"} · {agents.length} agents</Text></View>
          {selected ? <ToolbarContext serverId={server.id} agentId={selected} ready={ready} /> : null}
          <Pressable accessibilityRole="button" accessibilityLabel="เปิด Agent Board" onPress={() => wide ? setExpanded((v) => !v) : setDrawer(true)} style={styles.toolbarButton}><Text style={styles.toolbarButtonText}>{showPane ? "BOARD ◂" : "BOARD ▸"}</Text></Pressable>
        </View> : null}
        <View style={{flex: 1, minHeight: 0}}>{children}</View>
      </View>
      {showPane ? (
        <Animated.View key="board" entering={reduced ? undefined : FadeIn.duration(150)} exiting={reduced ? undefined : FadeOut.duration(120)} style={[styles.side, { width: boardWidth }]}>
          <BoardContents agents={agents} ready={ready} selected={selected} onSelect={onSelect} onClose={() => setExpanded(false)} />
        </Animated.View>
      ) : null}
      {eligible && !showPane ? (
        <Pressable key="tab" accessibilityRole="button" accessibilityLabel="เปิด Agent Board" style={[styles.tab, { backgroundColor: background, right: Math.max(0, insets.right), top: "43%" }]} onPress={open}>
          <View style={[styles.dot, { backgroundColor: ready ? "#0d9488" : "#64748b" }]} />
          <Text style={[styles.tabText, { color: foreground }]}>BOT</Text>
        </Pressable>
      ) : null}
      <Modal visible={showDrawer} transparent animationType={reduced ? "none" : "fade"} onRequestClose={() => setDrawer(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable accessibilityLabel="ปิด Agent Board" style={StyleSheet.absoluteFill} onPress={() => setDrawer(false)} />
          <View style={[styles.drawer, { backgroundColor: background, width: Math.min(320, detailWidth * 0.85) }]}>
            <BoardContents agents={agents} ready={ready} selected={selected} onSelect={onSelect} onClose={() => setDrawer(false)} />
          </View>
        </View>
      </Modal>
    </View>
  );
}
const styles = StyleSheet.create({
  shell: { flex: 1, flexDirection: "row" }, detailPane: { flex: 1, minWidth: 0 }, side: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: "#68708055" },
  board: { flex: 1 }, header: { marginHorizontal: 9, marginBottom: 12, padding: 12, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 15, backgroundColor: "#1d2440", borderWidth: 1, borderColor: "#6864b4" },
  eyebrow: { color: "#b5a6fc", fontSize: 9, fontWeight: "800", letterSpacing: 1.5, marginBottom: 3 }, heroTitle: { color: "#f5f3ff", fontSize: 20, fontWeight: "800", marginBottom: 3 },
  studioBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingHorizontal: 14, paddingBottom: 8, backgroundColor: "#1b2238", borderBottomWidth: 1, borderBottomColor: "#6d65b5" },
  studioTitle: { color: "#f5f3ff", fontSize: 15, fontWeight: "800", letterSpacing: 1.4 }, toolbarSmall: { color: "#b8c0dc", fontSize: 10, fontWeight: "600" },
  toolbarButton: { backgroundColor: "#373572", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 }, toolbarButtonText: { color: "#f5f3ff", fontSize: 11, fontWeight: "800", letterSpacing: 0.5 },
  toolbarContext: { flexDirection: "row", alignItems: "center", gap: 5 }, meterColumn: {alignItems: "center", justifyContent: "center", minWidth: 46, gap: 2}, meterLabel: {fontSize: 9, fontWeight: "600"}, dotsGroup: { flexDirection: "row", gap: 3, marginLeft: 3 },
  title: { fontSize: 19, fontWeight: "700" }, subtitle: { fontSize: 11, lineHeight: 16 },
  close: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "#68708018" },
  list: { paddingHorizontal: 10, gap: 8, paddingBottom: 8 },
  card: { padding: 10, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 17, borderWidth: 1 },
  agentText: { flex: 1, minWidth: 0 }, name: { fontSize: 14, fontWeight: "600" }, model: { fontSize: 10, marginTop: 2 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 6 }, statusText: { fontSize: 11, fontWeight: "600", flexShrink: 1 },
  detail: { fontSize: 11, marginTop: 4, lineHeight: 15 },
  dot: { width: 7, height: 7, borderRadius: 4 }, unread: { borderRadius: 10, minWidth: 18, height: 18, alignItems: "center", justifyContent: "center", backgroundColor: "#6366f1" }, unreadText: { color: "white", fontSize: 10, fontWeight: "700" },
  empty: { padding: 14, fontSize: 13, textAlign: "center" }, footer: { paddingHorizontal: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#68708035" },
  tab: { position: "absolute", zIndex: 100, alignItems: "center", justifyContent: "center", gap: 5, width: 42, height: 60, borderTopLeftRadius: 12, borderBottomLeftRadius: 12, borderWidth: 1, borderColor: "#68708055", elevation: 4 },
  tabText: { fontSize: 10, fontWeight: "700" }, modalBackdrop: { flex: 1, flexDirection: "row", justifyContent: "flex-end", backgroundColor: "#00000065" },
  drawer: { height: "100%", borderTopLeftRadius: 18, borderBottomLeftRadius: 18, overflow: "hidden" },
});
