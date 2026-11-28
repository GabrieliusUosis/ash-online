import { describe, expect, it } from 'vitest';
import demoAshRaw from '../../presets/demo.ash?raw';
import { computeLineColumnOffset } from '../../components/CodeEditor';
import { tokenizeAsh } from '../AshLexer';
import { parseAshSource } from '../AshParser';
import { compileAshProgram, formatMachineToAsh } from '../AshAnalyzer';
import {
  buildSimulationTrace,
  computeAutoLayout,
  computeEpsilonClosure,
  convertNfaToDfa,
  decodeStudioShareHash,
  encodeStudioShareHash,
  evaluateStepVerdict,
  exportMachineToDot,
  exportMachineToJson,
  exportMachineToLatexTikz,
  generateAcceptedWords,
  GRID_TILE_SIZE,
  minimizeDfa,
  runBatchSimulation,
  sampleAcceptedWords,
} from '../../engine/AutomataAlgorithms';

function allBinaryWords(maxLen: number): string[] {
  const words: string[] = [''];
  for (let len = 1; len <= maxLen; len += 1) {
    const total = 1 << len;
    for (let mask = 0; mask < total; mask += 1) {
      words.push(mask.toString(2).padStart(len, '0'));
    }
  }
  return words;
}

describe('AshLexer & AshParser fidelity against ash-lang grammar', () => {
  it('tokenizes keywords, identifiers, strings, escapes, comments, and \\e accurately', () => {
    const res = tokenizeAsh('dfa M1 { states: q0, q1 start: q0 // comment\n }');
    expect(res.diagnostics).toHaveLength(0);
    expect(res.tokens.map((t) => t.type)).toEqual([
      'DFA',
      'ID',
      'LBRACE',
      'STATES',
      'COLON',
      'ID',
      'COMMA',
      'ID',
      'START',
      'COLON',
      'ID',
      'RBRACE',
      'EOF',
    ]);

    const eps = tokenizeAsh('q0 -> q1: \\e');
    expect(eps.diagnostics).toHaveLength(0);
    expect(eps.tokens.map((t) => t.type)).toEqual([
      'ID',
      'ARROW',
      'ID',
      'COLON',
      'EPSILON',
      'EOF',
    ]);
  });

  it('rejects malformed lexical and syntactic constructs with line/column diagnostics', () => {
    const badInputs = [
      '"unterminated',
      'dfa M @ { start: q0 }',
      'dfa M { states: 0q }',
      'dfa M { states: q0; }',
      'dfa MissingBrace { states: q0 start: q0',
      'dfa BadArrow { states: q0, q1 alphabet: "a" start: q0 transitions: { q0 => q1: "a" } }',
      'dfa KeywordAsState { states: start, q1 start: q1 }',
      'regex Unclosed = (a | b',
    ];
    for (const bad of badInputs) {
      const parsed = parseAshSource(bad);
      expect(parsed.diagnostics.length, `Expected error on: ${bad}`).toBeGreaterThan(0);
    }
  });

  it('compiles bundled demo.ash cleanly', () => {
    const compiled = compileAshProgram(demoAshRaw);
    expect(compiled.valid).toBe(true);
    expect(compiled.machines.map((m) => m.name)).toEqual([
      'EndsWithZero',
      'StartsWithB',
      'EndsWith01',
    ]);
  });
});

describe('AshAnalyzer semantic validation rules', () => {
  it('catches undefined states, invalid alphabet symbols, epsilon in DFA, and DFA non-determinism', () => {
    const nonDetDfa = `
      dfa BadDet {
        states: q0, q1, q2
        alphabet: "0"
        start: q0
        transitions: {
          q0 -> q1: "0"
          q0 -> q2: "0"
        }
      }
    `;
    const r1 = compileAshProgram(nonDetDfa);
    expect(r1.valid).toBe(false);
    expect(r1.diagnostics[0].message).toMatch(/DFA determinism violation/);

    const epsInDfa = `
      dfa BadEps {
        states: q0, q1
        alphabet: "a"
        start: q0
        transitions: {
          q0 -> q1: \\e
        }
      }
    `;
    const r2 = compileAshProgram(epsInDfa);
    expect(r2.valid).toBe(false);
    expect(r2.diagnostics[0].message).toMatch(/cannot contain epsilon/);

    const badAlpha = `
      dfa MultiChar {
        states: q0
        alphabet: "01"
        start: q0
      }
    `;
    const r3 = compileAshProgram(badAlpha);
    expect(r3.valid).toBe(false);
    expect(r3.diagnostics[0].message).toMatch(/single character/);
  });

  it('supports flexible property ordering and escaped string round-tripping', () => {
    const code = `
      dfa Escaped {
        transitions: {
          q0 -> q1: "\\""
          q1 -> q1: "\\\\"
        }
        accept: q1
        start: q0
        alphabet: "\\"", "\\\\"
        states: q0, q1
      }
    `;
    const compiled = compileAshProgram(code);
    expect(compiled.valid).toBe(true);
    const m = compiled.machines[0];
    const emitted = formatMachineToAsh(m);
    const recompiled = compileAshProgram(emitted);
    expect(recompiled.valid).toBe(true);
    expect(buildSimulationTrace(recompiled.machines[0], '"\\\\').finalAccepted).toBe(true);
  });
});

