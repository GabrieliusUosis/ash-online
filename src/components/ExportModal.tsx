import React, { useMemo, useState } from 'react';
import { AutomatonMachine, formatMachineToAsh } from '../compiler/AshAnalyzer';
import {
  exportMachineToDot,
  exportMachineToJson,
  exportMachineToLatexTikz,
} from '../engine/AutomataAlgorithms';

export interface ExportModalProps {
  machine: AutomatonMachine;
  onClose: () => void;
}

type ExportFormat = 'ash' | 'dot' | 'tikz' | 'json';

export const ExportModal: React.FC<ExportModalProps> = ({ machine, onClose }) => {
  const [format, setFormat] = useState<ExportFormat>('ash');
  const [copied, setCopied] = useState(false);

  const exportedText = useMemo(() => {
    if (format === 'dot') return exportMachineToDot(machine);
    if (format === 'tikz') return exportMachineToLatexTikz(machine);
    if (format === 'json') return exportMachineToJson(machine);
    return formatMachineToAsh(machine);
  }, [machine, format]);

  const handleCopy = async (): Promise<void> => {
    await navigator.clipboard.writeText(exportedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = (): void => {
    const ext =
      format === 'dot'
        ? 'dot'
        : format === 'tikz'
          ? 'tex'
          : format === 'json'
            ? 'json'
            : 'ash';
    const blob = new Blob([exportedText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${machine.name}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border border-[#c4ccd4] rounded-md shadow-xl overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 bg-[#f3f5f7] border-b border-[#c4ccd4] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#1f2328]">
            Export Automaton — <span className="font-mono">{machine.name}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-0.5 rounded text-xs text-[#4b5563] hover:text-[#1f2328] hover:bg-[#e5e9ee] cursor-pointer"
          >
            Close
          </button>
        </div>

        <div className="px-4 py-2 bg-white border-b border-[#c4ccd4] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'ash', label: 'Ash (.ash)' },
                { id: 'dot', label: 'Graphviz (.dot)' },
                { id: 'tikz', label: 'LaTeX TikZ (.tex)' },
                { id: 'json', label: 'JSON (.json)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFormat(tab.id);
                  setCopied(false);
                }}
                className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer ${
                  format === tab.id
                    ? 'bg-[#fff7ed] border-[#ea580c] text-[#9a3412]'
                    : 'bg-[#f6f8fa] border-[#c4ccd4] text-[#4b5563] hover:text-[#1f2328]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="px-3 py-1 rounded bg-[#f6f8fa] hover:bg-[#eaeef2] border border-[#c4ccd4] text-xs font-medium text-[#1f2328] cursor-pointer"
            >
              {copied ? 'Copied' : 'Copy'}
            </button>

            <button
              type="button"
              onClick={handleDownload}
              className="px-3 py-1 rounded bg-[#ea580c] hover:bg-[#c2410c] text-xs font-medium text-white cursor-pointer"
            >
              Download
            </button>
          </div>
        </div>

        <pre className="flex-1 overflow-auto p-4 m-0 bg-[#f6f8fa] font-mono text-xs leading-relaxed text-[#1f2328]">
          {exportedText}
        </pre>
      </div>
    </div>
  );
};
