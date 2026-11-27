export type TokenType =
  | 'DFA'
  | 'NFA'
  | 'REGEX'
  | 'ALPHABET'
  | 'STATES'
  | 'START'
  | 'ACCEPT'
  | 'TRANSITIONS'
  | 'ARROW'
  | 'COLON'
  | 'COMMA'
  | 'LBRACE'
  | 'RBRACE'
  | 'LPAREN'
  | 'RPAREN'
  | 'ASSIGN'
  | 'PIPE'
  | 'STAR'
  | 'PLUS'
  | 'QUESTION'
  | 'EPSILON'
  | 'ID'
  | 'STRING'
  | 'COMMENT'
  | 'WS'
  | 'UNKNOWN'
  | 'EOF';

export interface Token {
  type: TokenType;
  text: string;
  line: number;       // 1-based line
  column: number;     // 1-based column
  endLine: number;
  endColumn: number;  // 1-based exclusive column
  startOffset: number;
  endOffset: number;
}

export interface LexerDiagnostic {
  stage: 'lexer';
  severity: 'error';
  message: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

export interface LexResult {
  tokens: Token[];
  diagnostics: LexerDiagnostic[];
}

export const ASH_KEYWORDS: Readonly<Record<string, TokenType>> = {
  dfa: 'DFA',
  nfa: 'NFA',
  regex: 'REGEX',
  alphabet: 'ALPHABET',
  states: 'STATES',
  start: 'START',
  accept: 'ACCEPT',
  transitions: 'TRANSITIONS',
};

const SINGLE_CHAR_TOKENS: Readonly<Record<string, TokenType>> = {
  ':': 'COLON',
  ',': 'COMMA',
  '{': 'LBRACE',
  '}': 'RBRACE',
  '(': 'LPAREN',
  ')': 'RPAREN',
  '=': 'ASSIGN',
  '|': 'PIPE',
  '*': 'STAR',
  '+': 'PLUS',
  '?': 'QUESTION',
};

function isIdentStart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    code === 95 // _
  );
}

function isIdentPart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    isIdentStart(ch) ||
    (code >= 48 && code <= 57) // 0-9
  );
}

