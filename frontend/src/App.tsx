import { useEffect, useState } from "react";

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
type CodeTreeNode = { name: string; path: string; type: "dir" | "file"; size?: number; children?: CodeTreeNode[] };
type CodeTree = { configured: boolean; root_name: string; files: CodeTreeNode[]; truncated: boolean; message: string };
type CodeFile = { path: string; content: string; size: number };
type CodeProposal = {
  id: number; project_id: number; file_path: string; instruction: string; summary: string; diff: string;
  status: string; is_new: boolean; source: string; apply_result: string;
  created_at: string; applied_at: string | null; reverted_at: string | null;
};
type View = "welcome" | "workspace" | "evidence" | "plan" | "review";
type NavTab = "overview" | "tasks" | "knowledge" | "files";

const API = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";
const projectStatuses = [["idea", "想法"], ["active", "推进中"], ["stuck", "卡住"], ["reviewed", "已复盘"]] as const;
const taskStatuses = [["todo", "待开始"], ["doing", "进行中"], ["done", "已完成"]] as const;
const teachingStages = [["overview", "项目全景"], ["business_flow", "业务链路"], ["modules", "模块拆解"], ["tech_design", "技术方案"], ["implementation", "工程实现"]] as const;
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
const codeStatusLabels: Record<string, string> = {
  pending: "待确认", applied: "已应用", rejected: "已放弃", reverted: "已撤销",
};
const emptyKnowledgeDraft = (): KnowledgeDraft => ({
  title: "", description: "", node_type: "concept", parent_id: "", linked_task_id: "", linked_file: "",
});

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.detail || "请求失败，请稍后重试");
  }
  return res.json() as Promise<T>;
}

function flattenTree(nodes: CodeTreeNode[], depth = 0): Array<{ node: CodeTreeNode; depth: number }> {
  const rows: Array<{ node: CodeTreeNode; depth: number }> = [];
  for (const node of nodes) {
    rows.push({ node, depth });
    if (node.type === "dir" && node.children) rows.push(...flattenTree(node.children, depth + 1));
  }
  return rows;
}

