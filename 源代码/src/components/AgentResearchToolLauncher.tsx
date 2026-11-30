import { Atom, BookOpen, Bookmark, Globe, PanelRightClose } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { AgentToolKind } from "../lib/agentResearchWorkspace";

type Props = {
  open: boolean;
  workspaceOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (tool: AgentToolKind) => void;
  onCloseWorkspace: () => void;
};

/** Lightweight launcher only: selecting a tool delegates to the existing workspace. */
export function AgentResearchToolLauncher({ open, workspaceOpen, onOpenChange, onSelect, onCloseWorkspace }: Props) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const initialItem = useRef(0);
  const [placement, setPlacement] = useState<CSSProperties>();
  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
  const close = (restoreFocus: boolean) => {
    onOpenChange(false);
    if (restoreFocus) triggerRef.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const root = rootRef.current;
      const menu = menuRef.current;
      if (!root || !menu) return;
      const anchor = root.getBoundingClientRect();
      const bounds = root.closest(".agent-dual-page")?.getBoundingClientRect();
      const leftEdge = Math.max(12, (bounds?.left ?? 0) + 8);
      const rightEdge = Math.min(window.innerWidth - 12, (bounds?.right ?? window.innerWidth) - 8);
      const topEdge = Math.max(12, (bounds?.top ?? 0) + 8);
      const bottomEdge = Math.min(window.innerHeight - 12, (bounds?.bottom ?? window.innerHeight) - 8);
      const maxHeight = Math.max(48, bottomEdge - topEdge);
      const maxWidth = Math.max(0, rightEdge - leftEdge);
      // Measure the current items, not the previous opening's width or viewport cap.
      menu.style.width = "max-content";
      menu.style.maxWidth = `${maxWidth}px`;
      menu.style.maxHeight = `${maxHeight}px`;
      const { width, height } = menu.getBoundingClientRect();
      const above = anchor.top - height - 8;
      const below = anchor.bottom + 8;
      const preferred = above >= topEdge || anchor.top - topEdge > bottomEdge - anchor.bottom ? above : below;
      setPlacement({
        bottom: "auto",
        left: Math.max(leftEdge, Math.min(anchor.left, rightEdge - width)) - anchor.left,
        top: Math.max(topEdge, Math.min(preferred, bottomEdge - height)) - anchor.top,
        width: "max-content",
        maxWidth,
        maxHeight,
      });
    };
    position();
    const choices = items();
    choices[initialItem.current < 0 ? choices.length - 1 : initialItem.current]?.focus();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    const surface = rootRef.current?.closest(".agent-dual-page");
    const geometrySettled = (event: Event) => {
      if (event.target instanceof Element && event.target.contains(rootRef.current)) position();
    };
    surface?.addEventListener("transitionend", geometrySettled);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      surface?.removeEventListener("transitionend", geometrySettled);
    };
  }, [open, workspaceOpen]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) onOpenChange(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      onOpenChange(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", escape, true);
    };
  }, [open, onOpenChange]);

  return <div ref={rootRef} className="agent-tool-launcher" onBlur={(event) => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) onOpenChange(false);
  }}>
    <button ref={triggerRef} type="button" title="研究工具" aria-label="研究工具"
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => { initialItem.current = 0; onOpenChange(!open); }}
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        initialItem.current = event.key === "ArrowUp" ? -1 : 0;
        if (open) {
          const choices = items();
          choices[initialItem.current < 0 ? choices.length - 1 : 0]?.focus();
        } else onOpenChange(true);
      }}><BookOpen size={15} aria-hidden="true" /></button>
    {open && <div ref={menuRef} id={id} className="agent-tool-launcher__menu" role="menu" aria-label="选择研究工具"
      style={placement} onKeyDown={(event) => {
        if (event.key === "Tab") { close(true); return; }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const choices = items();
        const index = choices.findIndex((item) => item === document.activeElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
        choices[next]?.focus();
      }}>
      <button type="button" role="menuitem" title="浏览热点、论文与研究证据"
        aria-labelledby={`${id}-hotspots-label`} aria-describedby={`${id}-hotspots-description`}
        onClick={() => { close(true); onSelect("hotspots"); }}>
        <Atom size={14} aria-hidden="true" />
        <span><strong id={`${id}-hotspots-label`}>热点工具</strong><small id={`${id}-hotspots-description`}>浏览热点、论文与研究证据</small></span>
      </button>
      <button type="button" role="menuitem" title="阅读论文摘要与已有全文"
        aria-labelledby={`${id}-reader-label`} aria-describedby={`${id}-reader-description`}
        onClick={() => { close(true); onSelect("reader"); }}>
        <BookOpen size={14} aria-hidden="true" />
        <span><strong id={`${id}-reader-label`}>阅读工具</strong><small id={`${id}-reader-description`}>阅读论文摘要与已有全文</small></span>
      </button>
      <button type="button" role="menuitem" title="查找已保存原文并返回出处"
        aria-labelledby={`${id}-evidence-label`} aria-describedby={`${id}-evidence-description`}
        onClick={() => { close(true); onSelect("evidence"); }}>
        <Bookmark size={14} aria-hidden="true" />
        <span><strong id={`${id}-evidence-label`}>证据工具</strong><small id={`${id}-evidence-description`}>查找已保存原文并返回出处</small></span>
      </button>
      <button type="button" role="menuitem" title="在主对话检索并分析武大题录与摘要"
        onClick={() => { close(true); onSelect("institution"); }}>
        <Globe size={14} aria-hidden="true" /><span><strong>武大在线资源</strong><small>对话检索与摘要引用</small></span>
      </button>
      {workspaceOpen && <button type="button" role="menuitem" className="agent-tool-launcher__close"
        onClick={() => { close(true); onCloseWorkspace(); }}>
        <PanelRightClose size={12} aria-hidden="true" /><span>收起工具工作区</span>
      </button>}
    </div>}
  </div>;
}
