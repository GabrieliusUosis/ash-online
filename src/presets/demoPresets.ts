import demoAshRaw from './demo.ash?raw';
import { compileAshProgram, formatMachineToAsh } from '../compiler/AshAnalyzer';

export interface StudioPreset {
  id: string;
  label: string;
  badge: 'NFA' | 'ε-NFA' | 'DFA' | 'REGEX' | 'MULTI';
  sourceOrigin: string;
  description: string;
  code: string;
  defaultTestInput: string;
  preferredMachine?: string;
}

function buildPresetsFromWorkspace(): StudioPreset[] {
  const compiledDemo = compileAshProgram(demoAshRaw);
  const byName = compiledDemo.machinesByName;

  const endsWith01Code = byName['EndsWith01']
    ? formatMachineToAsh(byName['EndsWith01'], [
        'Source: ash-lang/demo.ash (NFA)',
        'Accepts binary words ending in "01"',
      ])
    : demoAshRaw.trim();

  const endsWithZeroCode = byName['EndsWithZero']
    ? formatMachineToAsh(byName['EndsWithZero'], [
        'Source: ash-lang/demo.ash (DFA)',
        'Accepts binary words ending in "0"',
      ])
    : demoAshRaw.trim();

  const startsWithBCode = byName['StartsWithB']
    ? formatMachineToAsh(byName['StartsWithB'], [
        'Source: ash-lang/demo.ash (DFA)',
        'Accepts words starting with "b"',
      ])
    : demoAshRaw.trim();

  return [
    {
      id: 'demo-nfa-endswith01',
      label: 'EndsWith01 (demo.ash NFA)',
      badge: 'NFA',
      sourceOrigin: 'ash-lang/demo.ash',
      description: 'Non-deterministic branching on "0" from q0 (active set {q0, q1}).',
      code: endsWith01Code,
      defaultTestInput: '1001',
    },
    {
      id: 'syntax-eps-endswithaa',
      label: 'EndsWithAA (SYNTAX.md ε-NFA)',
      badge: 'ε-NFA',
      sourceOrigin: 'ash-lang/SYNTAX.md',
      description: 'Demonstrates spontaneous \\e-closure branching from q0 to {q0, q1}.',
      code: `// Source: ash-lang/SYNTAX.md (§3.3)
nfa EndsWithAA {
    states: q0, q1, q2, q3
    alphabet: "a", "b"
    start: q0
    accept: q3
    transitions: {
        q0 -> q0: "a"
        q0 -> q0: "b"
        q0 -> q1: \\e
        q1 -> q2: "a"
        q2 -> q3: "a"
    }
}`,
      defaultTestInput: 'baa',
    },
    {
      id: 'week8-eps-union',
      label: 'EvenZerosOrEvenOnes (ε-Union NFA)',
      badge: 'ε-NFA',
      sourceOrigin: 'ash-lang NFA suite',
      description: 'Parallel ε-branching union tracking 0-parity and 1-parity.',
      code: `// Parallel ε-Union NFA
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
}`,
      defaultTestInput: '0101',
    },
    {
      id: 'demo-dfa-endswithzero',
      label: 'EndsWithZero (demo.ash DFA)',
      badge: 'DFA',
      sourceOrigin: 'ash-lang/demo.ash',
      description: '2-state binary DFA accepting strings ending in "0".',
      code: endsWithZeroCode,
      defaultTestInput: '1010',
    },
    {
      id: 'demo-dfa-startswithb',
      label: 'StartsWithB (demo.ash DFA)',
      badge: 'DFA',
      sourceOrigin: 'ash-lang/demo.ash',
      description: '3-state DFA over {"a", "b"} with explicit trap state s3.',
      code: startsWithBCode,
      defaultTestInput: 'baab',
    },
    {
      id: 'reducible-dfa-hopcroft',
      label: 'RedundantParity (Reducible 6-State DFA)',
      badge: 'DFA',
      sourceOrigin: 'Hopcroft Demo',
      description: 'Unminimized 6-state DFA — click "Minimize DFA" to collapse into 2 states.',
      code: `// Reducible 6-state DFA (even number of "1"s)
dfa RedundantParity {
    states: s0, s1, s2, s3, s4, s_unreachable
    alphabet: "0", "1"
    start: s0
    accept: s0, s2, s4
    transitions: {
        s0 -> s2: "0"
        s0 -> s1: "1"
        s1 -> s3: "0"
        s1 -> s2: "1"
        s2 -> s4: "0"
        s2 -> s3: "1"
        s3 -> s1: "0"
        s3 -> s4: "1"
        s4 -> s0: "0"
        s4 -> s1: "1"
        s_unreachable -> s0: "0"
        s_unreachable -> s1: "1"
    }
}`,
      defaultTestInput: '101101',
    },
    {
      id: 'syntax-regex-oddones',
      label: 'Regex: EndsIn011',
      badge: 'REGEX',
      sourceOrigin: 'ash-lang/SYNTAX.md',
      description: 'Regular expression compiled into a clean 4-state NFA.',
      code: `// Regular Expression (SYNTAX.md §3.4)
regex EndsIn011 = ("0" | "1")* "0" "1" "1"`,
      defaultTestInput: '1011',
    },
    {
      id: 'demo-full-workspace-file',
      label: 'demo.ash (Full Multi-Machine File)',
      badge: 'MULTI',
      sourceOrigin: 'ash-lang/demo.ash',
      description: 'Complete ash-lang/demo.ash file with 3 machines.',
      code: demoAshRaw.trim(),
      defaultTestInput: '1001',
      preferredMachine: 'EndsWith01',
    },
  ];
}

export const STUDIO_PRESETS: ReadonlyArray<StudioPreset> = buildPresetsFromWorkspace();
export const DEFAULT_PRESET: StudioPreset = STUDIO_PRESETS[0];
