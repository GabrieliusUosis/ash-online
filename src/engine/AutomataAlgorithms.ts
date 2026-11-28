import {
  AutomatonMachine,
  CompiledTransition,
  formatMachineToAsh,
} from '../compiler/AshAnalyzer';
import { escapeAshSymbol } from '../compiler/AshLexer';

export const GRID_TILE_SIZE = 32;

export function snapToGrid(value: number, tileSize = GRID_TILE_SIZE): number {
  return Math.round(value / tileSize) * tileSize;
}

export type SimulationVerdict = 'RUNNING' | 'ACCEPTED' | 'REJECTED' | 'INVALID_SYMBOL';

export interface EpsilonClosureResult {
  closure: Set<string>;
  traversedEdgeIds: Set<string>;
}

export interface SimulationStep {
  readonly stepIndex: number;
  readonly consumedSymbol: string | null;
  readonly consumedIndex: number | null;
  readonly nextSymbol: string | null;
  readonly activeStates: ReadonlyArray<string>;
  readonly activeStateSet: ReadonlySet<string>;
  readonly traversedEdgeIds: ReadonlySet<string>;
  readonly firedCells: ReadonlyArray<{ state: string; symbol: string; isEpsilon: boolean }>;
  readonly summary: string;
}

export interface SimulationTrace {
  readonly input: string;
  readonly symbols: ReadonlyArray<string>;
  readonly validAlphabet: boolean;
  readonly invalidSymbolInfo?: { symbol: string; index: number };
  readonly steps: ReadonlyArray<SimulationStep>;
  readonly finalAccepted: boolean;
}

export interface BatchTestResult {
  readonly rawLine: string;
  readonly normalizedInput: string;
  readonly validAlphabet: boolean;
  readonly accepted: boolean;
  readonly endStates: ReadonlyArray<string>;
  readonly error?: string;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface TransformationOutput {
  machine: AutomatonMachine;
  ashCode: string;
  summary: string;
  mappingDescription: string[];
}

function orderStates(statesIter: Iterable<string>, canonicalOrder: string[]): string[] {
  const indexMap = new Map<string, number>();
  canonicalOrder.forEach((s, i) => indexMap.set(s, i));
  return Array.from(new Set(statesIter)).sort((a, b) => {
    const ia = indexMap.get(a) ?? Number.MAX_SAFE_INTEGER;
    const ib = indexMap.get(b) ?? Number.MAX_SAFE_INTEGER;
    return ia !== ib ? ia - ib : a.localeCompare(b);
  });
}

function formatStateList(states: ReadonlyArray<string>): string {
  if (states.length === 0) return 'none (stuck)';
  if (states.length === 1) return states[0];
  return `{${states.join(', ')}}`;
}

/**
 * Computes ε-closure(seedStates) using an iterative DFS stack in O(|Q| + |E|).
 */
export function computeEpsilonClosure(
  machine: AutomatonMachine,
  seedStates: Iterable<string>
): EpsilonClosureResult {
  const closure = new Set<string>(seedStates);
  const traversedEdgeIds = new Set<string>();

  if (machine.machineType === 'DFA') {
    return { closure, traversedEdgeIds };
  }

  const epsOutgoing = new Map<string, CompiledTransition[]>();
  for (const t of machine.transitions) {
    if (t.isEpsilon) {
      let arr = epsOutgoing.get(t.source);
      if (!arr) {
        arr = [];
        epsOutgoing.set(t.source, arr);
      }
      arr.push(t);
    }
  }

  const stack = Array.from(closure);
  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const edge of epsOutgoing.get(cur) ?? []) {
      if (edge.source !== edge.target) {
        traversedEdgeIds.add(edge.id);
      }
      if (!closure.has(edge.target)) {
        closure.add(edge.target);
        stack.push(edge.target);
      }
    }
  }

  return { closure, traversedEdgeIds };
}

/**
 * Builds an immutable step-by-step execution trace where Step k (1..n) aligns strictly
 * with reading symbols[k - 1] (consumedIndex = k - 1).
 */
