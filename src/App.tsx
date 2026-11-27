import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Columns2, Download, GitBranch } from 'lucide-react';
import {
  AutomatonMachine,
  CompilationResult,
  compileAshProgram,
} from './compiler/AshAnalyzer';
import { escapeAshSymbol } from './compiler/AshLexer';
import { CodeEditor } from './components/CodeEditor';
import { ExportModal } from './components/ExportModal';
import { FormalDrawer } from './components/FormalDrawer';
import { GraphCanvas } from './components/GraphCanvas';
import { ASH_LANG_GITHUB_URL, LandingPage } from './components/LandingPage';
import {
  buildSimulationTrace,
  convertNfaToDfa,
  decodeStudioShareHash,
  encodeStudioShareHash,
  evaluateStepVerdict,
  minimizeDfa,
  runBatchSimulation,
} from './engine/AutomataAlgorithms';
import { DEFAULT_PRESET, STUDIO_PRESETS } from './presets/demoPresets';

const SPEED_OPTIONS = [
  { label: '0.5x', ms: 1000 },
  { label: '1x', ms: 550 },
  { label: '2x', ms: 260 },
] as const;

const DEFAULT_LEFT_WIDTH = 410;
const MIN_LEFT_WIDTH = 300;

export const App: React.FC = () => {
  const initialShared = useMemo(
    () => decodeStudioShareHash(window.location.hash),
    []
  );

  // View state: '/' opens the Basic Landing Page; '#studio' or '#ash=...' opens the Studio
  const [activeView, setActiveView] = useState<'studio' | 'about'>(() =>
    window.location.hash.startsWith('#studio') || initialShared ? 'studio' : 'about'
  );

  const openStudioView = (): void => {
    if (!window.location.hash.startsWith('#ash=')) {
      window.history.replaceState(null, '', '#studio');
    }
    setActiveView('studio');
  };

  const openLandingView = (): void => {
    window.history.replaceState(null, '', window.location.pathname);
    setActiveView('about');
  };

  // Blank file on startup (unless URL share hash is present)
  const [code, setCode] = useState<string>(initialShared?.code ?? '');
  const [fileName, setFileName] = useState<string>('untitled.ash');
  const [compiled, setCompiled] = useState<CompilationResult>(() =>
    compileAshProgram(initialShared?.code ?? '')
  );
  const [isCompiling, setIsCompiling] = useState<boolean>(false);

  // Resizable Pane State
  const [leftWidth, setLeftWidth] = useState<number>(DEFAULT_LEFT_WIDTH);
  const [isCodeExpanded, setIsCodeExpanded] = useState<boolean>(false);
  const [editorFontSize, setEditorFontSize] = useState<number>(13);
  const [cursorPos, setCursorPos] = useState<{ line: number; column: number }>({
    line: 1,
    column: 1,
  });

  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);
  const [drawerHeight, setDrawerHeight] = useState<number>(225);

  const [activeResize, setActiveResize] = useState<
    | { kind: 'left'; startX: number; startWidth: number }
    | { kind: 'drawer'; startY: number; startHeight: number }
    | null
  >(null);

  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  const [selectedMachineName, setSelectedMachineName] = useState<string>('');

  // Simulator State: Step Trace vs Multi-String Batch Test
  const [simMode, setSimMode] = useState<'step' | 'batch'>('step');
  const [testInput, setTestInput] = useState<string>(initialShared?.input ?? '');
  const [batchInput, setBatchInput] = useState<string>('\\e\n0\n1\n01\n10\n101\n1001');
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speedIdx, setSpeedIdx] = useState<number>(1);

  const [exportOpen, setExportOpen] = useState<boolean>(false);
  const [layoutNonce, setLayoutNonce] = useState<number>(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState<boolean>(false);

  const [focusLineRequest, setFocusLineRequest] = useState<{
    line: number;
    column: number;
    nonce: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Drag-resize handlers
  useEffect(() => {
    if (!activeResize) return;
    const onMove = (e: PointerEvent): void => {
      if (activeResize.kind === 'left') {
        const maxW = Math.max(420, window.innerWidth - 280);
        const nextW = Math.max(
          MIN_LEFT_WIDTH,
          Math.min(maxW, activeResize.startWidth + (e.clientX - activeResize.startX))
        );
        setIsCodeExpanded(false);
        setLeftWidth(nextW);
      } else if (activeResize.kind === 'drawer') {
        const maxH = Math.max(220, window.innerHeight - 220);
        const nextH = Math.max(
          135,
          Math.min(maxH, activeResize.startHeight - (e.clientY - activeResize.startY))
        );
        setDrawerHeight(nextH);
      }
    };
    const onUp = (): void => setActiveResize(null);

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [activeResize]);

  // Clamp leftWidth gracefully if window shrinks (prevents squeezing out right canvas)
  useEffect(() => {
    const onResize = (): void => {
      if (window.innerWidth < 760) {
        setLeftWidth((w) => Math.min(w, Math.max(MIN_LEFT_WIDTH, Math.floor(window.innerWidth * 0.48))));
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Live auto-compile debounced at 250ms
  const skipFirstEffect = useRef(true);
  useEffect(() => {
    if (skipFirstEffect.current) {
      skipFirstEffect.current = false;
      return;
    }
    setIsCompiling(true);
    const timer = window.setTimeout(() => {
      const res = compileAshProgram(code);
      setCompiled(res);
      setIsCompiling(false);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [code]);

  const activeMachine: AutomatonMachine | null = useMemo(() => {
    if (!compiled.valid || compiled.machines.length === 0) return null;
    if (selectedMachineName && compiled.machinesByName[selectedMachineName]) {
      return compiled.machinesByName[selectedMachineName];
    }
    return compiled.machines[0];
  }, [compiled, selectedMachineName]);

  useEffect(() => {
    if (activeMachine && activeMachine.name !== selectedMachineName) {
      setSelectedMachineName(activeMachine.name);
    }
  }, [activeMachine, selectedMachineName]);

  const trace = useMemo(() => {
    if (!activeMachine) return null;
    return buildSimulationTrace(activeMachine, testInput);
  }, [activeMachine, testInput]);

  const batchResults = useMemo(() => {
    if (!activeMachine || simMode !== 'batch') return [];
    return runBatchSimulation(activeMachine, batchInput);
  }, [activeMachine, simMode, batchInput]);

  useEffect(() => {
    setIsPlaying(false);
    setStepIndex(0);
  }, [activeMachine?.name, testInput]);

  const clampedStepIdx = trace
    ? Math.max(0, Math.min(stepIndex, trace.steps.length - 1))
    : 0;
  const currentStep = trace ? trace.steps[clampedStepIdx] : null;

  const verdict = useMemo(() => {
    if (!trace || !activeMachine) return 'RUNNING' as const;
    return evaluateStepVerdict(trace, clampedStepIdx, activeMachine);
  }, [trace, clampedStepIdx, activeMachine]);

  // Playback timer loop
  useEffect(() => {
    if (!isPlaying || !trace || !trace.validAlphabet) return;
    if (clampedStepIdx >= trace.steps.length - 1 || currentStep?.activeStates.length === 0) {
      setIsPlaying(false);
      return;
    }
    const intervalMs = SPEED_OPTIONS[speedIdx].ms;
    const id = window.setTimeout(() => {
      setStepIndex((s) => Math.min(s + 1, trace.steps.length - 1));
    }, intervalMs);
    return () => window.clearTimeout(id);
  }, [isPlaying, clampedStepIdx, trace, speedIdx, currentStep]);

  const applyImmediateCodeUpdate = (
    nextCode: string,
    preferredMachine?: string,
    nextFileName?: string
  ): void => {
    setCode(nextCode);
    if (nextFileName) setFileName(nextFileName);
    const immediate = compileAshProgram(nextCode);
    setCompiled(immediate);
    setIsCompiling(false);
    if (preferredMachine) {
      setSelectedMachineName(preferredMachine);
    } else if (immediate.machines[0]) {
      setSelectedMachineName(immediate.machines[0].name);
    } else {
      setSelectedMachineName('');
    }
    setStepIndex(0);
    setIsPlaying(false);
    setLayoutNonce((n) => n + 1);
  };

  const handlePresetChange = (e: React.ChangeEvent<HTMLSelectElement>): void => {
    const id = e.target.value;
    setSelectedPresetId(id);
    setStatusNotice(null);
    if (!id) {
      setTestInput('');
      applyImmediateCodeUpdate('', undefined, 'untitled.ash');
      return;
    }
    const preset = STUDIO_PRESETS.find((p) => p.id === id);
    if (preset) {
      setTestInput(preset.defaultTestInput);
      applyImmediateCodeUpdate(preset.code, preset.preferredMachine, `${preset.id}.ash`);
    }
  };

  const handleImportFile = (importedName: string, content: string): void => {
    setSelectedPresetId('');
    setStatusNotice(`Imported '${importedName}'`);
    openStudioView();
    applyImmediateCodeUpdate(content, undefined, importedName);
  };

  const handleFilePickerChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      handleImportFile(file.name, content);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCopyShareLink = async (): Promise<void> => {
    const hash = encodeStudioShareHash(code, testInput);
    const shareUrl = `${window.location.origin}${window.location.pathname}${hash}`;
    window.history.replaceState(null, '', hash);
    await navigator.clipboard.writeText(shareUrl);
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 1800);
  };

  const handleLocateStateInCode = (stateId: string): void => {
    const lines = code.split('\n');
    const escaped = stateId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const transRegex = new RegExp(`\\b${escaped}\\s*->`);
    let targetIdx = lines.findIndex((ln) => transRegex.test(ln));
    if (targetIdx === -1) {
      const anyRegex = new RegExp(`\\b${escaped}\\b`);
      targetIdx = lines.findIndex((ln) => anyRegex.test(ln));
    }
    if (targetIdx !== -1) {
      const col = Math.max(1, lines[targetIdx].indexOf(stateId) + 1);
      setFocusLineRequest({ line: targetIdx + 1, column: col, nonce: Date.now() });
    }
  };

  const replaceActiveMachineInCode = (
    replacementAsh: string,
    newMachineName: string
  ): void => {
    if (
      activeMachine &&
      compiled.machines.length > 1 &&
      activeMachine.sourceRange
    ) {
      const { startOffset, endOffset } = activeMachine.sourceRange;
      const updated =
        code.slice(0, startOffset) + replacementAsh + code.slice(endOffset);
      applyImmediateCodeUpdate(updated, newMachineName);
    } else {
      applyImmediateCodeUpdate(replacementAsh, newMachineName);
    }
  };

  const handleConvertNfaToDfa = (): void => {
    if (!activeMachine || activeMachine.machineType !== 'NFA') return;
    const existingNames = new Set(
      compiled.machines.filter((m) => m.name !== activeMachine.name).map((m) => m.name)
    );
    const result = convertNfaToDfa(activeMachine, existingNames);
    setStatusNotice(`${result.summary} (${result.mappingDescription.join(', ')})`);
    replaceActiveMachineInCode(result.ashCode, result.machine.name);
  };

  const handleMinimizeDfa = (): void => {
    if (!activeMachine || activeMachine.machineType !== 'DFA') return;
    const existingNames = new Set(
      compiled.machines.filter((m) => m.name !== activeMachine.name).map((m) => m.name)
    );
    const result = minimizeDfa(activeMachine, existingNames);

    if (result.machine.states.length === activeMachine.states.length) {
      setStatusNotice(
        `DFA '${activeMachine.name}' is already minimal (${activeMachine.states.length} states).`
      );
      return;
    }

    setStatusNotice(`${result.summary} (${result.mappingDescription.join(', ')})`);
    replaceActiveMachineInCode(result.ashCode, result.machine.name);
  };

  const handleTogglePlay = (): void => {
    if (!trace || !trace.validAlphabet) return;
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (clampedStepIdx >= trace.steps.length - 1 || currentStep?.activeStates.length === 0) {
      setStepIndex(0);
    }
    setIsPlaying(true);
  };

  const handleToggleExpandCode = (): void => {
    if (isCodeExpanded) {
      setIsCodeExpanded(false);
      setLeftWidth(DEFAULT_LEFT_WIDTH);
    } else {
      setIsCodeExpanded(true);
      setLeftWidth(Math.min(740, Math.round(window.innerWidth * 0.55)));
    }
  };

  const isBlankSource = code.trim().length === 0;

  const simulatorBadge = useMemo(() => {
    if (!activeMachine || !trace) return null;
    if (verdict === 'INVALID_SYMBOL') {
      return { text: 'Invalid Symbol', className: 'bg-[#fee2e2] text-[#b91c1c] border-[#fca5a5]' };
    }
    if (verdict === 'ACCEPTED') {
      return { text: 'Accepted', className: 'bg-[#dcfce7] text-[#15803d] border-[#86efac]' };
    }
    if (verdict === 'REJECTED') {
      return { text: 'Rejected', className: 'bg-[#fee2e2] text-[#b91c1c] border-[#fca5a5]' };
    }
    if (clampedStepIdx === 0) {
      return { text: 'Ready', className: 'bg-[#f3f4f6] text-[#374151] border-[#c4ccd4]' };
    }
    return { text: 'Stepping', className: 'bg-[#ffedd5] text-[#9a3412] border-[#fdba74]' };
  }, [activeMachine, trace, verdict, clampedStepIdx]);

  // Hidden file input shared between Landing Page and Studio
  const hiddenFileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".ash,.txt"
      onChange={handleFilePickerChange}
      className="hidden"
    />
  );

  if (activeView === 'about') {
    return (
      <>
        {hiddenFileInput}
        <LandingPage
          onOpenBlankStudio={() => {
            setSelectedPresetId('');
            setTestInput('');
            applyImmediateCodeUpdate('', undefined, 'untitled.ash');
            openStudioView();
          }}
          onOpenDemoExample={() => {
            setSelectedPresetId(DEFAULT_PRESET.id);
            setTestInput(DEFAULT_PRESET.defaultTestInput);
            applyImmediateCodeUpdate(
              DEFAULT_PRESET.code,
              DEFAULT_PRESET.preferredMachine,
              'demo.ash'
            );
            openStudioView();
          }}
          onTriggerImport={() => fileInputRef.current?.click()}
        />
      </>
    );
  }

  return (
    <div
      className={`h-screen w-screen flex flex-col bg-white text-[#1f2328] overflow-hidden ${
        activeResize?.kind === 'left'
          ? 'cursor-col-resize select-none'
          : activeResize?.kind === 'drawer'
            ? 'cursor-row-resize select-none'
            : ''
      }`}
    >
      {hiddenFileInput}

      {/* 1. TOP BAR — Wraps cleanly on narrow windows so buttons never clip */}
      <header className="min-h-11 shrink-0 px-3 py-1.5 bg-[#f3f5f7] border-b border-[#c4ccd4] flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 z-30">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-sm font-semibold text-[#1f2328] whitespace-nowrap">
            Ash Studio
          </span>

          <button
            type="button"
            onClick={openLandingView}
            className="px-2 py-0.5 rounded text-xs text-[#4b5563] hover:text-[#1f2328] hover:bg-[#e5e9ee] whitespace-nowrap cursor-pointer"
          >
            Home
          </button>

          <a
            href={ASH_LANG_GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            className="px-1.5 py-0.5 text-xs text-[#4b5563] hover:text-[#1f2328] hover:underline whitespace-nowrap hidden md:inline"
          >
            GitHub ↗
          </a>

          <div className="h-4 w-px bg-[#c4ccd4] hidden sm:block" />

          <label className="flex items-center gap-1.5 text-xs text-[#4b5563]">
            <span className="hidden sm:inline">Example:</span>
            <select
              value={selectedPresetId}
              onChange={handlePresetChange}
              aria-label="Load example automaton"
              className="max-w-[195px] sm:max-w-[235px] bg-white border border-[#c4ccd4] rounded px-2 py-1 text-xs text-[#1f2328] focus:outline-none focus:border-[#ea580c] cursor-pointer"
            >
              <option value="">— Blank File —</option>
              {STUDIO_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2.5 py-1 rounded bg-white hover:bg-[#f3f4f6] border border-[#c4ccd4] text-xs font-medium text-[#1f2328] whitespace-nowrap cursor-pointer"
          >
            Import .ash
          </button>
        </div>

        {/* Right Actions — Icons ONLY on Convert, Minimize, and Export */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {activeMachine?.machineType === 'NFA' && (
            <button
              type="button"
              onClick={handleConvertNfaToDfa}
              title="Run Powerset Construction (NFA to DFA)"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-white hover:bg-[#f3f4f6] border border-[#c4ccd4] text-xs font-medium text-[#1f2328] whitespace-nowrap cursor-pointer"
            >
              <GitBranch className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
              <span>Convert NFA to DFA</span>
            </button>
          )}

          {activeMachine?.machineType === 'DFA' && (
            <button
              type="button"
              onClick={handleMinimizeDfa}
              title="Run Hopcroft's DFA Minimization"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-white hover:bg-[#f3f4f6] border border-[#c4ccd4] text-xs font-medium text-[#1f2328] whitespace-nowrap cursor-pointer"
            >
              <Columns2 className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
              <span>Minimize DFA</span>
            </button>
          )}

          <button
            type="button"
            disabled={!activeMachine}
            onClick={() => setLayoutNonce((n) => n + 1)}
            className="px-2.5 py-1 rounded bg-white hover:bg-[#f3f4f6] disabled:opacity-45 border border-[#c4ccd4] text-xs font-medium text-[#1f2328] whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
          >
            Reset Layout
          </button>

          <button
            type="button"
            disabled={isBlankSource}
            onClick={handleCopyShareLink}
            title="Copy shareable URL containing your current .ash code"
            className="px-2.5 py-1 rounded bg-white hover:bg-[#f3f4f6] disabled:opacity-45 border border-[#c4ccd4] text-xs font-medium text-[#1f2328] whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
          >
            {linkCopied ? 'Link Copied' : 'Share Link'}
          </button>

          <button
            type="button"
            disabled={!activeMachine}
            onClick={() => setExportOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#ea580c] hover:bg-[#c2410c] disabled:opacity-45 text-xs font-medium text-white whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Export</span>
          </button>
        </div>
      </header>

      {/* MAIN SPLIT BODY */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* 2. LEFT PANE */}
        <aside
          style={{ width: leftWidth }}
          className="shrink-0 bg-white flex flex-col min-h-0 overflow-hidden"
        >
          {/* Editor Header — wraps cleanly if narrow */}
          <div className="min-h-8 shrink-0 px-3 py-1 bg-[#f3f5f7] border-b border-[#c4ccd4] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-[#1f2328] truncate max-w-[150px]">
                {fileName}
              </span>
              {isCompiling && (
                <span className="text-[11px] text-[#57606a]">compiling…</span>
              )}
              {compiled.valid && compiled.machines.length > 1 && (
                <select
                  value={activeMachine?.name ?? ''}
                  onChange={(e) => setSelectedMachineName(e.target.value)}
                  aria-label="Select active machine"
                  className="bg-white border border-[#c4ccd4] rounded px-1.5 py-0.5 text-[11px] font-mono text-[#1f2328] cursor-pointer"
                >
                  {compiled.machines.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name} ({m.originType})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-xs shrink-0">
              <div className="flex items-center bg-white border border-[#c4ccd4] rounded whitespace-nowrap">
                <button
                  type="button"
                  aria-label="Decrease font size"
                  onClick={() => setEditorFontSize((s) => Math.max(11, s - 1))}
                  className="px-1.5 py-0.5 text-[#4b5563] hover:text-[#1f2328] hover:bg-[#f3f4f6] cursor-pointer"
                >
                  −
                </button>
                <span className="px-1.5 font-mono text-[11px] text-[#4b5563] border-x border-[#c4ccd4]">
                  {editorFontSize}px
                </span>
                <button
                  type="button"
                  aria-label="Increase font size"
                  onClick={() => setEditorFontSize((s) => Math.min(18, s + 1))}
                  className="px-1.5 py-0.5 text-[#4b5563] hover:text-[#1f2328] hover:bg-[#f3f4f6] cursor-pointer"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                onClick={handleToggleExpandCode}
                className="px-2 py-0.5 rounded bg-white hover:bg-[#f3f4f6] border border-[#c4ccd4] text-[11px] text-[#4b5563] hover:text-[#1f2328] whitespace-nowrap cursor-pointer"
              >
                {isCodeExpanded ? 'Shrink' : 'Widen'}
              </button>
            </div>
          </div>

          {/* Code Editor with Bracket Auto-Completion & Drag-and-Drop .ash Import */}
          <CodeEditor
            value={code}
            onChange={(val) => {
              setSelectedPresetId('');
              setStatusNotice(null);
              setCode(val);
            }}
            onImportFileText={handleImportFile}
            diagnostics={compiled.diagnostics}
            fontSize={editorFontSize}
            onFontSizeChange={setEditorFontSize}
            onCursorChange={setCursorPos}
            focusLineRequest={focusLineRequest}
          />

          {/* Compiler Status / Diagnostics */}
          <div className="shrink-0 border-t border-[#c4ccd4] bg-[#f3f5f7] px-3 py-2 max-h-36 overflow-y-auto text-xs">
            {isBlankSource ? (
              <div className="text-[#4b5563]">Ready — file is empty.</div>
            ) : compiled.valid ? (
              activeMachine ? (
                <div className="space-y-0.5">
                  <div className="flex items-center justify-between font-medium text-[#1f2328]">
                    <span>
                      Valid {activeMachine.machineType}: {activeMachine.states.length}{' '}
                      {activeMachine.states.length === 1 ? 'state' : 'states'},{' '}
                      {activeMachine.transitions.length}{' '}
                      {activeMachine.transitions.length === 1 ? 'transition' : 'transitions'}
                    </span>
                    <span className="font-mono text-[11px] text-[#4b5563]">
                      |Σ| = {activeMachine.alphabet.length}
                    </span>
                  </div>
                  {statusNotice && (
                    <div className="text-[11px] text-[#9a3412]">{statusNotice}</div>
                  )}
                  {!statusNotice &&
                    activeMachine.notes.map((note, idx) => (
                      <div key={idx} className="text-[11px] text-[#4b5563]">
                        {note}
                      </div>
                    ))}
                </div>
              ) : (
                <div className="text-[#4b5563]">
                  Comments only — declare a dfa, nfa, or regex block to simulate.
                </div>
              )
            ) : (
              <div className="space-y-1">
                <div className="font-semibold text-[#b91c1c]">
                  {compiled.diagnostics.length}{' '}
                  {compiled.diagnostics.length === 1 ? 'Compiler Error' : 'Compiler Errors'}
                </div>
                {compiled.diagnostics.map((diag, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      setFocusLineRequest({
                        line: diag.line,
                        column: diag.column,
                        nonce: Date.now() + idx,
                      })
                    }
                    className="w-full text-left px-2 py-1 rounded bg-[#fef2f2] hover:bg-[#fee2e2] border border-[#fca5a5] text-[#991b1b] cursor-pointer"
                  >
                    <span className="font-mono text-[11px] font-semibold">
                      Line {diag.line}, Col {diag.column}:{' '}
                    </span>
                    <span className="text-[11px]">{diag.message}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Simulator Section (Step Trace + Batch Test Mode) */}
          <div className="shrink-0 border-t border-[#c4ccd4] bg-[#fafbfc] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-white border border-[#c4ccd4] rounded p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setSimMode('step')}
                  className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                    simMode === 'step'
                      ? 'bg-[#fff7ed] text-[#9a3412]'
                      : 'text-[#4b5563] hover:text-[#1f2328]'
                  }`}
                >
                  Step Trace
                </button>
                <button
                  type="button"
                  onClick={() => setSimMode('batch')}
                  className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                    simMode === 'batch'
                      ? 'bg-[#fff7ed] text-[#9a3412]'
                      : 'text-[#4b5563] hover:text-[#1f2328]'
                  }`}
                >
                  Batch Test
                </button>
              </div>

              {simMode === 'step' && simulatorBadge && (
                <span
                  className={`px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${simulatorBadge.className}`}
                >
                  {simulatorBadge.text}
                </span>
              )}
            </div>

            {simMode === 'step' ? (
              <>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    disabled={!activeMachine}
                    value={testInput}
                    onChange={(e) => setTestInput(e.target.value)}
                    placeholder={
                      activeMachine
                        ? 'Enter test string (leave empty for ε)…'
                        : 'Load or write an automaton first…'
                    }
                    aria-label="Simulation test string"
                    className="flex-1 min-w-0 bg-white disabled:bg-[#f3f4f6] border border-[#c4ccd4] focus:border-[#ea580c] rounded px-2.5 py-1 font-mono text-xs text-[#1f2328] placeholder:text-[#6e7781] focus:outline-none"
                  />
                  {testInput.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTestInput('')}
                      className="px-2 py-1 rounded bg-white hover:bg-[#f3f4f6] border border-[#c4ccd4] text-xs text-[#4b5563] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {/* Responsive Wrapping Playback Controls — Buttons Never Clip or Wrap Mid-Word */}
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      disabled={!trace || clampedStepIdx === 0}
                      onClick={() => {
                        setIsPlaying(false);
                        setStepIndex(0);
                      }}
                      className="px-2 py-1 rounded bg-white hover:bg-[#f3f4f6] disabled:opacity-40 border border-[#c4ccd4] text-xs text-[#1f2328] whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      Reset
                    </button>

                    <button
                      type="button"
                      disabled={!trace || clampedStepIdx === 0}
                      onClick={() => {
                        setIsPlaying(false);
                        setStepIndex((s) => Math.max(0, s - 1));
                      }}
                      className="px-2 py-1 rounded bg-white hover:bg-[#f3f4f6] disabled:opacity-40 border border-[#c4ccd4] text-xs text-[#1f2328] whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      ← Back
                    </button>

                    <button
                      type="button"
                      disabled={!trace || !trace.validAlphabet || trace.symbols.length === 0}
                      onClick={handleTogglePlay}
                      className="px-2.5 py-1 rounded bg-[#ea580c] hover:bg-[#c2410c] disabled:opacity-40 text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      {isPlaying ? 'Pause' : 'Play'}
                    </button>

                    <button
                      type="button"
                      disabled={
                        !trace || !trace.validAlphabet || clampedStepIdx >= trace.steps.length - 1
                      }
                      onClick={() => {
                        setIsPlaying(false);
                        if (trace) {
                          setStepIndex((s) => Math.min(trace.steps.length - 1, s + 1));
                        }
                      }}
                      className="px-2 py-1 rounded bg-white hover:bg-[#f3f4f6] disabled:opacity-40 border border-[#c4ccd4] text-xs text-[#1f2328] whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      Step →
                    </button>
                  </div>

                  <label className="flex items-center gap-1 text-xs text-[#4b5563] whitespace-nowrap shrink-0">
                    <span>Speed:</span>
                    <select
                      value={speedIdx}
                      onChange={(e) => setSpeedIdx(Number(e.target.value))}
                      className="bg-white border border-[#c4ccd4] rounded px-1.5 py-0.5 text-xs text-[#1f2328] cursor-pointer"
                    >
                      {SPEED_OPTIONS.map((opt, idx) => (
                        <option key={opt.label} value={idx}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Aligned Input Tape */}
                <div className="rounded bg-white border border-[#c4ccd4] p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#4b5563]">
                    <span>
                      Input Tape
                      {trace && trace.validAlphabet && trace.symbols.length > 0
                        ? ` (Step ${clampedStepIdx} of ${trace.symbols.length})`
                        : ''}
                    </span>
                    {trace && trace.validAlphabet && trace.symbols.length > 0 && (
                      <span className="text-[10px]">Click cell to jump</span>
                    )}
                  </div>

                  {!activeMachine ? (
                    <div className="text-xs text-[#6e7781] py-1">No active automaton.</div>
                  ) : trace && trace.symbols.length === 0 ? (
                    <div className="flex items-center gap-2 py-0.5">
                      <div className="px-2.5 h-8 rounded flex items-center justify-center font-mono text-xs border border-[#ea580c] bg-[#ffedd5] text-[#9a3412] font-semibold">
                        ε (empty string)
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-end gap-1 overflow-x-auto pb-1 pt-3">
                      <button
                        type="button"
                        disabled={!trace || !trace.validAlphabet}
                        onClick={() => {
                          setIsPlaying(false);
                          setStepIndex(0);
                        }}
                        title="Jump to Start (before reading any symbol)"
                        className={`relative shrink-0 px-2 h-8 rounded flex items-center justify-center text-[11px] border cursor-pointer ${
                          clampedStepIdx === 0 && trace?.validAlphabet
                            ? 'border-[#ea580c] bg-[#ffedd5] text-[#9a3412] font-semibold'
                            : 'border-[#c4ccd4] bg-[#f3f5f7] text-[#4b5563] hover:bg-[#e5e9ee]'
                        }`}
                      >
                        {clampedStepIdx === 0 && trace?.validAlphabet && (
                          <span className="absolute -top-3.5 text-[9px] leading-none text-[#ea580c]">
                            ▼
                          </span>
                        )}
                        Start
                      </button>

                      {(trace?.symbols ?? Array.from(testInput)).map((ch, idx) => {
                        const isInvalidChar =
                          trace && !trace.validAlphabet && trace.invalidSymbolInfo?.index === idx;
                        const isCurrentReadCell =
                          trace && trace.validAlphabet && currentStep?.consumedIndex === idx;
                        const isAlreadyRead =
                          trace &&
                          trace.validAlphabet &&
                          currentStep?.consumedIndex !== null &&
                          currentStep !== null &&
                          idx < currentStep.consumedIndex;

                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={!trace || !trace.validAlphabet}
                            onClick={() => {
                              setIsPlaying(false);
                              setStepIndex(idx + 1);
                            }}
                            title={`Step ${idx + 1}: after reading "${ch}"`}
                            className={`relative shrink-0 w-7 h-8 rounded flex items-center justify-center font-mono text-xs border cursor-pointer disabled:cursor-default ${
                              isInvalidChar
                                ? 'border-[#dc2626] bg-[#fee2e2] text-[#b91c1c] font-bold'
                                : isCurrentReadCell
                                  ? 'border-[#ea580c] bg-[#ffedd5] text-[#9a3412] font-bold'
                                  : isAlreadyRead
                                    ? 'border-[#c4ccd4] bg-[#f3f4f6] text-[#57606a]'
                                    : 'border-[#c4ccd4] bg-white text-[#1f2328] hover:border-[#6e7781]'
                            }`}
                          >
                            {isCurrentReadCell && (
                              <span className="absolute -top-3.5 text-[9px] leading-none text-[#ea580c]">
                                ▼
                              </span>
                            )}
                            {ch === ' ' ? '␣' : ch}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {currentStep && (
                    <div
                      className={`text-xs leading-snug ${
                        !trace?.validAlphabet ? 'text-[#b91c1c]' : 'text-[#374151]'
                      }`}
                    >
                      {currentStep.summary}
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Multi-String Batch Testing Lab */
              <div className="space-y-2">
                <div className="text-[11px] text-[#4b5563]">
                  One test word per line (use <code className="font-mono">\e</code> for empty
                  string). Click a result row to trace it step-by-step:
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <textarea
                    rows={5}
                    disabled={!activeMachine}
                    value={batchInput}
                    onChange={(e) => setBatchInput(e.target.value)}
                    aria-label="Batch test inputs"
                    className="w-full bg-white disabled:bg-[#f3f4f6] border border-[#c4ccd4] focus:border-[#ea580c] rounded p-2 font-mono text-xs text-[#1f2328] resize-none focus:outline-none"
                  />
                  <div className="max-h-[118px] overflow-y-auto bg-white border border-[#c4ccd4] rounded divide-y divide-[#e5e7eb]">
                    {!activeMachine ? (
                      <div className="p-2 text-xs text-[#6e7781]">No machine loaded.</div>
                    ) : (
                      batchResults.map((r, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setTestInput(r.normalizedInput);
                            setSimMode('step');
                          }}
                          className="w-full px-2 py-1 text-left flex items-center justify-between gap-1 hover:bg-[#f6f8fa] text-xs cursor-pointer"
                        >
                          <span className="font-mono truncate text-[#1f2328]">
                            {r.normalizedInput === ''
                              ? 'ε'
                              : `"${escapeAshSymbol(r.normalizedInput)}"`}
                          </span>
                          <span
                            className={`font-semibold text-[10px] shrink-0 px-1.5 py-0.2 rounded ${
                              !r.validAlphabet
                                ? 'text-[#b91c1c] bg-[#fee2e2]'
                                : r.accepted
                                  ? 'text-[#15803d] bg-[#dcfce7]'
                                  : 'text-[#b91c1c] bg-[#fee2e2]'
                            }`}
                          >
                            {!r.validAlphabet ? '∉ Σ' : r.accepted ? 'ACCEPT' : 'REJECT'}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* DRAGGABLE VERTICAL RESIZE DIVIDER */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize code editor pane"
          title="Drag to resize editor width (double-click to reset)"
          onPointerDown={(e) => {
            e.preventDefault();
            setActiveResize({
              kind: 'left',
              startX: e.clientX,
              startWidth: leftWidth,
            });
          }}
          onDoubleClick={() => {
            setIsCodeExpanded(false);
            setLeftWidth(DEFAULT_LEFT_WIDTH);
          }}
          className={`w-1 shrink-0 cursor-col-resize z-20 ${
            activeResize?.kind === 'left'
              ? 'bg-[#ea580c]'
              : 'bg-[#c4ccd4] hover:bg-[#6e7781]'
          }`}
        />

        {/* 3 & 4. RIGHT WORKSPACE */}
        <main className="flex-1 min-w-0 min-h-0 flex flex-col bg-white relative">
          <GraphCanvas
            machine={activeMachine}
            isBlankSource={isBlankSource}
            activeStateSet={currentStep?.activeStateSet ?? new Set()}
            traversedEdgeIds={currentStep?.traversedEdgeIds ?? new Set()}
            isInitialStep={clampedStepIdx === 0}
            verdict={verdict}
            layoutResetNonce={layoutNonce}
            onSelectStateInCode={handleLocateStateInCode}
          />

          <FormalDrawer
            machine={activeMachine}
            activeStateSet={currentStep?.activeStateSet ?? new Set()}
            firedCells={currentStep?.firedCells ?? []}
            isOpen={drawerOpen}
            height={drawerHeight}
            onResizeStart={(e) => {
              e.preventDefault();
              setActiveResize({
                kind: 'drawer',
                startY: e.clientY,
                startHeight: drawerHeight,
              });
            }}
            onToggle={() => setDrawerOpen((o) => !o)}
            onLoadSampleWord={(word) => {
              setTestInput(word);
              setSimMode('step');
            }}
          />
        </main>
      </div>

      {/* PLAIN BOTTOM STATUS BAR */}
      <footer className="h-6 shrink-0 px-3 bg-[#f3f5f7] border-t border-[#c4ccd4] flex items-center justify-between text-[11px] text-[#4b5563] select-none">
        <div className="truncate">
          {isBlankSource
            ? 'Empty file'
            : compiled.valid
              ? activeMachine
                ? `${activeMachine.name} (${activeMachine.machineType})`
                : 'Ready'
              : `${compiled.diagnostics.length} error(s)`}
        </div>
        <div className="font-mono shrink-0">
          Ln {cursorPos.line}, Col {cursorPos.column}
        </div>
      </footer>

      {exportOpen && activeMachine && (
        <ExportModal machine={activeMachine} onClose={() => setExportOpen(false)} />
      )}
    </div>
  );
};

export default App;
