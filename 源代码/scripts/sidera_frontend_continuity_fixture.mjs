import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import React from "react";
import ts from "typescript";

const require = createRequire(import.meta.url);
export const read = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");
export const plain = (value) => JSON.parse(JSON.stringify(value));
export const deferred = () => { let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
export const settle = async () => { for (let i = 0; i < 100; i++) await Promise.resolve(); };
export function compile(source, values = {}, imports = {}) {
  const module = { exports: {} };
  const context = vm.createContext({ crypto: webcrypto, TextEncoder, structuredClone, AbortController,
    DOMException, setTimeout, clearTimeout, ...values, module, exports: module.exports,
    require: (name) => name in imports ? imports[name] : require(name) });
  vm.runInContext(ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText, context);
  return { api: module.exports, context };
}
export function find(source, predicate) {
  const tree = ts.createSourceFile("production.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let node;
  function visit(value) { if (!node && predicate(value, tree)) node = value; ts.forEachChild(value, visit); }
  visit(tree); assert.ok(node, "production node exists"); return { node, tree };
}
export function elementWhere(element, predicate) {
  let found;
  function visit(value) {
    if (!React.isValidElement(value)) return;
    if (predicate(value)) found = value;
    React.Children.forEach(value.props.children, visit);
  }
  visit(element); return found;
}
export function hooks() {
  let cursor = 0; const slots = [], pending = [];
  const react = { ...React,
    useRef(value) { const n = cursor++; return slots[n] ??= { current: value }; },
    useState(value) { const n = cursor++; if (!(n in slots)) slots[n] = typeof value === "function" ? value() : value;
      return [slots[n], (next) => { slots[n] = typeof next === "function" ? next(slots[n]) : next; }]; },
    useMemo(work, deps) { const n = cursor++, old = slots[n];
      if (!old || deps.some((value, i) => !Object.is(value, old.deps[i]))) slots[n] = { value: work(), deps };
      return slots[n].value; },
    useEffect(work, deps) { const n = cursor++, old = slots[n];
      if (!old || deps.some((value, i) => !Object.is(value, old.deps[i]))) pending.push(() => {
        old?.cleanup?.(); slots[n] = { deps, cleanup: work() };
      }); },
  };
  react.useLayoutEffect = react.useEffect;
  return { react, render(fn, props) { cursor = 0; return fn(props); },
    flush() { while (pending.length) pending.shift()(); },
    unmount() { for (const slot of slots) slot?.cleanup?.(); } };
}
export function frames() {
  let next = 0; const pending = new Map(), observers = [], listeners = new Map();
  const window = {
    requestAnimationFrame(work) { const id = ++next; pending.set(id, work); return id; },
    cancelAnimationFrame(id) { pending.delete(id); },
    addEventListener(name, fn) { listeners.set(name, fn); },
    removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name); },
  };
  class ResizeObserver {
    constructor(callback) { this.callback = callback; this.targets = []; this.disconnected = false; observers.push(this); }
    observe(target) { this.targets.push(target); }
    disconnect() { this.disconnected = true; }
  }
  return { window, ResizeObserver, pending, observers, listeners,
    flush() { const work = [...pending.values()]; pending.clear(); for (const run of work) run(); },
    resize() { for (const observer of observers) if (!observer.disconnected) observer.callback(); } };
}
export async function conversationFixture(agentSource) {
  const viewport = compile(await read("src/lib/conversationViewportContinuity.ts")).api;
  const h = hooks(), clock = frames();
  const api = compile(await read("src/components/useConversationViewportContinuity.ts"), clock, {
    react: h.react, "../lib/conversationViewportContinuity": viewport,
  }).api;
  const { node: input, tree } = find(agentSource, (node) => ts.isCallExpression(node)
    && node.expression.getText() === "useConversationViewportContinuity");
  // Recompile the actual call-site expression in the mutable UI context.
  const node = { scrollHeight: 3000, clientHeight: 400, top: 0, writes: 0,
    get scrollTop() { return this.top; },
    set scrollTop(value) { this.top = Math.max(0, Math.min(value, this.scrollHeight - this.clientHeight)); this.writes++; },
    getBoundingClientRect: () => ({ top: 100 }),
    querySelectorAll() { return this.turns; },
  };
  const block = (offset, height) => ({ offset, height,
    getBoundingClientRect() { return { top: 100 + this.offset - node.top,
      bottom: 100 + this.offset + this.height - node.top, height: this.height }; } });
  const turn = (id, offset, height, blocks) => ({ ...block(offset, height), dataset: { turnId: id }, blocks,
    querySelectorAll() { return this.blocks; } });
  node.turns = [turn("turn-a", 0, 1400, [block(20, 200), block(240, 200), block(460, 200)]),
    turn("turn-b", 1400, 1500, [block(1420, 800), block(2240, 400)])];
  const state = { historyRef: { current: node }, projectKey: "library-a:project-a", activeConversationId: "session-a",
    visibleConversationTurns: [{}, {}], conversationLoading: false, historyOpen: false,
    exploreTheory: false, theoryReturnActive: false, dialogCollapsed: false, dialogMotionPhase: "visible",
    windowGeometryTransitionActive: false, passiveWindowResizeActive: false,
    toolWorkspaceOpen: false, toolWorkspaceExpanded: false, narrowTools: false, toolView: "conversation" };
  const call = compile(`export const input = () => (${input.arguments[0].getText(tree)});`, state);
  let scroll;
  const render = (changes = {}) => { Object.assign(call.context, changes);
    scroll = h.render(api.useConversationViewportContinuity, call.api.input()); h.flush(); };
  return { node, state: call.context, viewport, clock, render, flush: clock.flush,
    onScroll: () => scroll(node), manual(top) { node.scrollTop = top; scroll(node); },
    enter() { render({ exploreTheory: true, historyRef: { current: null } }); },
    exit() { render({ exploreTheory: false, historyRef: { current: node } }); }, unmount: h.unmount };
}