export function buildSimulationTrace(
  machine: AutomatonMachine,
  input: string
): SimulationTrace {
  const symbols = Array.from(input);
  const alphabetSet = new Set(machine.alphabet);
  const acceptSet = new Set(machine.accept);

  for (let idx = 0; idx < symbols.length; idx += 1) {
    const sym = symbols[idx];
    if (!alphabetSet.has(sym)) {
      const initial = computeEpsilonClosure(machine, [machine.start]);
      const initialOrdered = orderStates(initial.closure, machine.states);
      const allowed =
        machine.alphabet.length > 0
          ? machine.alphabet.map((s) => `"${escapeAshSymbol(s)}"`).join(', ')
          : 'none';
      return {
        input,
        symbols,
        validAlphabet: false,
        invalidSymbolInfo: { symbol: sym, index: idx },
        steps: [
          {
            stepIndex: 0,
            consumedSymbol: null,
            consumedIndex: null,
            nextSymbol: symbols[0] ?? null,
            activeStates: initialOrdered,
            activeStateSet: new Set(initialOrdered),
            traversedEdgeIds: initial.traversedEdgeIds,
            firedCells: [],
            summary: `Invalid input: "${escapeAshSymbol(sym)}" (position ${
              idx + 1
            }) is not in alphabet {${allowed}}.`,
          },
        ],
        finalAccepted: false,
      };
    }
  }

  const steps: SimulationStep[] = [];
  const initClosure = computeEpsilonClosure(machine, [machine.start]);
  let currentSet = initClosure.closure;
  const initOrdered = orderStates(currentSet, machine.states);

  const initFiredCells: { state: string; symbol: string; isEpsilon: boolean }[] = [];
  if (initClosure.traversedEdgeIds.size > 0) {
    const seen = new Set<string>();
    for (const t of machine.transitions) {
      if (initClosure.traversedEdgeIds.has(t.id) && !seen.has(t.source)) {
        seen.add(t.source);
        initFiredCells.push({ state: t.source, symbol: '', isEpsilon: true });
      }
    }
  }

  let initSummary: string;
  if (symbols.length === 0) {
    const acceptedAcceptStates = initOrdered.filter((s) => acceptSet.has(s));
    if (acceptedAcceptStates.length > 0) {
      initSummary = `Empty input (ε): starts in ${formatStateList(
        initOrdered
      )}, which includes accept state ${acceptedAcceptStates.join(', ')}.`;
    } else {
      initSummary = `Empty input (ε): starts in ${formatStateList(
        initOrdered
      )}, which is not an accept state.`;
    }
  } else if (initOrdered.length > 1) {
    initSummary = `Start at ${machine.start} (reaches ${formatStateList(
      initOrdered
    )} via ε). Click "Step →" to read "${escapeAshSymbol(symbols[0])}".`;
  } else {
    initSummary = `Start at state ${machine.start}. Click "Step →" to read "${escapeAshSymbol(
      symbols[0]
    )}".`;
  }

  steps.push({
    stepIndex: 0,
    consumedSymbol: null,
    consumedIndex: null,
    nextSymbol: symbols[0] ?? null,
    activeStates: initOrdered,
    activeStateSet: new Set(initOrdered),
    traversedEdgeIds: initClosure.traversedEdgeIds,
    firedCells: initFiredCells,
    summary: initSummary,
  });

  for (let i = 0; i < symbols.length; i += 1) {
    const sym = symbols[i];
    const prevOrdered = steps[i].activeStates;
    const directTargets = new Set<string>();
    const stepEdges = new Set<string>();
    const firedCells: { state: string; symbol: string; isEpsilon: boolean }[] = [];
    const seenFired = new Set<string>();

    for (const t of machine.transitions) {
      if (!t.isEpsilon && t.symbol === sym && currentSet.has(t.source)) {
        directTargets.add(t.target);
        stepEdges.add(t.id);
        const cellKey = `${t.source}\u0000${sym}`;
        if (!seenFired.has(cellKey)) {
          seenFired.add(cellKey);
          firedCells.push({ state: t.source, symbol: sym, isEpsilon: false });
        }
      }
    }

    const postClosure = computeEpsilonClosure(machine, directTargets);
    for (const eid of postClosure.traversedEdgeIds) {
      stepEdges.add(eid);
    }
    for (const t of machine.transitions) {
      if (postClosure.traversedEdgeIds.has(t.id)) {
        const epsKey = `${t.source}\u0000__EPS__`;
        if (!seenFired.has(epsKey)) {
          seenFired.add(epsKey);
          firedCells.push({ state: t.source, symbol: '', isEpsilon: true });
        }
      }
    }

    const nextOrdered = orderStates(postClosure.closure, machine.states);
    const directOrdered = orderStates(directTargets, machine.states);
    const addedByEps = nextOrdered.length > directOrdered.length;
    const isLastChar = i === symbols.length - 1;

    let stepSummary: string;
    if (prevOrdered.length === 0) {
      stepSummary = `Step ${i + 1}/${symbols.length}: Automaton is already stuck (no active states).`;
    } else if (nextOrdered.length === 0) {
      stepSummary = `Step ${i + 1}/${symbols.length}: Read "${escapeAshSymbol(
        sym
      )}" from ${formatStateList(prevOrdered)} → no transition defined (rejected).`;
    } else {
      const moveDesc = addedByEps
        ? `${formatStateList(prevOrdered)} → ${formatStateList(
            directOrdered
          )}, then via ε → ${formatStateList(nextOrdered)}`
        : `${formatStateList(prevOrdered)} → ${formatStateList(nextOrdered)}`;

      if (isLastChar) {
        const matchingAccept = nextOrdered.filter((s) => acceptSet.has(s));
        const endVerdict =
          matchingAccept.length > 0
            ? `Accepted (${matchingAccept.join(', ')} ∈ F).`
            : `Rejected (not in an accept state).`;
        stepSummary = `Step ${i + 1}/${symbols.length}: Read "${escapeAshSymbol(
          sym
        )}" (${moveDesc}). ${endVerdict}`;
      } else {
        stepSummary = `Step ${i + 1}/${symbols.length}: Read "${escapeAshSymbol(
          sym
        )}" (${moveDesc}).`;
      }
    }

    steps.push({
      stepIndex: i + 1,
      consumedSymbol: sym,
      consumedIndex: i,
      nextSymbol: symbols[i + 1] ?? null,
      activeStates: nextOrdered,
      activeStateSet: new Set(nextOrdered),
      traversedEdgeIds: stepEdges,
      firedCells,
      summary: stepSummary,
    });

    currentSet = postClosure.closure;
  }

  const lastStep = steps[steps.length - 1];
  const finalAccepted = lastStep.activeStates.some((s) => acceptSet.has(s));

  return {
    input,
    symbols,
    validAlphabet: true,
    steps,
    finalAccepted,
  };
}

