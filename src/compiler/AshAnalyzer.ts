import { escapeAshSymbol, Token } from './AshLexer';
import {
  AstAutomatonDeclaration,
  AstRegexDeclaration,
  AstRegexExpr,
  parseAshSource,
} from './AshParser';

export interface CompilerDiagnostic {
  stage: 'lexer' | 'parser' | 'semantic';
  severity: 'error' | 'warning';
  message: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  machineName?: string;
}

export interface CompiledTransition {
  id: string;
  source: string;
  target: string;
  symbol: string; // '' when isEpsilon is true
  isEpsilon: boolean;
  line?: number;
  column?: number;
}

export interface AutomatonMachine {
  name: string;
  machineType: 'DFA' | 'NFA';
  originType: 'DFA' | 'NFA' | 'REGEX';
  regexExpression?: string;
  states: string[];
  alphabet: string[];
  start: string;
  accept: string[];
  transitions: CompiledTransition[];
  sourceRange?: {
    startOffset: number;
    endOffset: number;
    startLine: number;
    endLine: number;
  };
  notes: string[];
}

export interface CompilationResult {
  valid: boolean;
  machines: AutomatonMachine[];
  machinesByName: Record<string, AutomatonMachine>;
  diagnostics: CompilerDiagnostic[];
}

function charCount(str: string): number {
  return Array.from(str).length;
}

function makeSemanticError(
  token: Token,
  message: string,
  machineName?: string
): CompilerDiagnostic {
  return {
    stage: 'semantic',
    severity: 'error',
    message,
    line: token.line,
    column: token.column,
    endLine: token.endLine,
    endColumn: Math.max(token.endColumn, token.column + 1),
    machineName,
  };
}

interface ThompsonEdge {
  source: number;
  target: number;
  symbol: string;
  isEpsilon: boolean;
}

interface ThompsonFragment {
  start: number;
  accept: number;
}

/**
 * Compiles a validated `AstRegexExpr` into a clean, human-readable ε-free NFA:
 * 1. Constructs exact Thompson ε-NFA fragments.
 * 2. Applies standard ε-closure elimination so redundant ε-junction states disappear.
 * 3. Merges right-equivalent twin states (identical accept status + identical outgoing transitions)
 *    so patterns like `("0" | "1")* "0" "1" "1"` produce a clean 4-state textbook NFA
 *    instead of an 11-state ε-spaghetti web.
 */
