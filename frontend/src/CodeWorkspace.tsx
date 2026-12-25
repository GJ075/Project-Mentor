import { useEffect, useMemo, useState } from "react";
import CodeEditor from "./CodeEditor";
import DiffView from "./DiffView";
import { Icon } from "./icons";
import { request } from "./api";
import type { CodeTree, CodeTreeNode, CodeProposal, CodeBatch, CodeChangeItem } from "./types";

export type FileState = { content: string; savedContent: string; loading?: boolean; error?: string };

interface CodeWorkspaceProps {
  codeTree: CodeTree | null;
  directWriteEnabled: boolean;
  onToggleDirectWrite: (enabled: boolean) => void;
  tabs: string[];
  activeTab: string | null;
  fileStates: Record<string, FileState>;
  onOpenFile: (path: string) => void;
  onCloseTab: (path: string) => void;
  onSelectTab: (path: string) => void;
  onEditFile: (path: string, content: string) => void;
  onSaveActive: () => void;
  onSelectionChange: (selected: string) => void;
  onRefreshTree: () => void;
  busy: boolean;
  notice: string;
  batches: CodeBatch[];
  reviewBatch: CodeBatch | null;
  onOpenBatch: (batch: CodeBatch) => void;
  onCloseReview: () => void;
  onApplyBatch: (batchId: number) => void;
  onRejectBatch: (batchId: number) => void;
  onUndoBatch: (batchId: number) => void;
  manualProposals: CodeProposal[];
  onUndoManual: (proposal: CodeProposal) => void;
}

const ACTION_LABELS: Record<string, string> = { modify: "修改", create: "新建", delete: "删除" };

function filterTree(nodes: CodeTreeNode[], query: string): CodeTreeNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;
  const out: CodeTreeNode[] = [];
  for (const node of nodes) {
    if (node.type === "file") {
      if (node.name.toLowerCase().includes(q) || node.path.toLowerCase().includes(q)) out.push(node);
    } else {
      const children = filterTree(node.children || [], query);
      if (children.length > 0 || node.name.toLowerCase().includes(q) || node.path.toLowerCase().includes(q)) {
        out.push({ ...node, children });
      }
    }
  }
  return out;
}