/**
 * Evaluates multi-line batch test inputs concurrently (inspired by Automatarium's Testing Lab).
 * Writing `\e` or `ε` or an empty line tests the empty string.
 */
export function runBatchSimulation(
  machine: AutomatonMachine,
  batchText: string
): BatchTestResult[] {
  const lines = batchText.replace(/\r\n/g, '\n').split('\n');
  return lines.map((rawLine) => {
    const trimmed = rawLine.trim();
    const normalizedInput =
      trimmed === '\\e' || trimmed === 'ε' || trimmed === '""' ? '' : rawLine;
    const trace = buildSimulationTrace(machine, normalizedInput);
    const lastStep = trace.steps[trace.steps.length - 1];
    return {
      rawLine,
      normalizedInput,
      validAlphabet: trace.validAlphabet,
      accepted: trace.finalAccepted,
      endStates: lastStep?.activeStates ?? [],
      error: trace.invalidSymbolInfo
        ? `Invalid symbol "${trace.invalidSymbolInfo.symbol}"`
        : undefined,
    };
  });
}

export interface AcceptedWordsSample {
  readonly isEmpty: boolean;
  readonly words: ReadonlyArray<string>;
}

function findShortestAcceptedWord(
  machine: AutomatonMachine,
  initSet: Set<string>,
  acceptSet: Set<string>
): string | null {
  for (const s of initSet) {
    if (acceptSet.has(s)) return '';
  }

  // BFS over individual states guarantees a shortest witness in O(|Q| + |E|).
  const visited = new Set<string>(initSet);
  const queue: { state: string; word: string }[] = Array.from(initSet).map((state) => ({
    state,
    word: '',
  }));

  while (queue.length > 0) {
    const { state, word } = queue.shift()!;
    for (const sym of machine.alphabet) {
      const direct = new Set<string>();
      for (const t of machine.transitions) {
        if (!t.isEpsilon && t.symbol === sym && t.source === state) {
          direct.add(t.target);
        }
      }
      if (direct.size === 0) continue;
      const reached = computeEpsilonClosure(machine, direct).closure;
      const nextWord = word + sym;
      for (const nextState of reached) {
        if (acceptSet.has(nextState)) {
          return nextWord;
        }
        if (!visited.has(nextState)) {
          visited.add(nextState);
          queue.push({ state: nextState, word: nextWord });
        }
      }
    }
  }

  return null;
}

export function sampleAcceptedWords(
  machine: AutomatonMachine,
  maxCount = 6,
  maxLength = 10
): AcceptedWordsSample {
  const acceptSet = new Set(machine.accept);
  if (acceptSet.size === 0) {
    return { isEmpty: true, words: [] };
  }

  const reverseAdj = new Map<string, string[]>();
  for (const t of machine.transitions) {
    const list = reverseAdj.get(t.target) ?? [];
    list.push(t.source);
    reverseAdj.set(t.target, list);
  }
  const coReachable = new Set<string>(machine.accept);
  const revQueue = [...machine.accept];
  while (revQueue.length > 0) {
    const cur = revQueue.shift()!;
    for (const prev of reverseAdj.get(cur) ?? []) {
      if (!coReachable.has(prev)) {
        coReachable.add(prev);
        revQueue.push(prev);
      }
    }
  }

  const initSet = computeEpsilonClosure(machine, [machine.start]).closure;
  const initLive = Array.from(initSet).some((s) => coReachable.has(s));
  if (!initLive) {
    return { isEmpty: true, words: [] };
  }

  const results: string[] = [];
  const queue: { states: Set<string>; word: string }[] = [{ states: initSet, word: '' }];
  let explored = 0;

  while (queue.length > 0 && results.length < maxCount && explored < 1500) {
    explored += 1;
    const { states, word } = queue.shift()!;

    if (Array.from(states).some((s) => acceptSet.has(s))) {
      results.push(word);
      if (results.length >= maxCount) break;
    }

    if (Array.from(word).length >= maxLength) continue;

    for (const sym of machine.alphabet) {
      const direct = new Set<string>();
      for (const t of machine.transitions) {
        if (!t.isEpsilon && t.symbol === sym && states.has(t.source)) {
          direct.add(t.target);
        }
      }
      if (direct.size === 0) continue;
      const nextSet = computeEpsilonClosure(machine, direct).closure;
      if (!Array.from(nextSet).some((s) => coReachable.has(s))) continue;
      queue.push({ states: nextSet, word: word + sym });
    }
  }

  // Fallback when all accepted words exceed maxLength or the shortlex budget.
  if (results.length === 0) {
    const witness = findShortestAcceptedWord(machine, initSet, acceptSet);
    if (witness !== null) {
      results.push(witness);
    }
  }

  return { isEmpty: false, words: results };
}