function compileRegexToCleanNfa(
  name: string,
  expr: AstRegexExpr,
  rawExpression: string,
  regexEnv: Map<string, AstRegexExpr>,
  diagnostics: CompilerDiagnostic[],
  sourceRange: AutomatonMachine['sourceRange']
): AutomatonMachine | null {
  let nextStateId = 0;
  const rawEdges: ThompsonEdge[] = [];
  const alphabetSet = new Set<string>();
  let hasError = false;

  const alloc = (): number => {
    const id = nextStateId;
    nextStateId += 1;
    return id;
  };

  const replaceStateInEdges = (oldId: number, newId: number): void => {
    for (const e of rawEdges) {
      if (e.source === oldId) e.source = newId;
      if (e.target === oldId) e.target = newId;
    }
  };

  const visitingRefs = new Set<string>();

  const build = (node: AstRegexExpr): ThompsonFragment => {
    switch (node.kind) {
      case 'Group':
        return build(node.expr);

      case 'Epsilon': {
        const s = alloc();
        const f = alloc();
        rawEdges.push({ source: s, target: f, symbol: '', isEpsilon: true });
        return { start: s, accept: f };
      }

      case 'StringLiteral': {
        const chars = Array.from(node.value);
        if (chars.length === 0) {
          const s = alloc();
          const f = alloc();
          rawEdges.push({ source: s, target: f, symbol: '', isEpsilon: true });
          return { start: s, accept: f };
        }
        const s = alloc();
        let prev = s;
        for (const ch of chars) {
          alphabetSet.add(ch);
          const next = alloc();
          rawEdges.push({ source: prev, target: next, symbol: ch, isEpsilon: false });
          prev = next;
        }
        return { start: s, accept: prev };
      }

      case 'Identifier': {
        const referenced = regexEnv.get(node.name);
        if (referenced) {
          if (visitingRefs.has(node.name)) {
            diagnostics.push(
              makeSemanticError(
                node.token,
                `Cyclic regex reference '${node.name}'.`,
                name
              )
            );
            hasError = true;
            const s = alloc();
            const f = alloc();
            return { start: s, accept: f };
          }
          visitingRefs.add(node.name);
          const frag = build(referenced);
          visitingRefs.delete(node.name);
          return frag;
        }
        const chars = Array.from(node.name);
        if (chars.length === 1) {
          alphabetSet.add(chars[0]);
          const s = alloc();
          const f = alloc();
          rawEdges.push({ source: s, target: f, symbol: chars[0], isEpsilon: false });
          return { start: s, accept: f };
        }
        diagnostics.push(
          makeSemanticError(
            node.token,
            `Undefined regex identifier '${node.name}'. Wrap single-character symbols in quotes or declare 'regex ${node.name} = ...' first.`,
            name
          )
        );
        hasError = true;
        const s = alloc();
        const f = alloc();
        return { start: s, accept: f };
      }

      case 'Concat': {
        const leftFrag = build(node.left);
        const rightFrag = build(node.right);
        replaceStateInEdges(rightFrag.start, leftFrag.accept);
        const mergedAccept =
          rightFrag.accept === rightFrag.start ? leftFrag.accept : rightFrag.accept;
        return { start: leftFrag.start, accept: mergedAccept };
      }

      case 'Union': {
        const leftFrag = build(node.left);
        const rightFrag = build(node.right);
        const s = alloc();
        const f = alloc();
        rawEdges.push({ source: s, target: leftFrag.start, symbol: '', isEpsilon: true });
        rawEdges.push({ source: s, target: rightFrag.start, symbol: '', isEpsilon: true });
        rawEdges.push({ source: leftFrag.accept, target: f, symbol: '', isEpsilon: true });
        rawEdges.push({ source: rightFrag.accept, target: f, symbol: '', isEpsilon: true });
        return { start: s, accept: f };
      }

      case 'Quantifier': {
        const inner = build(node.expr);
        const s = alloc();
        const f = alloc();
        rawEdges.push({ source: s, target: inner.start, symbol: '', isEpsilon: true });
        rawEdges.push({ source: inner.accept, target: f, symbol: '', isEpsilon: true });
        if (node.operator === '*' || node.operator === '+') {
          rawEdges.push({ source: inner.accept, target: inner.start, symbol: '', isEpsilon: true });
        }
        if (node.operator === '*' || node.operator === '?') {
          rawEdges.push({ source: s, target: f, symbol: '', isEpsilon: true });
        }
        return { start: s, accept: f };
      }
    }
  };

  const root = build(expr);
  if (hasError) {
    return null;
  }

  // Step 2: Standard ε-closure elimination
  const epsAdj = new Map<number, number[]>();
  const symAdj = new Map<number, { symbol: string; target: number }[]>();
  const allRawStates = new Set<number>([root.start, root.accept]);

  for (const e of rawEdges) {
    allRawStates.add(e.source);
    allRawStates.add(e.target);
    if (e.isEpsilon) {
      const list = epsAdj.get(e.source) ?? [];
      list.push(e.target);
      epsAdj.set(e.source, list);
    } else {
      const list = symAdj.get(e.source) ?? [];
      list.push({ symbol: e.symbol, target: e.target });
      symAdj.set(e.source, list);
    }
  }

  const epsClosureOf = (seed: number): Set<number> => {
    const visited = new Set<number>([seed]);
    const stack = [seed];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      for (const nxt of epsAdj.get(cur) ?? []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          stack.push(nxt);
        }
      }
    }
    return visited;
  };

  const acceptStates = new Set<number>();
  const cleanEdges = new Map<number, { symbol: string; target: number }[]>();

  for (const s of allRawStates) {
    const closure = epsClosureOf(s);
    if (closure.has(root.accept)) {
      acceptStates.add(s);
    }
    const seenPairs = new Set<string>();
    const out: { symbol: string; target: number }[] = [];
    for (const q of closure) {
      for (const edge of symAdj.get(q) ?? []) {
        const key = `${edge.symbol}\u0000${edge.target}`;
        if (!seenPairs.has(key)) {
          seenPairs.add(key);
          out.push({ symbol: edge.symbol, target: edge.target });
        }
      }
    }
    cleanEdges.set(s, out);
  }

  // Step 3: Keep only states reachable from root.start over clean symbol edges
  const getReachable = (startId: number): number[] => {
    const visited = new Set<number>([startId]);
    const queue = [startId];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const edge of cleanEdges.get(cur) ?? []) {
        if (!visited.has(edge.target)) {
          visited.add(edge.target);
          queue.push(edge.target);
        }
      }
    }
    return Array.from(visited);
  };

  let startState = root.start;
  let activeNodes = getReachable(startState);

  // Step 4: Merge right-equivalent twin states (identical accept status & identical outgoing edges)
  let mergedAny = true;
  while (mergedAny) {
    mergedAny = false;
    const signatureToState = new Map<string, number>();

    for (const s of activeNodes) {
      const outgoing = cleanEdges.get(s) ?? [];
      const sortedOut = [...outgoing]
        .sort((a, b) =>
          a.symbol !== b.symbol ? a.symbol.localeCompare(b.symbol) : a.target - b.target
        )
        .map((e) => `${e.symbol}->${e.target}`)
        .join('|');
      const sig = `${acceptStates.has(s) ? '1' : '0'}::${sortedOut}`;

      const existing = signatureToState.get(sig);
      if (existing !== undefined && existing !== s) {
        // Keep startState if either state is startState
        const keeper = s === startState ? s : existing;
        const removed = s === startState ? existing : s;
        if (keeper === s) {
          signatureToState.set(sig, keeper);
        }

        // Redirect all incoming transitions from `removed` to `keeper` and deduplicate
        for (const node of activeNodes) {
          if (node === removed) continue;
          const list = cleanEdges.get(node) ?? [];
          const dedup = new Set<string>();
          const updated: { symbol: string; target: number }[] = [];
          for (const e of list) {
            const tgt = e.target === removed ? keeper : e.target;
            const k = `${e.symbol}\u0000${tgt}`;
            if (!dedup.has(k)) {
              dedup.add(k);
              updated.push({ symbol: e.symbol, target: tgt });
            }
          }
          cleanEdges.set(node, updated);
        }

        // Also update self-references on keeper if keeper had edges to removed
        const keeperList = cleanEdges.get(keeper) ?? [];
        const keeperDedup = new Set<string>();
        const keeperUpdated: { symbol: string; target: number }[] = [];
        for (const e of keeperList) {
          const tgt = e.target === removed ? keeper : e.target;
          const k = `${e.symbol}\u0000${tgt}`;
          if (!keeperDedup.has(k)) {
            keeperDedup.add(k);
            keeperUpdated.push({ symbol: e.symbol, target: tgt });
          }
        }
        cleanEdges.set(keeper, keeperUpdated);

        cleanEdges.delete(removed);
        acceptStates.delete(removed);
        activeNodes = getReachable(startState);
        mergedAny = true;
        break;
      } else {
        signatureToState.set(sig, s);
      }
    }
  }

  // Step 5: Canonical BFS numbering q0, q1, ... ordered by sorted alphabet
  const alphabet = Array.from(alphabetSet).sort();
  const idMap = new Map<number, string>();
  const bfsQueue: number[] = [startState];
  idMap.set(startState, 'q0');
  let counter = 1;

  while (bfsQueue.length > 0) {
    const cur = bfsQueue.shift()!;
    const out = [...(cleanEdges.get(cur) ?? [])].sort((a, b) =>
      a.symbol !== b.symbol ? a.symbol.localeCompare(b.symbol) : a.target - b.target
    );
    for (const edge of out) {
      if (!idMap.has(edge.target)) {
        idMap.set(edge.target, `q${counter}`);
        counter += 1;
        bfsQueue.push(edge.target);
      }
    }
  }

  const states = Array.from(idMap.values());
  const accept: string[] = [];
  const transitions: CompiledTransition[] = [];
  let tCounter = 0;

  for (const [numId, stateName] of idMap.entries()) {
    if (acceptStates.has(numId)) {
      accept.push(stateName);
    }
    const out = [...(cleanEdges.get(numId) ?? [])].sort((a, b) => {
      if (a.symbol !== b.symbol) return a.symbol.localeCompare(b.symbol);
      return (idMap.get(a.target) ?? '').localeCompare(idMap.get(b.target) ?? '');
    });
    for (const edge of out) {
      const targetName = idMap.get(edge.target);
      if (targetName) {
        transitions.push({
          id: `${name}-t-${tCounter++}`,
          source: stateName,
          target: targetName,
          symbol: edge.symbol,
          isEpsilon: false,
        });
      }
    }
  }

  return {
    name,
    machineType: 'NFA',
    originType: 'REGEX',
    regexExpression: rawExpression,
    states,
    alphabet,
    start: 'q0',
    accept,
    transitions,
    sourceRange,
    notes: [`Compiled regex '${name}' to ${states.length}-state NFA`],
  };
}