describe('AutomataAlgorithms: simulation, transformations, grid snapping, batch test, and exports', () => {
  it('terminates on ε-cycles and illuminates parallel active states accurately', () => {
    const code = `
      nfa EvenZerosOrEvenOnes {
        states: q_start, z_even, z_odd, o_even, o_odd
        alphabet: "0", "1"
        start: q_start
        accept: z_even, o_even
        transitions: {
          q_start -> z_even: \\e
          q_start -> o_even: \\e
          z_even -> z_odd: "0"
          z_even -> z_even: "1"
          z_odd -> z_even: "0"
          z_odd -> z_odd: "1"
          o_even -> o_odd: "1"
          o_even -> o_even: "0"
          o_odd -> o_even: "1"
          o_odd -> o_odd: "0"
        }
      }
    `;
    const nfa = compileAshProgram(code).machines[0];
    const init = computeEpsilonClosure(nfa, ['q_start']);
    expect(Array.from(init.closure).sort()).toEqual(['o_even', 'q_start', 'z_even']);

    const dfaOut = convertNfaToDfa(nfa);
    const minOut = minimizeDfa(dfaOut.machine);

    expect(compileAshProgram(dfaOut.ashCode).valid).toBe(true);
    expect(compileAshProgram(minOut.ashCode).valid).toBe(true);

    for (const w of allBinaryWords(7)) {
      const zeros = Array.from(w).filter((c) => c === '0').length;
      const ones = Array.from(w).filter((c) => c === '1').length;
      const expected = zeros % 2 === 0 || ones % 2 === 0;
      expect(buildSimulationTrace(nfa, w).finalAccepted).toBe(expected);
      expect(buildSimulationTrace(dfaOut.machine, w).finalAccepted).toBe(expected);
      expect(buildSimulationTrace(minOut.machine, w).finalAccepted).toBe(expected);
    }
  });

  it('compiles regexes into compact ε-free NFAs and minimizes to exact 4-state DFA', () => {
    const res = compileAshProgram('regex EndsIn011 = ("0" | "1")* "0" "1" "1"');
    expect(res.valid).toBe(true);
    const cleanNfa = res.machines[0];
    expect(cleanNfa.states).toHaveLength(4);

    const starRes = compileAshProgram('regex StarA = "a"*');
    expect(starRes.machines[0].states).toHaveLength(1);

    const oddOnesRes = compileAshProgram(
      'regex HasOddOnes = ("0"* "1" "0"* "1" "0"*)* "0"* "1" "0"*'
    );
    expect(oddOnesRes.valid).toBe(true);
    const oddOnesNfa = oddOnesRes.machines[0];
    expect(oddOnesNfa.states.length).toBeLessThanOrEqual(6);
    expect(oddOnesNfa.transitions.every((t) => !t.isEpsilon)).toBe(true);
    expect(minimizeDfa(oddOnesNfa).machine.states).toHaveLength(2);

    const minDfa = minimizeDfa(cleanNfa).machine;
    expect(minDfa.states).toHaveLength(4);

    for (const w of allBinaryWords(7)) {
      const expected011 = w.endsWith('011');
      expect(buildSimulationTrace(cleanNfa, w).finalAccepted).toBe(expected011);
      expect(buildSimulationTrace(minDfa, w).finalAccepted).toBe(expected011);

      const ones = Array.from(w).filter((c) => c === '1').length;
      expect(buildSimulationTrace(oddOnesNfa, w).finalAccepted).toBe(ones % 2 === 1);
    }
  });

  it('handles self-named and invalid regex references without recursing', () => {
    const singleCharSelf = compileAshProgram('regex a = a*');
    expect(singleCharSelf.valid).toBe(true);
    expect(singleCharSelf.machines[0].states).toHaveLength(1);
    expect(buildSimulationTrace(singleCharSelf.machines[0], '').finalAccepted).toBe(true);
    expect(buildSimulationTrace(singleCharSelf.machines[0], 'aaa').finalAccepted).toBe(true);

    const selfRef = compileAshProgram('regex Loop = "0" | Loop');
    expect(selfRef.valid).toBe(false);
    expect(selfRef.diagnostics[0].message).toMatch(/Undefined regex identifier 'Loop'/);

    const chainedInvalid = compileAshProgram(`
      regex Broken = MissingAtom
      regex UsesBroken = Broken "0"
    `);
    expect(chainedInvalid.valid).toBe(false);
    expect(chainedInvalid.diagnostics).toHaveLength(2);
  });

  it('computes clamped character offsets for editor line/column jumps', () => {
    const sample = 'dfa M {\n    states: q0\n    start: q0\n}';
    expect(computeLineColumnOffset(sample, 1, 1)).toBe(0);
    expect(computeLineColumnOffset(sample, 2, 5)).toBe(12);
    expect(computeLineColumnOffset(sample, 99, 99)).toBe(sample.length);
  });

  it('distinguishes empty languages from long-witness non-empty languages', () => {
    const emptyMachine = compileAshProgram(`
      dfa UnreachableAccept {
        states: q0, q_dead
        alphabet: "0"
        start: q0
        accept: q_dead
        transitions: {
          q0 -> q0: "0"
        }
      }
    `).machines[0];
    expect(sampleAcceptedWords(emptyMachine)).toEqual({ isEmpty: true, words: [] });

    const states = Array.from({ length: 13 }, (_, i) => `q${i}`).join(', ');
    const transitions = Array.from({ length: 12 }, (_, i) => `q${i} -> q${i + 1}: "a"`).join('\n');
    const longChain = compileAshProgram(`
      dfa TwelveAs {
        states: ${states}
        alphabet: "a"
        start: q0
        accept: q12
        transitions: {
          ${transitions}
        }
      }
    `).machines[0];
    const sample = sampleAcceptedWords(longChain, 6, 10);
    expect(sample.isEmpty).toBe(false);
    expect(sample.words).toEqual(['a'.repeat(12)]);
  });

  it('tracks tape consumedIndex, grid layout snapping, batch runs, shortlex words, and TikZ/permalink codecs', () => {
    const compiled = compileAshProgram(demoAshRaw);
    const endsWith01 = compiled.machinesByName['EndsWith01'];
    const trace = buildSimulationTrace(endsWith01, '101');

    expect(trace.steps[0].consumedIndex).toBeNull();
    expect(trace.steps[1].consumedIndex).toBe(0);
    expect(trace.steps[2].consumedIndex).toBe(1);
    expect(trace.steps[3].consumedIndex).toBe(2);
    expect(evaluateStepVerdict(trace, 0, endsWith01)).toBe('RUNNING');
    expect(evaluateStepVerdict(trace, 3, endsWith01)).toBe('ACCEPTED');

    // Auto-layout snaps every state to 32px grid intersections
    const layout = computeAutoLayout(endsWith01, 800, 500);
    for (const pt of Object.values(layout)) {
      expect(Math.abs(pt.x % GRID_TILE_SIZE)).toBe(0);
      expect(Math.abs(pt.y % GRID_TILE_SIZE)).toBe(0);
    }

    // Batch runner
    const batch = runBatchSimulation(endsWith01, '\\e\n01\n10\n1001');
    expect(batch.map((b) => b.accepted)).toEqual([false, true, false, true]);

    // Shortlex accepted word generator
    const words = generateAcceptedWords(endsWith01, 4);
    expect(words[0]).toBe('01');
    expect(words).toContain('001');
    expect(words).toContain('101');

    // Exporters & Share Hash
    expect(exportMachineToDot(endsWith01)).toContain('digraph EndsWith01');
    expect(exportMachineToLatexTikz(endsWith01)).toContain('\\begin{tikzpicture}');
    expect(JSON.parse(exportMachineToJson(endsWith01)).tuple.q0).toBe('q0');

    const hash = encodeStudioShareHash(demoAshRaw, '1001');
    const decoded = decodeStudioShareHash(hash);
    expect(decoded).toEqual({ code: demoAshRaw, input: '1001' });
  });
});