export function generateAcceptedWords(
  machine: AutomatonMachine,
  maxCount = 6,
  maxLength = 10
): string[] {
  return [...sampleAcceptedWords(machine, maxCount, maxLength).words];
}

export function evaluateStepVerdict(
  trace: SimulationTrace,
  stepIndex: number,
  machine: AutomatonMachine
): SimulationVerdict {
  if (!trace.validAlphabet) {
    return 'INVALID_SYMBOL';
  }
  const clamped = Math.max(0, Math.min(stepIndex, trace.steps.length - 1));
  const step = trace.steps[clamped];
  const acceptSet = new Set(machine.accept);

  if (step.activeStates.length === 0) {
    return 'REJECTED';
  }

  if (clamped >= trace.symbols.length) {
    return step.activeStates.some((s) => acceptSet.has(s)) ? 'ACCEPTED' : 'REJECTED';
  }

  return 'RUNNING';
}

/**
 * Subset / Powerset Construction: Converts any NFA (or ε-NFA) into an equivalent DFA.
 */
export function convertNfaToDfa(
  nfa: AutomatonMachine,
  existingNames: Set<string> = new Set()
): TransformationOutput {
  const acceptSet = new Set(nfa.accept);
  const alphabet = [...nfa.alphabet];

  const subsetKey = (states: Iterable<string>): string => {
    const ordered = orderStates(states, nfa.states);
    return ordered.join('\u0000');
  };

  const startClosure = orderStates(
    computeEpsilonClosure(nfa, [nfa.start]).closure,
    nfa.states
  );

  const keyToName = new Map<string, string>();
  const keyToSubset = new Map<string, string[]>();
  const queue: string[][] = [];

  const registerSubset = (subset: string[]): string => {
    const key = subsetKey(subset);
    const existing = keyToName.get(key);
    if (existing) return existing;
    const assigned = subset.length === 0 ? 'q_dead' : `q${keyToName.size}`;
    keyToName.set(key, assigned);
    keyToSubset.set(key, subset);
    queue.push(subset);
    return assigned;
  };

  const dfaStart = registerSubset(startClosure);
  const dfaTransitions: CompiledTransition[] = [];
  let transCounter = 0;

  while (queue.length > 0) {
    const currentSubset = queue.shift()!;
    const currentKey = subsetKey(currentSubset);
    const sourceDfaState = keyToName.get(currentKey)!;

    for (const sym of alphabet) {
      const directTargets = new Set<string>();
      for (const t of nfa.transitions) {
        if (!t.isEpsilon && t.symbol === sym && currentSubset.includes(t.source)) {
          directTargets.add(t.target);
        }
      }
      const nextSubset = orderStates(
        computeEpsilonClosure(nfa, directTargets).closure,
        nfa.states
      );

      const targetDfaState = registerSubset(nextSubset);
      dfaTransitions.push({
        id: `powerset-t-${transCounter++}`,
        source: sourceDfaState,
        target: targetDfaState,
        symbol: sym,
        isEpsilon: false,
      });
    }
  }

  const dfaStates = Array.from(keyToName.values());
  const dfaAccept: string[] = [];
  const mappingDescription: string[] = [];

  for (const [key, dfaStateName] of keyToName.entries()) {
    const subset = keyToSubset.get(key)!;
    if (subset.some((s) => acceptSet.has(s))) {
      dfaAccept.push(dfaStateName);
    }
    const label = subset.length === 0 ? '∅' : `{${subset.join(', ')}}`;
    mappingDescription.push(`${dfaStateName} = ${label}`);
  }

  let baseName = nfa.name.endsWith('_DFA') ? nfa.name : `${nfa.name}_DFA`;
  if (existingNames.has(baseName)) {
    let suffix = 2;
    while (existingNames.has(`${baseName}${suffix}`)) {
      suffix += 1;
    }
    baseName = `${baseName}${suffix}`;
  }

  const dfaMachine: AutomatonMachine = {
    name: baseName,
    machineType: 'DFA',
    originType: 'DFA',
    states: dfaStates,
    alphabet,
    start: dfaStart,
    accept: dfaAccept,
    transitions: dfaTransitions,
    notes: [
      `Converted from ${nfa.originType} '${nfa.name}' (${nfa.states.length} → ${dfaStates.length} states)`,
    ],
  };

  const headerComments = [
    `Powerset Construction: ${nfa.name} -> ${baseName}`,
    `Subsets: ${mappingDescription.join(' | ')}`,
  ];

  return {
    machine: dfaMachine,
    ashCode: formatMachineToAsh(dfaMachine, headerComments),
    summary: `Converted '${nfa.name}' to DFA (${dfaStates.length} states)`,
    mappingDescription,
  };
}

