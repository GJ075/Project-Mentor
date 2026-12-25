interface DiffViewProps {
  diff: string;
}

type DiffLine = { kind: "add" | "del" | "hunk" | "file" | "context"; text: string };

export function parseUnifiedDiff(diff: string): DiffLine[] {
  const lines: DiffLine[] = [];
  for (const raw of (diff || "").split("\n")) {
    if (raw.startsWith("+++") || raw.startsWith("---")) {
      lines.push({ kind: "file", text: raw });
    } else if (raw.startsWith("@@")) {
      lines.push({ kind: "hunk", text: raw });
    } else if (raw.startsWith("+")) {
      lines.push({ kind: "add", text: raw });
    } else if (raw.startsWith("-")) {
      lines.push({ kind: "del", text: raw });
    } else {
      lines.push({ kind: "context", text: raw });
    }
  }
  if (lines.length > 0 && lines[lines.length - 1].text === "") lines.pop();
  return lines;
}

export function diffStats(diff: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const line of parseUnifiedDiff(diff)) {
    if (line.kind === "add") additions += 1;
    if (line.kind === "del") deletions += 1;
  }
  return { additions, deletions };
}

export default function DiffView({ diff }: DiffViewProps) {
  const lines = parseUnifiedDiff(diff);
  if (lines.length === 0) {
    return <div className="diff-empty">（没有差异）</div>;
  }
  return <pre className="diff-view" aria-label="修改前后差异" tabIndex={0}>
    {lines.map((line, index) => <span key={index} className={`diff-line ${line.kind}`}>{line.text || " "}{"\n"}</span>)}
  </pre>;
}
