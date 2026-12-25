import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import CodeWorkspace, { type FileState } from "./CodeWorkspace";
import { Icon } from "./icons";
import { API, request } from "./api";
import type { CodeTree, CodeTreeNode, CodeFile, CodeProposal, CodeBatch, CodeWorkspaceInfo } from "./types";

type Project = { id: number; name: string; goal: string; status: string; summary: string };
type Task = { id: number; project_id: number; title: string; detail: string; status: string; sort_order: number };
type ChatMessage = { id: number | string; role: "user" | "assistant"; content: string };
type MentorMode = "mentor" | "collaborator" | "engineering_assistant";
type Evidence = { id: number; project_id: number; task_id: number | null; domain: string; kind: string; hint_level: number | null; note: string; created_at: string };
type Capability = { domain: string; evidence_count: number; independent_count: number; independent_ratio: number; hinted_count: number; corrected_ai_count: number };
type LearningGoal = { id: number; project_id: number; title: string; domain: string; status: string; created_at: string };
type Review = { id: number; project_id: number; content: string; created_at: string };
type TeachingState = {
  project_id: number; stage: string; stage_label: string; stage_index: number; stage_count: number;
  topic: string; mastered_goals: string[]; unclear_points: string[]; confirmed_designs: string[]; next_step: string;
};
type KnowledgeNode = {
  id: number; project_id: number; parent_id: number | null; title: string; description: string;
  node_type: string; status: string; linked_task_id: number | null; linked_file: string; sort_order: number;
  created_at: string; updated_at: string;
};
type KnowledgeDraft = {
  id?: number; title: string; description: string; node_type: string; parent_id: string;
  linked_task_id: string; linked_file: string; status?: string;
};
type View = "welcome" | "workspace" | "evidence" | "plan" | "review";
type NavTab = "overview" | "tasks" | "knowledge" | "files" | "settings";
type LayoutState = { leftWidth: number; rightWidth: number; leftCollapsed: boolean; codeOpen: boolean };

const projectStatuses = [["idea", "想法"], ["active", "推进中"], ["stuck", "卡住"], ["reviewed", "已复盘"]] as const;
const taskStatuses = [["todo", "待开始"], ["doing", "进行中"], ["done", "已完成"]] as const;
const teachingStages = [
  ["overview", "项目全景"],
  ["business_flow", "业务链路"],
  ["modules", "核心模块"],
  ["tech_design", "模块内部流程"],
  ["implementation", "技术设计与代码实现"],
] as const;
const knowledgeTypes = [["goal", "项目目标"], ["scenario", "业务场景"], ["flow", "业务流程"], ["module", "系统模块"], ["tech", "技术方案"], ["task", "任务"], ["file", "文件"], ["concept", "概念"]] as const;
const domainLabels: Record<string, string> = {
  requirements_design: "需求与设计", implementation: "编码实现", debugging: "调试排查",
  testing_quality: "测试验证", engineering_delivery: "工程化", ai_application: "AI 应用",
  learning_decision: "AI 应用",
};
const domainOptions = [
  ["requirements_design", "需求与设计"], ["implementation", "编码实现"], ["debugging", "调试排查"],
  ["testing_quality", "测试验证"], ["engineering_delivery", "工程化"], ["ai_application", "AI 应用"],
] as const;
const modeLabels: Record<MentorMode, string> = {
  mentor: "导师引导", collaborator: "方案协作", engineering_assistant: "工程助手",
};
const viewLabels: Record<View, string> = {
  welcome: "欢迎", workspace: "工作台", evidence: "学习证据", plan: "学习计划", review: "成长复盘",
};
const knowledgeTypeLabels: Record<string, string> = Object.fromEntries(knowledgeTypes);
const LAYOUT_KEY = "pm12_layout";
const RAIL_WIDTH = 48;
const MIN_LEFT = 200;
const MIN_CENTER = 340;
const MIN_RIGHT = 360;

const emptyKnowledgeDraft = (): KnowledgeDraft => ({
  title: "", description: "", node_type: "concept", parent_id: "", linked_task_id: "", linked_file: "",
});
const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

function defaultLayout(): LayoutState {
  const width = typeof window === "undefined" ? 1440 : window.innerWidth;
  const base = { leftWidth: 280, leftCollapsed: false };
  if (width < 1100) {
    return { ...base, rightWidth: Math.max(MIN_RIGHT, Math.round(width * 0.5)), codeOpen: false };
  }
  const rightWidth = Math.min(620, Math.max(460, Math.round(width * 0.41)));
  return { ...base, rightWidth, codeOpen: true };
}