/**
 * Hopcroft's DFA Minimization Algorithm in O(|Σ| * |Q| log |Q|).
 */
export function minimizeDfa(
  inputMachine: AutomatonMachine,
  existingNames: Set<string> = new Set()
): TransformationOutput {
  const dfa =
    inputMachine.machineType === 'NFA' ? convertNfaToDfa(inputMachine).machine : inputMachine;

  const alphabet = [...dfa.alphabet];

  const transLookup = new Map<string, string>();
  for (const t of dfa.transitions) {
    if (!t.isEpsilon) {
      transLookup.set(`${t.source}\u0000${t.symbol}`, t.target);
    }
  }

  const reachable = new Set<string>([dfa.start]);
  const bfsReach: string[] = [dfa.start];
  while (bfsReach.length > 0) {
    const cur = bfsReach.shift()!;
    for (const sym of alphabet) {
      const nxt = transLookup.get(`${cur}\u0000${sym}`);
      if (nxt && !reachable.has(nxt)) {
        reachable.add(nxt);
        bfsReach.push(nxt);
      }
    }
  }

  const reachStates = dfa.states.filter((s) => reachable.has(s));
  const reachAccept = new Set(dfa.accept.filter((s) => reachable.has(s)));

  const SINK = '\u0000__SINK__';
  let needsSink = false;
  for (const s of reachStates) {
    for (const sym of alphabet) {
      if (!transLookup.has(`${s}\u0000${sym}`)) {
        needsSink = true;
        break;
      }
    }
    if (needsSink) break;
  }

  const totalStates = needsSink ? [...reachStates, SINK] : [...reachStates];
  const stepTotal = (s: string, sym: string): string => {
    if (s === SINK) return SINK;
    return transLookup.get(`${s}\u0000${sym}`) ?? SINK;
  };

  const acceptingBlock = totalStates.filter((s) => reachAccept.has(s));
  const nonAcceptingBlock = totalStates.filter((s) => !reachAccept.has(s));

  let partitions: Set<string>[] = [];
  const worklist: Set<string>[] = [];

  if (acceptingBlock.length > 0 && nonAcceptingBlock.length > 0) {
    const setF = new Set(acceptingBlock);
    const setNF = new Set(nonAcceptingBlock);
    partitions = [setF, setNF];
    worklist.push(setF.size <= setNF.size ? setF : setNF);
  } else if (acceptingBlock.length > 0) {
    partitions = [new Set(acceptingBlock)];
  } else {
    partitions = [new Set(nonAcceptingBlock)];
  }

  const sameBlock = (a: Set<string>, b: Set<string>): boolean => {
    if (a.size !== b.size) return false;
    for (const item of a) {
      if (!b.has(item)) return false;
    }
    return true;
  };

  while (worklist.length > 0) {
    const splitter = worklist.pop()!;
    for (const sym of alphabet) {
      const predecessors = new Set<string>();
      for (const q of totalStates) {
        if (splitter.has(stepTotal(q, sym))) {
          predecessors.add(q);
        }
      }
      if (predecessors.size === 0) continue;

      const nextPartitions: Set<string>[] = [];
      for (const block of partitions) {
        const y1 = new Set<string>();
        const y2 = new Set<string>();
        for (const q of block) {
          if (predecessors.has(q)) {
            y1.add(q);
          } else {
            y2.add(q);
          }
        }

        if (y1.size > 0 && y2.size > 0) {
          nextPartitions.push(y1, y2);
          const idxInW = worklist.findIndex((w) => sameBlock(w, block));
          if (idxInW !== -1) {
            worklist.splice(idxInW, 1, y1, y2);
          } else {
            worklist.push(y1.size <= y2.size ? y1 : y2);
          }
        } else {
          nextPartitions.push(block);
        }
      }
      partitions = nextPartitions;
    }
  }

  const keptBlocks = partitions.filter((block) => {
    if (!needsSink) return true;
    if (block.has(SINK) && !block.has(dfa.start)) {
      return false;
    }
    return true;
  });

  const stateToBlockIdx = new Map<string, number>();
  keptBlocks.forEach((block, idx) => {
    for (const s of block) {
      if (s !== SINK) {
        stateToBlockIdx.set(s, idx);
      }
    }
  });

  const startBlockIdx = stateToBlockIdx.get(dfa.start)!;

  const blockIdxToMinName = new Map<number, string>();
  const orderedBlockIndices: number[] = [];
  const blockQueue: number[] = [startBlockIdx];
  blockIdxToMinName.set(startBlockIdx, 'q0');
  orderedBlockIndices.push(startBlockIdx);

  while (blockQueue.length > 0) {
    const bIdx = blockQueue.shift()!;
    const rep = Array.from(keptBlocks[bIdx]).find((s) => s !== SINK)!;
    for (const sym of alphabet) {
      const targetOrig = stepTotal(rep, sym);
      const targetBlockIdx = stateToBlockIdx.get(targetOrig);
      if (targetBlockIdx !== undefined && !blockIdxToMinName.has(targetBlockIdx)) {
        blockIdxToMinName.set(targetBlockIdx, `q${blockIdxToMinName.size}`);
        orderedBlockIndices.push(targetBlockIdx);
        blockQueue.push(targetBlockIdx);
      }
    }
  }

  const minStates: string[] = [];
  const minAccept: string[] = [];
  const minTransitions: CompiledTransition[] = [];
  const mappingDescription: string[] = [];
  let tIdx = 0;

  for (const bIdx of orderedBlockIndices) {
    const minName = blockIdxToMinName.get(bIdx)!;
    minStates.push(minName);

    const members = orderStates(
      Array.from(keptBlocks[bIdx]).filter((s) => s !== SINK),
      dfa.states
    );
    mappingDescription.push(`${minName} = {${members.join(', ')}}`);

    if (members.some((m) => reachAccept.has(m))) {
      minAccept.push(minName);
    }

    const rep = members[0];
    for (const sym of alphabet) {
      const targetOrig = stepTotal(rep, sym);
      const targetBlockIdx = stateToBlockIdx.get(targetOrig);
      if (targetBlockIdx !== undefined) {
        minTransitions.push({
          id: `min-t-${tIdx++}`,
          source: minName,
          target: blockIdxToMinName.get(targetBlockIdx)!,
          symbol: sym,
          isEpsilon: false,
        });
      }
    }
  }

  const cleanSourceName = inputMachine.name.replace(/_Min$/, '');
  let minMachineName = `${cleanSourceName}_Min`;
  if (existingNames.has(minMachineName)) {
    let suffix = 2;
    while (existingNames.has(`${minMachineName}${suffix}`)) {
      suffix += 1;
    }
    minMachineName = `${minMachineName}${suffix}`;
  }

  const minMachine: AutomatonMachine = {
    name: minMachineName,
    machineType: 'DFA',
    originType: 'DFA',
    states: minStates,
    alphabet,
    start: 'q0',
    accept: minAccept,
    transitions: minTransitions,
    notes: [
      `Minimized from '${inputMachine.name}' (${inputMachine.states.length} → ${minStates.length} states)`,
    ],
  };

  const headerComments = [
    `Hopcroft Minimization: ${inputMachine.name} (${inputMachine.states.length} states) -> ${minMachineName} (${minStates.length} states)`,
    `Merged states: ${mappingDescription.join(' | ')}`,
  ];

  return {
    machine: minMachine,
    ashCode: formatMachineToAsh(minMachine, headerComments),
    summary: `Minimized '${inputMachine.name}' (${inputMachine.states.length} → ${minStates.length} states)`,
    mappingDescription,
  };
}

