import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { Markdown } from "tiptap-markdown";
import { CheckSquare, Clock, Heading2, List, Minus } from "lucide-react";
import { bridge } from "@/bridge/client";
import { formatClock } from "@/lib/format";
import { useTalaStore } from "@/store/useTalaStore";

interface SlashCommandItem {
  id: string;
  label: string;
  hint: string;
  keywords: string[];
  icon: React.ReactNode;
}

interface SlashMenuState {
  open: boolean;
  from: number;
  to: number;
  query: string;
  selectedIndex: number;
  top: number;
  left: number;
}

interface NotebookEditorProps {
  sessionId: string;
  docKey?: string;
  value: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
  editable?: boolean;
  className?: string;
  autoFocus?: boolean;
}

const SLASH_ITEMS: SlashCommandItem[] = [
  {
    id: "heading",
    label: "Heading",
    hint: "Section title",
    keywords: ["h1", "h2", "title", "heading", "section"],
    icon: <Heading2 className="h-3.5 w-3.5" />,
  },
  {
    id: "bullet",
    label: "Bullet list",
    hint: "Simple bullets",
    keywords: ["list", "bullet", "ul", "dots"],
    icon: <List className="h-3.5 w-3.5" />,
  },
  {
    id: "checklist",
    label: "Checklist",
    hint: "Action items",
    keywords: ["todo", "task", "check", "checklist", "action"],
    icon: <CheckSquare className="h-3.5 w-3.5" />,
  },
  {
    id: "timestamp",
    label: "Timestamp",
    hint: "Current time",
    keywords: ["time", "timestamp", "clock", "now"],
    icon: <Clock className="h-3.5 w-3.5" />,
  },
  {
    id: "divider",
    label: "Divider",
    hint: "Horizontal line",
    keywords: ["hr", "line", "divider", "rule", "sep"],
    icon: <Minus className="h-3.5 w-3.5" />,
  },
];

function getEditorMarkdown(editor: Editor): string {
  const storage = editor.storage as { markdown?: { getMarkdown?: () => string } };
  return storage.markdown?.getMarkdown?.() ?? editor.getText();
}

