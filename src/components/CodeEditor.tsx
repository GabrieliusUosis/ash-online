import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CompilerDiagnostic } from '../compiler/AshAnalyzer';
import { Token, tokenizeAsh } from '../compiler/AshLexer';

export interface CodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  onImportFileText?: (fileName: string, content: string) => void;
  diagnostics: CompilerDiagnostic[];
  fontSize?: number;
  onFontSizeChange?: (nextSize: number) => void;
  onCursorChange?: (pos: { line: number; column: number }) => void;
  focusLineRequest?: { line: number; column: number; nonce: number } | null;
}

const BRACKET_PAIRS: Readonly<Record<string, string>> = {
  '{': '}',
  '(': ')',
  '[': ']',
};

const CLOSING_BRACKETS = new Set<string>(['}', ')', ']']);

function getTokenClassName(token: Token): string {
  switch (token.type) {
    case 'DFA':
    case 'NFA':
    case 'REGEX':
      return 'text-[#7c2d12] font-semibold';
    case 'ALPHABET':
    case 'STATES':
    case 'START':
    case 'ACCEPT':
    case 'TRANSITIONS':
      return 'text-[#0550ae] font-medium';
    case 'STRING':
      return 'text-[#b45309]';
    case 'EPSILON':
      return 'text-[#ea580c] font-semibold';
    case 'ARROW':
    case 'ASSIGN':
    case 'PIPE':
    case 'STAR':
    case 'PLUS':
    case 'QUESTION':
      return 'text-[#374151]';
    case 'COLON':
    case 'COMMA':
    case 'LBRACE':
    case 'RBRACE':
    case 'LPAREN':
    case 'RPAREN':
      return 'text-[#4b5563]';
    case 'COMMENT':
      return 'text-[#57606a] italic';
    case 'UNKNOWN':
      return 'text-[#dc2626] underline decoration-wavy decoration-[#dc2626]';
    case 'ID':
    default:
      return 'text-[#1f2328]';
  }
}

