# Ash Online

**Live Web App:** [https://gabrieliusuosis.github.io/ash-online/](https://gabrieliusuosis.github.io/ash-online/)

**Ash Online** is a browser-based compiler, interactive state-diagram visualizer, and step-by-step finite automata simulator for **[ash-lang](https://github.com/GabrieliusUosis/ash-lang)** — a declarative Domain-Specific Language (DSL) for defining Deterministic Finite Automata (`dfa`), Non-Deterministic Finite Automata (`nfa` with `\e` transitions), and Regular Expressions (`regex`).

---

## Features

- **Grammar-Accurate `ash` Frontend (`src/compiler/`):**
  - Recursive-descent lexer (`AshLexer.ts`), parser (`AshParser.ts`), and semantic analyzer (`AshAnalyzer.ts`) faithfully implementing the `ash-lang` grammar (`AutomataLexer.g4` & `AutomataParser.g4`).
  - Live `250ms` debounced compilation with clickable line-and-column diagnostics for syntax errors, undeclared states, multi-character alphabet symbols, `\e` transitions in DFAs, and DFA determinism violations.
  - Compiles `regex` declarations into compact, human-readable $\varepsilon$-free NFAs via Thompson construction, $\varepsilon$-closure elimination, and right-equivalent twin-state merging.
- **Interactive Grid-Snapping Visualizer (`src/components/GraphCanvas.tsx`):**
  - Squared graph-paper tile background (`32px` minor grid / `128px` major grid) with snap-to-tile state dragging (`Snap: On/Off`), pan, zoom, fit-to-view, and double-click-state-to-jump-to-code.
  - Curved Bezier transitions, automatic bidirectional lens separation, non-overlapping self-loops, double-ring accepting states, and incoming `start` arrows.
- **Editor & File Workflow (`src/components/CodeEditor.tsx`):**
  - Line-numbered monospace editor with `ash` syntax highlighting, bracket and quote auto-completion (`{}`, `()`, `[]`, `""`), smart block auto-indentation on `Enter`, font zoom (`- / +`), resizable split panes, `.ash` file upload (`Import .ash` & drag-and-drop), and URL permalink sharing (`Share Link`).
- **Step-by-Step Tape & Multi-String Batch Tester (`src/engine/AutomataAlgorithms.ts`):**
  - Deterministic `Reset`, `← Back`, `Play/Pause`, `Step →`, and click-to-jump Input Tape keeping the read symbol, active NFA/DFA state set, traversed transitions, and $\delta$ Transition Table cells in strict 1-to-1 lockstep.
  - **Batch Test Mode:** Evaluate lists of test words concurrently and click any row to inspect its step-by-step trace.
  - **Shortlex Sample Generator:** Automatically lists shortest accepted words in $L(M)$ inside the Formal 5-Tuple drawer.
- **Formal Transformations & Academic Export:**
  - Context-sensitive **Powerset Construction** (`Convert NFA to DFA`) and **Hopcroft's Minimization** (`Minimize DFA`).
  - Export compiled machines to `.ash`, Graphviz `.dot`, LaTeX `TikZ` (`.tex`), and formal 5-tuple `.json`.

---

## Getting Started

```bash
cd ash-online
npm install
npm run dev
```

### Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the local Vite development server |
| `npm test` | Run the Vitest compiler and automata algorithm test suite |
| `npm run build` | Type-check (`tsc -b`) and build the production bundle in `dist/` |
| `npm run preview` | Preview the production build locally |

---

## Project Structure

```text
ash-online/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── App.tsx
    ├── main.tsx
    ├── index.css
    ├── compiler/
    │   ├── AshLexer.ts
    │   ├── AshParser.ts
    │   ├── AshAnalyzer.ts
    │   └── __tests__/
    │       └── ashCompilerAndEngine.test.ts
    ├── engine/
    │   └── AutomataAlgorithms.ts
    ├── components/
    │   ├── LandingPage.tsx
    │   ├── CodeEditor.tsx
    │   ├── GraphCanvas.tsx
    │   ├── FormalDrawer.tsx
    │   └── ExportModal.tsx
    └── presets/
        ├── demo.ash
        └── demoPresets.ts
```

## Related Repository

- **ash-lang Compiler & CLI:** [https://github.com/GabrieliusUosis/ash-lang](https://github.com/GabrieliusUosis/ash-lang)