/**
 * Semantic analyzer faithfully implementing every rule in `ash-lang/src/semantic_analyser.py`
 * and `ash-lang/SYNTAX.md`, with precise line and column diagnostics.
 */
export function compileAshProgram(source: string): CompilationResult {
  const { program, diagnostics: parseDiagnostics } = parseAshSource(source);
  const diagnostics: CompilerDiagnostic[] = [...parseDiagnostics];

  const machines: AutomatonMachine[] = [];
  const machinesByName: Record<string, AutomatonMachine> = {};
  const seenMachineNames = new Set<string>();
  const regexEnv = new Map<string, AstRegexExpr>();

  for (const stmt of program.statements) {
    if (stmt.kind === 'AutomatonDeclaration') {
      const compiled = analyzeAutomatonDeclaration(stmt, seenMachineNames, diagnostics);
      if (compiled) {
        machines.push(compiled);
        machinesByName[compiled.name] = compiled;
      }
    } else if (stmt.kind === 'RegexDeclaration') {
      const compiled = analyzeRegexDeclaration(stmt, seenMachineNames, regexEnv, diagnostics);
      if (compiled) {
        machines.push(compiled);
        machinesByName[compiled.name] = compiled;
      }
    }
  }

  const hasErrors = diagnostics.some((d) => d.severity === 'error');
  return {
    valid: !hasErrors,
    machines: hasErrors ? [] : machines,
    machinesByName: hasErrors ? {} : machinesByName,
    diagnostics,
  };
}

