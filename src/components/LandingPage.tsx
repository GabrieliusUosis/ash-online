import React from 'react';

export const ASH_LANG_GITHUB_URL = 'https://github.com/GabrieliusUosis/ash-lang';

export interface LandingPageProps {
  onOpenBlankStudio: () => void;
  onOpenDemoExample: () => void;
  onTriggerImport: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onOpenBlankStudio,
  onOpenDemoExample,
  onTriggerImport,
}) => {
  return (
    <div className="min-h-screen w-screen overflow-y-auto bg-white text-[#1f2328] flex flex-col">
      {/* Simple Top Bar */}
      <header className="border-b border-[#c4ccd4] bg-[#f3f5f7]">
        <div className="max-w-4xl mx-auto px-6 h-12 flex items-center justify-between">
          <span className="text-sm font-semibold text-[#1f2328]">Ash Online</span>
          <nav className="flex items-center gap-4 text-xs">
            <button
              type="button"
              onClick={onOpenBlankStudio}
              className="font-medium text-[#ea580c] hover:underline cursor-pointer"
            >
              Open Studio
            </button>
            <a
              href={ASH_LANG_GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="text-[#4b5563] hover:text-[#1f2328] hover:underline"
            >
              ash-lang GitHub ↗
            </a>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-10 space-y-10">
        {/* Hero / Overview */}
        <section className="space-y-4">
          <h1 className="text-2xl font-bold tracking-tight text-[#1f2328]">
            Ash Online — Interactive Automata Workbench
          </h1>
          <p className="text-sm text-[#374151] leading-relaxed max-w-2xl">
            <strong>Ash Online</strong> is the browser-based editor, compiler, and visual
            state-machine simulator for{' '}
            <a
              href={ASH_LANG_GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="text-[#c2410c] underline hover:text-[#9a3412]"
            >
              ash-lang
            </a>
            . Instead of drawing state machines entirely by mouse in legacy desktop tools, you
            write readable, declarative <code className="font-mono bg-[#f3f4f6] px-1 rounded">.ash</code>{' '}
            definitions and inspect their formal 5-tuple, state diagram, and step-by-step string
            executions immediately in your browser.
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onOpenBlankStudio}
              className="px-4 py-2 rounded bg-[#ea580c] hover:bg-[#c2410c] text-xs font-semibold text-white cursor-pointer"
            >
              Open Blank Studio
            </button>
            <button
              type="button"
              onClick={onOpenDemoExample}
              className="px-3.5 py-2 rounded bg-white hover:bg-[#f3f4f6] border border-[#c4ccd4] text-xs font-medium text-[#1f2328] cursor-pointer"
            >
              Load Example (demo.ash)
            </button>
            <button
              type="button"
              onClick={onTriggerImport}
              className="px-3.5 py-2 rounded bg-white hover:bg-[#f3f4f6] border border-[#c4ccd4] text-xs font-medium text-[#1f2328] cursor-pointer"
            >
              Import .ash File…
            </button>
            <a
              href={ASH_LANG_GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 rounded bg-[#f6f8fa] hover:bg-[#eaeef2] border border-[#c4ccd4] text-xs font-medium text-[#1f2328]"
            >
              View ash-lang on GitHub ↗
            </a>
          </div>

          {/* Work-in-Progress Feedback Note Box */}
          <div className="mt-4 p-3.5 rounded bg-[#fff7ed] border border-[#fdba74] text-xs text-[#7c2d12] leading-relaxed max-w-2xl">
            <strong className="font-semibold text-[#9a3412]">Note — Work in Progress:</strong>{' '}
            Ash Online and <code className="font-mono bg-[#ffedd5] px-1 rounded">ash-lang</code>{' '}
            are under active development. If you run into any bugs, compiler issues, or unexpected
            behaviour, please report them directly via email at{' '}
            <a
              href="mailto:gabrieliusuosis@proton.me"
              className="font-mono font-semibold text-[#c2410c] underline hover:text-[#7c2d12]"
            >
              gabrieliusuosis@proton.me
            </a>
            .
          </div>
        </section>

        {/* Two-Column Explanation: What is ash? / What does Ash Online provide? */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-[#e5e7eb]">
          <div className="space-y-2.5">
            <h2 className="text-base font-semibold text-[#1f2328]">What is ash-lang?</h2>
            <p className="text-xs text-[#4b5563] leading-relaxed">
              <code className="font-mono bg-[#f3f4f6] px-1 rounded">ash</code> is a declarative
              Domain-Specific Language (DSL) for defining and verifying formal models of
              computation:
            </p>
            <ul className="list-disc pl-5 text-xs text-[#374151] space-y-1.5 leading-relaxed">
              <li>
                <strong>DFAs (<code className="font-mono">dfa</code>):</strong> Deterministic
                finite automata with compile-time checks for declared states, single-character
                alphabets, and transition determinism.
              </li>
              <li>
                <strong>NFAs (<code className="font-mono">nfa</code>):</strong> Non-deterministic
                finite automata supporting branching transitions and explicit{' '}
                <code className="font-mono">\e</code> (ε) transitions.
              </li>
              <li>
                <strong>Regular Expressions (<code className="font-mono">regex</code>):</strong>{' '}
                Algebraic expressions supporting grouping <code className="font-mono">()</code>,
                union <code className="font-mono">|</code>, concatenation, and{' '}
                <code className="font-mono">*</code>, <code className="font-mono">+</code>,{' '}
                <code className="font-mono">?</code> quantifiers.
              </li>
            </ul>

            <pre className="p-3 rounded bg-[#f6f8fa] border border-[#c4ccd4] font-mono text-xs leading-relaxed text-[#1f2328] overflow-x-auto">
{`nfa EndsWith01 {
    states: q0, q1, q2
    alphabet: "0", "1"
    start: q0
    accept: q2
    transitions: {
        q0 -> q0: "0"
        q0 -> q0: "1"
        q0 -> q1: "0"
        q1 -> q2: "1"
    }
}`}
            </pre>
          </div>

          <div className="space-y-2.5">
            <h2 className="text-base font-semibold text-[#1f2328]">What is Ash Online?</h2>
            <p className="text-xs text-[#4b5563] leading-relaxed">
              This web application compiles <code className="font-mono bg-[#f3f4f6] px-1 rounded">.ash</code>{' '}
              files directly in the browser and links your code to an interactive diagram and
              formal debugger:
            </p>
            <ul className="list-disc pl-5 text-xs text-[#374151] space-y-1.5 leading-relaxed">
              <li>
                <strong>Live Compiler Diagnostics:</strong> Instant line-and-column feedback for
                syntax errors, undeclared states, invalid symbols, or DFA determinism violations.
              </li>
              <li>
                <strong>Grid-Snapping State Diagram:</strong> Drag states onto a squared tile grid,
                zoom/pan, and double-click states to locate them in your code.
              </li>
              <li>
                <strong>Step-by-Step Tape & Batch Tester:</strong> Step forward or backward one
                symbol at a time (highlighting parallel active NFA state sets and δ table
                lookups), or test many strings at once in Batch Mode.
              </li>
              <li>
                <strong>Formal Transformations & Export:</strong> Convert NFAs to DFAs via Powerset
                Construction, minimize DFAs via Hopcroft’s Algorithm, share URL permalinks, and
                export to <code className="font-mono">.ash</code>, Graphviz{' '}
                <code className="font-mono">.dot</code>, LaTeX{' '}
                <code className="font-mono">TikZ</code>, or <code className="font-mono">.json</code>.
              </li>
            </ul>
          </div>
        </section>
      </main>

      {/* Plain Footer */}
      <footer className="border-t border-[#c4ccd4] bg-[#f6f8fa] py-3 px-6 text-xs text-[#57606a]">
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>Ash Online — Web IDE & Visualizer for ash-lang</span>
          <a
            href={ASH_LANG_GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            className="hover:text-[#1f2328] underline"
          >
            github.com/GabrieliusUosis/ash-lang
          </a>
        </div>
      </footer>
    </div>
  );
};