function finalizeGridPositions(raw: Record<string, Point2D>): Record<string, Point2D> {
  const occupied = new Set<string>();
  const snapped: Record<string, Point2D> = {};

  for (const [id, pt] of Object.entries(raw)) {
    let sx = snapToGrid(pt.x);
    let sy = snapToGrid(pt.y);
    let key = `${sx},${sy}`;
    let step = 1;
    while (occupied.has(key)) {
      sy = snapToGrid(pt.y + step * GRID_TILE_SIZE * 2);
      key = `${sx},${sy}`;
      step += 1;
    }
    occupied.add(key);
    snapped[id] = { x: sx, y: sy };
  }
  return snapped;
}

/**
 * Clean left-to-right BFS layered layout snapped cleanly to `GRID_TILE_SIZE` (32px) intersections.
 */
export function computeAutoLayout(
  machine: AutomatonMachine,
  canvasWidth = 860,
  canvasHeight = 520
): Record<string, Point2D> {
  const positions: Record<string, Point2D> = {};
  const states = machine.states;
  if (states.length === 0) return positions;

  if (states.length === 1) {
    positions[states[0]] = {
      x: snapToGrid(canvasWidth * 0.48),
      y: snapToGrid(canvasHeight * 0.5),
    };
    return positions;
  }

  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const s of states) {
    outgoing.set(s, []);
    incoming.set(s, []);
  }
  for (const t of machine.transitions) {
    if (t.source !== t.target) {
      outgoing.get(t.source)?.push(t.target);
      incoming.get(t.target)?.push(t.source);
    }
  }

  const depthMap = new Map<string, number>();
  const queue: string[] = [];
  if (states.includes(machine.start)) {
    depthMap.set(machine.start, 0);
    queue.push(machine.start);
  }

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const d = depthMap.get(cur)!;
    for (const nxt of outgoing.get(cur) ?? []) {
      if (!depthMap.has(nxt)) {
        depthMap.set(nxt, d + 1);
        queue.push(nxt);
      }
    }
  }

  const maxReachDepth = Math.max(0, ...Array.from(depthMap.values()));
  const unreachable: string[] = [];
  for (const s of states) {
    if (!depthMap.has(s)) {
      unreachable.push(s);
    }
  }

  const layers: string[][] = Array.from({ length: maxReachDepth + 1 }, () => []);
  for (const s of states) {
    const d = depthMap.get(s);
    if (d !== undefined) {
      layers[d].push(s);
    }
  }

  const yOrder = new Map<string, number>();
  layers.forEach((layer) => {
    layer.forEach((s, idx) => yOrder.set(s, idx));
  });

  for (let pass = 0; pass < 3; pass += 1) {
    for (let d = 1; d < layers.length; d += 1) {
      layers[d].sort((a, b) => {
        const predsA = (incoming.get(a) ?? []).filter((p) => (depthMap.get(p) ?? -1) < d);
        const predsB = (incoming.get(b) ?? []).filter((p) => (depthMap.get(p) ?? -1) < d);
        const avgA =
          predsA.length > 0
            ? predsA.reduce((acc, p) => acc + (yOrder.get(p) ?? 0), 0) / predsA.length
            : yOrder.get(a) ?? 0;
        const avgB =
          predsB.length > 0
            ? predsB.reduce((acc, p) => acc + (yOrder.get(p) ?? 0), 0) / predsB.length
            : yOrder.get(b) ?? 0;
        return avgA - avgB;
      });
      layers[d].forEach((s, idx) => yOrder.set(s, idx));
    }
  }

  if (
    states.length === 3 &&
    unreachable.length === 0 &&
    layers.length === 2 &&
    layers[1].length === 2
  ) {
    const cx = snapToGrid(canvasWidth * 0.48);
    const cy = snapToGrid(canvasHeight * 0.5);
    positions[layers[0][0]] = { x: cx - GRID_TILE_SIZE * 4, y: cy };
    positions[layers[1][0]] = { x: cx + GRID_TILE_SIZE * 4, y: cy - GRID_TILE_SIZE * 3 };
    positions[layers[1][1]] = { x: cx + GRID_TILE_SIZE * 4, y: cy + GRID_TILE_SIZE * 3 };
    return finalizeGridPositions(positions);
  }

  const numCols = layers.length;
  const colTileStep = Math.max(5, Math.min(6, Math.floor((canvasWidth - 220) / Math.max(1, numCols - 1) / GRID_TILE_SIZE)));
  const colStep = numCols > 1 ? colTileStep * GRID_TILE_SIZE : 0;
  const horizontalSpan = (numCols - 1) * colStep;
  const startX =
    numCols === 1 ? snapToGrid(canvasWidth * 0.48) : snapToGrid((canvasWidth - horizontalSpan) / 2);

  const centerY = snapToGrid(unreachable.length > 0 ? canvasHeight * 0.43 : canvasHeight * 0.5);

  layers.forEach((layer, colIdx) => {
    const x = startX + colIdx * colStep;
    const count = layer.length;
    if (count === 1) {
      positions[layer[0]] = { x, y: centerY };
    } else {
      const rowStep = Math.max(3 * GRID_TILE_SIZE, snapToGrid((canvasHeight - 160) / (count - 1)));
      const totalHeight = (count - 1) * rowStep;
      const topY = snapToGrid(centerY - totalHeight / 2);
      layer.forEach((stateName, rowIdx) => {
        const staggerX = count >= 3 && rowIdx % 2 === 1 ? GRID_TILE_SIZE : 0;
        positions[stateName] = {
          x: x + staggerX,
          y: topY + rowIdx * rowStep,
        };
      });
    }
  });

  if (unreachable.length > 0) {
    const bottomY = snapToGrid(canvasHeight - 80);
    const span = (unreachable.length - 1) * (4 * GRID_TILE_SIZE);
    const leftX = snapToGrid(canvasWidth * 0.5 - span / 2);
    unreachable.forEach((s, idx) => {
      positions[s] = {
        x: leftX + idx * (4 * GRID_TILE_SIZE),
        y: bottomY,
      };
    });
  }

  return finalizeGridPositions(positions);
}