function analyzeAutomatonDeclaration(
  decl: AstAutomatonDeclaration,
  seenNames: Set<string>,
  diagnostics: CompilerDiagnostic[]
): AutomatonMachine | null {
  const name = decl.name;
  let localError = false;

  if (seenNames.has(name)) {
    diagnostics.push(
      makeSemanticError(
        decl.nameToken,
        `Duplicate machine declaration: '${name}' already exists.`,
        name
      )
    );
    localError = true;
  } else {
    seenNames.add(name);
  }

  const states: string[] = [];
  const stateSet = new Set<string>();
  const alphabet: string[] = [];
  const alphabetSet = new Set<string>();
  let startState: string | null = null;
  let startToken: Token | null = null;
  const accept: string[] = [];
  const acceptSet = new Set<string>();
  const acceptTokens: Token[] = [];
  const rawTransitions: {
    sourceToken: Token;
    targetToken: Token;
    symbolToken: Token;
    isEpsilon: boolean;
    symbolValue: string;
  }[] = [];

  for (const prop of decl.properties) {
    switch (prop.kind) {
      case 'StatesDecl': {
        for (const item of prop.items) {
          if (stateSet.has(item.text)) {
            diagnostics.push(
              makeSemanticError(item, `Duplicate state declared: '${item.text}'`, name)
            );
            localError = true;
          } else {
            stateSet.add(item.text);
            states.push(item.text);
          }
        }
        break;
      }

      case 'AlphabetDecl': {
        for (const item of prop.items) {
          if (charCount(item.value) !== 1) {
            diagnostics.push(
              makeSemanticError(
                item.token,
                `Alphabet symbol '${item.value}' must be a single character.`,
                name
              )
            );
            localError = true;
            continue;
          }
          if (alphabetSet.has(item.value)) {
            diagnostics.push(
              makeSemanticError(
                item.token,
                `Duplicate alphabet symbol declared: '${item.value}'`,
                name
              )
            );
            localError = true;
          } else {
            alphabetSet.add(item.value);
            alphabet.push(item.value);
          }
        }
        break;
      }

      case 'StartDecl': {
        if (startState !== null) {
          diagnostics.push(
            makeSemanticError(prop.keywordToken, 'Multiple start states declared.', name)
          );
          localError = true;
        } else {
          startState = prop.stateToken.text;
          startToken = prop.stateToken;
        }
        break;
      }

      case 'AcceptDecl': {
        for (const item of prop.items) {
          if (acceptSet.has(item.text)) {
            diagnostics.push(
              makeSemanticError(item, `Duplicate accept state declared: '${item.text}'`, name)
            );
            localError = true;
          } else {
            acceptSet.add(item.text);
            accept.push(item.text);
            acceptTokens.push(item);
          }
        }
        break;
      }

      case 'TransitionsBlock': {
        rawTransitions.push(...prop.transitions);
        break;
      }
    }
  }

  if (states.length === 0) {
    diagnostics.push(
      makeSemanticError(decl.nameToken, 'Machine must declare at least one state.', name)
    );
    localError = true;
  }

  if (startState === null || startToken === null) {
    diagnostics.push(
      makeSemanticError(decl.nameToken, 'Machine is missing a start state.', name)
    );
    localError = true;
  } else if (states.length > 0 && !stateSet.has(startState)) {
    diagnostics.push(
      makeSemanticError(
        startToken,
        `Start state '${startState}' is not declared in states list.`,
        name
      )
    );
    localError = true;
  }

  for (const accTok of acceptTokens) {
    if (states.length > 0 && !stateSet.has(accTok.text)) {
      diagnostics.push(
        makeSemanticError(
          accTok,
          `Accept state '${accTok.text}' is not declared in states list.`,
          name
        )
      );
      localError = true;
    }
  }

  const seenDfaPairs = new Set<string>();
  const compiledTransitions: CompiledTransition[] = [];

  rawTransitions.forEach((t, idx) => {
    const src = t.sourceToken.text;
    const tgt = t.targetToken.text;

    if (states.length > 0 && !stateSet.has(src)) {
      diagnostics.push(
        makeSemanticError(
          t.sourceToken,
          `Transition source '${src}' is not declared in states list.`,
          name
        )
      );
      localError = true;
    }

    if (states.length > 0 && !stateSet.has(tgt)) {
      diagnostics.push(
        makeSemanticError(
          t.targetToken,
          `Transition target '${tgt}' is not declared in states list.`,
          name
        )
      );
      localError = true;
    }

    if (t.isEpsilon) {
      if (decl.machineType === 'DFA') {
        diagnostics.push(
          makeSemanticError(
            t.symbolToken,
            "DFA cannot contain epsilon ('\\e') transitions.",
            name
          )
        );
        localError = true;
      }
    } else {
      if (!alphabetSet.has(t.symbolValue)) {
        const extraHint =
          t.symbolValue === ''
            ? ' (use unquoted \\e for epsilon transitions in an NFA)'
            : '';
        diagnostics.push(
          makeSemanticError(
            t.symbolToken,
            `Transition symbol '${t.symbolValue}' is not in the declared alphabet.${extraHint}`,
            name
          )
        );
        localError = true;
      } else if (decl.machineType === 'DFA') {
        const key = `${src}\u0000${t.symbolValue}`;
        if (seenDfaPairs.has(key)) {
          diagnostics.push(
            makeSemanticError(
              t.symbolToken,
              `DFA determinism violation: State '${src}' has multiple transitions for symbol '${t.symbolValue}'.`,
              name
            )
          );
          localError = true;
        } else {
          seenDfaPairs.add(key);
        }
      }
    }

    compiledTransitions.push({
      id: `${name}-t-${idx}`,
      source: src,
      target: tgt,
      symbol: t.isEpsilon ? '' : t.symbolValue,
      isEpsilon: t.isEpsilon,
      line: t.sourceToken.line,
      column: t.sourceToken.column,
    });
  });

  if (localError || startState === null) {
    return null;
  }

  const notes: string[] = [];
  if (decl.machineType === 'DFA' && alphabet.length > 0) {
    const totalExpected = states.length * alphabet.length;
    if (seenDfaPairs.size < totalExpected) {
      notes.push(
        `Partial DFA (${seenDfaPairs.size}/${totalExpected} transitions defined; missing transitions reject)`
      );
    }
  }

  return {
    name,
    machineType: decl.machineType,
    originType: decl.machineType,
    states,
    alphabet,
    start: startState,
    accept,
    transitions: compiledTransitions,
    sourceRange: {
      startOffset: decl.startOffset,
      endOffset: decl.endOffset,
      startLine: decl.startLine,
      endLine: decl.endLine,
    },
    notes,
  };
}

