import React, { useMemo } from 'react';
import { AutomatonMachine } from '../compiler/AshAnalyzer';
import { escapeAshSymbol } from '../compiler/AshLexer';
import { sampleAcceptedWords } from '../engine/AutomataAlgorithms';

export interface FormalDrawerProps {
  machine: AutomatonMachine | null;
  activeStateSet: ReadonlySet<string>;
  firedCells: ReadonlyArray<{ state: string; symbol: string; isEpsilon: boolean }>;
  isOpen: boolean;
  height: number;
  onResizeStart: (e: React.PointerEvent<HTMLDivElement>) => void;
  onToggle: () => void;
  onLoadSampleWord?: (word: string) => void;
}

export const FormalDrawer: React.FC<FormalDrawerProps> = ({
  machine,
  activeStateSet,
  firedCells,
  isOpen,
  height,
  onResizeStart,
  onToggle,
  onLoadSampleWord,
}) => {
  const showEpsilonColumn = useMemo(() => {
    if (!machine || machine.machineType !== 'NFA') return false;
    return machine.transitions.some((t) => t.isEpsilon);
  }, [machine]);

  const firedCellSet = useMemo(() => {
    const s = new Set<string>();
    for (const c of firedCells) {
      s.add(`${c.state}\u0000${c.isEpsilon ? '__EPS__' : c.symbol}`);
    }
    return s;
  }, [firedCells]);

  const matrix = useMemo(() => {
    if (!machine) return new Map<string, string[]>();
    const m = new Map<string, string[]>();
    for (const t of machine.transitions) {
      const colKey = t.isEpsilon ? '__EPS__' : t.symbol;
      const key = `${t.source}\u0000${colKey}`;
      const list = m.get(key) ?? [];
      if (!list.includes(t.target)) {
        list.push(t.target);
      }
      m.set(key, list);
    }
    return m;
  }, [machine]);

  const wordSample = useMemo(() => {
    if (!machine) return { isEmpty: true, words: [] as string[] };
    return sampleAcceptedWords(machine, 6, 10);
  }, [machine]);

  const acceptSet = useMemo(() => new Set(machine?.accept ?? []), [machine]);

  return (
    <div
      style={{ height: isOpen ? height : 32 }}
      className="relative shrink-0 bg-white border-t border-[#c4ccd4] flex flex-col overflow-hidden"
    >
      {isOpen && (
        <div
          onPointerDown={onResizeStart}
          title="Drag to resize table height"
          className="absolute inset-x-0 top-0 h-1 cursor-row-resize hover:bg-[#ea580c]/40 z-20"
        />
      )}

      {/* Plain Header Bar (No Icons) */}
      <div className="h-8 shrink-0 px-3 flex items-center justify-between bg-[#f3f5f7] border-b border-[#c4ccd4] text-xs">
        <span className="font-semibold text-[#1f2328] truncate">
          Formal 5-Tuple (Q, Σ, δ, q₀, F) & Transition Table
        </span>

        <button
          type="button"
          onClick={onToggle}
          className="px-2 py-0.5 rounded text-[11px] text-[#4b5563] hover:text-[#1f2328] hover:bg-[#e5e9ee] shrink-0 cursor-pointer"
        >
          {isOpen ? 'Hide Table' : 'Show Table'}
        </button>
      </div>

      {isOpen && (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#c4ccd4] overflow-hidden">
          {/* Formal 5-Tuple + Sample Accepted Words */}
          <div className="lg:col-span-5 p-3 overflow-auto text-xs space-y-2 bg-white">
            {!machine ? (
              <div className="text-[#57606a]">No automaton loaded.</div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-1 pb-1 border-b border-[#e5e7eb] font-mono text-[11px] text-[#4b5563]">
                  <span className="font-semibold text-[#1f2328]">
                    {machine.name} = (Q, Σ, δ, q₀, F)
                  </span>
                  <span>
                    {machine.machineType === 'DFA'
                      ? 'δ : Q × Σ → Q'
                      : showEpsilonColumn
                        ? 'δ : Q × (Σ ∪ {ε}) → P(Q)'
                        : 'δ : Q × Σ → P(Q)'}
                  </span>
                </div>

                <div className="space-y-1 font-mono text-[12px]">
                  <div className="flex items-start gap-2">
                    <span className="w-10 shrink-0 whitespace-nowrap text-[#4b5563]">Q =</span>
                    <span className="text-[#1f2328] break-all">
                      {'{'}
                      {machine.states.map((s, idx) => (
                        <React.Fragment key={s}>
                          {idx > 0 ? ', ' : ''}
                          <span
                            className={
                              activeStateSet.has(s) ? 'text-[#c2410c] font-bold' : ''
                            }
                          >
                            {s}
                          </span>
                        </React.Fragment>
                      ))}
                      {'}'}
                    </span>
                  </div>

                  <div className="flex items-start gap-2">
                    <span className="w-10 shrink-0 whitespace-nowrap text-[#4b5563]">Σ =</span>
                    <span className="text-[#1f2328]">
                      {machine.alphabet.length > 0
                        ? `{${machine.alphabet.map((a) => `"${escapeAshSymbol(a)}"`).join(', ')}}`
                        : '∅'}
                    </span>
                  </div>

                  <div className="flex items-start gap-2">
                    <span className="w-10 shrink-0 whitespace-nowrap text-[#4b5563]">q₀ =</span>
                    <span className="text-[#1f2328]">{machine.start}</span>
                  </div>

                  <div className="flex items-start gap-2">
                    <span className="w-10 shrink-0 whitespace-nowrap text-[#4b5563]">F =</span>
                    <span className="text-[#1f2328]">
                      {machine.accept.length > 0 ? `{${machine.accept.join(', ')}}` : '∅'}
                    </span>
                  </div>
                </div>

                <div className="pt-1.5 border-t border-[#e5e7eb] flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[#4b5563]">Accepted words:</span>
                  {wordSample.isEmpty ? (
                    <span className="font-mono text-[11px] text-[#6e7781]">none (L = ∅)</span>
                  ) : wordSample.words.length === 0 ? (
                    <span className="font-mono text-[11px] text-[#6e7781]">none within length 10</span>
                  ) : (
                    wordSample.words.map((w, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => onLoadSampleWord?.(w)}
                        title="Click to test this word in Simulator"
                        className="px-1.5 py-0.5 rounded bg-[#f6f8fa] hover:bg-[#ffedd5] border border-[#c4ccd4] hover:border-[#ea580c] font-mono text-[11px] text-[#1f2328] cursor-pointer"
                      >
                        {w === '' ? 'ε' : `"${escapeAshSymbol(w)}"`}
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </div>

          {/* Transition Table δ */}
          <div className="lg:col-span-7 overflow-auto bg-white">
            {!machine ? (
              <div className="p-3 text-xs text-[#57606a]">No transition table to display.</div>
            ) : (
              <table className="w-full border-collapse font-mono text-[12px] text-left">
                <thead className="sticky top-0 bg-[#f3f5f7] z-10 border-b border-[#c4ccd4]">
                  <tr>
                    <th className="py-1.5 px-3 text-[#4b5563] font-semibold border-r border-[#c4ccd4] w-32">
                      State
                    </th>
                    {machine.alphabet.map((sym) => (
                      <th
                        key={sym}
                        className="py-1.5 px-3 text-[#1f2328] font-semibold border-r border-[#c4ccd4] text-center"
                      >
                        "{escapeAshSymbol(sym)}"
                      </th>
                    ))}
                    {showEpsilonColumn && (
                      <th className="py-1.5 px-3 text-[#1f2328] font-semibold text-center">
                        ε (\e)
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e5e7eb]">
                  {machine.states.map((state) => {
                    const isCurrentState = activeStateSet.has(state);
                    const isStart = state === machine.start;
                    const isAccept = acceptSet.has(state);

                    return (
                      <tr
                        key={state}
                        className={isCurrentState ? 'bg-[#fff7ed]' : 'hover:bg-[#f9fafb]'}
                      >
                        <td
                          className={`py-1.5 px-3 border-r border-[#c4ccd4] whitespace-nowrap ${
                            isCurrentState
                              ? 'text-[#9a3412] font-bold shadow-[inset_3px_0_0_#ea580c]'
                              : 'text-[#1f2328]'
                          }`}
                        >
                          <span className="inline-block w-5 text-[#57606a] font-normal">
                            {isStart ? '→' : ''}
                            {isAccept ? '*' : ''}
                          </span>
                          <span>{state}</span>
                        </td>

                        {machine.alphabet.map((sym) => {
                          const targets = matrix.get(`${state}\u0000${sym}`) ?? [];
                          const cellUsedInLastStep = firedCellSet.has(`${state}\u0000${sym}`);
                          const text =
                            machine.machineType === 'DFA'
                              ? targets[0] ?? '—'
                              : targets.length > 0
                                ? `{${targets.join(', ')}}`
                                : '∅';

                          return (
                            <td
                              key={sym}
                              title={
                                cellUsedInLastStep
                                  ? `Used in this step: δ(${state}, "${sym}") = ${text}`
                                  : undefined
                              }
                              className={`py-1.5 px-3 border-r border-[#c4ccd4] text-center whitespace-nowrap ${
                                cellUsedInLastStep
                                  ? 'bg-[#fed7aa] text-[#9a3412] font-bold'
                                  : targets.length === 0
                                    ? 'text-[#9ca3af]'
                                    : 'text-[#1f2328]'
                              }`}
                            >
                              {text}
                            </td>
                          );
                        })}

                        {showEpsilonColumn && (() => {
                          const epsTargets = matrix.get(`${state}\u0000__EPS__`) ?? [];
                          const epsUsed = firedCellSet.has(`${state}\u0000__EPS__`);
                          return (
                            <td
                              className={`py-1.5 px-3 text-center whitespace-nowrap ${
                                epsUsed
                                  ? 'bg-[#fed7aa] text-[#9a3412] font-bold'
                                  : epsTargets.length === 0
                                    ? 'text-[#9ca3af]'
                                    : 'text-[#1f2328]'
                              }`}
                            >
                              {epsTargets.length > 0 ? `{${epsTargets.join(', ')}}` : '∅'}
                            </td>
                          );
                        })()}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