function loadLayout(): LayoutState {
  const base = defaultLayout();
  try {
    const raw = window.localStorage.getItem(LAYOUT_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<LayoutState>;
    return {
      leftWidth: typeof parsed.leftWidth === "number" ? Math.min(460, Math.max(MIN_LEFT, Math.round(parsed.leftWidth))) : base.leftWidth,
      rightWidth: typeof parsed.rightWidth === "number" ? Math.min(1200, Math.max(MIN_RIGHT, Math.round(parsed.rightWidth))) : base.rightWidth,
      leftCollapsed: typeof parsed.leftCollapsed === "boolean" ? parsed.leftCollapsed : base.leftCollapsed,
      codeOpen: typeof parsed.codeOpen === "boolean" ? parsed.codeOpen : base.codeOpen,
    };
  } catch {
    return base;
  }
}

function flattenFiles(nodes: CodeTreeNode[]): CodeTreeNode[] {
  const files: CodeTreeNode[] = [];
  for (const node of nodes) {
    if (node.type === "file") files.push(node);
    else if (node.children) files.push(...flattenFiles(node.children));
  }
  return files;
}

export default function App() {
  const [view, setView] = useState<View>("welcome");
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [navTab, setNavTab] = useState<NavTab>("overview");
  const [projectListOpen, setProjectListOpen] = useState(false);
  const [sidebarCreateOpen, setSidebarCreateOpen] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDetail, setTaskDetail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [layout, setLayout] = useState<LayoutState>(loadLayout);

  const [sessionId, setSessionId] = useState<number | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [currentMode, setCurrentMode] = useState<MentorMode>("mentor");
  const [currentHintLevel, setCurrentHintLevel] = useState<number | null>(null);
  const [hintWarning, setHintWarning] = useState("");
  const [editingSummary, setEditingSummary] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState("");
  const [teachingState, setTeachingState] = useState<TeachingState | null>(null);
  const [teachingItemType, setTeachingItemType] = useState<"mastered_goals" | "unclear_points" | "confirmed_designs">("mastered_goals");
  const [teachingItemText, setTeachingItemText] = useState("");

  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [capabilities, setCapabilities] = useState<Capability[]>([]);
  const [evidenceTask, setEvidenceTask] = useState("");
  const [evidenceDomain, setEvidenceDomain] = useState("implementation");
  const [evidenceKind, setEvidenceKind] = useState("independent");
  const [evidenceNote, setEvidenceNote] = useState("");
  const [learningGoals, setLearningGoals] = useState<LearningGoal[]>([]);
  const [goalTitle, setGoalTitle] = useState("");
  const [goalDomain, setGoalDomain] = useState("implementation");
  const [reviewDraft, setReviewDraft] = useState("");
  const [reviews, setReviews] = useState<Review[]>([]);
  const [reviewBusy, setReviewBusy] = useState(false);

  const [knowledgeNodes, setKnowledgeNodes] = useState<KnowledgeNode[]>([]);
  const [knowledgeBusy, setKnowledgeBusy] = useState(false);
  const [knowledgeDraft, setKnowledgeDraft] = useState<KnowledgeDraft>(emptyKnowledgeDraft);
  const [knowledgeFormOpen, setKnowledgeFormOpen] = useState(false);
  const [editNode, setEditNode] = useState<KnowledgeDraft | null>(null);
  const [collapsedKnowledge, setCollapsedKnowledge] = useState<Set<number>>(new Set());

  const [workspaceInfo, setWorkspaceInfo] = useState<CodeWorkspaceInfo | null>(null);
  const [workspaceInput, setWorkspaceInput] = useState("");
  const [workspaceConfirm, setWorkspaceConfirm] = useState(false);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [workspaceMsg, setWorkspaceMsg] = useState("");

  const [codeTree, setCodeTree] = useState<CodeTree | null>(null);
  const [directWriteEnabled, setDirectWriteEnabled] = useState(false);
  const [tabs, setTabs] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [fileStates, setFileStates] = useState<Record<string, FileState>>({});
  const [selectedCode, setSelectedCode] = useState("");
  const [batches, setBatches] = useState<CodeBatch[]>([]);
  const [reviewBatch, setReviewBatch] = useState<CodeBatch | null>(null);
  const [directNotice, setDirectNotice] = useState<CodeBatch | null>(null);
  const [manualProposals, setManualProposals] = useState<CodeProposal[]>([]);
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeNotice, setCodeNotice] = useState("");

  const fileStatesRef = useRef<Record<string, FileState>>({});
  const tabsRef = useRef<string[]>([]);
  const activeTabRef = useRef<string | null>(null);
  useEffect(() => { fileStatesRef.current = fileStates; }, [fileStates]);
  useEffect(() => { tabsRef.current = tabs; }, [tabs]);
  useEffect(() => { activeTabRef.current = activeTab; }, [activeTab]);

  useEffect(() => {
    try { window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch { /* 忽略存储不可用 */ }
  }, [layout]);

  async function loadProjects(preferredId?: number, goWorkspace = true) {
    const data = await request<Project[]>("/api/projects");
    setProjects(data);
    const next = preferredId ?? (selected && data.some(p => p.id === selected) ? selected : data[0]?.id ?? null);
    setSelected(next);
    if (data.length === 0) setView("welcome");
    else if (goWorkspace) setView("workspace");
  }
  async function loadTasks(projectId: number) {
    setTasks(await request<Task[]>(`/api/projects/${projectId}/tasks`));
  }
  async function loadTeachingState(projectId: number) {
    setTeachingState(await request<TeachingState>(`/api/projects/${projectId}/teaching-state`));
  }
  async function loadKnowledge(projectId: number) {
    setKnowledgeNodes(await request<KnowledgeNode[]>(`/api/projects/${projectId}/knowledge`));
  }
  async function loadCodeTree() {
    setCodeTree(await request<CodeTree>("/api/code/tree"));
  }
  async function loadProposals(projectId: number) {
    setManualProposals(await request<CodeProposal[]>(`/api/projects/${projectId}/code/proposals`));
  }
  async function loadBatches(projectId: number) {
    setBatches(await request<CodeBatch[]>(`/api/projects/${projectId}/code/batches`));
  }
  async function loadCodeSettings(projectId: number) {
    const data = await request<{ project_id: number; direct_write_enabled: boolean }>(`/api/projects/${projectId}/code/settings`);
    setDirectWriteEnabled(data.direct_write_enabled);
  }
  async function loadWorkspaceInfo() {
    try {
      const info = await request<CodeWorkspaceInfo>("/api/code/workspace");
      setWorkspaceInfo(info);
      setWorkspaceInput(old => old || info.root_path || "");
    } catch { /* 读取授权目录信息失败时保持空白 */ }
  }

  useEffect(() => {
    loadProjects(undefined, true).catch(e => setError(errorText(e, "加载项目失败")));
    loadCodeTree().catch(() => undefined);
    loadWorkspaceInfo();
  }, []);

  useEffect(() => {
    setTabs([]); setActiveTab(null); setFileStates({}); setSelectedCode("");
    setBatches([]); setReviewBatch(null); setDirectNotice(null); setManualProposals([]);
    setCodeNotice(""); setDirectWriteEnabled(false);
    if (selected === null) {
      setTasks([]); setEvidence([]); setCapabilities([]); setLearningGoals([]); setReviews([]);
      setTeachingState(null); setKnowledgeNodes([]); setSessionId(null); setChatMessages([]);
      return;
    }
    let cancelled = false;
    setEvidence([]); setCapabilities([]); setCurrentHintLevel(null); setHintWarning("");
    setEditingSummary(false); setCollapsedKnowledge(new Set()); setKnowledgeFormOpen(false); setEditNode(null);
    setReviewDraft("");
    loadTasks(selected).catch(e => setError(errorText(e, "加载任务失败")));
    loadTeachingState(selected).catch(e => setError(errorText(e, "加载教学进度失败")));
    loadKnowledge(selected).catch(e => setError(errorText(e, "加载知识树失败")));
    loadProposals(selected).catch(e => setError(errorText(e, "加载修改记录失败")));
    loadBatches(selected).catch(e => setError(errorText(e, "加载修改方案失败")));
    loadCodeSettings(selected).catch(() => undefined);
    loadCodeTree().catch(() => undefined);
    request<Evidence[]>(`/api/projects/${selected}/evidence`).then(items => { if (!cancelled) setEvidence(items); }).catch(e => { if (!cancelled) setError(errorText(e, "加载学习证据失败")); });
    request<Capability[]>(`/api/projects/${selected}/capabilities`).then(items => { if (!cancelled) setCapabilities(items); }).catch(e => { if (!cancelled) setError(errorText(e, "加载能力画像失败")); });
    request<LearningGoal[]>(`/api/projects/${selected}/learning-goals`).then(items => { if (!cancelled) setLearningGoals(items); }).catch(e => { if (!cancelled) setError(errorText(e, "加载学习目标失败")); });
    request<Review[]>(`/api/projects/${selected}/reviews`).then(items => { if (!cancelled) setReviews(items); }).catch(e => { if (!cancelled) setError(errorText(e, "加载复盘失败")); });
    setSessionId(null);
    setChatMessages([]);
    setCurrentMode("mentor");
    request<{ id: number; project_id: number; mode: MentorMode }>("/api/sessions", {
      method: "POST", body: JSON.stringify({ project_id: selected, mode: "mentor" }),
    }).then(async session => {
      if (cancelled) return;
      setSessionId(session.id);
      setCurrentMode(session.mode);
      const history = await request<Array<{ id: number; role: "user" | "assistant"; content: string }>>(`/api/sessions/${session.id}/messages`);
      if (!cancelled) setChatMessages(history.map(item => ({ id: item.id, role: item.role, content: item.content })));
    }).catch(e => { if (!cancelled) setError(errorText(e, "创建会话失败")); });
    return () => { cancelled = true; };
  }, [selected]);

  async function createProject(e: React.FormEvent) {
    e.preventDefault(); setError(""); setBusy(true);
    try {
      const project = await request<Project>("/api/projects", { method: "POST", body: JSON.stringify({ name, goal }) });
      setName(""); setGoal(""); setSidebarCreateOpen(false); setProjectListOpen(false);
      await loadProjects(project.id, false);
      setView("workspace"); setNavTab("overview");
    } catch (e) { setError(errorText(e, "创建项目失败")); }
    finally { setBusy(false); }
  }
  function selectProject(id: number) {
    setSelected(id); setView("workspace"); setNavTab("overview"); setProjectListOpen(false);
  }
  function changeView(next: View) {
    if (next === "workspace" && projects.length === 0) { setView("welcome"); return; }
    setView(next);
    if (next === "workspace") setNavTab(old => old);
  }
  function goPage(next: View) {
    setView(next);
    setLayout(old => ({ ...old, leftCollapsed: false }));
  }
  function goWorkspaceTab(tab: NavTab) {
    if (projects.length === 0) { setView("welcome"); return; }
    setNavTab(tab); setView("workspace");
  }

  async function updateProject(patch: Partial<Pick<Project, "status" | "summary">>) {
    if (selected === null) return null;
    setError("");
    try {
      const updated = await request<Project>(`/api/projects/${selected}`, { method: "PATCH", body: JSON.stringify(patch) });
      setProjects(old => old.map(p => p.id === updated.id ? updated : p));
      return updated;
    } catch (e) { setError(errorText(e, "更新项目失败")); return null; }
  }
  async function saveSummary() {
    const updated = await updateProject({ summary: summaryDraft });
    if (updated) setEditingSummary(false);
  }
  async function createTask(e: React.FormEvent) {
    e.preventDefault(); if (selected === null) return;
    setError(""); setBusy(true);
    try {
      await request<Task>(`/api/projects/${selected}/tasks`, { method: "POST", body: JSON.stringify({ title: taskTitle, detail: taskDetail }) });
      setTaskTitle(""); setTaskDetail(""); await loadTasks(selected);
    } catch (e) { setError(errorText(e, "创建任务失败")); }
    finally { setBusy(false); }
  }
  async function updateTask(taskId: number, status: string) {
    setError("");
    try {
      const updated = await request<Task>(`/api/tasks/${taskId}`, { method: "PATCH", body: JSON.stringify({ status }) });
      setTasks(old => old.map(t => t.id === taskId ? updated : t));
    } catch (e) { setError(errorText(e, "更新任务失败")); }
  }

  async function changeTeachingStage(stage: string) {
    if (selected === null) return;
    setError("");
    try {
      const updated = await request<TeachingState>(`/api/projects/${selected}/teaching-state`, { method: "PATCH", body: JSON.stringify({ stage }) });
      setTeachingState(updated);
    } catch (e) { setError(errorText(e, "更新教学阶段失败")); }
  }
  async function addTeachingItem(e: React.FormEvent) {
    e.preventDefault();
    if (selected === null || !teachingState || !teachingItemText.trim()) return;
    setError("");
    try {
      const updated = await request<TeachingState>(`/api/projects/${selected}/teaching-state`, {
        method: "PATCH", body: JSON.stringify({ [teachingItemType]: [...teachingState[teachingItemType], teachingItemText.trim()] }),
      });
      setTeachingState(updated); setTeachingItemText("");
    } catch (e) { setError(errorText(e, "保存教学要点失败")); }
  }
  async function removeTeachingItem(field: "mastered_goals" | "unclear_points" | "confirmed_designs", value: string) {
    if (selected === null || !teachingState) return;
    setError("");
    try {
      const updated = await request<TeachingState>(`/api/projects/${selected}/teaching-state`, {
        method: "PATCH", body: JSON.stringify({ [field]: teachingState[field].filter(item => item !== value) }),
      });
      setTeachingState(updated);
    } catch (e) { setError(errorText(e, "移除教学要点失败")); }
  }

  async function proposeKnowledge() {
    if (selected === null) return;
    setKnowledgeBusy(true); setError("");
    try {
      await request<{ project_id: number; created: KnowledgeNode[]; skipped: number }>(`/api/projects/${selected}/knowledge/propose`, { method: "POST", body: JSON.stringify({}) });
      await loadKnowledge(selected);
    } catch (e) { setError(errorText(e, "生成知识树建议失败")); }
    finally { setKnowledgeBusy(false); }
  }
  async function createKnowledgeNode(e: React.FormEvent) {
    e.preventDefault(); if (selected === null) return;
    setError("");
    try {
      await request<KnowledgeNode>(`/api/projects/${selected}/knowledge`, {
        method: "POST",
        body: JSON.stringify({
          title: knowledgeDraft.title, description: knowledgeDraft.description, node_type: knowledgeDraft.node_type,
          parent_id: knowledgeDraft.parent_id ? Number(knowledgeDraft.parent_id) : null,
          linked_task_id: knowledgeDraft.linked_task_id ? Number(knowledgeDraft.linked_task_id) : null,
          linked_file: knowledgeDraft.linked_file,
        }),
      });
      setKnowledgeDraft(emptyKnowledgeDraft());
      await loadKnowledge(selected);
    } catch (e) { setError(errorText(e, "添加知识节点失败")); }
  }
  async function saveKnowledgeEdit(e: React.FormEvent) {
    e.preventDefault(); if (!editNode?.id) return;
    setError("");
    try {
      await request<KnowledgeNode>(`/api/knowledge/${editNode.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editNode.title, description: editNode.description, node_type: editNode.node_type,
          parent_id: editNode.parent_id ? Number(editNode.parent_id) : null,
          linked_task_id: editNode.linked_task_id ? Number(editNode.linked_task_id) : null,
          linked_file: editNode.linked_file,
        }),
      });
      setEditNode(null);
      if (selected !== null) await loadKnowledge(selected);
    } catch (e) { setError(errorText(e, "保存知识节点失败")); }
  }
  async function confirmKnowledge(node: KnowledgeNode) {
    setError("");
    try {
      await request<KnowledgeNode>(`/api/knowledge/${node.id}`, { method: "PATCH", body: JSON.stringify({ status: "confirmed" }) });
      if (selected !== null) await loadKnowledge(selected);
    } catch (e) { setError(errorText(e, "确认知识节点失败")); }
  }
  async function deleteKnowledge(nodeId: number) {
    setError("");
    try {
      await request<{ deleted: number }>(`/api/knowledge/${nodeId}`, { method: "DELETE" });
      if (selected !== null) await loadKnowledge(selected);
    } catch (e) { setError(errorText(e, "删除知识节点失败")); }
  }
  function toggleKnowledge(id: number) {
    setCollapsedKnowledge(old => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function addLearningGoal(e: React.FormEvent) {
    e.preventDefault();
    if (selected === null || !goalTitle.trim()) return;
    try {
      await request<LearningGoal>(`/api/projects/${selected}/learning-goals`, { method: "POST", body: JSON.stringify({ title: goalTitle, domain: goalDomain }) });
      setGoalTitle("");
      setLearningGoals(await request<LearningGoal[]>(`/api/projects/${selected}/learning-goals`));
    } catch (e) { setError(errorText(e, "创建学习目标失败")); }
  }
  async function updateGoalStatus(goalId: number, status: string) {
    try {
      const updated = await request<LearningGoal>(`/api/learning-goals/${goalId}`, { method: "PATCH", body: JSON.stringify({ status }) });
      setLearningGoals(old => old.map(item => item.id === goalId ? updated : item));
    } catch (e) { setError(errorText(e, "更新学习目标失败")); }
  }
  async function generateReview() {
    if (selected === null) return;
    setReviewBusy(true); setError("");
    try {
      const result = await request<{ project_id: number; draft: string }>(`/api/projects/${selected}/review/draft`, { method: "POST" });
      setReviewDraft(result.draft);
    } catch (e) { setError(errorText(e, "生成复盘失败")); }
    finally { setReviewBusy(false); }
  }
  async function confirmReview() {
    if (selected === null || !reviewDraft.trim()) return;
    try {
      await request<Review>(`/api/projects/${selected}/reviews`, { method: "POST", body: JSON.stringify({ content: reviewDraft }) });
      setReviewDraft("");
      setReviews(await request<Review[]>(`/api/projects/${selected}/reviews`));
    } catch (e) { setError(errorText(e, "保存复盘失败")); }
  }
  async function saveEvidence(e: React.FormEvent) {
    e.preventDefault(); if (selected === null) return;
    setError("");
    try {
      await request<Evidence>(`/api/projects/${selected}/evidence`, {
        method: "POST",
        body: JSON.stringify({
          task_id: evidenceTask ? Number(evidenceTask) : null, domain: evidenceDomain, kind: evidenceKind,
          hint_level: currentMode === "mentor" ? currentHintLevel : null, note: evidenceNote,
        }),
      });
      setEvidenceNote("");
      const [items, profile] = await Promise.all([
        request<Evidence[]>(`/api/projects/${selected}/evidence`),
        request<Capability[]>(`/api/projects/${selected}/capabilities`),
      ]);
      setEvidence(items); setCapabilities(profile);
    } catch (e) { setError(errorText(e, "保存学习证据失败")); }
  }

  // ===================== 布局与拖拽 =====================
  function toggleLeftCollapsed() {
    setLayout(old => ({ ...old, leftCollapsed: !old.leftCollapsed }));
  }
  function toggleCodeOpen() {
    setLayout(old => ({ ...old, codeOpen: !old.codeOpen }));
  }
  function startResize(side: "left" | "right", e: React.MouseEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = side === "left" ? layout.leftWidth : layout.rightWidth;
    const leftActual = layout.leftCollapsed ? RAIL_WIDTH : layout.leftWidth;
    const codeOpen = layout.codeOpen;
    document.body.classList.add("is-resizing");
    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      if (side === "left") {
        const reservedRight = codeOpen && window.innerWidth >= 1100 ? layout.rightWidth : 0;
        const max = Math.max(MIN_LEFT, Math.min(460, window.innerWidth - reservedRight - MIN_CENTER - 12));
        setLayout(old => ({ ...old, leftWidth: Math.min(max, Math.max(MIN_LEFT, startWidth + dx)) }));
      } else {
        const max = Math.max(MIN_RIGHT, window.innerWidth - leftActual - MIN_CENTER - 12);
        setLayout(old => ({ ...old, rightWidth: Math.min(max, Math.max(MIN_RIGHT, startWidth - dx)) }));
      }
    };
    const onUp = () => {
      document.body.classList.remove("is-resizing");
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }
  function resizeByKey(side: "left" | "right", e: React.KeyboardEvent) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const delta = e.key === "ArrowRight" ? 16 : -16;
    setLayout(old => {
      if (side === "left") return { ...old, leftWidth: Math.min(460, Math.max(MIN_LEFT, old.leftWidth + delta)) };
      const leftActual = old.leftCollapsed ? RAIL_WIDTH : old.leftWidth;
      const max = Math.max(MIN_RIGHT, window.innerWidth - leftActual - MIN_CENTER - 12);
      return { ...old, rightWidth: Math.min(max, Math.max(MIN_RIGHT, old.rightWidth - delta)) };
    });
  }

  // ===================== V1.2 工作目录 / 代码工作区 =====================
  async function configureWorkspace() {
    const path = workspaceInput.trim();
    if (!path) { setWorkspaceMsg("请输入本地项目目录的绝对路径。"); return; }
    if (!workspaceConfirm) { setWorkspaceMsg("请先勾选确认授权该目录给 Project Mentor 读写。"); return; }
    setWorkspaceBusy(true); setWorkspaceMsg("");
    const previousRoot = workspaceInfo?.root_path || "";
    try {
      const info = await request<CodeWorkspaceInfo & { saved?: boolean }>("/api/code/workspace", {
        method: "PUT", body: JSON.stringify({ path, confirm: true }),
      });
      setWorkspaceInfo(info);
      setWorkspaceInput(info.root_path || path);
      setWorkspaceConfirm(false);
      setWorkspaceMsg(`已授权目录：${info.root_path || path}`);
      if (previousRoot && info.root_path && previousRoot !== info.root_path) closeAllTabs();
      await loadCodeTree().catch(() => undefined);
    } catch (e) { setWorkspaceMsg(errorText(e, "授权目录失败")); }
    finally { setWorkspaceBusy(false); }
  }

  async function toggleDirectWrite(enabled: boolean) {
    if (selected === null) return;
    setCodeNotice("");
    try {
      const data = await request<{ project_id: number; direct_write_enabled: boolean }>(`/api/projects/${selected}/code/settings`, {
        method: "PATCH", body: JSON.stringify({ direct_write_enabled: enabled }),
      });
      setDirectWriteEnabled(data.direct_write_enabled);
      setCodeNotice(data.direct_write_enabled
        ? "已开启 AI 直接修改：安全范围内的修改会自动应用，高风险操作仍需确认。"
        : "已关闭 AI 直接修改：所有 AI 修改都需要你确认后才会写入。");
    } catch (e) { setCodeNotice(errorText(e, "更新直接修改设置失败")); }
  }

  function closeAllTabs() {
    setTabs([]); setActiveTab(null); setFileStates({}); setSelectedCode(""); setCodeNotice("");
  }
  function closeTabLocal(path: string) {
    setTabs(old => {
      const next = old.filter(p => p !== path);
      if (activeTabRef.current === path) {
        setActiveTab(next.length > 0 ? next[next.length - 1] : null);
        setSelectedCode("");
      }
      return next;
    });
    setFileStates(old => { const copy = { ...old }; delete copy[path]; return copy; });
  }
  function closeTab(path: string) { closeTabLocal(path); }
  function selectTab(path: string) {
    if (path === activeTabRef.current) return;
    setSelectedCode("");
    void openTab(path);
  }
  function editFile(path: string, content: string) {
    setFileStates(old => {
      const cur = old[path] || { content: "", savedContent: "" };
      return { ...old, [path]: { ...cur, content, error: undefined } };
    });
  }

  async function openTab(path: string) {
    setTabs(old => old.includes(path) ? old : [...old, path]);
    if (activeTabRef.current !== path) setSelectedCode("");
    setActiveTab(path);
    const existing = fileStatesRef.current[path];
    if (existing && !existing.error && existing.content !== existing.savedContent) return;
    setFileStates(old => ({ ...old, [path]: { content: old[path]?.content ?? "", savedContent: old[path]?.savedContent ?? "", loading: true } }));
    try {
      const file = await request<CodeFile>(`/api/code/file?path=${encodeURIComponent(path)}`);
      setFileStates(old => {
        const cur = old[path];
        if (cur && !cur.loading && cur.content !== cur.savedContent) return old;
        return { ...old, [path]: { content: file.content, savedContent: file.content } };
      });
    } catch (e) {
      const message = errorText(e, "读取文件失败");
      setFileStates(old => ({ ...old, [path]: { content: old[path]?.content ?? "", savedContent: old[path]?.savedContent ?? "", error: message } }));
      setCodeNotice(message);
    }
  }

  async function reloadPath(path: string, closeIfMissing = true) {
    if (!tabsRef.current.includes(path)) return;
    try {
      const file = await request<CodeFile>(`/api/code/file?path=${encodeURIComponent(path)}`);
      setFileStates(old => ({ ...old, [path]: { content: file.content, savedContent: file.content } }));
    } catch {
      if (closeIfMissing) closeTabLocal(path);
    }
  }
  async function reloadPaths(paths: string[]) {
    const unique = Array.from(new Set(paths));
    for (const path of unique) await reloadPath(path);
  }

  async function saveActive() {
    if (selected === null || !activeTab) return;
    const state = fileStatesRef.current[activeTab];
    if (!state || state.content === state.savedContent) return;
    const path = activeTab;
    const content = state.content;
    setCodeBusy(true); setCodeNotice("");
    try {
      const proposal = await request<CodeProposal>("/api/code/file", {
        method: "POST", body: JSON.stringify({ project_id: selected, path, content }),
      });
      setFileStates(old => ({ ...old, [path]: { ...(old[path] || {}), content, savedContent: content, error: undefined } }));
      setManualProposals(old => [proposal, ...old.filter(item => item.id !== proposal.id)]);
      setCodeNotice("已保存到文件，可通过工具栏「撤销保存」或修改记录撤销本次保存。");
      await loadCodeTree().catch(() => undefined);
    } catch (e) { setCodeNotice(errorText(e, "保存失败")); }
    finally { setCodeBusy(false); }
  }

  async function undoManual(proposal: CodeProposal) {
    setCodeBusy(true); setCodeNotice("");
    try {
      const updated = await request<CodeProposal>(`/api/code/proposals/${proposal.id}/undo`, { method: "POST" });
      setManualProposals(old => old.map(item => item.id === updated.id ? updated : item));
      await reloadPath(updated.file_path);
      await loadCodeTree().catch(() => undefined);
      setCodeNotice(`已撤销对 ${updated.file_path} 的手动保存并恢复原内容。`);
    } catch (e) { setCodeNotice(errorText(e, "撤销保存失败")); }
    finally { setCodeBusy(false); }
  }

  async function refreshTree() {
    try { await loadCodeTree(); setCodeNotice("文件树已刷新。"); }
    catch (e) { setCodeNotice(errorText(e, "刷新文件树失败")); }
  }

  async function handleIncomingBatch(batch: CodeBatch, directApplied: boolean) {
    setBatches(old => [batch, ...old.filter(item => item.id !== batch.id)]);
    const target = batch.items.find(item => item.action !== "delete");
    if (directApplied) {
      setReviewBatch(null);
      setDirectNotice(batch);
      setCodeNotice(`已直接修改 ${batch.files_count} 个文件，可在对话区查看 Diff 或撤销。`);
      await reloadPaths(batch.items.filter(item => item.status === "applied").map(item => item.file_path));
      if (target && !tabsRef.current.includes(target.file_path)) await openTab(target.file_path);
      await loadCodeTree().catch(() => undefined);
    } else {
      setDirectNotice(null);
      setReviewBatch(batch);
      if (target && !tabsRef.current.includes(target.file_path)) await openTab(target.file_path);
      setCodeNotice(batch.requires_confirmation
        ? "已生成 AI 修改方案（含高风险操作，需你确认）：确认前不会写入文件。"
        : "已生成 AI 修改方案：确认前不会写入文件。");
    }
  }

  async function applyBatch(batchId: number) {
    setCodeBusy(true); setCodeNotice("");
    try {
      const updated = await request<CodeBatch>(`/api/code/batches/${batchId}/apply`, { method: "POST" });
      setBatches(old => old.map(item => item.id === updated.id ? updated : item));
      setReviewBatch(old => old?.id === updated.id ? updated : old);
      await reloadPaths(updated.items.map(item => item.file_path));
      await loadCodeTree().catch(() => undefined);
      setCodeNotice(`已应用 ${updated.files_count} 个文件的修改，可撤销此次修改。`);
    } catch (e) { setCodeNotice(errorText(e, "应用修改失败")); }
    finally { setCodeBusy(false); }
  }
  async function rejectBatch(batchId: number) {
    setCodeBusy(true); setCodeNotice("");
    try {
      const updated = await request<CodeBatch>(`/api/code/batches/${batchId}/reject`, { method: "POST" });
      setBatches(old => old.map(item => item.id === updated.id ? updated : item));
      setReviewBatch(old => old?.id === updated.id ? updated : old);
      setCodeNotice("已拒绝该方案，未修改任何文件。");
    } catch (e) { setCodeNotice(errorText(e, "拒绝方案失败")); }
    finally { setCodeBusy(false); }
  }
  async function undoBatch(batchId: number) {
    setCodeBusy(true); setCodeNotice("");
    try {
      const updated = await request<CodeBatch>(`/api/code/batches/${batchId}/undo`, { method: "POST" });
      setBatches(old => old.map(item => item.id === updated.id ? updated : item));
      setReviewBatch(old => old?.id === updated.id ? updated : old);
      setDirectNotice(old => old?.id === updated.id ? null : old);
      await reloadPaths(updated.items.map(item => item.file_path));
      await loadCodeTree().catch(() => undefined);
      setCodeNotice(`已撤销此次修改（${updated.files_count} 个文件已恢复）。`);
    } catch (e) { setCodeNotice(errorText(e, "撤销修改失败")); }
    finally { setCodeBusy(false); }
  }

  async function sendChat(e: React.FormEvent) {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || !sessionId || chatBusy) return;
    setChatInput(""); setChatBusy(true); setError(""); setHintWarning(""); setDirectNotice(null);
    const currentTask = tasks.find(t => t.status === "doing");
    const assistantId = `stream-${Date.now()}`;
    setChatMessages(old => [...old, { id: `user-${Date.now()}`, role: "user", content: text }, { id: assistantId, role: "assistant", content: "" }]);
    try {
      const response = await fetch(`${API}/api/sessions/${sessionId}/messages/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: text,
          task_id: currentTask?.id ?? null,
          active_file: activeTabRef.current,
          selected_code: selectedCode || null,
        }),
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.detail || "导师连接失败");
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let streamError = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";
        for (const event of events) {
          const line = event.split("\n").find(item => item.startsWith("data: "));
          if (!line) continue;
          const payload = JSON.parse(line.slice(6)) as {
            type: string; content?: string; message?: string; hint_level?: number | null;
            mode?: MentorMode; teaching_stage?: string; teaching_stage_label?: string; topic?: string;
            direct_applied?: boolean; batch?: CodeBatch;
          };
          if (payload.type === "meta") {
            setCurrentHintLevel(payload.hint_level ?? null);
            if (payload.mode) setCurrentMode(payload.mode);
            if (payload.teaching_stage) {
              setTeachingState(old => old ? {
                ...old,
                stage: payload.teaching_stage!,
                stage_label: payload.teaching_stage_label || old.stage_label,
                topic: payload.topic ?? old.topic,
              } : old);
            }
          } else if (payload.type === "delta" && payload.content) {
            setChatMessages(old => old.map(m => m.id === assistantId ? { ...m, content: m.content + payload.content } : m));
          } else if (payload.type === "warning") {
            setHintWarning(payload.message || "");
          } else if (payload.type === "error") {
            streamError = payload.message || "导师服务暂时不可用";
          } else if (payload.type === "code_batch" && payload.batch) {
            await handleIncomingBatch(payload.batch, !!payload.direct_applied);
          } else if (payload.type === "code_batch_error") {
            setError(payload.message || "生成代码修改方案失败，请稍后重试");
          }
        }
      }
      if (streamError) throw new Error(streamError);
      if (selected !== null) loadTeachingState(selected).catch(() => undefined);
    } catch (e) {
      setError(errorText(e, "发送失败"));
      setChatMessages(old => old.filter(m => m.id !== assistantId));
    } finally { setChatBusy(false); }
  }

  function handleComposerKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!chatBusy && chatInput.trim() && sessionId) {
        void sendChat(e as unknown as React.FormEvent);
      }
    }
  }

  const current = projects.find(p => p.id === selected);
  const completed = tasks.filter(t => t.status === "done").length;
  const pendingBatches = batches.filter(item => item.status === "pending");
  const childrenByParent = new Map<number | null, KnowledgeNode[]>();
  for (const node of knowledgeNodes) {
    const key = node.parent_id ?? null;
    if (!childrenByParent.has(key)) childrenByParent.set(key, []);
    childrenByParent.get(key)!.push(node);
  }

  function renderKnowledgeBranch(parentId: number | null, depth: number) {
    const nodes = childrenByParent.get(parentId) || [];
    return nodes.map(node => {
      const children = childrenByParent.get(node.id) || [];
      const collapsed = collapsedKnowledge.has(node.id);
      const editing = editNode?.id === node.id;
      return <div className="kn-item" key={node.id}>
        {editing && editNode ? <form className="kn-edit" onSubmit={saveKnowledgeEdit}>
          <input aria-label="编辑节点标题" required maxLength={240} value={editNode.title} onChange={e => setEditNode({ ...editNode, title: e.target.value })} />
          <input aria-label="编辑节点说明" placeholder="节点说明" maxLength={2000} value={editNode.description} onChange={e => setEditNode({ ...editNode, description: e.target.value })} />
          <div className="kn-edit-row">
            <select aria-label="编辑节点类型" value={editNode.node_type} onChange={e => setEditNode({ ...editNode, node_type: e.target.value })}>{knowledgeTypes.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <select aria-label="编辑父节点" value={editNode.parent_id} onChange={e => setEditNode({ ...editNode, parent_id: e.target.value })}><option value="">无父节点</option>{knowledgeNodes.filter(n => n.id !== node.id).map(n => <option key={n.id} value={n.id}>{n.title}</option>)}</select>
          </div>
          <div className="kn-edit-row">
            <select aria-label="编辑关联任务" value={editNode.linked_task_id} onChange={e => setEditNode({ ...editNode, linked_task_id: e.target.value })}><option value="">不关联任务</option>{tasks.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
            <input aria-label="编辑关联文件" placeholder="关联文件（相对路径，可选）" value={editNode.linked_file} onChange={e => setEditNode({ ...editNode, linked_file: e.target.value })} />
          </div>
          <div className="kn-actions"><button className="mini-btn primary" type="submit">保存</button><button className="link-btn" type="button" onClick={() => setEditNode(null)}>取消</button></div>
        </form> : <>
          <div className="kn-head">
            {children.length > 0 ? <button className="kn-toggle" type="button" aria-label={collapsed ? `展开 ${node.title}` : `折叠 ${node.title}`} onClick={() => toggleKnowledge(node.id)}><Icon name={collapsed ? "chevronRight" : "chevronDown"} size={12} /></button> : <span className="kn-toggle placeholder" aria-hidden="true">·</span>}
            <strong>{node.title}</strong>
            <span className={`kn-badge ${node.status}`}>{node.status === "confirmed" ? "已确认" : "待确认"}</span>
          </div>
          {node.description && <p className="kn-desc">{node.description}</p>}
          <div className="kn-meta">
            <span>{knowledgeTypeLabels[node.node_type] || node.node_type}</span>
            {node.linked_task_id && <span>任务：{tasks.find(t => t.id === node.linked_task_id)?.title || `#${node.linked_task_id}`}</span>}
            {node.linked_file && <span>文件：{node.linked_file}</span>}
          </div>
          {!collapsed && <div className="kn-actions">
            {node.status === "proposed" && <button className="mini-btn" type="button" onClick={() => confirmKnowledge(node)}>确认</button>}
            <button className="link-btn" type="button" onClick={() => setEditNode({ id: node.id, title: node.title, description: node.description, node_type: node.node_type, parent_id: node.parent_id ? String(node.parent_id) : "", linked_task_id: node.linked_task_id ? String(node.linked_task_id) : "", linked_file: node.linked_file })}>编辑</button>
            <button className="link-btn danger" type="button" onClick={() => deleteKnowledge(node.id)}>删除</button>
          </div>}
        </>}
        {children.length > 0 && !collapsed && <div className="kn-children">{renderKnowledgeBranch(node.id, depth + 1)}</div>}
      </div>;
    });
  }

  function renderTeachingItems(field: "mastered_goals" | "unclear_points" | "confirmed_designs", label: string, emptyText: string) {
    if (!teachingState) return null;
    const items = teachingState[field];
    return <div className="teaching-list-block">
      <h4>{label}</h4>
      {items.length === 0 ? <p className="hint compact">{emptyText}</p> : <div className="chip-list">
        {items.map(item => <span className="chip" key={item}>{item}<button type="button" aria-label={`移除 ${item}`} onClick={() => removeTeachingItem(field, item)}>×</button></span>)}
      </div>}
    </div>;
  }

  function renderWorkspaceConfig(prefix: string) {
    return <div className="ws-config">
      <p className="hint compact">
        {workspaceInfo?.configured
          ? <>当前已授权：<code>{workspaceInfo.root_path}</code></>
          : (workspaceInfo?.message || "尚未配置授权代码目录（可在创建项目前或之后授权）。")}
      </p>
      <label className="sr-label" htmlFor={`${prefix}-ws-path`}>本地项目工作目录路径</label>
      <div className="ws-row">
        <input
          id={`${prefix}-ws-path`}
          placeholder="例如 /workspace 或 D:\\projects\\my-app"
          value={workspaceInput}
          onChange={e => setWorkspaceInput(e.target.value)}
        />
        <button type="button" className="secondary-btn" disabled={workspaceBusy || !workspaceInput.trim() || !workspaceConfirm} onClick={() => { void configureWorkspace(); }}>
          {workspaceBusy ? "授权中…" : "授权目录"}
        </button>
      </div>
      <label className="checkbox-row">
        <input type="checkbox" checked={workspaceConfirm} onChange={e => setWorkspaceConfirm(e.target.checked)} />
        <span>我确认授权该目录给 Project Mentor 读写（敏感文件、越界路径与符号链接逃逸仍会被拒绝）</span>
      </label>
      {workspaceMsg && <p className="hint compact" role="status">{workspaceMsg}</p>}
      <p className="hint compact">使用 Docker Compose 时填写容器内路径（默认 /workspace），宿主机目录由 .env 的 WORKSPACE_DIR 指定。</p>
    </div>;
  }

  function renderSettingsPanel() {
    return <div className="side-panel">
      <div className="section-head compact-head"><h3>代码目录与权限</h3></div>
      <div className="setting-block">
        <h4>授权代码目录</h4>
        {renderWorkspaceConfig("side")}
      </div>
      <div className="setting-block">
        <h4>AI 直接修改（当前项目）</h4>
        <label className="direct-toggle">
          <input type="checkbox" checked={directWriteEnabled} onChange={e => { void toggleDirectWrite(e.target.checked); }} />
          <span>开启后自动应用低风险修改</span>
        </label>
        <p className="hint compact">开启后，≤3 个文件、无删除、变更 ≤150 行的修改会自动写入；删除文件、大范围重构、批量修改超过 3 个文件等高风险操作仍需你确认。</p>
        <p className="hint compact">敏感配置与授权目录之外的路径始终拒绝写入。</p>
      </div>
      <div className="setting-block">
        <h4>学习证据规则</h4>
        <p className="hint compact">AI 生成或直接写入的代码不会自动计入学习证据；证据只记录你真实的独立完成、提示下完成或纠正 AI 的表现。</p>
      </div>
    </div>;
  }

  function renderLeftPanel() {
    if (view !== "workspace" || !current) {
      const activeLabel = view === "evidence" ? "学习证据与能力画像" : view === "plan" ? "学习计划" : "成长复盘";
      return <div className="side-panel">
        <div className="side-empty">当前页面：{activeLabel}。点击上方「当前项目」中的条目可返回工作台，或在顶栏切换其他页面。</div>
      </div>;
    }
    if (navTab === "overview") {
      return <div className="side-panel">
        <div className="project-mini">
          <h2>{current.name}</h2>
          <p>{current.goal || "为这个项目设定一个清晰目标。"}</p>
          <label className="status-select">项目状态
            <select aria-label="项目状态" value={current.status} onChange={e => updateProject({ status: e.target.value })}>{projectStatuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          </label>
        </div>
        <div className="progress-row"><span>任务进度</span><strong>{completed}/{tasks.length} 已完成</strong></div>
        <div className="progress-track"><span style={{ width: `${tasks.length ? completed / tasks.length * 100 : 0}%` }} /></div>
        <div className="next-step">
          <div className="summary-head"><strong>项目摘要</strong>{!editingSummary && <button type="button" className="link-btn" onClick={() => { setSummaryDraft(current.summary || ""); setEditingSummary(true); }}>编辑</button>}</div>
          {editingSummary ? <div className="summary-editor"><textarea rows={3} aria-label="项目摘要" value={summaryDraft} onChange={e => setSummaryDraft(e.target.value)} placeholder="用几句话写清项目目标、范围和当前进展，作为导师上下文使用。" /><div><button className="primary mini" type="button" onClick={saveSummary}>保存摘要</button><button type="button" className="link-btn" onClick={() => setEditingSummary(false)}>取消</button></div></div> : <p>{current.summary || "尚未形成确认版摘要。可由你手动确认后保存，作为导师上下文使用。"}</p>}
        </div>
        {teachingState && <div className="teaching-panel">
          <h3>教学进度</h3>
          <label className="status-select">当前教学阶段
            <select aria-label="当前教学阶段" value={teachingState.stage} onChange={e => changeTeachingStage(e.target.value)}>
              {teachingStages.map(([value, label], index) => <option key={value} value={value}>第 {index + 1} 层 · {label}</option>)}
            </select>
          </label>
          <p className="hint compact">主题：{teachingState.topic || "尚未记录"}</p>
          <p className="hint compact">下一步：{teachingState.next_step}</p>
          {renderTeachingItems("mastered_goals", "已确认认知目标", "暂无已确认的认知目标")}
          {renderTeachingItems("unclear_points", "尚未理解的问题", "暂无记录的疑问")}
          {renderTeachingItems("confirmed_designs", "已确认的设计结论", "暂无已确认的设计结论")}
          <form className="teaching-add" onSubmit={addTeachingItem}>
            <select aria-label="教学要点类型" value={teachingItemType} onChange={e => setTeachingItemType(e.target.value as typeof teachingItemType)}>
              <option value="mastered_goals">已确认认知目标</option>
              <option value="unclear_points">尚未理解的问题</option>
              <option value="confirmed_designs">已确认设计结论</option>
            </select>
            <input aria-label="教学要点内容" placeholder="记录一条要点…" value={teachingItemText} onChange={e => setTeachingItemText(e.target.value)} />
            <button className="mini-btn" type="submit" disabled={!teachingItemText.trim()}>添加</button>
          </form>
        </div>}
      </div>;
    }
    if (navTab === "tasks") {
      return <div className="side-panel">
        <div className="section-head compact-head"><h3>任务进度</h3><span>{completed}/{tasks.length} 已完成</span></div>
        <div className="progress-track"><span style={{ width: `${tasks.length ? completed / tasks.length * 100 : 0}%` }} /></div>
        {tasks.length ? <ul className="compact-tasks">{tasks.map(t => <li key={t.id}><span className={`dot ${t.status}`} /><div className="task-info"><strong>{t.title}</strong><small>{t.detail || "暂无任务说明"}</small></div><select aria-label={`更新任务 ${t.title} 状态`} value={t.status} onChange={e => updateTask(t.id, e.target.value)}>{taskStatuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></li>)}</ul> : <div className="empty">还没有任务。先把项目拆成一个可以开始的小步骤。</div>}
        <form className="task-form" onSubmit={createTask}>
          <input aria-label="任务名称" required maxLength={240} placeholder="任务名称：例如完成用户登录接口" value={taskTitle} onChange={e => setTaskTitle(e.target.value)} />
          <input aria-label="任务补充说明（可选）" placeholder="补充说明（可选）" value={taskDetail} onChange={e => setTaskDetail(e.target.value)} />
          <button className="primary mini" disabled={busy || !taskTitle.trim()}>添加任务</button>
        </form>
      </div>;
    }
    if (navTab === "knowledge") {
      return <div className="side-panel">
        <div className="section-head compact-head"><h3>项目知识树</h3><button className="mini-btn" type="button" disabled={knowledgeBusy} onClick={proposeKnowledge}>{knowledgeBusy ? "生成中…" : "生成建议"}</button></div>
        <p className="hint compact">AI 提出的节点先标记为「待确认」，你确认后才成为正式项目知识。</p>
        <div className="kn-tree">
          {knowledgeNodes.length === 0 ? <div className="empty">知识树还没有节点。可以添加节点，或让 AI 生成初步建议。</div> : renderKnowledgeBranch(null, 0)}
        </div>
        <div className="kn-toolbar"><button className="mini-btn" type="button" onClick={() => setKnowledgeFormOpen(old => !old)}>{knowledgeFormOpen ? "收起添加" : "＋ 添加节点"}</button></div>
        {knowledgeFormOpen && <form className="kn-edit" onSubmit={createKnowledgeNode}>
          <input aria-label="新知识节点标题" required maxLength={240} placeholder="节点标题" value={knowledgeDraft.title} onChange={e => setKnowledgeDraft({ ...knowledgeDraft, title: e.target.value })} />
          <input aria-label="新知识节点说明" placeholder="节点说明（可选）" maxLength={2000} value={knowledgeDraft.description} onChange={e => setKnowledgeDraft({ ...knowledgeDraft, description: e.target.value })} />
          <div className="kn-edit-row">
            <select aria-label="新知识节点类型" value={knowledgeDraft.node_type} onChange={e => setKnowledgeDraft({ ...knowledgeDraft, node_type: e.target.value })}>{knowledgeTypes.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <select aria-label="新知识节点父节点" value={knowledgeDraft.parent_id} onChange={e => setKnowledgeDraft({ ...knowledgeDraft, parent_id: e.target.value })}><option value="">无父节点</option>{knowledgeNodes.map(n => <option key={n.id} value={n.id}>{n.title}</option>)}</select>
          </div>
          <div className="kn-edit-row">
            <select aria-label="新知识节点关联任务" value={knowledgeDraft.linked_task_id} onChange={e => setKnowledgeDraft({ ...knowledgeDraft, linked_task_id: e.target.value })}><option value="">不关联任务</option>{tasks.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
            <input aria-label="新知识节点关联文件" placeholder="关联文件（相对路径，可选）" value={knowledgeDraft.linked_file} onChange={e => setKnowledgeDraft({ ...knowledgeDraft, linked_file: e.target.value })} />
          </div>
          <button className="mini-btn primary" type="submit" disabled={!knowledgeDraft.title.trim()}>添加节点</button>
        </form>}
      </div>;
    }
    if (navTab === "files") {
      const files = codeTree ? flattenFiles(codeTree.files) : [];
      return <div className="side-panel">
        <div className="section-head compact-head"><h3>项目文件</h3><button className="mini-btn" type="button" onClick={() => { void refreshTree(); }}>刷新</button></div>
        {!codeTree ? <p className="hint compact">正在读取授权目录…</p>
          : !codeTree.configured ? <div className="empty">{codeTree.message || "尚未配置授权代码目录。"}</div>
          : files.length === 0 ? <p className="hint compact">授权目录中暂无可显示的非敏感文本文件。</p>
          : <div className="file-list">{files.map(node => <div className={`file-row ${activeTab === node.path ? "active" : ""}`} key={node.path}>
            <button type="button" onClick={() => { setCodeNotice(""); void openTab(node.path); }} title={node.path}>{node.path}</button>
            {typeof node.size === "number" && <small>{Math.max(1, Math.round(node.size / 1024))}KB</small>}
          </div>)}</div>}
      </div>;
    }
    return renderSettingsPanel();
  }

  function renderLeftNav(collapsed: boolean) {
    if (collapsed) {
      return <aside className="nav-rail" aria-label="主导航（已收起）">
        <button type="button" className="rail-btn" title="展开侧栏" aria-label="展开侧栏" onClick={toggleLeftCollapsed}><Icon name="sidebar" size={17} /></button>
        <span className="rail-sep" aria-hidden="true" />
        <button type="button" className={`rail-btn ${view === "workspace" ? "active" : ""}`} title="工作台" aria-label="工作台" onClick={() => { setLayout(old => ({ ...old, leftCollapsed: false })); changeView("workspace"); }}><Icon name="overview" size={17} /></button>
        <button type="button" className={`rail-btn ${view === "evidence" ? "active" : ""}`} title="学习证据" aria-label="学习证据" onClick={() => goPage("evidence")}><Icon name="evidence" size={17} /></button>
        <button type="button" className={`rail-btn ${view === "plan" ? "active" : ""}`} title="学习计划" aria-label="学习计划" onClick={() => goPage("plan")}><Icon name="plan" size={17} /></button>
        <button type="button" className={`rail-btn ${view === "review" ? "active" : ""}`} title="成长复盘" aria-label="成长复盘" onClick={() => goPage("review")}><Icon name="review" size={17} /></button>
        <span className="rail-sep" aria-hidden="true" />
        <button type="button" className={`rail-btn ${view === "workspace" && navTab === "settings" ? "active" : ""}`} title="代码目录与权限" aria-label="代码目录与权限" onClick={() => goWorkspaceTab("settings")}><Icon name="settings" size={17} /></button>
      </aside>;
    }
    return <aside className="nav-col" aria-label="项目导航">
      <div className="nav-scroll">
        <div className="nav-section-title">项目</div>
        <button type="button" className="project-switch" aria-expanded={projectListOpen} onClick={() => setProjectListOpen(old => !old)}>
          <Icon name="folder" size={14} />
          <span>{current ? current.name : "尚未选择项目"}</span>
          <Icon name={projectListOpen ? "chevronDown" : "chevronRight"} size={13} />
        </button>
        {projectListOpen && <div className="project-list">
          {projects.map(p => <button type="button" key={p.id} className={`project-option ${p.id === selected ? "active" : ""}`} onClick={() => selectProject(p.id)}>
            <span>{p.name}</span>{p.id === selected && <Icon name="check" size={12} />}
          </button>)}
          {projects.length === 0 && <p className="hint compact">还没有项目。</p>}
        </div>}
        <button type="button" className="nav-item subtle" onClick={() => setSidebarCreateOpen(old => !old)}>
          <Icon name="plus" size={14} /><span>{sidebarCreateOpen ? "收起新建项目" : "新建项目"}</span>
        </button>
        {sidebarCreateOpen && <form onSubmit={createProject} className="form sidebar-create">
          <input aria-label="项目名称" required maxLength={160} placeholder="项目名称" value={name} onChange={e => setName(e.target.value)} />
          <textarea aria-label="一句话目标（可选）" placeholder="一句话目标（可选）" value={goal} onChange={e => setGoal(e.target.value)} />
          <button className="primary mini" disabled={busy || !name.trim()}>创建项目</button>
        </form>}

        <div className="nav-section-title">当前项目</div>
        {([["overview", "项目概览", "overview"], ["tasks", "任务进度", "tasks"], ["knowledge", "项目知识树", "tree"], ["files", "项目文件", "files"]] as Array<[NavTab, string, "overview" | "tasks" | "tree" | "files"]>).map(([key, label, icon]) => <button
          type="button" key={key}
          className={`nav-item ${view === "workspace" && navTab === key ? "active" : ""}`}
          onClick={() => goWorkspaceTab(key)}
        ><Icon name={icon} size={15} /><span>{label}</span></button>)}
        {navTab !== "settings" && <div className="nav-panel">{renderLeftPanel()}</div>}

        <div className="nav-section-title">学习管理</div>
        <button type="button" className={`nav-item ${view === "evidence" ? "active" : ""}`} onClick={() => goPage("evidence")}><Icon name="evidence" size={15} /><span>学习证据与能力画像</span></button>
        <button type="button" className={`nav-item ${view === "plan" ? "active" : ""}`} onClick={() => goPage("plan")}><Icon name="plan" size={15} /><span>学习计划</span></button>
        <button type="button" className={`nav-item ${view === "review" ? "active" : ""}`} onClick={() => goPage("review")}><Icon name="review" size={15} /><span>成长复盘</span></button>

        <div className="nav-section-title">设置</div>
        <button type="button" className={`nav-item ${view === "workspace" && navTab === "settings" ? "active" : ""}`} onClick={() => goWorkspaceTab("settings")}><Icon name="settings" size={15} /><span>代码目录与权限</span></button>
        {navTab === "settings" && <div className="nav-panel">{renderLeftPanel()}</div>}
      </div>
    </aside>;
  }

  function renderTopbar() {
    return <header className="topbar">
      <div className="tb-left">
        <span className="brand-mark" aria-hidden="true"><Icon name="logo" size={18} /></span>
        <strong className="tb-title">Project Mentor</strong>
        <span className="version-chip">V1.2</span>
        {view === "workspace" && current && <><span className="tb-sep" aria-hidden="true">/</span><span className="tb-project" title={current.name}>{current.name}</span></>}
      </div>
      <nav className="topnav" aria-label="主导航">
        {(["welcome", "workspace", "evidence", "plan", "review"] as View[]).map(item => <button
          type="button" key={item}
          className={view === item ? "active" : ""}
          onClick={() => item === "workspace" || item === "welcome" ? changeView(item) : goPage(item)}
        >{viewLabels[item]}</button>)}
      </nav>
      {view !== "welcome" && current && <div className="topbar-tools">
        <button type="button" className="icon-btn" title={layout.leftCollapsed ? "展开侧栏" : "收起侧栏"} aria-label={layout.leftCollapsed ? "展开侧栏" : "收起侧栏"} aria-pressed={layout.leftCollapsed} onClick={toggleLeftCollapsed}>
          <Icon name={layout.leftCollapsed ? "collapseRight" : "collapseLeft"} size={16} />
        </button>
        <button type="button" className={`icon-btn ${layout.codeOpen ? "active" : ""}`} title={layout.codeOpen ? "收起代码区" : "展开代码区"} aria-label={layout.codeOpen ? "收起代码区" : "展开代码区"} aria-pressed={layout.codeOpen} onClick={toggleCodeOpen}>
          <Icon name="code" size={16} />
        </button>
      </div>}
    </header>;
  }

  function renderWelcome() {
    return <section className="welcome-main">
      <div className="welcome-copy">
        <span className="eyebrow-pill"><Icon name="sparkle" size={13} />AI 项目导师 · IDE 式工作台</span>
        <h2>让 AI 帮助你完成项目，<br />更让你学会独立完成项目。</h2>
        <p className="welcome-lead">Project Mentor 以你的真实项目为载体：先建立整体认知，再小步推进，在刚好够用的帮助中留下学习证据，逐步具备独立完成项目的能力。自然语言只从中间对话区提出，右侧专注查看与修改真实代码。</p>
        <ul className="welcome-points">
          <li><Icon name="overview" size={16} /><strong>项目驱动学习</strong><span>围绕真实项目推进任务，不脱离实际，不讲空泛理论。</span></li>
          <li><Icon name="layers" size={16} /><strong>AI 自适应导师</strong><span>自动切换导师引导、方案协作、工程助手，并按 H1–H5 控制提示程度。</span></li>
          <li><Icon name="code" size={16} /><strong>受控代码协作</strong><span>三栏工作区中查看、编辑代码；AI 修改须确认（或显式开启直接修改）后写入。</span></li>
        </ul>
        <div className="welcome-actions">
          {projects.length > 0
            ? <button className="primary" type="button" onClick={() => changeView("workspace")}><Icon name="code" size={14} />进入我的项目（{projects.length}）</button>
            : <a className="primary button-link" href="#create-project">创建我的第一个项目</a>}
          <a className="secondary-btn button-link" href="#learn">了解 Project Mentor</a>
        </div>
        <div className="welcome-note" id="learn">
          <strong>成长原则</strong>
          <span>AI 生成的代码不会自动计入你的学习证据；学习证据只记录你真实的独立完成、提示下完成或纠正 AI 的表现。</span>
        </div>
      </div>
      <div className="welcome-card" id="create-project">
        <div className="welcome-card-head">
          <div className="eyebrow">开始第一步</div>
          <h3>创建你的第一个真实项目</h3>
          <p>只需要项目名称和一句话目标，不需要填写问卷。创建后导师会先帮你梳理项目全景。</p>
        </div>
        <form onSubmit={createProject} className="form welcome-form">
          <label className="sr-label" htmlFor="welcome-project-name">项目名称</label>
          <input id="welcome-project-name" required maxLength={160} placeholder="项目名称，例如：淘宝客服 Agent" value={name} onChange={e => setName(e.target.value)} />
          <label className="sr-label" htmlFor="welcome-project-goal">一句话目标（可选）</label>
          <textarea id="welcome-project-goal" placeholder="一句话目标（可选）：想解决什么问题？" value={goal} onChange={e => setGoal(e.target.value)} />
          <fieldset className="ws-config">
            <legend>本地项目工作目录</legend>
            {renderWorkspaceConfig("welcome")}
          </fieldset>
          <button className="primary" disabled={busy || !name.trim()}>{busy ? "处理中…" : "创建项目并进入工作台"}</button>
        </form>
      </div>
    </section>;
  }

  function renderChatColumn() {
    if (!current) return null;
    return <section className="chat-col" aria-label="AI 导师对话">
      <div className="chat-head">
        <div className="chat-title">
          <h2>{current.name}</h2>
          <p title={current.goal}>{current.goal || "为这个项目设定一个清晰目标。"}</p>
        </div>
        <span className={`mode-chip ${currentMode}`} title="协作方式由 AI 根据你的意图自动判断，可用自然语言纠正">协作方式：{modeLabels[currentMode]}</span>
        <button type="button" className={`icon-btn ${layout.codeOpen ? "active" : ""}`} title={layout.codeOpen ? "收起代码区" : "展开代码区"} aria-label={layout.codeOpen ? "收起代码区" : "展开代码区"} onClick={toggleCodeOpen}>
          <Icon name="code" size={16} />
        </button>
      </div>
      {teachingState && <div className="teaching-bar">
        <div className="stage-stepper" aria-label="教学阶段">
          {teachingStages.map(([value, label], index) => <span key={value} className={`stage-step ${teachingState.stage === value ? "current" : ""} ${index + 1 < teachingState.stage_index ? "done" : ""}`}>
            <b>{index + 1}</b>{label}
          </span>)}
        </div>
        <div className="teaching-meta">
          <span title={teachingState.topic}>当前主题：{teachingState.topic || "尚未记录"}</span>
          <span title={teachingState.next_step}>下一步：{teachingState.next_step}</span>
        </div>
      </div>}
      <div className="chat-toolbar">
        {currentMode === "mentor"
          ? <span className="hint-status">{currentHintLevel ? `本轮帮助等级：H${currentHintLevel}` : "本轮帮助等级：等待首次提问"}</span>
          : <span className="hint-status muted">当前协作方式不使用 H1–H5；可直接说“用导师模式引导我”切换</span>}
      </div>
      {(activeTab || selectedCode) && <div className="context-bar">
        <span className="context-label">已附带上下文</span>
        {activeTab && <span className="ctx-chip" title={activeTab}><Icon name="file" size={12} /><code>{activeTab}</code></span>}
        {selectedCode && <span className="ctx-chip"><Icon name="code" size={12} /><span>已选 {selectedCode.split("\n").length} 行</span><button type="button" aria-label="取消附带选中代码" title="取消附带选中代码" onClick={() => setSelectedCode("")}><Icon name="close" size={11} /></button></span>}
      </div>}
      {hintWarning && <div className="hint-warning" role="status">{hintWarning}</div>}
      {pendingBatches.length > 0 && <div className="banner" role="status">
        <Icon name="alert" size={14} />
        <span>有 {pendingBatches[0].files_count} 个文件的 AI 修改方案待确认{pendingBatches.length > 1 ? `（共 ${pendingBatches.length} 个方案）` : ""}</span>
        <button type="button" className="link-btn" onClick={() => setReviewBatch(pendingBatches[0])}>查看方案</button>
      </div>}
      {directNotice && directNotice.status === "applied" && <div className="banner applied" role="status">
        <Icon name="check" size={14} />
        <span>已直接修改 {directNotice.files_count} 个文件</span>
        <button type="button" className="link-btn" onClick={() => setReviewBatch(directNotice)}>查看 Diff</button>
        <button type="button" className="link-btn danger" disabled={codeBusy} onClick={() => { void undoBatch(directNotice.id); }}>撤销</button>
      </div>}
      <div className="chat-history">
        {chatMessages.length === 0 ? <div className="chat-empty">你好，我是 Project Mentor。先告诉我你的项目想法或你遇到的问题；我会根据你的意图自动选择导师引导、方案讨论或代码协助方式。<br /><br />需要改代码时直接在这里说，例如：“帮我给当前文件增加参数校验”；我会结合当前打开文件和选中代码生成方案。</div>
          : chatMessages.map(m => <div key={m.id} className={`bubble ${m.role}`}><small>{m.role === "user" ? "你" : "Project Mentor"}</small><p>{m.content || (chatBusy ? "正在生成…" : "")}</p></div>)}
      </div>
      <div className="chat-compose">
        {currentMode === "mentor" && <div className="chat-quick">
          <button type="button" className="quick-chip" onClick={() => setChatInput("我还不理解，请再给我一点提示。")}>再提示一点</button>
          <button type="button" className="quick-chip" onClick={() => setChatInput("请直接给我完整答案，并解释关键步骤。")}>直接给完整答案</button>
        </div>}
        <form className="chat-form" onSubmit={sendChat}>
          <textarea
            aria-label="对话输入"
            value={chatInput}
            onChange={e => setChatInput(e.target.value)}
            onKeyDown={handleComposerKeyDown}
            placeholder={activeTab ? `描述你的问题或修改需求（会附带当前文件 ${activeTab}${selectedCode ? " 与选中代码" : ""}）…` : "描述你的项目进展、问题或想法…（Enter 发送，Shift+Enter 换行）"}
            rows={2}
          />
          <button className="primary" disabled={chatBusy || !chatInput.trim() || !sessionId}>{chatBusy ? "生成中…" : "发送"}</button>
        </form>
      </div>
    </section>;
  }

  function renderIde() {
    if (!current) return null;
    const shellClass = `ide-shell ${layout.leftCollapsed ? "left-collapsed" : ""} ${layout.codeOpen ? "code-open" : "code-hidden"}`;
    const shellStyle = { "--left-col": `${layout.leftWidth}px`, "--right-col": `${layout.rightWidth}px` } as CSSProperties;
    return <section className={shellClass} style={shellStyle}>
      {renderLeftNav(layout.leftCollapsed)}
      {!layout.leftCollapsed && <div
        className="resizer left" role="separator" aria-orientation="vertical" aria-label="调整左侧导航宽度"
        aria-valuenow={layout.leftWidth} aria-valuemin={MIN_LEFT} aria-valuemax={460} tabIndex={0}
        onMouseDown={e => startResize("left", e)} onKeyDown={e => resizeByKey("left", e)}
      />}
      {renderChatColumn()}
      {layout.codeOpen && <>
        <div
          className="resizer right" role="separator" aria-orientation="vertical" aria-label="调整代码工作区宽度"
          aria-valuenow={layout.rightWidth} aria-valuemin={MIN_RIGHT} aria-valuemax={1200} tabIndex={0}
          onMouseDown={e => startResize("right", e)} onKeyDown={e => resizeByKey("right", e)}
        />
        <div className="code-col" aria-label="代码工作区">
          <CodeWorkspace
            codeTree={codeTree}
            directWriteEnabled={directWriteEnabled}
            onToggleDirectWrite={enabled => { void toggleDirectWrite(enabled); }}
            tabs={tabs}
            activeTab={activeTab}
            fileStates={fileStates}
            onOpenFile={path => { setCodeNotice(""); void openTab(path); }}
            onCloseTab={closeTab}
            onSelectTab={selectTab}
            onEditFile={editFile}
            onSaveActive={() => { void saveActive(); }}
            onSelectionChange={setSelectedCode}
            onRefreshTree={() => { void refreshTree(); }}
            busy={codeBusy}
            notice={codeNotice}
            batches={batches}
            reviewBatch={reviewBatch}
            onOpenBatch={batch => setReviewBatch(batch)}
            onCloseReview={() => setReviewBatch(null)}
            onApplyBatch={id => { void applyBatch(id); }}
            onRejectBatch={id => { void rejectBatch(id); }}
            onUndoBatch={id => { void undoBatch(id); }}
            manualProposals={manualProposals}
            onUndoManual={proposal => { void undoManual(proposal); }}
          />
        </div>
      </>}
    </section>;
  }

  function renderPageContent() {
    if (view === "evidence") {
      return <>
        <div className="page-head">
          <div className="eyebrow">学习证据与能力画像</div>
          <h2>用真实实践记录成长</h2>
          <p>工程助手生成的代码不会自动记为你的独立学习证据；请按真实完成方式记录。</p>
        </div>
        {selected === null || !current ? <div className="empty">请先创建或选择一个项目。</div> : <>
          <div className="panel growth-panel">
            <div className="section-head"><h3>六领域能力画像</h3><span>{evidence.length} 条证据 · {current.name}</span></div>
            <div className="capability-grid">{capabilities.map(item => <div className="capability-card" key={item.domain}>
              <strong>{domainLabels[item.domain] || item.domain}</strong>
              <b>{item.evidence_count}</b>
              <small>独立完成 {Math.round(item.independent_ratio * 100)}% · 提示完成 {item.hinted_count} · 纠正 AI {item.corrected_ai_count}</small>
              <div className="cap-meter" aria-hidden="true"><span style={{ width: `${Math.round(item.independent_ratio * 100)}%` }} /></div>
            </div>)}</div>
          </div>
          <div className="panel growth-panel">
            <div className="section-head"><h3>记录一次学习表现</h3><span>仅记录你自己的真实实践</span></div>
            <form className="evidence-form" onSubmit={saveEvidence}>
              <select aria-label="证据关联任务" value={evidenceTask} onChange={e => setEvidenceTask(e.target.value)}><option value="">不关联具体任务</option>{tasks.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
              <select aria-label="证据能力领域" value={evidenceDomain} onChange={e => setEvidenceDomain(e.target.value)}>{domainOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
              <select aria-label="证据完成方式" value={evidenceKind} onChange={e => setEvidenceKind(e.target.value)}><option value="independent">独立完成</option><option value="hinted">提示下完成</option><option value="corrected_ai">发现并纠正 AI 错误</option></select>
              <textarea aria-label="证据补充说明" placeholder="补充说明：你做了什么、遇到什么问题、如何解决…" value={evidenceNote} onChange={e => setEvidenceNote(e.target.value)} />
              <button className="primary">保存证据</button>
            </form>
          </div>
          <div className="panel growth-panel">
            <div className="section-head"><h3>最近证据</h3><span>{evidence.length} 条</span></div>
            <div className="evidence-list">{evidence.slice(0, 12).map(item => <div className="evidence-row" key={item.id}>
              <span className={`evidence-kind ${item.kind}`}>{item.kind === "independent" ? "独立完成" : item.kind === "hinted" ? "提示下完成" : "纠正 AI"}</span>
              <strong>{domainLabels[item.domain] || item.domain}{item.hint_level ? ` · H${item.hint_level}` : ""}</strong>
              <small>{item.note || "无补充说明"}</small>
            </div>)}{evidence.length === 0 && <p className="hint">完成实际任务后，在这里记录真实学习表现。</p>}</div>
          </div>
        </>}
      </>;
    }
    if (view === "plan") {
      return <>
        <div className="page-head">
          <div className="eyebrow">学习计划</div>
          <h2>明确下一步要掌握的能力</h2>
          <p>学习目标不等于开发任务：这里记录你希望通过项目实践掌握的能力。</p>
        </div>
        {selected === null || !current ? <div className="empty">请先创建或选择一个项目。</div> : <div className="panel growth-panel">
          <div className="section-head"><h3>{current.name} · 学习目标</h3><span>{learningGoals.filter(g => g.status === "active").length} 个进行中</span></div>
          <form className="goal-form" onSubmit={addLearningGoal}>
            <input aria-label="学习目标内容" required maxLength={240} placeholder="下一步想掌握什么？" value={goalTitle} onChange={e => setGoalTitle(e.target.value)} />
            <select aria-label="学习目标能力领域" value={goalDomain} onChange={e => setGoalDomain(e.target.value)}>{domainOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
            <button className="primary">添加目标</button>
          </form>
          {learningGoals.map(goal => <div className="goal-row" key={goal.id}>
            <span>{goal.title}<small>{domainLabels[goal.domain] || goal.domain}</small></span>
            <select aria-label={`更新学习目标 ${goal.title} 状态`} value={goal.status} onChange={e => updateGoalStatus(goal.id, e.target.value)}><option value="active">进行中</option><option value="achieved">已达成</option><option value="paused">暂停</option></select>
          </div>)}
          {learningGoals.length === 0 && <p className="hint">还没有学习目标。</p>}
        </div>}
      </>;
    }
    return <>
      <div className="page-head">
        <div className="eyebrow">成长复盘</div>
        <h2>回顾真实实践，调整下一步</h2>
        <p>复盘草案只依据任务、学习证据与学习目标生成，经你确认后才会保存。</p>
      </div>
      {selected === null || !current ? <div className="empty">请先创建或选择一个项目。</div> : <>
        <div className="panel growth-panel">
          <div className="section-head"><h3>{current.name} · 生成复盘</h3><button className="primary" type="button" disabled={reviewBusy} onClick={generateReview}>{reviewBusy ? "生成中…" : "生成复盘草案"}</button></div>
          {reviewDraft && <div className="review-editor"><textarea aria-label="复盘草案内容" value={reviewDraft} onChange={e => setReviewDraft(e.target.value)} rows={12} /><button className="primary" type="button" onClick={confirmReview}>确认并保存复盘</button></div>}
          {!reviewDraft && <p className="hint">点击「生成复盘草案」，检查并修改后保存为正式复盘。</p>}
        </div>
        <div className="panel growth-panel">
          <div className="section-head"><h3>历史复盘</h3><span>{reviews.length} 条</span></div>
          {reviews.slice(0, 8).map(review => <div className="review-item" key={review.id}><small>{new Date(review.created_at).toLocaleString()}</small><p>{review.content}</p></div>)}
          {reviews.length === 0 && <p className="hint">暂无历史复盘。</p>}
        </div>
      </>}
    </>;
  }

  const isIde = view === "workspace" && !!current;
  const isPage = view === "evidence" || view === "plan" || view === "review";

  return <main className={`app-shell ${isIde ? "ide-mode" : ""}`}>
    {renderTopbar()}
    {error && <div className="error-bar" role="alert"><Icon name="alert" size={14} /><span>{error}</span><button type="button" aria-label="关闭错误提示" onClick={() => setError("")}><Icon name="close" size={13} /></button></div>}

    {view === "welcome" && renderWelcome()}

    {view === "workspace" && !current && <div className="empty-state">
      <Icon name="folder" size={26} />
      <strong>还没有项目</strong>
      <p className="hint">请先创建你的第一个真实项目；创建后导师会先帮你梳理项目全景。</p>
      <button className="primary" type="button" onClick={() => setView("welcome")}>去欢迎页创建项目</button>
    </div>}

    {isIde && renderIde()}

    {isPage && <div className="page-layout">
      {renderLeftNav(layout.leftCollapsed)}
      <main className="page-main">{renderPageContent()}</main>
    </div>}

    {!isIde && <footer className="app-footer">Project Mentor · 项目驱动学习 · 自动协作 · 证据驱动成长</footer>}
  </main>;
}