function getElapsedTimestamp(live: { active: boolean; sessionId: string; started?: string }, sessionId: string): string {
  if (live.active && live.sessionId === sessionId && live.started) {
    const startMs = Date.parse(live.started);
    if (Number.isFinite(startMs)) {
      const elapsed = Math.max(0, (Date.now() - startMs) / 1000);
      return `[${formatClock(elapsed)}] `;
    }
  }
  return "[00:00] ";
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const CLOSED_MENU: SlashMenuState = {
  open: false,
  from: 0,
  to: 0,
  query: "",
  selectedIndex: 0,
  top: 0,
  left: 0,
};

export function NotebookEditor({
  sessionId,
  docKey,
  value,
  onChange,
  placeholder = "Write notes…",
  editable = true,
  className = "",
  autoFocus = false,
}: NotebookEditorProps) {
  const effectiveDocKey = docKey ?? sessionId;
  const live = useTalaStore((s) => s.live);
  const liveRef = useRef(live);
  const sessionIdRef = useRef(sessionId);
  const onChangeRef = useRef(onChange);
  const lastEmittedRef = useRef(value);
  const lastSyncedSessionRef = useRef(effectiveDocKey);
  const containerRef = useRef<HTMLDivElement>(null);

  const [slashMenu, setSlashMenu] = useState<SlashMenuState>(CLOSED_MENU);
  const slashMenuRef = useRef<SlashMenuState>(CLOSED_MENU);

  useEffect(() => {
    liveRef.current = live;
  }, [live]);

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    slashMenuRef.current = slashMenu;
  }, [slashMenu]);

  const filteredItems = useMemo(() => {
    const q = slashMenu.query.trim().toLowerCase();
    if (!q) return SLASH_ITEMS;
    return SLASH_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.some((kw) => kw.includes(q)),
    );
  }, [slashMenu.query]);

  const filteredItemsRef = useRef(filteredItems);
  useEffect(() => {
    filteredItemsRef.current = filteredItems;
  }, [filteredItems]);

  const runSlashCommand = useCallback((editor: Editor, item: SlashCommandItem) => {
    const menu = slashMenuRef.current;
    const chain = editor.chain().focus().deleteRange({ from: menu.from, to: menu.to });
    switch (item.id) {
      case "heading":
        chain.toggleHeading({ level: 2 }).run();
        break;
      case "bullet":
        chain.toggleBulletList().run();
        break;
      case "checklist":
        chain.toggleTaskList().run();
        break;
      case "timestamp": {
        const stamp = getElapsedTimestamp(liveRef.current, sessionIdRef.current);
        chain.insertContent(stamp).run();
        break;
      }
      case "divider":
        chain.setHorizontalRule().run();
        break;
    }
    setSlashMenu(CLOSED_MENU);
  }, []);

  const updateSlashDetection = useCallback((editor: Editor) => {
    const { state, view } = editor;
    const { selection } = state;
    if (!selection.empty) {
      if (slashMenuRef.current.open) setSlashMenu(CLOSED_MENU);
      return;
    }

    const $from = selection.$from;
    const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\0");
    // Match `/` at start of block or immediately after whitespace, with no spaces after `/`
    const match = /(^|\s)\/([^\s/]*)$/.exec(textBefore);
    if (!match) {
      if (slashMenuRef.current.open) setSlashMenu(CLOSED_MENU);
      return;
    }

    const slashOffset = match[0].indexOf("/");
    const query = match[2] || "";
    const from = selection.from - (match[0].length - slashOffset);
    const to = selection.from;

    let top = 28;
    let left = 0;
    const container = containerRef.current;
    if (container) {
      const coords = view.coordsAtPos(from);
      const rect = container.getBoundingClientRect();
      top = coords.bottom - rect.top + 6;
      left = Math.max(0, Math.min(coords.left - rect.left, Math.max(0, rect.width - 210)));
    }

    setSlashMenu((prev) => ({
      open: true,
      from,
      to,
      query,
      selectedIndex: prev.query === query ? Math.min(prev.selectedIndex, Math.max(0, SLASH_ITEMS.length - 1)) : 0,
      top,
      left,
    }));
  }, []);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      TaskList,
      TaskItem.configure({
        nested: true,
      }),
      Link.configure({
        openOnClick: false,
        autolink: true,
      }),
      Placeholder.configure({
        placeholder,
      }),
      Markdown.configure({
        html: false,
        tightLists: true,
        bulletListMarker: "-",
        transformPastedText: true,
        transformCopiedText: true,
      }),
    ],
    content: value || "",
    editable,
    autofocus: autoFocus ? "end" : false,
    editorProps: {
      attributes: {
        class: "tala-prose min-h-[240px] focus:outline-none",
        spellcheck: "true",
      },
      handleKeyDown: (_view, event) => {
        const menu = slashMenuRef.current;
        const items = filteredItemsRef.current;

        if (menu.open && items.length > 0) {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setSlashMenu((prev) => ({
              ...prev,
              selectedIndex: (prev.selectedIndex + 1) % items.length,
            }));
            return true;
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            setSlashMenu((prev) => ({
              ...prev,
              selectedIndex: (prev.selectedIndex - 1 + items.length) % items.length,
            }));
            return true;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            const chosen = items[Math.min(menu.selectedIndex, items.length - 1)];
            if (chosen && editor) {
              runSlashCommand(editor, chosen);
            }
            return true;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            setSlashMenu(CLOSED_MENU);
            return true;
          }
        }

        // Insert live recording timestamp with ⌘T
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "t" && !event.shiftKey) {
          const currentLive = liveRef.current;
          if (currentLive.active && currentLive.sessionId === sessionIdRef.current && editor) {
            event.preventDefault();
            const stamp = getElapsedTimestamp(currentLive, sessionIdRef.current);
            editor.chain().focus().insertContent(stamp).run();
            return true;
          }
        }

        // Tab / Shift+Tab indentation inside bullet/ordered/task lists
        if (event.key === "Tab" && editor) {
          if (editor.isActive("taskItem")) {
            event.preventDefault();
            if (event.shiftKey) {
              editor.chain().focus().liftListItem("taskItem").run();
            } else {
              editor.chain().focus().sinkListItem("taskItem").run();
            }
            return true;
          }
          if (editor.isActive("listItem")) {
            event.preventDefault();
            if (event.shiftKey) {
              editor.chain().focus().liftListItem("listItem").run();
            } else {
              editor.chain().focus().sinkListItem("listItem").run();
            }
            return true;
          }
        }

        return false;
      },
      handleDOMEvents: {
        click: (_view, event) => {
          const target = event.target as HTMLElement | null;
          const anchor = target?.closest("a");
          if (anchor) {
            const href = anchor.getAttribute("href") || "";
            if (isSafeHttpUrl(href)) {
              event.preventDefault();
              void bridge.rpc("openSignIn", { url: href, browser: "other" });
              return true;
            }
          }
          return false;
        },
      },
    },
    onUpdate: ({ editor: instance }) => {
      const md = getEditorMarkdown(instance);
      lastEmittedRef.current = md;
      onChangeRef.current(md);
      updateSlashDetection(instance);
    },
    onSelectionUpdate: ({ editor: instance }) => {
      updateSlashDetection(instance);
    },
    onBlur: () => {
      setSlashMenu(CLOSED_MENU);
    },
  });

  // Update editable flag if changed
  useEffect(() => {
    if (editor && editor.isEditable !== editable) {
      editor.setEditable(editable);
    }
  }, [editor, editable]);

  // Sync content when switching sessions/docs or when external saved value changes while blurred
  useEffect(() => {
    if (!editor) return;
    if (lastSyncedSessionRef.current !== effectiveDocKey) {
      lastSyncedSessionRef.current = effectiveDocKey;
      lastEmittedRef.current = value;
      editor.commands.setContent(value || "", false);
      setSlashMenu(CLOSED_MENU);
      return;
    }
    if (!editor.isFocused && value !== lastEmittedRef.current) {
      lastEmittedRef.current = value;
      editor.commands.setContent(value || "", false);
    }
  }, [editor, effectiveDocKey, value]);

  // Dismiss slash menu on outside pointerdown
  useEffect(() => {
    if (!slashMenu.open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setSlashMenu(CLOSED_MENU);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [slashMenu.open]);

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      <EditorContent editor={editor} />

      {slashMenu.open && filteredItems.length > 0 && editor && (
        <div
          role="listbox"
          aria-label="Insert block"
          style={{ top: slashMenu.top, left: slashMenu.left }}
          className="absolute z-40 w-[184px] tala-panel rounded-[10px] shadow-[var(--shadow-md)] p-1"
        >
          {filteredItems.map((item, idx) => {
            const active = idx === Math.min(slashMenu.selectedIndex, filteredItems.length - 1);
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={active}
                onMouseDown={(e) => {
                  // Prevent editor blur before command executes
                  e.preventDefault();
                  runSlashCommand(editor, item);
                }}
                onMouseEnter={() =>
                  setSlashMenu((prev) => ({ ...prev, selectedIndex: idx }))
                }
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[7px] text-left transition-colors cursor-pointer ${
                  active
                    ? "bg-[var(--accent-soft)] text-[var(--ink)]"
                    : "text-[var(--ink-secondary)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
                }`}
              >
                <span className={active ? "text-[var(--accent)]" : "text-[var(--ink-muted)]"}>
                  {item.icon}
                </span>
                <span className="text-[12.5px] font-medium">{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