export function computeLineColumnOffset(text: string, line: number, column: number): number {
  const splitLines = text.split('\n');
  const targetLineIdx = Math.max(0, Math.min(line - 1, splitLines.length - 1));
  let charOffset = 0;
  for (let i = 0; i < targetLineIdx; i += 1) {
    charOffset += splitLines[i].length + 1;
  }
  const colOffset = Math.max(
    0,
    Math.min(column - 1, splitLines[targetLineIdx]?.length ?? 0)
  );
  return charOffset + colOffset;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  value,
  onChange,
  onImportFileText,
  diagnostics,
  fontSize = 13,
  onFontSizeChange,
  onCursorChange,
  focusLineRequest,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const lastHandledNonceRef = useRef<number | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const lineHeight = Math.round(fontSize * 1.62);
  const lines = useMemo(() => value.split('\n'), [value]);

  const errorLineSet = useMemo(() => {
    const s = new Set<number>();
    for (const d of diagnostics) {
      if (d.severity === 'error') {
        s.add(d.line);
      }
    }
    return s;
  }, [diagnostics]);

  const highlightedTokens = useMemo(() => {
    return tokenizeAsh(value, true).tokens;
  }, [value]);

  const reportCursor = (ta: HTMLTextAreaElement): void => {
    if (!onCursorChange) return;
    const pos = ta.selectionStart ?? 0;
    const upToCursor = ta.value.slice(0, pos);
    const lastNewline = upToCursor.lastIndexOf('\n');
    const line = upToCursor.split('\n').length;
    const column = lastNewline === -1 ? pos + 1 : pos - lastNewline;
    onCursorChange({ line, column });
  };

  const applyEditAndPlaceCursor = (
    nextText: string,
    selStart: number,
    selEnd = selStart
  ): void => {
    onChange(nextText);
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.selectionStart = selStart;
        textareaRef.current.selectionEnd = selEnd;
        reportCursor(textareaRef.current);
      }
    });
  };

  useEffect(() => {
    if (!focusLineRequest || !textareaRef.current) return;
    if (lastHandledNonceRef.current === focusLineRequest.nonce) return;
    lastHandledNonceRef.current = focusLineRequest.nonce;

    const ta = textareaRef.current;
    const pos = computeLineColumnOffset(ta.value, focusLineRequest.line, focusLineRequest.column);
    const targetLineIdx = Math.max(0, focusLineRequest.line - 1);
    ta.focus();
    ta.setSelectionRange(pos, pos);
    const targetScrollTop = Math.max(0, targetLineIdx * lineHeight - lineHeight * 3);
    ta.scrollTop = targetScrollTop;
    if (backdropRef.current) backdropRef.current.scrollTop = targetScrollTop;
    if (gutterRef.current) gutterRef.current.scrollTop = targetScrollTop;
    reportCursor(ta);
  }, [focusLineRequest, lineHeight]);

  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>): void => {
    const { scrollTop, scrollLeft } = e.currentTarget;
    if (backdropRef.current) {
      backdropRef.current.scrollTop = scrollTop;
      backdropRef.current.scrollLeft = scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = scrollTop;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    // Font zoom shortcuts
    if ((e.ctrlKey || e.metaKey) && onFontSizeChange) {
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        onFontSizeChange(Math.min(18, fontSize + 1));
        return;
      }
      if (e.key === '-') {
        e.preventDefault();
        onFontSizeChange(Math.max(11, fontSize - 1));
        return;
      }
      if (e.key === '0') {
        e.preventDefault();
        onFontSizeChange(13);
        return;
      }
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const ta = e.currentTarget;
    const curVal = ta.value;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;

    // 1. Tab -> 4 spaces
    if (e.key === 'Tab') {
      e.preventDefault();
      const indent = '    ';
      const next = curVal.slice(0, start) + indent + curVal.slice(end);
      applyEditAndPlaceCursor(next, start + indent.length);
      return;
    }

    // 2. Opening bracket auto-completion: {, (, [
    if (Object.prototype.hasOwnProperty.call(BRACKET_PAIRS, e.key)) {
      e.preventDefault();
      const open = e.key;
      const close = BRACKET_PAIRS[open];
      const selected = curVal.slice(start, end);
      const next = curVal.slice(0, start) + open + selected + close + curVal.slice(end);
      applyEditAndPlaceCursor(next, start + 1, end + 1);
      return;
    }

    // 3. Skip-over closing bracket: }, ), ]
    if (CLOSING_BRACKETS.has(e.key) && start === end && curVal[start] === e.key) {
      e.preventDefault();
      applyEditAndPlaceCursor(curVal, start + 1);
      return;
    }

    // 4. Double-quote auto-completion & skip-over: "
    if (e.key === '"') {
      const prevChar = start > 0 ? curVal[start - 1] : '';
      if (prevChar !== '\\') {
        if (start === end && curVal[start] === '"') {
          e.preventDefault();
          applyEditAndPlaceCursor(curVal, start + 1);
          return;
        }
        e.preventDefault();
        const selected = curVal.slice(start, end);
        const next = curVal.slice(0, start) + '"' + selected + '"' + curVal.slice(end);
        applyEditAndPlaceCursor(next, start + 1, end + 1);
        return;
      }
    }

    // 5. Smart Enter inside {|}: auto-indent block and place closing brace on aligned new line
    if (e.key === 'Enter' && start === end) {
      const lineStart = curVal.lastIndexOf('\n', start - 1) + 1;
      const currentLineBefore = curVal.slice(lineStart, start);
      const leadingIndent = currentLineBefore.match(/^[ \t]*/)?.[0] ?? '';

      if (curVal[start - 1] === '{' && curVal[start] === '}') {
        e.preventDefault();
        const innerIndent = leadingIndent + '    ';
        const insertion = `\n${innerIndent}\n${leadingIndent}`;
        const next = curVal.slice(0, start) + insertion + curVal.slice(end);
        applyEditAndPlaceCursor(next, start + 1 + innerIndent.length);
        return;
      }

      if (leadingIndent.length > 0 || currentLineBefore.trimEnd().endsWith('{')) {
        e.preventDefault();
        const extra = currentLineBefore.trimEnd().endsWith('{') ? '    ' : '';
        const nextIndent = leadingIndent + extra;
        const next = curVal.slice(0, start) + '\n' + nextIndent + curVal.slice(end);
        applyEditAndPlaceCursor(next, start + 1 + nextIndent.length);
        return;
      }
    }

    // 6. Backspace inside empty bracket/quote pair: {}, (), [], ""
    if (e.key === 'Backspace' && start === end && start > 0 && start < curVal.length) {
      const prev = curVal[start - 1];
      const nextCh = curVal[start];
      const isMatchingEmptyPair =
        (BRACKET_PAIRS[prev] && BRACKET_PAIRS[prev] === nextCh) ||
        (prev === '"' && nextCh === '"');
      if (isMatchingEmptyPair) {
        e.preventDefault();
        const updated = curVal.slice(0, start - 1) + curVal.slice(start + 1);
        applyEditAndPlaceCursor(updated, start - 1);
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (onImportFileText) {
        onImportFileText(file.name, text);
      } else {
        onChange(text);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      style={{ fontSize: `${fontSize}px`, lineHeight: `${lineHeight}px` }}
      className={`relative flex flex-1 min-h-0 bg-white font-mono select-none overflow-hidden ${
        isDragOver ? 'ring-2 ring-inset ring-[#ea580c]' : ''
      }`}
    >
      {isDragOver && (
        <div className="absolute inset-2 z-30 rounded border-2 border-dashed border-[#ea580c] bg-[#fff7ed]/90 flex items-center justify-center text-xs font-sans font-semibold text-[#9a3412] pointer-events-none">
          Drop .ash file to import
        </div>
      )}

      {/* Line numbers gutter */}
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="w-11 shrink-0 bg-[#f3f5f7] border-r border-[#c4ccd4] py-2.5 overflow-hidden text-right pr-2.5 select-none"
      >
        {lines.map((_, idx) => {
          const lineNum = idx + 1;
          const hasErr = errorLineSet.has(lineNum);
          return (
            <div
              key={lineNum}
              style={{ height: `${lineHeight}px`, fontSize: `${Math.max(10, fontSize - 2)}px` }}
              className={`flex items-center justify-end gap-1 ${
                hasErr ? 'text-[#dc2626] font-bold' : 'text-[#6e7781]'
              }`}
            >
              <span>{lineNum}</span>
            </div>
          );
        })}
      </div>

      {/* Synchronized Editor Layer */}
      <div className="relative flex-1 min-w-0 min-h-0">
        <div
          ref={backdropRef}
          aria-hidden="true"
          className="absolute inset-0 overflow-hidden pointer-events-none py-2.5 px-3"
        >
          <div className="absolute inset-x-0 top-2.5 pointer-events-none">
            {lines.map((_, idx) => {
              const hasErr = errorLineSet.has(idx + 1);
              return (
                <div
                  key={idx}
                  style={{ height: `${lineHeight}px` }}
                  className={`w-full ${hasErr ? 'bg-[#fee2e2]' : ''}`}
                />
              );
            })}
          </div>

          {value.length === 0 ? (
            <div
              style={{ fontSize: `${fontSize}px`, lineHeight: `${lineHeight}px` }}
              className="text-[#6e7781] whitespace-pre"
            >
              {'// Write a dfa, nfa, or regex here'}
            </div>
          ) : (
            <pre
              style={{ fontSize: `${fontSize}px`, lineHeight: `${lineHeight}px` }}
              className="relative m-0 p-0 font-mono whitespace-pre"
            >
              {highlightedTokens.map((tok, i) =>
                tok.type === 'WS' ? (
                  tok.text
                ) : (
                  <span key={i} className={getTokenClassName(tok)}>
                    {tok.text}
                  </span>
                )
              )}
              {value.endsWith('\n') ? ' ' : ''}
            </pre>
          )}
        </div>

        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            reportCursor(e.currentTarget);
          }}
          onScroll={handleScroll}
          onKeyDown={handleKeyDown}
          onKeyUp={(e) => reportCursor(e.currentTarget)}
          onClick={(e) => reportCursor(e.currentTarget)}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          style={{ fontSize: `${fontSize}px`, lineHeight: `${lineHeight}px` }}
          aria-label="ash DSL code editor"
          className="code-input absolute inset-0 w-full h-full resize-none bg-transparent text-transparent caret-[#1f2328] py-2.5 px-3 m-0 font-mono whitespace-pre overflow-auto focus:outline-none selection:bg-[#ea580c]/20 selection:text-transparent"
        />
      </div>
    </div>
  );
};