/**
 * Exports a compiled `AutomatonMachine` to Graphviz DOT format.
 */
export function exportMachineToDot(machine: AutomatonMachine): string {
  const lines: string[] = [];
  lines.push(`digraph ${machine.name} {`);
  lines.push('    rankdir=LR;');
  lines.push('    node [fontname="Consolas", fontsize=11];');
  lines.push('    edge [fontname="Consolas", fontsize=10];');
  lines.push('    __start__ [shape=none, label=""];');

  if (machine.accept.length > 0) {
    lines.push(`    node [shape=doublecircle]; ${machine.accept.join(' ')};`);
  }
  lines.push('    node [shape=circle];');
  for (const s of machine.states) {
    if (!machine.accept.includes(s)) {
      lines.push(`    ${s};`);
    }
  }
  lines.push(`    __start__ -> ${machine.start};`);

  const grouped = new Map<string, { source: string; target: string; labels: string[] }>();
  for (const t of machine.transitions) {
    const key = `${t.source}\u0000${t.target}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = { source: t.source, target: t.target, labels: [] };
      grouped.set(key, entry);
    }
    entry.labels.push(t.isEpsilon ? 'ε' : escapeAshSymbol(t.symbol));
  }

  for (const g of grouped.values()) {
    const escapedLabel = g.labels.join(', ').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    lines.push(`    ${g.source} -> ${g.target} [label="${escapedLabel}"];`);
  }

  lines.push('}');
  return lines.join('\n');
}

/**
 * Exports a compiled `AutomatonMachine` to LaTeX TikZ (`automata` library) for academic papers.
 */
export function exportMachineToLatexTikz(machine: AutomatonMachine): string {
  const pos = computeAutoLayout(machine, 800, 480);
  const acceptSet = new Set(machine.accept);
  const escapeTex = (s: string): string => s.replace(/_/g, '\\_');

  const lines: string[] = [
    '% Requires \\usepackage{tikz} and \\usetikzlibrary{automata, positioning, arrows.meta}',
    '\\begin{tikzpicture}[->, >=Stealth, shorten >=1pt, auto, thick]',
  ];

  // Normalize coordinates into clean cm offsets
  const xs = Object.values(pos).map((p) => p.x);
  const ys = Object.values(pos).map((p) => p.y);
  const minX = Math.min(...xs, 0);
  const minY = Math.min(...ys, 0);

  for (const s of machine.states) {
    const p = pos[s] ?? { x: 0, y: 0 };
    const xCm = ((p.x - minX) / 55).toFixed(2);
    const yCm = (-(p.y - minY) / 55).toFixed(2);
    const flags = ['state'];
    if (s === machine.start) flags.push('initial');
    if (acceptSet.has(s)) flags.push('accepting');
    lines.push(`    \\node[${flags.join(', ')}] (${s}) at (${xCm}, ${yCm}) {$${escapeTex(s)}$};`);
  }

  const grouped = new Map<string, { source: string; target: string; labels: string[] }>();
  const pairSet = new Set<string>();
  for (const t of machine.transitions) {
    if (t.source !== t.target) pairSet.add(`${t.source}\u0000${t.target}`);
    const key = `${t.source}\u0000${t.target}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = { source: t.source, target: t.target, labels: [] };
      grouped.set(key, entry);
    }
    entry.labels.push(t.isEpsilon ? '\\varepsilon' : `\\texttt{${escapeTex(escapeAshSymbol(t.symbol))}}`);
  }

  if (grouped.size > 0) {
    lines.push('    \\path');
    const entries = Array.from(grouped.values());
    entries.forEach((g, idx) => {
      const term = idx === entries.length - 1 ? ';' : '';
      const labelStr = `$${g.labels.join(', ')}$`;
      if (g.source === g.target) {
        lines.push(`        (${g.source}) edge [loop above] node {${labelStr}} (${g.target})${term}`);
      } else if (pairSet.has(`${g.target}\u0000${g.source}`)) {
        lines.push(`        (${g.source}) edge [bend left=18] node {${labelStr}} (${g.target})${term}`);
      } else {
        lines.push(`        (${g.source}) edge node {${labelStr}} (${g.target})${term}`);
      }
    });
  }

  lines.push('\\end{tikzpicture}');
  return lines.join('\n');
}