function isDigit(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

/**
 * Unescapes a double-quoted `ash` STRING token literal (`"..."`),
 * matching `ash-lang/src/formatter.py::unescape_string`.
 */
export function unescapeAshString(tokenText: string): string {
  const inner = tokenText.slice(1, -1);
  const escapes: Record<string, string> = {
    n: '\n',
    t: '\t',
    r: '\r',
    '\\': '\\',
    '"': '"',
  };
  let out = '';
  let i = 0;
  while (i < inner.length) {
    if (inner[i] === '\\' && i + 1 < inner.length) {
      const next = inner[i + 1];
      out += Object.prototype.hasOwnProperty.call(escapes, next) ? escapes[next] : next;
      i += 2;
    } else {
      out += inner[i];
      i += 1;
    }
  }
  return out;
}

/**
 * Escapes a symbol for `ash` STRING serialization,
 * matching `ash-lang/src/formatter.py::escape_symbol`.
 */
export function escapeAshSymbol(symbol: string): string {
  const escapes: Record<string, string> = {
    '\\': '\\\\',
    '"': '\\"',
    '\n': '\\n',
    '\t': '\\t',
    '\r': '\\r',
  };
  let out = '';
  for (const ch of symbol) {
    out += Object.prototype.hasOwnProperty.call(escapes, ch) ? escapes[ch] : ch;
  }
  return out;
}

/**
 * Tokenizes `ash` source code strictly according to `grammar/AutomataLexer.g4`.
 * When `includeTrivia` is true, `WS`, `COMMENT`, and `UNKNOWN` tokens are retained
 * for exact syntax highlighting in `CodeEditor.tsx`.
 */
export function tokenizeAsh(source: string, includeTrivia = false): LexResult {
  const tokens: Token[] = [];
  const diagnostics: LexerDiagnostic[] = [];

  let i = 0;
  let line = 1;
  let column = 1;
  const len = source.length;

  const advance = (): string => {
    const ch = source[i];
    i += 1;
    if (ch === '\n') {
      line += 1;
      column = 1;
    } else if (ch === '\r') {
      if (i < len && source[i] === '\n') {
        // \r\n handled when \n is consumed next, keep column temporarily
        column += 1;
      } else {
        line += 1;
        column = 1;
      }
    } else {
      column += 1;
    }
    return ch;
  };

  while (i < len) {
    const startOffset = i;
    const startLine = line;
    const startColumn = column;
    const ch = source[i];

    // 1. Whitespace: [ \t\r\n]+
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      while (i < len && (source[i] === ' ' || source[i] === '\t' || source[i] === '\r' || source[i] === '\n')) {
        advance();
      }
      if (includeTrivia) {
        tokens.push({
          type: 'WS',
          text: source.slice(startOffset, i),
          line: startLine,
          column: startColumn,
          endLine: line,
          endColumn: column,
          startOffset,
          endOffset: i,
        });
      }
      continue;
    }

    // 2. Single-line comment: '//' ~[\r\n]*
    if (ch === '/' && i + 1 < len && source[i + 1] === '/') {
      while (i < len && source[i] !== '\r' && source[i] !== '\n') {
        advance();
      }
      if (includeTrivia) {
        tokens.push({
          type: 'COMMENT',
          text: source.slice(startOffset, i),
          line: startLine,
          column: startColumn,
          endLine: line,
          endColumn: column,
          startOffset,
          endOffset: i,
        });
      }
      continue;
    }

    // 3. Arrow: '->'
    if (ch === '-' && i + 1 < len && source[i + 1] === '>') {
      advance();
      advance();
      tokens.push({
        type: 'ARROW',
        text: '->',
        line: startLine,
        column: startColumn,
        endLine: line,
        endColumn: column,
        startOffset,
        endOffset: i,
      });
      continue;
    }

    // 4. Epsilon: '\e'
    if (ch === '\\' && i + 1 < len && source[i + 1] === 'e') {
      advance();
      advance();
      tokens.push({
        type: 'EPSILON',
        text: '\\e',
        line: startLine,
        column: startColumn,
        endLine: line,
        endColumn: column,
        startOffset,
        endOffset: i,
      });
      continue;
    }

    // 5. Single-character punctuation & operators
    if (Object.prototype.hasOwnProperty.call(SINGLE_CHAR_TOKENS, ch)) {
      const tokenType = SINGLE_CHAR_TOKENS[ch];
      advance();
      tokens.push({
        type: tokenType,
        text: ch,
        line: startLine,
        column: startColumn,
        endLine: line,
        endColumn: column,
        startOffset,
        endOffset: i,
      });
      continue;
    }

    // 6. Double-quoted string: '"' (~["\r\n\\] | '\\' .)* '"'
    if (ch === '"') {
      advance(); // consume opening '"'
      let closed = false;
      while (i < len) {
        const cur = source[i];
        if (cur === '\r' || cur === '\n') {
          break;
        }
        if (cur === '\\') {
          advance(); // consume '\'
          if (i < len && source[i] !== '\r' && source[i] !== '\n') {
            advance(); // consume escaped char
          } else {
            break;
          }
        } else if (cur === '"') {
          advance(); // consume closing '"'
          closed = true;
          break;
        } else {
          advance();
        }
      }

      const text = source.slice(startOffset, i);
      if (!closed) {
        diagnostics.push({
          stage: 'lexer',
          severity: 'error',
          message: `Unterminated string literal ${text} (strings must close with '"' on the same line).`,
          line: startLine,
          column: startColumn,
          endLine: line,
          endColumn: column,
        });
        if (includeTrivia) {
          tokens.push({
            type: 'UNKNOWN',
            text,
            line: startLine,
            column: startColumn,
            endLine: line,
            endColumn: column,
            startOffset,
            endOffset: i,
          });
        }
      } else {
        tokens.push({
          type: 'STRING',
          text,
          line: startLine,
          column: startColumn,
          endLine: line,
          endColumn: column,
          startOffset,
          endOffset: i,
        });
      }
      continue;
    }

    // 7. Keywords and Identifiers: [a-zA-Z_][a-zA-Z0-9_]*
    if (isIdentStart(ch)) {
      while (i < len && isIdentPart(source[i])) {
        advance();
      }
      const text = source.slice(startOffset, i);
      const tokenType: TokenType = Object.prototype.hasOwnProperty.call(ASH_KEYWORDS, text)
        ? ASH_KEYWORDS[text]
        : 'ID';
      tokens.push({
        type: tokenType,
        text,
        line: startLine,
        column: startColumn,
        endLine: line,
        endColumn: column,
        startOffset,
        endOffset: i,
      });
      continue;
    }

    // 8. Unrecognized token -> record exact lexical error
    advance();
    let invalidMessage = `Unexpected character '${ch}'.`;
    if (isDigit(ch)) {
      // Consume trailing identifier chars if user wrote e.g. `0q` for clear diagnostic span
      while (i < len && isIdentPart(source[i])) {
        advance();
      }
      const badLexeme = source.slice(startOffset, i);
      invalidMessage =
        badLexeme.length > 1
          ? `Invalid identifier '${badLexeme}' — state and machine names must start with a letter or '_'.`
          : `Unexpected bare digit '${ch}' — wrap alphabet symbols in double quotes ("${ch}").`;
    } else if (ch === '-') {
      invalidMessage = `Unexpected '-' — transition arrows must be written as '->'.`;
    } else if (ch === '\\') {
      if (i < len && source[i] !== ' ' && source[i] !== '\r' && source[i] !== '\n') {
        advance();
      }
      const badEscape = source.slice(startOffset, i);
      invalidMessage = `Invalid escape '${badEscape}' — only '\\e' (epsilon) is valid unquoted.`;
    } else if (ch === ';') {
      invalidMessage = `Unexpected ';' — ash declarations and transitions do not use semicolons.`;
    }

    diagnostics.push({
      stage: 'lexer',
      severity: 'error',
      message: invalidMessage,
      line: startLine,
      column: startColumn,
      endLine: line,
      endColumn: column,
    });

    if (includeTrivia) {
      tokens.push({
        type: 'UNKNOWN',
        text: source.slice(startOffset, i),
        line: startLine,
        column: startColumn,
        endLine: line,
        endColumn: column,
        startOffset,
        endOffset: i,
      });
    }
  }

  if (!includeTrivia) {
    tokens.push({
      type: 'EOF',
      text: '',
      line,
      column,
      endLine: line,
      endColumn: column,
      startOffset: len,
      endOffset: len,
    });
  }

  return { tokens, diagnostics };
}