function analyzeRegexDeclaration(
  decl: AstRegexDeclaration,
  seenNames: Set<string>,
  regexEnv: Map<string, AstRegexExpr>,
  diagnostics: CompilerDiagnostic[]
): AutomatonMachine | null {
  if (seenNames.has(decl.name)) {
    diagnostics.push(
      makeSemanticError(
        decl.nameToken,
        `Duplicate declaration: '${decl.name}' already exists.`,
        decl.name
      )
    );
    return null;
  }
  seenNames.add(decl.name);

  const compiled = compileRegexToCleanNfa(
    decl.name,
    decl.expr,
    decl.rawExpression,
    regexEnv,
    diagnostics,
    {
      startOffset: decl.startOffset,
      endOffset: decl.endOffset,
      startLine: decl.startLine,
      endLine: decl.endLine,
    }
  );

  // Register after compilation succeeds so self-references do not recurse
  // and failed declarations cannot leak into later regexes.
  if (compiled) {
    regexEnv.set(decl.name, decl.expr);
  }

  return compiled;
}

/**
 * Formats an `AutomatonMachine` back into canonical `.ash` source code,
 * matching `ash-lang/src/formatter.py::format_machine`.
 */
export function formatMachineToAsh(
  machine: AutomatonMachine,
  headerComments: string[] = []
): string {
  const lines: string[] = [];
  for (const comment of headerComments) {
    lines.push(`// ${comment}`);
  }

  const keyword = machine.machineType.toLowerCase();
  lines.push(`${keyword} ${machine.name} {`);
  lines.push(`    states: ${machine.states.join(', ')}`);
  if (machine.alphabet.length > 0) {
    const formattedAlpha = machine.alphabet
      .map((s) => `"${escapeAshSymbol(s)}"`)
      .join(', ');
    lines.push(`    alphabet: ${formattedAlpha}`);
  }
  lines.push(`    start: ${machine.start}`);
  if (machine.accept.length > 0) {
    lines.push(`    accept: ${machine.accept.join(', ')}`);
  }
  if (machine.transitions.length > 0) {
    lines.push('    transitions: {');
    for (const t of machine.transitions) {
      const label = t.isEpsilon ? '\\e' : `"${escapeAshSymbol(t.symbol)}"`;
      lines.push(`        ${t.source} -> ${t.target}: ${label}`);
    }
    lines.push('    }');
  }
  lines.push('}');
  return lines.join('\n');
}