/**
 * Exports a compiled `AutomatonMachine` as a formal JSON 5-tuple object.
 */
export function exportMachineToJson(machine: AutomatonMachine): string {
  const delta: Record<string, Record<string, string | string[]>> = {};
  for (const s of machine.states) {
    delta[s] = {};
  }

  for (const t of machine.transitions) {
    const symKey = t.isEpsilon ? 'ε' : t.symbol;
    if (machine.machineType === 'DFA') {
      delta[t.source][symKey] = t.target;
    } else {
      const existing = (delta[t.source][symKey] as string[] | undefined) ?? [];
      if (!existing.includes(t.target)) {
        existing.push(t.target);
      }
      delta[t.source][symKey] = existing;
    }
  }

  const payload = {
    name: machine.name,
    type: machine.machineType,
    origin: machine.originType,
    ...(machine.regexExpression ? { regex: machine.regexExpression } : {}),
    tuple: {
      Q: machine.states,
      Sigma: machine.alphabet,
      q0: machine.start,
      F: machine.accept,
      delta,
    },
    transitions: machine.transitions.map((t) => ({
      source: t.source,
      target: t.target,
      symbol: t.isEpsilon ? '\\e' : t.symbol,
      epsilon: t.isEpsilon,
    })),
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Encodes/decodes workspace state into a shareable URL hash (`#ash=...`).
 */
export function encodeStudioShareHash(code: string, input: string): string {
  const json = JSON.stringify({ c: code, i: input });
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `#ash=${b64}`;
}

export function decodeStudioShareHash(hash: string): { code: string; input: string } | null {
  if (!hash.startsWith('#ash=')) return null;
  try {
    let b64 = hash.slice(5).replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4 !== 0) b64 += '=';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof parsed?.c === 'string') {
      return { code: parsed.c, input: typeof parsed.i === 'string' ? parsed.i : '' };
    }
  } catch {
    return null;
  }
  return null;
}
