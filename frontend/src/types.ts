export type CodeTreeNode = { name: string; path: string; type: "dir" | "file"; size?: number; children?: CodeTreeNode[] };
export type CodeTree = { configured: boolean; root_name: string; files: CodeTreeNode[]; truncated: boolean; message: string };
export type CodeWorkspaceInfo = { configured: boolean; root_name: string; root_path: string; message: string; saved?: boolean };
export type CodeFile = { path: string; content: string; size: number };
export type CodeProposal = {
  id: number; project_id: number; file_path: string; instruction: string; summary: string; diff: string;
  status: string; is_new: boolean; source: string; apply_result: string;
  created_at: string; applied_at: string | null; reverted_at: string | null;
};
export type CodeChangeItem = {
  id: number; batch_id: number; project_id: number; file_path: string; summary: string;
  action: "modify" | "create" | "delete" | string; proposed_content: string | null; diff: string;
  status: string; is_new: boolean; requires_confirmation: boolean; risk_reason: string;
  apply_result: string; additions: number; deletions: number;
  created_at: string; applied_at: string | null; reverted_at: string | null;
};
export type CodeBatch = {
  id: number; project_id: number; instruction: string; summary: string; risks: string[];
  status: string; source: string; direct_write_enabled: boolean; requires_confirmation: boolean;
  created_at: string; applied_at: string | null; reverted_at: string | null;
  files_count: number; additions: number; deletions: number; items: CodeChangeItem[];
};
export type PendingBatchNotice = {
  kind: "pending" | "applied";
  batch: CodeBatch;
};