export default function App() {
  const [view, setView] = useState<View>("welcome");
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [navTab, setNavTab] = useState<NavTab>("overview");
  const [sidebarCreateOpen, setSidebarCreateOpen] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDetail, setTaskDetail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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

  const [codeOpen, setCodeOpen] = useState<boolean>(() => window.localStorage.getItem("pm_code_open") !== "false");
  const [codeTree, setCodeTree] = useState<CodeTree | null>(null);
  const [codeFilePath, setCodeFilePath] = useState<string | null>(null);
  const [codeContent, setCodeContent] = useState("");
  const [codeLoadedPath, setCodeLoadedPath] = useState<string | null>(null);
  const [codeInstruction, setCodeInstruction] = useState("");
  const [codeAnalysis, setCodeAnalysis] = useState("");
  const [codeProposal, setCodeProposal] = useState<CodeProposal | null>(null);
  const [codeProposals, setCodeProposals] = useState<CodeProposal[]>([]);
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeNotice, setCodeNotice] = useState("");
  const [codeSearchQuery, setCodeSearchQuery] = useState("");
  const [codeSearchResults, setCodeSearchResults] = useState<Array<{ path: string; line: number; text: string }>>([]);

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
    setCodeProposals(await request<CodeProposal[]>(`/api/projects/${projectId}/code/proposals`));
  }

  useEffect(() => {
    loadProjects(undefined, true).catch(e => setError(e.message));
    loadCodeTree().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (selected === null) {
      setTasks([]); setEvidence([]); setCapabilities([]); setLearningGoals([]); setReviews([]);
      setTeachingState(null); setKnowledgeNodes([]); setSessionId(null); setChatMessages([]);
      setCodeFilePath(null); setCodeContent(""); setCodeLoadedPath(null); setCodeProposal(null);
      setCodeAnalysis(""); setCodeProposals([]); setCodeNotice("");
      return;
    }
    let cancelled = false;
    setEvidence([]); setCapabilities([]); setCurrentHintLevel(null); setHintWarning("");
    setCodeFilePath(null); setCodeContent(""); setCodeLoadedPath(null); setCodeProposal(null);
    setCodeAnalysis(""); setCodeProposals([]); setCodeNotice(""); setCodeSearchResults([]);
    setEditingSummary(false); setCollapsedKnowledge(new Set()); setKnowledgeFormOpen(false); setEditNode(null);
    loadTasks(selected).catch(e => setError(e.message));
    loadTeachingState(selected).catch(e => setError(e.message));
    loadKnowledge(selected).catch(e => setError(e.message));
    loadProposals(selected).catch(e => setError(e.message));
    request<Evidence[]>(`/api/projects/${selected}/evidence`).then(items => { if (!cancelled) setEvidence(items); }).catch(e => { if (!cancelled) setError(e.message); });
    request<Capability[]>(`/api/projects/${selected}/capabilities`).then(items => { if (!cancelled) setCapabilities(items); }).catch(e => { if (!cancelled) setError(e.message); });
    request<LearningGoal[]>(`/api/projects/${selected}/learning-goals`).then(items => { if (!cancelled) setLearningGoals(items); }).catch(e => { if (!cancelled) setError(e.message); });
    request<Review[]>(`/api/projects/${selected}/reviews`).then(items => { if (!cancelled) setReviews(items); }).catch(e => { if (!cancelled) setError(e.message); });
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
    }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [selected]);

  async function createProject(e: React.FormEvent) {
    e.preventDefault(); setError(""); setBusy(true);
    try {
      const project = await request<Project>("/api/projects", { method: "POST", body: JSON.stringify({ name, goal }) });
      setName(""); setGoal(""); setSidebarCreateOpen(false);
      await loadProjects(project.id, false);
      setView("workspace"); setNavTab("overview");
    } catch (e) { setError(e instanceof Error ? e.message : "创建项目失败"); }
    finally { setBusy(false); }
  }
  function selectProject(id: number) {
    setSelected(id); setView("workspace"); setNavTab("overview");
  }
  function changeView(next: View) {
    if (next === "workspace" && projects.length === 0) { setView("welcome"); return; }
    setView(next);
  }

  async function updateProject(patch: Partial<Pick<Project, "status" | "summary">>) {
    if (selected === null) return null;
    setError("");
    try {
      const updated = await request<Project>(`/api/projects/${selected}`, { method: "PATCH", body: JSON.stringify(patch) });
      setProjects(old => old.map(p => p.id === updated.id ? updated : p));
      return updated;
    } catch (e) { setError(e instanceof Error ? e.message : "更新项目失败"); return null; }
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
    } catch (e) { setError(e instanceof Error ? e.message : "创建任务失败"); }
    finally { setBusy(false); }
  }
  async function updateTask(taskId: number, status: string) {
    setError("");
    try {
      const updated = await request<Task>(`/api/tasks/${taskId}`, { method: "PATCH", body: JSON.stringify({ status }) });
      setTasks(old => old.map(t => t.id === taskId ? updated : t));
    } catch (e) { setError(e instanceof Error ? e.message : "更新任务失败"); }
  }

  async function changeTeachingStage(stage: string) {
    if (selected === null) return;
    setError("");
    try {
      const updated = await request<TeachingState>(`/api/projects/${selected}/teaching-state`, {
        method: "PATCH", body: JSON.stringify({ stage }),
      });
      setTeachingState(updated);
    } catch (e) { setError(e instanceof Error ? e.message : "更新教学阶段失败"); }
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
    } catch (e) { setError(e instanceof Error ? e.message : "保存教学要点失败"); }
  }
  async function removeTeachingItem(field: "mastered_goals" | "unclear_points" | "confirmed_designs", value: string) {
    if (selected === null || !teachingState) return;
    setError("");
    try {
      const updated = await request<TeachingState>(`/api/projects/${selected}/teaching-state`, {
        method: "PATCH", body: JSON.stringify({ [field]: teachingState[field].filter(item => item !== value) }),
      });
      setTeachingState(updated);
    } catch (e) { setError(e instanceof Error ? e.message : "移除教学要点失败"); }
  }

  async function proposeKnowledge() {
    if (selected === null) return;
    setKnowledgeBusy(true); setError("");
    try {
      await request<{ project_id: number; created: KnowledgeNode[]; skipped: number }>(`/api/projects/${selected}/knowledge/propose`, { method: "POST", body: JSON.stringify({}) });
      await loadKnowledge(selected);
    } catch (e) { setError(e instanceof Error ? e.message : "生成知识树建议失败"); }
    finally { setKnowledgeBusy(false); }
  }
  async function createKnowledgeNode(e: React.FormEvent) {
    e.preventDefault(); if (selected === null) return;
    setError("");
    try {
      await request<KnowledgeNode>(`/api/projects/${selected}/knowledge`, {
        method: "POST",
        body: JSON.stringify({
          title: knowledgeDraft.title,
          description: knowledgeDraft.description,
          node_type: knowledgeDraft.node_type,
          parent_id: knowledgeDraft.parent_id ? Number(knowledgeDraft.parent_id) : null,
          linked_task_id: knowledgeDraft.linked_task_id ? Number(knowledgeDraft.linked_task_id) : null,
          linked_file: knowledgeDraft.linked_file,
        }),
      });
      setKnowledgeDraft(emptyKnowledgeDraft());
      await loadKnowledge(selected);
    } catch (e) { setError(e instanceof Error ? e.message : "添加知识节点失败"); }
  }
  async function saveKnowledgeEdit(e: React.FormEvent) {
    e.preventDefault(); if (!editNode?.id) return;
    setError("");
    try {
      await request<KnowledgeNode>(`/api/knowledge/${editNode.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editNode.title,
          description: editNode.description,
          node_type: editNode.node_type,
          parent_id: editNode.parent_id ? Number(editNode.parent_id) : null,
          linked_task_id: editNode.linked_task_id ? Number(editNode.linked_task_id) : null,
          linked_file: editNode.linked_file,
        }),
      });
      setEditNode(null);
      if (selected !== null) await loadKnowledge(selected);
    } catch (e) { setError(e instanceof Error ? e.message : "保存知识节点失败"); }
  }
  async function confirmKnowledge(node: KnowledgeNode) {
    setError("");
    try {
      await request<KnowledgeNode>(`/api/knowledge/${node.id}`, { method: "PATCH", body: JSON.stringify({ status: "confirmed" }) });
      if (selected !== null) await loadKnowledge(selected);
    } catch (e) { setError(e instanceof Error ? e.message : "确认知识节点失败"); }
  }
  async function deleteKnowledge(nodeId: number) {
    setError("");
    try {
      await request<{ deleted: number }>(`/api/knowledge/${nodeId}`, { method: "DELETE" });
      if (selected !== null) await loadKnowledge(selected);
    } catch (e) { setError(e instanceof Error ? e.message : "删除知识节点失败"); }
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
      await request<LearningGoal>(`/api/projects/${selected}/learning-goals`, {
        method: "POST", body: JSON.stringify({ title: goalTitle, domain: goalDomain }),
      });
      setGoalTitle("");
      setLearningGoals(await request<LearningGoal[]>(`/api/projects/${selected}/learning-goals`));
    } catch (e) { setError(e instanceof Error ? e.message : "创建学习目标失败"); }
  }
  async function updateGoalStatus(goalId: number, status: string) {
    try {
      const updated = await request<LearningGoal>(`/api/learning-goals/${goalId}`, { method: "PATCH", body: JSON.stringify({ status }) });
      setLearningGoals(old => old.map(item => item.id === goalId ? updated : item));
    } catch (e) { setError(e instanceof Error ? e.message : "更新学习目标失败"); }
  }
  async function generateReview() {
    if (selected === null) return;
    setReviewBusy(true); setError("");
    try {
      const result = await request<{ project_id: number; draft: string }>(`/api/projects/${selected}/review/draft`, { method: "POST" });
      setReviewDraft(result.draft);
    } catch (e) { setError(e instanceof Error ? e.message : "生成复盘失败"); }
    finally { setReviewBusy(false); }
  }
  async function confirmReview() {
    if (selected === null || !reviewDraft.trim()) return;
    try {
      await request<Review>(`/api/projects/${selected}/reviews`, { method: "POST", body: JSON.stringify({ content: reviewDraft }) });
      setReviewDraft("");
      setReviews(await request<Review[]>(`/api/projects/${selected}/reviews`));
    } catch (e) { setError(e instanceof Error ? e.message : "保存复盘失败"); }
  }
  async function saveEvidence(e: React.FormEvent) {
    e.preventDefault(); if (selected === null) return;
    setError("");
    try {
      await request<Evidence>(`/api/projects/${selected}/evidence`, {
        method: "POST",
        body: JSON.stringify({
          task_id: evidenceTask ? Number(evidenceTask) : null,
          domain: evidenceDomain, kind: evidenceKind,
          hint_level: currentMode === "mentor" ? currentHintLevel : null,
          note: evidenceNote,
        }),
      });
      setEvidenceNote("");
      const [items, profile] = await Promise.all([
        request<Evidence[]>(`/api/projects/${selected}/evidence`),
        request<Capability[]>(`/api/projects/${selected}/capabilities`),
      ]);
      setEvidence(items); setCapabilities(profile);
    } catch (e) { setError(e instanceof Error ? e.message : "保存学习证据失败"); }
  }

  function toggleCodePanel() {
    setCodeOpen(old => {
      const next = !old;
      window.localStorage.setItem("pm_code_open", String(next));
      return next;
    });
  }
  async function openCodeFile(path: string) {
    setCodeOpen(true); setCodeNotice(""); setCodeBusy(true);
    try {
      const file = await request<CodeFile>(`/api/code/file?path=${encodeURIComponent(path)}`);
      setCodeFilePath(file.path); setCodeContent(file.content); setCodeLoadedPath(file.path);
      setCodeAnalysis("");
    } catch (e) { setCodeNotice(e instanceof Error ? e.message : "读取文件失败"); }
    finally { setCodeBusy(false); }
  }
  async function reloadOpenFile() {
    if (!codeFilePath) return;
    try {
      const file = await request<CodeFile>(`/api/code/file?path=${encodeURIComponent(codeFilePath)}`);
      setCodeContent(file.content); setCodeLoadedPath(file.path);
    } catch { /* 文件可能已被删除，保留当前提示 */ }
  }
  async function saveManualCode() {
    if (selected === null || !codeFilePath) return;
    setCodeBusy(true); setCodeNotice(""); setError("");
    try {
      const proposal = await request<CodeProposal>("/api/code/file", {
        method: "POST", body: JSON.stringify({ project_id: selected, path: codeFilePath, content: codeContent }),
      });
      setCodeLoadedPath(codeFilePath);
      setCodeProposals(old => [proposal, ...old]);
      setCodeNotice("已保存到文件，可通过「最近修改」撤销本次保存。");
    } catch (e) { setCodeNotice(e instanceof Error ? e.message : "保存失败"); }
    finally { setCodeBusy(false); }
  }
  async function analyzeCode() {
    if (selected === null || !codeFilePath) return;
    setCodeBusy(true); setCodeNotice(""); setCodeAnalysis("");
    try {
      const result = await request<{ path: string; analysis: string }>(`/api/projects/${selected}/code/analyze`, {
        method: "POST", body: JSON.stringify({ path: codeFilePath, question: codeInstruction }),
      });
      setCodeAnalysis(result.analysis);
    } catch (e) { setCodeNotice(e instanceof Error ? e.message : "代码分析失败"); }
    finally { setCodeBusy(false); }
  }
  async function requestCodeProposal() {
    if (selected === null || !codeFilePath || !codeInstruction.trim()) return;
    setCodeBusy(true); setCodeNotice(""); setError("");
    try {
      const proposal = await request<CodeProposal>(`/api/projects/${selected}/code/proposals`, {
        method: "POST", body: JSON.stringify({ path: codeFilePath, instruction: codeInstruction }),
      });
      setCodeProposal(proposal);
      setCodeProposals(old => [proposal, ...old]);
      setCodeNotice("已生成修改建议：请检查差异，确认后才会写入文件。");
    } catch (e) { setCodeNotice(e instanceof Error ? e.message : "生成修改建议失败"); }
    finally { setCodeBusy(false); }
  }
  async function applyProposal(proposal: CodeProposal) {
    setCodeBusy(true); setCodeNotice(""); setError("");
    try {
      const updated = await request<CodeProposal>(`/api/code/proposals/${proposal.id}/apply`, { method: "POST" });
      setCodeProposals(old => old.map(item => item.id === updated.id ? updated : item));
      setCodeProposal(old => old?.id === updated.id ? null : old);
      if (codeFilePath === updated.file_path) await reloadOpenFile();
      await loadCodeTree().catch(() => undefined);
      setCodeNotice("修改已写入文件，可撤销最近一次修改。");
    } catch (e) { setCodeNotice(e instanceof Error ? e.message : "写入失败"); }
    finally { setCodeBusy(false); }
  }
  async function rejectProposal(proposal: CodeProposal) {
    setCodeBusy(true); setCodeNotice("");
    try {
      const updated = await request<CodeProposal>(`/api/code/proposals/${proposal.id}/reject`, { method: "POST" });
      setCodeProposals(old => old.map(item => item.id === updated.id ? updated : item));
      setCodeProposal(old => old?.id === updated.id ? null : old);
      setCodeNotice("已放弃该修改建议。");
    } catch (e) { setCodeNotice(e instanceof Error ? e.message : "操作失败"); }
    finally { setCodeBusy(false); }
  }
  async function undoProposal(proposal: CodeProposal) {
    setCodeBusy(true); setCodeNotice("");
    try {
      const updated = await request<CodeProposal>(`/api/code/proposals/${proposal.id}/undo`, { method: "POST" });
      setCodeProposals(old => old.map(item => item.id === updated.id ? updated : item));
      if (codeFilePath === updated.file_path) await reloadOpenFile();
      await loadCodeTree().catch(() => undefined);
      setCodeNotice("已撤销该修改并恢复原内容。");
    } catch (e) { setCodeNotice(e instanceof Error ? e.message : "撤销失败"); }
    finally { setCodeBusy(false); }
  }
  async function searchCode(e: React.FormEvent) {
    e.preventDefault();
    if (!codeSearchQuery.trim()) return;
    setCodeNotice("");
    try {
      const result = await request<{ query: string; results: Array<{ path: string; line: number; text: string }> }>(`/api/code/search?q=${encodeURIComponent(codeSearchQuery.trim())}`);
      setCodeSearchResults(result.results);
    } catch (e) { setCodeNotice(e instanceof Error ? e.message : "搜索失败"); }
  }

  async function sendChat(e: React.FormEvent) {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || !sessionId || chatBusy) return;
    setChatInput(""); setChatBusy(true); setError(""); setHintWarning("");
    const currentTask = tasks.find(t => t.status === "doing");
    const assistantId = `stream-${Date.now()}`;
    setChatMessages(old => [...old, { id: `user-${Date.now()}`, role: "user", content: text }, { id: assistantId, role: "assistant", content: "" }]);
    try {
      const response = await fetch(`${API}/api/sessions/${sessionId}/messages/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: text, task_id: currentTask?.id ?? null, active_file: codeFilePath }),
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
          }
        }
      }
      if (streamError) throw new Error(streamError);
      if (selected !== null) loadTeachingState(selected).catch(() => undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "发送失败");
      setChatMessages(old => old.filter(m => m.id !== assistantId));
    } finally { setChatBusy(false); }
  }

  const current = projects.find(p => p.id === selected);
  const completed = tasks.filter(t => t.status === "done").length;
  const pendingProposals = codeProposals.filter(item => item.status === "pending");
  const childrenByParent = new Map<number | null, KnowledgeNode[]>();
  for (const node of knowledgeNodes) {
    const key = node.parent_id ?? null;
    if (!childrenByParent.has(key)) childrenByParent.set(key, []);
    childrenByParent.get(key)!.push(node);
  }
  const isKnowledgeCollapsed = (id: number) => collapsedKnowledge.has(id);

  function renderKnowledgeBranch(parentId: number | null, depth: number) {
    const nodes = childrenByParent.get(parentId) || [];
    return nodes.map(node => {
      const children = childrenByParent.get(node.id) || [];
      const collapsed = isKnowledgeCollapsed(node.id);
      const editing = editNode?.id === node.id;
      return <div className={`kn-item depth-${Math.min(depth, 4)}`} key={node.id}>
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
          <div className="kn-actions"><button className="primary mini" type="submit">保存</button><button className="link-btn" type="button" onClick={() => setEditNode(null)}>取消</button></div>
        </form> : <>
          <div className="kn-head">
            {children.length > 0 ? <button className="kn-toggle" type="button" aria-label={collapsed ? `展开 ${node.title}` : `折叠 ${node.title}`} onClick={() => toggleKnowledge(node.id)}>{collapsed ? "▸" : "▾"}</button> : <span className="kn-toggle placeholder" aria-hidden="true">·</span>}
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

  function renderCodeTree(nodes: CodeTreeNode[], onPick: (path: string) => void, compact = false) {
    return flattenTree(nodes).map(({ node, depth }) => <div key={node.path} className={`file-row ${node.type} ${codeFilePath === node.path ? "active" : ""}`} style={{ paddingLeft: `${8 + depth * 14}px` }}>
      {node.type === "file"
        ? <button type="button" className="file-btn" onClick={() => onPick(node.path)}>{node.name}</button>
        : <span className="dir-name">{node.name}/</span>}
      {!compact && node.type === "file" && typeof node.size === "number" && <small>{Math.max(1, Math.round(node.size / 1024))}KB</small>}
    </div>);
  }

  function renderCodeWorkspace() {
    if (!codeTree) {
      return <div className="code-body"><div className="empty">正在读取授权代码目录…</div></div>;
    }
    return <>
      <div className="code-head">
        <div><h3>代码工作区</h3><small>{codeTree.configured ? `已授权目录：${codeTree.root_name}` : "未配置授权目录"}</small></div>
        <button className="link-btn" type="button" onClick={toggleCodePanel}>收起</button>
      </div>
      <div className="code-body">
        {!codeTree.configured ? <div className="empty code-empty">{codeTree.message || "尚未配置授权代码目录。"}</div> : <>
          <form className="code-search" onSubmit={searchCode}>
            <input aria-label="搜索项目代码" placeholder="搜索项目代码…" value={codeSearchQuery} onChange={e => setCodeSearchQuery(e.target.value)} />
            <button className="mini-btn" type="submit">搜索</button>
          </form>
          {codeSearchResults.length > 0 && <div className="code-search-results">
            {codeSearchResults.slice(0, 8).map((item, index) => <button type="button" key={`${item.path}-${item.line}-${index}`} className="search-hit" onClick={() => openCodeFile(item.path)}>
              <strong>{item.path}:{item.line}</strong><small>{item.text}</small>
            </button>)}
          </div>}
          <div className="code-files">
            {codeTree.files.length === 0 ? <p className="hint">授权目录中暂无可显示的非敏感文本文件。</p> : renderCodeTree(codeTree.files, openCodeFile)}
            {codeTree.truncated && <p className="hint">文件较多，仅显示前 500 项。</p>}
          </div>
          {codeFilePath ? <div className="code-editor">
            <div className="code-editor-head">
              <strong>{codeFilePath}</strong>
              <span>{codeLoadedPath === codeFilePath ? "可编辑" : "只读预览"}</span>
            </div>
            <textarea aria-label="当前文件内容" spellCheck={false} value={codeContent} onChange={e => setCodeContent(e.target.value)} rows={14} />
            <div className="code-actions">
              <button className="mini-btn" type="button" disabled={codeBusy} onClick={saveManualCode}>保存修改</button>
              <button className="mini-btn" type="button" disabled={codeBusy} onClick={analyzeCode}>AI 分析</button>
            </div>
            <div className="code-instruction">
              <textarea aria-label="AI 修改需求或分析问题" placeholder="输入修改需求（例如：为函数增加输入校验），或分析问题…" rows={2} value={codeInstruction} onChange={e => setCodeInstruction(e.target.value)} />
              <button className="primary mini" type="button" disabled={codeBusy || !codeInstruction.trim()} onClick={requestCodeProposal}>{codeBusy ? "处理中…" : "生成 AI 修改建议"}</button>
            </div>
            {codeNotice && <div className="code-notice" role="status">{codeNotice}</div>}
            {codeAnalysis && <div className="code-analysis"><h4>AI 分析结果</h4><p>{codeAnalysis}</p></div>}
            {codeProposal && <div className="code-proposal">
              <h4>待确认的修改建议</h4>
              <p className="proposal-summary">{codeProposal.summary || "AI 修改建议"}</p>
              <pre className="diff-view" aria-label="修改前后差异">{codeProposal.diff || "（没有差异）"}</pre>
              <div className="code-actions">
                <button className="primary mini" type="button" disabled={codeBusy} onClick={() => applyProposal(codeProposal)}>确认写入</button>
                <button className="mini-btn" type="button" disabled={codeBusy} onClick={() => rejectProposal(codeProposal)}>放弃</button>
              </div>
            </div>}
          </div> : <div className="empty code-empty">从上方文件树选择一个文件查看或编辑；AI 生成的修改需要你确认后才会写入。</div>}
          {codeProposals.length > 0 && <div className="code-history">
            <h4>最近修改</h4>
            {codeProposals.slice(0, 6).map(item => <div className="proposal-row" key={item.id}>
              <div><strong>{item.file_path}</strong><small>{codeStatusLabels[item.status] || item.status} · {item.source === "manual" ? "手动保存" : "AI 建议"}</small></div>
              {item.status === "pending" && <button className="link-btn" type="button" onClick={() => setCodeProposal(item)}>查看差异</button>}
              {item.status === "applied" && <button className="link-btn" type="button" disabled={codeBusy} onClick={() => undoProposal(item)}>撤销</button>}
            </div>)}
          </div>}
        </>}
      </div>
    </>;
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

  return <main className="shell">
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 8.5 12 4l9.5 4.5L12 13 2.5 8.5Z" /><path d="M6.5 10.6v4.2c0 1.6 2.5 3.2 5.5 3.2s5.5-1.6 5.5-3.2v-4.2" /><path d="M21.5 8.5v5" /></svg>
        </span>
        <div>
          <div className="eyebrow">PROJECT MENTOR · V1.1</div>
          <h1>让真实项目带你成长</h1>
          <p>让 AI 帮助你完成项目，更让你学会独立完成项目。</p>
        </div>
      </div>
      <nav className="topnav" aria-label="主导航">
        {(["welcome", "workspace", "evidence", "plan", "review"] as View[]).map(item => <button type="button" key={item} className={view === item ? "active" : ""} onClick={() => changeView(item)}>{viewLabels[item]}</button>)}
      </nav>
    </header>
    {error && <div className="error" role="alert">{error}</div>}

    {view === "welcome" && <section className="welcome-page">
      <div className="welcome-hero">
        <div className="eyebrow">AI 项目导师工作台</div>
        <h2>让 AI 帮助你完成项目，<br />更让你学会独立完成项目。</h2>
        <p>Project Mentor 以你的真实项目为载体：先建立整体认知，再小步推进，在刚好够用的帮助中留下学习证据，逐步具备独立完成项目的能力。</p>
        <div className="welcome-actions">
          {projects.length > 0
            ? <button className="primary" type="button" onClick={() => changeView("workspace")}>进入我的项目（{projects.length}）</button>
            : <a className="primary button-link" href="#create-project">创建我的第一个项目</a>}
          <a className="secondary button-link" href="#learn">了解 Project Mentor</a>
        </div>
      </div>
      <div className="feature-grid" id="learn">
        <article className="feature-card"><strong>项目驱动学习</strong><p>围绕你正在做的真实项目推进任务，不脱离实际，不讲空泛理论。</p></article>
        <article className="feature-card"><strong>AI 自适应导师</strong><p>自动在导师引导、方案协作、工程助手之间切换，并按 H1–H5 控制提示程度。</p></article>
        <article className="feature-card"><strong>实际项目协作</strong><p>右侧受控代码工作区查看与修改代码；所有 AI 修改建议必须由你确认后才写入。</p></article>
        <article className="feature-card"><strong>学习证据与成长复盘</strong><p>记录独立完成、提示下完成、纠正 AI 的真实表现，形成能力画像与阶段复盘。</p></article>
      </div>
      <div className="welcome-create panel" id="create-project">
        <div>
          <div className="eyebrow">开始第一步</div>
          <h3>创建你的第一个真实项目</h3>
          <p className="hint">只需要项目名称和一句话目标，不需要填写问卷。创建后导师会先帮你梳理项目全景。</p>
        </div>
        <form onSubmit={createProject} className="form welcome-form">
          <label className="sr-label" htmlFor="welcome-project-name">项目名称</label>
          <input id="welcome-project-name" required maxLength={160} placeholder="项目名称，例如：淘宝客服 Agent" value={name} onChange={e => setName(e.target.value)} />
          <label className="sr-label" htmlFor="welcome-project-goal">一句话目标（可选）</label>
          <textarea id="welcome-project-goal" placeholder="一句话目标（可选）：想解决什么问题？" value={goal} onChange={e => setGoal(e.target.value)} />
          <button className="primary" disabled={busy || !name.trim()}>{busy ? "处理中…" : "创建项目"}</button>
        </form>
      </div>
    </section>}

    {view === "workspace" && !current && <section className="panel empty large">还没有项目。请先创建你的第一个真实项目。<div className="welcome-actions"><button className="primary" type="button" onClick={() => { setView("welcome"); }}>去创建项目</button></div></section>}

    {view === "workspace" && current && <section className={`workspace-shell ${codeOpen ? "" : "code-collapsed"}`}>
      <aside className="panel nav-col">
        <div className="nav-project-head">
          <label className="nav-label" htmlFor="project-switcher">当前项目</label>
          <select id="project-switcher" value={selected ?? ""} onChange={e => selectProject(Number(e.target.value))}>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button className="link-btn" type="button" onClick={() => setSidebarCreateOpen(old => !old)}>{sidebarCreateOpen ? "收起新建" : "＋ 新建项目"}</button>
        </div>
        {sidebarCreateOpen && <form onSubmit={createProject} className="form sidebar-create">
          <input aria-label="项目名称" required maxLength={160} placeholder="项目名称" value={name} onChange={e => setName(e.target.value)} />
          <textarea aria-label="一句话目标（可选）" placeholder="一句话目标（可选）" value={goal} onChange={e => setGoal(e.target.value)} />
          <button className="primary mini" disabled={busy || !name.trim()}>创建项目</button>
        </form>}
        <nav className="side-tabs" aria-label="项目导航">
          {([["overview", "项目概览"], ["tasks", "任务进度"], ["knowledge", "知识树"], ["files", "项目文件"]] as Array<[NavTab, string]>).map(([key, label]) => <button type="button" key={key} className={navTab === key ? "active" : ""} onClick={() => setNavTab(key)}>{label}</button>)}
        </nav>

        {navTab === "overview" && <div className="side-panel">
          <div className="project-mini">
            <h2>{current.name}</h2>
            <p>{current.goal || "为这个项目设定一个清晰目标。"}</p>
            <label className="status-select">项目状态<select aria-label="项目状态" value={current.status} onChange={e => updateProject({ status: e.target.value })}>{projectStatuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </div>
          <div className="progress-row"><span>任务进度</span><strong>{completed}/{tasks.length} 已完成</strong></div>
          <div className="progress-track"><span style={{ width: `${tasks.length ? completed / tasks.length * 100 : 0}%` }} /></div>
          <div className="next-step">
            <div className="summary-head"><strong>项目摘要</strong>{!editingSummary && <button type="button" className="link-btn" onClick={() => { setSummaryDraft(current.summary || ""); setEditingSummary(true); }}>编辑</button>}</div>
            {editingSummary ? <div className="summary-editor"><textarea rows={3} value={summaryDraft} onChange={e => setSummaryDraft(e.target.value)} placeholder="用几句话写清项目目标、范围和当前进展，作为导师上下文使用。" /><div><button className="primary mini" type="button" onClick={saveSummary}>保存摘要</button><button type="button" className="link-btn" onClick={() => setEditingSummary(false)}>取消</button></div></div> : <p>{current.summary || "尚未形成确认版摘要。可由你手动确认后保存，作为导师上下文使用。"}</p>}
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
        </div>}

        {navTab === "tasks" && <div className="side-panel">
          <div className="section-head compact-head"><h3>任务进度</h3><span>{completed}/{tasks.length} 已完成</span></div>
          <div className="progress-track"><span style={{ width: `${tasks.length ? completed / tasks.length * 100 : 0}%` }} /></div>
          {tasks.length ? <ul className="tasks compact-tasks">{tasks.map(t => <li key={t.id}><span className={`dot ${t.status}`} /><div className="task-info"><strong>{t.title}</strong><small>{t.detail || "暂无任务说明"}</small></div><select aria-label={`更新任务 ${t.title} 状态`} value={t.status} onChange={e => updateTask(t.id, e.target.value)}>{taskStatuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></li>)}</ul> : <div className="empty">还没有任务。先把项目拆成一个可以开始的小步骤。</div>}
          <form className="task-form compact-task-form" onSubmit={createTask}><input aria-label="任务名称" required maxLength={240} placeholder="任务名称：例如完成用户登录接口" value={taskTitle} onChange={e => setTaskTitle(e.target.value)} /><input aria-label="任务补充说明（可选）" placeholder="补充说明（可选）" value={taskDetail} onChange={e => setTaskDetail(e.target.value)} /><button className="primary mini" disabled={busy || !taskTitle.trim()}>添加任务</button></form>
        </div>}

        {navTab === "knowledge" && <div className="side-panel">
          <div className="section-head compact-head"><h3>项目知识树</h3><button className="mini-btn" type="button" disabled={knowledgeBusy} onClick={proposeKnowledge}>{knowledgeBusy ? "生成中…" : "生成建议"}</button></div>
          <p className="hint compact">AI 提出的节点先标记为「待确认」，你确认后才成为正式项目知识。</p>
          <div className="kn-tree">
            {knowledgeNodes.length === 0 ? <div className="empty">知识树还没有节点。可以添加节点，或让 AI 生成初步建议。</div> : renderKnowledgeBranch(null, 0)}
          </div>
          <div className="kn-toolbar"><button className="mini-btn" type="button" onClick={() => setKnowledgeFormOpen(old => !old)}>{knowledgeFormOpen ? "收起添加" : "＋ 添加节点"}</button></div>
          {knowledgeFormOpen && <form className="kn-edit kn-add" onSubmit={createKnowledgeNode}>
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
            <button className="primary mini" type="submit" disabled={!knowledgeDraft.title.trim()}>添加节点</button>
          </form>}
        </div>}

        {navTab === "files" && <div className="side-panel">
          <div className="section-head compact-head"><h3>项目文件</h3><button className="mini-btn" type="button" onClick={loadCodeTree}>刷新</button></div>
          {!codeTree ? <p className="hint">正在读取授权目录…</p> : !codeTree.configured ? <div className="empty">{codeTree.message || "尚未配置授权代码目录。"}</div> : <div className="file-tree">
            {codeTree.files.length === 0 ? <p className="hint">授权目录中暂无可显示的非敏感文本文件。</p> : renderCodeTree(codeTree.files, (path) => { openCodeFile(path); })}
          </div>}
        </div>}
      </aside>

      <section className="panel chat-col">
        <div className="chat-head">
          <div><div className="eyebrow">CURRENT PROJECT</div><h2>{current.name}</h2><p>{current.goal || "为这个项目设定一个清晰目标。"}</p></div>
          <button className={`mini-btn code-toggle ${codeOpen ? "active" : ""}`} type="button" aria-expanded={codeOpen} onClick={toggleCodePanel}>{codeOpen ? "收起代码区" : "展开代码区"}</button>
        </div>
        {teachingState && <div className="teaching-bar">
          <div className="stage-stepper" aria-label="教学阶段">
            {teachingStages.map(([value, label], index) => <span key={value} className={`stage-step ${teachingState.stage === value ? "current" : ""} ${index + 1 < teachingState.stage_index ? "done" : ""}`}>
              <b>{index + 1}</b>{label}
            </span>)}
          </div>
          <div className="teaching-meta"><span>当前主题：{teachingState.topic || "尚未记录"}</span><span>下一步：{teachingState.next_step}</span></div>
        </div>}
        <div className="chat-toolbar">
          <span className={`mode-chip ${currentMode}`}>协作方式：{modeLabels[currentMode]}（自动判断）</span>
          {currentMode === "mentor"
            ? <span className="hint-status">{currentHintLevel ? `本轮帮助等级：H${currentHintLevel}` : "本轮帮助等级：等待首次提问"}</span>
            : <span className="hint-status muted">当前协作方式不使用 H1–H5；可直接说“用导师模式引导我”切换</span>}
        </div>
        {hintWarning && <div className="hint-warning" role="status">{hintWarning}</div>}
        {currentMode === "mentor" && <div className="hint-actions">
          <button type="button" onClick={() => setChatInput("我还不理解，请再给我一点提示。")}>再提示一点</button>
          <button type="button" onClick={() => setChatInput("请直接给我完整答案，并解释关键步骤。")}>直接给完整答案</button>
        </div>}
        {pendingProposals.length > 0 && <div className="approval-banner" role="status">
          <span>有 {pendingProposals.length} 条 AI 代码修改建议待确认。</span>
          <button className="mini-btn" type="button" onClick={() => { setCodeOpen(true); setCodeProposal(pendingProposals[0]); }}>查看差异并确认</button>
        </div>}
        <div className="chat-history">
          {chatMessages.length === 0 ? <div className="chat-empty">你好，我是 Project Mentor。先告诉我你的项目想法或你遇到的问题；我会根据你的意图自动选择引导、方案讨论或代码协助方式。</div>
            : chatMessages.map(m => <div key={m.id} className={`bubble ${m.role}`}><small>{m.role === "user" ? "你" : "Project Mentor"}</small><p>{m.content || (chatBusy ? "正在生成…" : "")}</p></div>)}
        </div>
        <form className="chat-form" onSubmit={sendChat}>
          <textarea aria-label="对话输入" value={chatInput} onChange={e => setChatInput(e.target.value)} placeholder="描述你的项目进展、问题或想法…" rows={2} />
          <button className="primary" disabled={chatBusy || !chatInput.trim() || !sessionId}>{chatBusy ? "生成中…" : "发送"}</button>
        </form>
      </section>

      {codeOpen && <aside className="panel code-col" aria-label="代码工作区">{renderCodeWorkspace()}</aside>}
    </section>}

    {view === "evidence" && <section className="page-panel">
      <div className="page-head"><div><div className="eyebrow">学习证据与能力画像</div><h2>用真实实践记录成长</h2><p>工程助手生成的代码不会自动记为你的独立学习证据；请按真实完成方式记录。</p></div></div>
      {selected === null || !current ? <div className="empty large">请先创建或选择一个项目。</div> : <>
        <div className="panel growth-panel evidence-panel">
          <div className="section-head"><h3>六领域能力画像</h3><span>{evidence.length} 条证据 · {current.name}</span></div>
          <div className="capability-grid">{capabilities.map(item => <div className="capability-card" key={item.domain}><strong>{domainLabels[item.domain] || item.domain}</strong><b>{item.evidence_count}</b><small>独立完成 {Math.round(item.independent_ratio * 100)}% · 提示完成 {item.hinted_count} · 纠正 AI {item.corrected_ai_count}</small><div className="cap-meter" aria-hidden="true"><span style={{ width: `${Math.round(item.independent_ratio * 100)}%` }} /></div></div>)}</div>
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
          <div className="evidence-list">{evidence.slice(0, 12).map(item => <div className="evidence-row" key={item.id}><span className={`evidence-kind ${item.kind}`}>{item.kind === "independent" ? "独立完成" : item.kind === "hinted" ? "提示下完成" : "纠正 AI"}</span><strong>{domainLabels[item.domain] || item.domain}{item.hint_level ? ` · H${item.hint_level}` : ""}</strong><small>{item.note || "无补充说明"}</small></div>)}{evidence.length === 0 && <p className="hint">完成实际任务后，在这里记录真实学习表现。</p>}</div>
        </div>
      </>}
    </section>}

    {view === "plan" && <section className="page-panel">
      <div className="page-head"><div><div className="eyebrow">学习计划</div><h2>明确下一步要掌握的能力</h2><p>学习目标不等于开发任务：这里记录你希望通过项目实践掌握的能力。</p></div></div>
      {selected === null || !current ? <div className="empty large">请先创建或选择一个项目。</div> : <div className="panel growth-panel goal-panel">
        <div className="section-head"><h3>{current.name} · 学习目标</h3><span>{learningGoals.filter(g => g.status === "active").length} 个进行中</span></div>
        <form className="goal-form" onSubmit={addLearningGoal}>
          <input aria-label="学习目标内容" required maxLength={240} placeholder="下一步想掌握什么？" value={goalTitle} onChange={e => setGoalTitle(e.target.value)} />
          <select aria-label="学习目标能力领域" value={goalDomain} onChange={e => setGoalDomain(e.target.value)}>{domainOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          <button className="primary">添加目标</button>
        </form>
        {learningGoals.map(goal => <div className="goal-row" key={goal.id}><span>{goal.title}<small>{domainLabels[goal.domain] || goal.domain}</small></span><select aria-label={`更新学习目标 ${goal.title} 状态`} value={goal.status} onChange={e => updateGoalStatus(goal.id, e.target.value)}><option value="active">进行中</option><option value="achieved">已达成</option><option value="paused">暂停</option></select></div>)}
        {learningGoals.length === 0 && <p className="hint">还没有学习目标。</p>}
      </div>}
    </section>}

    {view === "review" && <section className="page-panel">
      <div className="page-head"><div><div className="eyebrow">成长复盘</div><h2>回顾真实实践，调整下一步</h2><p>复盘草案只依据任务、学习证据与学习目标生成，经你确认后才会保存。</p></div></div>
      {selected === null || !current ? <div className="empty large">请先创建或选择一个项目。</div> : <>
        <div className="panel growth-panel review-panel">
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
    </section>}

    <footer>Project Mentor · 项目驱动学习 · 自动协作 · 证据驱动成长</footer>
  </main>;
}
