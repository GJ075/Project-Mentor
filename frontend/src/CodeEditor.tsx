import { useEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { openSearchPanel } from "@codemirror/search";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";

function languageFor(path: string) {
  const lower = path.toLowerCase();
  if (lower.endsWith(".py")) return python();
  if (lower.endsWith(".ts") || lower.endsWith(".tsx")) return javascript({ typescript: true, jsx: true });
  if (lower.endsWith(".js") || lower.endsWith(".jsx") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return javascript({ jsx: true });
  }
  if (lower.endsWith(".json")) return json();
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return markdown();
  return [];
}

const editorTheme = EditorView.theme({
  "&": {
    height: "100%",
    backgroundColor: "#ffffff",
    color: "#17211f",
    fontSize: "12.5px",
  },
  ".cm-scroller": {
    overflow: "auto",
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
    lineHeight: "1.6",
  },
  ".cm-gutters": {
    backgroundColor: "#f7f9f8",
    color: "#7b8d89",
    borderRight: "1px solid #e1e8e6",
  },
  ".cm-activeLine": { backgroundColor: "#f2f8f6" },
  ".cm-activeLineGutter": { backgroundColor: "#eaf3f0" },
  ".cm-content": { caretColor: "#0f766e" },
  ".cm-selectionBackground": { backgroundColor: "#cdeae4" },
  "&.cm-focused": { outline: "none" },
  ".cm-search": { fontFamily: "Inter, -apple-system, 'Segoe UI', sans-serif", fontSize: "12px" },
}, { dark: false });

interface CodeEditorProps {
  path: string;
  value: string;
  onChange: (value: string) => void;
  onSelectionChange: (selected: string) => void;
  searchSignal: number;
  readOnly?: boolean;
}

export default function CodeEditor({ path, value, onChange, onSelectionChange, searchSignal, readOnly = false }: CodeEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSelectionRef = useRef(onSelectionChange);
  onChangeRef.current = onChange;
  onSelectionRef.current = onSelectionChange;

  useEffect(() => {
    if (!containerRef.current) return undefined;
    const view = new EditorView({
      parent: containerRef.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          keymap.of([indentWithTab]),
          languageFor(path),
          editorTheme,
          EditorView.editable.of(!readOnly),
          EditorView.updateListener.of(update => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString());
            if (update.selectionSet || update.docChanged) {
              const main = update.state.selection.main;
              onSelectionRef.current(update.state.sliceDoc(main.from, main.to));
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // key by path: switching tabs creates an independent editor while content lives in parent state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
    }
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (view && searchSignal > 0) {
      openSearchPanel(view);
    }
  }, [searchSignal]);

  return <div className="code-editor-host" ref={containerRef} />;
}