export default function CodeWorkspace(props: CodeWorkspaceProps) {
  const {
    codeTree, directWriteEnabled, onToggleDirectWrite, tabs, activeTab, fileStates,
    onOpenFile, onCloseTab, onSelectTab, onEditFile, onSaveActive, onSelectionChange, onRefreshTree,
    busy, notice, batches, reviewBatch, onOpenBatch, onCloseReview, onApplyBatch, onRejectBatch, onUndoBatch,
    manualProposals, onUndoManual,
  } = props;

  const [treeCollapsed, setTreeCollapsed] = useState<boolean>(() => window.localStorage.getItem("pm12_tree_collapsed") === "true");
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const [treeFilter, setTreeFilter] = useState("");
  const [codeSearch, setCodeSearch] = useState("");
  const [searchResults, setSearchResults] = useState<Array<{ path: string; line: number; text: string }>>([]);
  const [searching, setSearching] = useState(false);
  const [findSignal, setFindSignal] = useState(0);
  const [expandedItems, setExpandedItems] = useState<Set<number>>(new Set());
  const [copiedId, setCopiedId] = useState<number | null>(null);

  useEffect(() => {
    if (reviewBatch) {
      const first = reviewBatch.items[0]?.id;
      setExpandedItems(new Set(first ? [first] : []));
      setCopiedId(null);
    }
  }, [reviewBatch?.id]);

  const visibleTree = useMemo(() => filterTree(codeTree?.files || [], treeFilter), [codeTree, treeFilter]);
  const activeState = activeTab ? fileStates[activeTab] : undefined;
  const dirty = !!activeState && activeState.content !== activeState.savedContent;
  const pendingCount = batches.filter(item => item.status === "pending").length;
  const appliedRecent = batches.filter(item => item.status === "applied").slice(0, 4);
  const activeManualApplied = activeTab
    ? manualProposals.find(item => item.file_path === activeTab && item.status === "applied")
    : undefined;

  function toggleTreeCollapse() {
    setTreeCollapsed(old => {
      const next = !old;
      window.localStorage.setItem("pm12_tree_collapsed", String(next));
      return next;
    });
  }

  function toggleFolder(path: string) {
    setCollapsedFolders(old => {
      const next = new Set(old);
      if (next.has(path)) next.delete(path); else next.add(path);
      return next;
    });
  }

  async function submitCodeSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!codeSearch.trim()) { setSearchResults([]); return; }
    setSearching(true);
    try {
      const result = await request<{ query: string; results: Array<{ path: string; line: number; text: string }> }>(
        `/api/code/search?q=${encodeURIComponent(codeSearch.trim())}`
      );
      setSearchResults(result.results);
    } catch {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  }

  function toggleItem(id: number) {
    setExpandedItems(old => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function expandAll(batch: CodeBatch) {
    setExpandedItems(new Set(batch.items.map(item => item.id)));
  }

  async function copyCode(item: CodeChangeItem) {
    if (!item.proposed_content) return;
    try {
      await navigator.clipboard.writeText(item.proposed_content);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      setCopiedId(null);
    }
  }

  function renderTreeNodes(nodes: CodeTreeNode[], depth: number) {
    return nodes.map(node => {
      const collapsed = collapsedFolders.has(node.path);
      if (node.type === "dir") {
        return <div className="tree-group" key={node.path}>
          <div className="tree-row dir" style={{ paddingLeft: `${6 + depth * 12}px` }}>
            <button type="button" className="tree-toggle" onClick={() => toggleFolder(node.path)} aria-label={collapsed ? `展开文件夹 ${node.name}` : `折叠文件夹 ${node.name}`}>
              <Icon name={collapsed ? "chevronRight" : "chevronDown"} size={13} />
            </button>
            <button type="button" className="tree-name dir-name" onClick={() => toggleFolder(node.path)}>
              <Icon name="folder" size={14} /><span>{node.name}</span>
            </button>
          </div>
          {!collapsed && <div className="tree-children">{renderTreeNodes(node.children || [], depth + 1)}</div>}
        </div>;
      }
      return <button
        type="button"
        key={node.path}
        className={`tree-row file ${activeTab === node.path ? "active" : ""}`}
        style={{ paddingLeft: `${22 + depth * 12}px` }}
        onClick={() => onOpenFile(node.path)}
        title={node.path}
      >
        <Icon name="file" size={14} />
        <span className="tree-name">{node.name}</span>
        {tabs.includes(node.path) && fileStates[node.path] && fileStates[node.path].content !== fileStates[node.path].savedContent && <span className="dirty-dot" aria-label="有未保存修改" />}
      </button>;
    });
  }

  return <div className={`code-workspace ${treeCollapsed ? "tree-collapsed" : ""}`}>
    <div className="code-topbar">
      <div className="code-root">
        <Icon name="code" size={15} />
        <span>{codeTree?.configured ? codeTree.root_name : "代码工作区"}</span>
      </div>
      <div className="code-topbar-actions">
        <label className={`direct-toggle ${directWriteEnabled ? "on" : ""}`} title="开启后，普通 AI 代码修改会在授权目录内直接写入；删除、大范围重构、批量修改等高风险操作仍需确认">
          <input
            type="checkbox"
            checked={directWriteEnabled}
            onChange={e => onToggleDirectWrite(e.target.checked)}
          />
          <span>AI 直接修改</span>
        </label>
        <button type="button" className="icon-btn" onClick={onRefreshTree} title="刷新文件树" aria-label="刷新文件树"><Icon name="undo" size={15} /></button>
        <button type="button" className="icon-btn" onClick={toggleTreeCollapse} title={treeCollapsed ? "展开文件树" : "收起文件树"} aria-label={treeCollapsed ? "展开文件树" : "收起文件树"}>
          <Icon name={treeCollapsed ? "chevronRight" : "chevronLeft"} size={15} />
        </button>
      </div>
    </div>

    <div className="code-main">
      {!treeCollapsed && <aside className="code-tree" aria-label="项目文件">
        <div className="tree-search">
          <form onSubmit={submitCodeSearch}>
            <div className="tree-search-row">
              <Icon name="search" size={13} />
              <input
                aria-label="搜索项目代码"
                placeholder="搜索文件 / 代码…"
                value={codeSearch}
                onChange={e => setCodeSearch(e.target.value)}
              />
              <button type="submit" className="icon-btn small" disabled={searching} aria-label="执行代码搜索"><Icon name="search" size={13} /></button>
            </div>
          </form>
          <input
            className="tree-filter"
            aria-label="过滤文件树"
            placeholder="过滤文件树…"
            value={treeFilter}
            onChange={e => setTreeFilter(e.target.value)}
          />
        </div>
        {searchResults.length > 0 && <div className="tree-results">
          <div className="tree-results-head"><span>{searchResults.length} 条结果</span><button className="link-btn" type="button" onClick={() => setSearchResults([])}>清除</button></div>
          {searchResults.slice(0, 20).map((item, i) => <button type="button" key={`${item.path}-${item.line}-${i}`} className="search-hit" onClick={() => { onOpenFile(item.path); }}>
            <strong>{item.path}:{item.line}</strong><small>{item.text}</small>
          </button>)}
        </div>}
        <div className="tree-list">
          {!codeTree ? <p className="tree-empty">正在读取授权目录…</p>
            : !codeTree.configured ? <div className="tree-empty">{codeTree.message || "尚未配置授权代码目录"}</div>
            : visibleTree.length === 0 ? <p className="tree-empty">没有匹配的文件</p>
            : renderTreeNodes(visibleTree, 0)}
          {codeTree?.truncated && <p className="tree-empty">文件较多，仅显示前 500 项</p>}
        </div>
      </aside>}

      <section className="code-editor-area">
        <div className="tab-bar" role={tabs.length === 0 ? "group" : "tablist"} aria-label="打开的文件">
          {tabs.length === 0 ? <span className="tabs-empty">未打开文件</span> : tabs.map(path => {
            const state = fileStates[path];
            const isDirty = !!state && state.content !== state.savedContent;
            const name = path.split("/").pop() || path;
            return <div key={path} className={`editor-tab ${activeTab === path ? "active" : ""}`} role="tab" aria-selected={activeTab === path}>
              <button type="button" className="tab-label" onClick={() => onSelectTab(path)} title={path}>
                <Icon name="file" size={13} />
                <span>{name}</span>
                {isDirty && <span className="dirty-dot" aria-label="有未保存修改" />}
              </button>
              <button type="button" className="tab-close" aria-label={`关闭 ${name}`} onClick={() => onCloseTab(path)}><Icon name="close" size={12} /></button>
            </div>;
          })}
        </div>
        <div className="editor-toolbar">
          <div className="editor-path" title={activeTab || ""}>
            {activeTab ? <><span>{activeTab}</span>{dirty && <em>未保存</em>}</> : <span>从左侧文件树打开一个文件</span>}
          </div>
          <div className="editor-actions">
            <button type="button" className="tool-btn" onClick={() => setFindSignal(v => v + 1)} disabled={!activeTab} title="在文件中查找 (Ctrl+F)"><Icon name="search" size={13} />查找</button>
            <button type="button" className="tool-btn" onClick={onSaveActive} disabled={!activeTab || !dirty || busy} title="保存当前文件 (Ctrl+S)"><Icon name="save" size={13} />保存</button>
            {activeManualApplied && <button type="button" className="tool-btn" onClick={() => onUndoManual(activeManualApplied)} disabled={busy} title="撤销该文件最近一次手动保存"><Icon name="undo" size={13} />撤销保存</button>}
          </div>
        </div>
        <div className="editor-body">
          {!activeTab ? <div className="editor-empty">
            {!codeTree?.configured ? <p>{codeTree?.message || "尚未配置授权代码目录，请在左侧「设置」或欢迎页配置本地项目工作目录。"}</p>
              : <><p>从左侧文件树选择文件开始查看或编辑。</p><p className="muted">所有 AI 分析与修改需求请在中间对话区提出；AI 修改必须确认（或开启直接修改）后才会写入。</p></>}
          </div>
          : activeState?.loading ? <div className="editor-empty">正在读取文件…</div>
            : activeState?.error ? <div className="editor-empty error-text">{activeState.error}</div>
            : <CodeEditor
                key={activeTab}
                path={activeTab}
                value={activeState?.content ?? ""}
                onChange={value => onEditFile(activeTab, value)}
                onSelectionChange={onSelectionChange}
                searchSignal={findSignal}
              />}
        </div>
        {notice && <div className="code-notice" role="status">{notice}</div>}
        {(batches.length > 0 || manualProposals.length > 0) && <details className="change-history">
          <summary>修改记录（{batches.length + manualProposals.length}）</summary>
          <div className="change-history-body">
            {batches.slice(0, 8).map(batch => <button type="button" key={`b-${batch.id}`} className={`history-row batch ${reviewBatch?.id === batch.id ? "active" : ""}`} onClick={() => onOpenBatch(batch)}>
              <span className="history-title">{batch.summary || batch.instruction || "AI 修改方案"}</span>
              <span className={`status-chip ${batch.status}`}>{batch.status === "pending" ? "待确认" : batch.status === "applied" ? "已应用" : batch.status === "rejected" ? "已拒绝" : "已撤销"}</span>
              <small>{batch.files_count} 个文件 · +{batch.additions} -{batch.deletions}</small>
            </button>)}
            {manualProposals.slice(0, 6).map(item => <div key={`m-${item.id}`} className="history-row manual">
              <span className="history-title">{item.file_path}</span>
              <span className={`status-chip ${item.status}`}>{item.status === "applied" ? "已保存" : item.status === "reverted" ? "已撤销" : item.status}</span>
              {item.status === "applied" && <button type="button" className="link-btn" disabled={busy} onClick={() => onUndoManual(item)}>撤销</button>}
            </div>)}
          </div>
        </details>}
      </section>
    </div>

    {reviewBatch && <aside className="proposal-drawer" aria-label="AI 修改方案">
      <div className="drawer-head">
        <div>
          <strong>{reviewBatch.status === "applied" ? "AI 修改结果" : "AI 修改方案"}</strong>
          <span className={`status-chip ${reviewBatch.status}`}>
            {reviewBatch.status === "pending" ? (reviewBatch.requires_confirmation ? "待确认 · 含高风险" : "待确认")
              : reviewBatch.status === "applied" ? "已应用" : reviewBatch.status === "rejected" ? "已拒绝" : "已撤销"}
          </span>
        </div>
        <button type="button" className="icon-btn" onClick={onCloseReview} aria-label="关闭修改方案"><Icon name="close" size={15} /></button>
      </div>
      <div className="drawer-body">
        <div className="drawer-summary">
          <p className="drawer-purpose">{reviewBatch.summary || "AI 代码修改"}</p>
          <p className="drawer-instruction">用户请求：{reviewBatch.instruction}</p>
          <div className="drawer-stats">
            <span>{reviewBatch.files_count} 个文件</span>
            <span className="stat-add">+{reviewBatch.additions} 新增行</span>
            <span className="stat-del">-{reviewBatch.deletions} 删除行</span>
          </div>
          {reviewBatch.risks.length > 0 && <div className="drawer-risks">
            <strong><Icon name="alert" size={13} />风险与注意事项</strong>
            <ul>{reviewBatch.risks.map((risk, i) => <li key={i}>{risk}</li>)}</ul>
          </div>}
          <div className="drawer-expand">
            <button type="button" className="link-btn" onClick={() => expandAll(reviewBatch)}>全部展开</button>
            <button type="button" className="link-btn" onClick={() => setExpandedItems(new Set())}>全部折叠</button>
          </div>
        </div>
        <div className="drawer-items">
          {reviewBatch.items.map(item => {
            const expanded = expandedItems.has(item.id);
            return <div className={`drawer-item ${expanded ? "expanded" : ""}`} key={item.id}>
              <button type="button" className="drawer-item-head" onClick={() => toggleItem(item.id)} aria-expanded={expanded}>
                <Icon name={expanded ? "chevronDown" : "chevronRight"} size={14} />
                <span className={`action-chip ${item.action}`}>{ACTION_LABELS[item.action] || item.action}</span>
                <span className="drawer-file-path" title={item.file_path}>{item.file_path}</span>
                <span className="drawer-item-stats"><em className="stat-add">+{item.additions}</em><em className="stat-del">-{item.deletions}</em></span>
                {item.requires_confirmation && <span className="risk-chip">需确认</span>}
              </button>
              {expanded && <div className="drawer-item-body">
                {item.summary && <p className="item-summary">{item.summary}</p>}
                {item.risk_reason && <p className="item-risk">{item.risk_reason}</p>}
                {item.action === "delete" && <p className="item-delete-note">此操作将删除该文件（应用后仍可撤销）。</p>}
                {item.proposed_content && <div className="item-code-block">
                  <div className="item-code-head"><span>生成的代码</span><button type="button" className="link-btn" onClick={() => copyCode(item)}><Icon name="copy" size={12} />{copiedId === item.id ? "已复制" : "复制代码"}</button></div>
                  <pre className="proposed-code" tabIndex={0}>{item.proposed_content}</pre>
                </div>}
                <div className="item-diff-block">
                  <div className="item-code-head"><span>修改前后 Diff</span></div>
                  <DiffView diff={item.diff} />
                </div>
              </div>}
            </div>;
          })}
        </div>
      </div>
      <div className="drawer-footer">
        {reviewBatch.status === "pending" && <>
          <p className="drawer-hint">未确认前不会写入文件；你也可以只参考方案自己编写。</p>
          <div className="drawer-actions">
            <button type="button" className="primary" disabled={busy} onClick={() => onApplyBatch(reviewBatch.id)}><Icon name="check" size={14} />确认应用全部</button>
            <button type="button" className="secondary-btn" disabled={busy} onClick={() => onRejectBatch(reviewBatch.id)}>拒绝方案</button>
          </div>
        </>}
        {reviewBatch.status === "applied" && <>
          <p className="drawer-hint">{reviewBatch.direct_write_enabled ? "已在授权范围内直接写入真实文件。" : "已应用到真实文件。"}如需还原可撤销此次修改。</p>
          <div className="drawer-actions">
            <button type="button" className="secondary-btn" disabled={busy} onClick={() => onUndoBatch(reviewBatch.id)}><Icon name="undo" size={14} />撤销此次修改</button>
          </div>
        </>}
        {reviewBatch.status === "reverted" && <p className="drawer-hint">已撤销并恢复修改前内容。</p>}
        {reviewBatch.status === "rejected" && <p className="drawer-hint">已拒绝该方案，未修改任何文件。</p>}
      </div>
    </aside>}
  </div>;
}
