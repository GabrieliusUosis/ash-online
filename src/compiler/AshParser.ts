import { ASH_KEYWORDS, Token, TokenType, tokenizeAsh, unescapeAshString } from './AshLexer';

export interface ParserDiagnostic {
  stage: 'lexer' | 'parser';
  severity: 'error';
  message: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

export interface AstProgram {
  kind: 'Program';
  statements: AstStatement[];
}

export type AstStatement = AstAutomatonDeclaration | AstRegexDeclaration;

export interface AstAutomatonDeclaration {
  kind: 'AutomatonDeclaration';
  machineType: 'DFA' | 'NFA';
  keywordToken: Token;
  nameToken: Token;
  name: string;
  properties: AstProperty[];
  startOffset: number;
  endOffset: number;
  startLine: number;
  endLine: number;
}

export type AstProperty =
  | AstStatesDecl
  | AstAlphabetDecl
  | AstStartDecl
  | AstAcceptDecl
  | AstTransitionsBlock;

export interface AstStatesDecl {
  kind: 'StatesDecl';
  keywordToken: Token;
  items: Token[];
}

export interface AstAlphabetSymbolItem {
  token: Token;
  value: string;
}

export interface AstAlphabetDecl {
  kind: 'AlphabetDecl';
  keywordToken: Token;
  items: AstAlphabetSymbolItem[];
}

export interface AstStartDecl {
  kind: 'StartDecl';
  keywordToken: Token;
  stateToken: Token;
}

export interface AstAcceptDecl {
  kind: 'AcceptDecl';
  keywordToken: Token;
  items: Token[];
}

export interface AstTransitionRule {
  sourceToken: Token;
  targetToken: Token;
  symbolToken: Token;
  isEpsilon: boolean;
  symbolValue: string; // '' when isEpsilon, otherwise unescaped string
}

export interface AstTransitionsBlock {
  kind: 'TransitionsBlock';
  keywordToken: Token;
  transitions: AstTransitionRule[];
}

export interface AstRegexDeclaration {
  kind: 'RegexDeclaration';
  keywordToken: Token;
  nameToken: Token;
  name: string;
  expr: AstRegexExpr;
  rawExpression: string;
  startOffset: number;
  endOffset: number;
  startLine: number;
  endLine: number;
}

export type AstRegexExpr =
  | { kind: 'Union'; left: AstRegexExpr; right: AstRegexExpr; token: Token }
  | { kind: 'Concat'; left: AstRegexExpr; right: AstRegexExpr; token: Token }
  | { kind: 'Quantifier'; operator: '*' | '+' | '?'; expr: AstRegexExpr; token: Token }
  | { kind: 'Group'; expr: AstRegexExpr; token: Token }
  | { kind: 'StringLiteral'; value: string; raw: string; token: Token }
  | { kind: 'Identifier'; name: string; token: Token }
  | { kind: 'Epsilon'; token: Token };

export interface ParseResult {
  program: AstProgram;
  diagnostics: ParserDiagnostic[];
}

const KEYWORD_SET = new Set<string>(Object.values(ASH_KEYWORDS));

function isKeywordToken(token: Token): boolean {
  return KEYWORD_SET.has(token.type);
}

function describeToken(token: Token): string {
  if (token.type === 'EOF') return 'end of file';
  return `'${token.text}'`;
}

class ParseAbortError extends Error {}

/**
 * Recursive-descent parser matching `grammar/AutomataParser.g4`.
 */
export class AshParser {
  private readonly source: string;
  private readonly tokens: Token[];
  private readonly diagnostics: ParserDiagnostic[];
  private pos = 0;

  constructor(source: string, tokens: Token[], initialDiagnostics: ParserDiagnostic[] = []) {
    this.source = source;
    this.tokens = tokens;
    this.diagnostics = [...initialDiagnostics];
  }

  public parseProgram(): ParseResult {
    const statements: AstStatement[] = [];

    while (!this.isAtEnd()) {
      try {
        statements.push(this.parseStatement());
      } catch (err) {
        if (err instanceof ParseAbortError) {
          this.synchronizeToNextStatement();
        } else {
          throw err;
        }
      }
    }

    return {
      program: { kind: 'Program', statements },
      diagnostics: this.diagnostics,
    };
  }

  private peek(offset = 0): Token {
    const idx = Math.min(this.pos + offset, this.tokens.length - 1);
    return this.tokens[idx];
  }

  private isAtEnd(): boolean {
    return this.peek().type === 'EOF';
  }

  private advance(): Token {
    const tok = this.peek();
    if (tok.type !== 'EOF') {
      this.pos += 1;
    }
    return tok;
  }

  private check(type: TokenType): boolean {
    return this.peek().type === type;
  }

  private match(type: TokenType): Token | null {
    if (this.check(type)) {
      return this.advance();
    }
    return null;
  }

  private errorAt(token: Token, message: string): ParseAbortError {
    this.diagnostics.push({
      stage: 'parser',
      severity: 'error',
      message,
      line: token.line,
      column: token.column,
      endLine: token.endLine,
      endColumn: Math.max(token.endColumn, token.column + 1),
    });
    return new ParseAbortError(message);
  }

  private expect(type: TokenType, contextMessage: string): Token {
    const tok = this.peek();
    if (tok.type === type) {
      return this.advance();
    }
    if (type === 'ID' && isKeywordToken(tok)) {
      throw this.errorAt(
        tok,
        `${contextMessage}: '${tok.text}' is a reserved keyword and cannot be used as an identifier.`
      );
    }
    throw this.errorAt(tok, `${contextMessage}, found ${describeToken(tok)}.`);
  }

  private synchronizeToNextStatement(): void {
    // Advance at least one token if we haven't reached a top-level keyword
    if (!this.isAtEnd()) {
      this.advance();
    }
    let braceDepth = 0;
    while (!this.isAtEnd()) {
      const t = this.peek().type;
      if (t === 'LBRACE') {
        braceDepth += 1;
      } else if (t === 'RBRACE') {
        if (braceDepth > 0) {
          braceDepth -= 1;
          if (braceDepth === 0) {
            this.advance();
            return;
          }
        }
      } else if (braceDepth === 0 && (t === 'DFA' || t === 'NFA' || t === 'REGEX')) {
        return;
      }
      this.advance();
    }
  }

  private parseStatement(): AstStatement {
    const tok = this.peek();
    if (tok.type === 'DFA') {
      return this.parseAutomatonDeclaration('DFA');
    }
    if (tok.type === 'NFA') {
      return this.parseAutomatonDeclaration('NFA');
    }
    if (tok.type === 'REGEX') {
      return this.parseRegexDeclaration();
    }
    throw this.errorAt(
      tok,
      `Expected machine declaration ('dfa', 'nfa', or 'regex'), found ${describeToken(tok)}.`
    );
  }

  private parseAutomatonDeclaration(machineType: 'DFA' | 'NFA'): AstAutomatonDeclaration {
    const keywordToken = this.advance(); // DFA | NFA
    const label = machineType.toLowerCase();
    const nameToken = this.expect('ID', `Expected machine name after '${label}'`);
    this.expect('LBRACE', `Expected '{' after ${label} '${nameToken.text}'`);

    const properties: AstProperty[] = [];
    while (!this.check('RBRACE') && !this.isAtEnd()) {
      properties.push(this.parseProperty(nameToken.text));
    }

    const closeBrace = this.expect(
      'RBRACE',
      `Expected closing '}' for ${label} '${nameToken.text}'`
    );

    return {
      kind: 'AutomatonDeclaration',
      machineType,
      keywordToken,
      nameToken,
      name: nameToken.text,
      properties,
      startOffset: keywordToken.startOffset,
      endOffset: closeBrace.endOffset,
      startLine: keywordToken.line,
      endLine: closeBrace.endLine,
    };
  }

  private parseProperty(machineName: string): AstProperty {
    const tok = this.peek();
    switch (tok.type) {
      case 'STATES':
        return this.parseStatesDecl();
      case 'ALPHABET':
        return this.parseAlphabetDecl();
      case 'START':
        return this.parseStartDecl();
      case 'ACCEPT':
        return this.parseAcceptDecl();
      case 'TRANSITIONS':
        return this.parseTransitionsBlock();
      default: {
        if (tok.type === 'ID') {
          if (this.peek(1).type === 'ARROW') {
            throw this.errorAt(
              tok,
              `Transition '${tok.text} -> ...' must be placed inside a 'transitions: { ... }' block.`
            );
          }
          throw this.errorAt(
            tok,
            `Unexpected identifier '${tok.text}' inside '${machineName}' (expected 'states:', 'alphabet:', 'start:', 'accept:', or 'transitions:', or check for a missing comma).`
          );
        }
        throw this.errorAt(
          tok,
          `Expected machine property ('states', 'alphabet', 'start', 'accept', or 'transitions'), found ${describeToken(tok)}.`
        );
      }
    }
  }

  private parseStatesDecl(): AstStatesDecl {
    const keywordToken = this.advance(); // STATES
    this.expect('COLON', "Expected ':' after 'states'");
    const items = this.parseIdList("Expected state identifier in 'states:' list");
    return { kind: 'StatesDecl', keywordToken, items };
  }

  private parseAlphabetDecl(): AstAlphabetDecl {
    const keywordToken = this.advance(); // ALPHABET
    this.expect('COLON', "Expected ':' after 'alphabet'");
    const items = this.parseStringList();
    return { kind: 'AlphabetDecl', keywordToken, items };
  }

  private parseStartDecl(): AstStartDecl {
    const keywordToken = this.advance(); // START
    this.expect('COLON', "Expected ':' after 'start'");
    const stateToken = this.expect('ID', "Expected start state identifier after 'start:'");
    if (this.check('COMMA')) {
      throw this.errorAt(
        this.peek(),
        "Multiple start states are not allowed in 'start:' — specify a single initial state."
      );
    }
    return { kind: 'StartDecl', keywordToken, stateToken };
  }

  private parseAcceptDecl(): AstAcceptDecl {
    const keywordToken = this.advance(); // ACCEPT
    this.expect('COLON', "Expected ':' after 'accept'");
    const items = this.parseIdList("Expected accepting state identifier in 'accept:' list");
    return { kind: 'AcceptDecl', keywordToken, items };
  }

  private parseTransitionsBlock(): AstTransitionsBlock {
    const keywordToken = this.advance(); // TRANSITIONS
    this.expect('COLON', "Expected ':' after 'transitions'");
    this.expect('LBRACE', "Expected '{' after 'transitions:'");

    const transitions: AstTransitionRule[] = [];
    while (!this.check('RBRACE') && !this.isAtEnd()) {
      transitions.push(this.parseTransition());
    }

    this.expect('RBRACE', "Expected closing '}' for 'transitions' block");
    return { kind: 'TransitionsBlock', keywordToken, transitions };
  }

  private parseTransition(): AstTransitionRule {
    const sourceToken = this.expect('ID', 'Expected source state identifier in transition');
    this.expect('ARROW', `Expected '->' after source state '${sourceToken.text}'`);
    const targetToken = this.expect(
      'ID',
      `Expected target state identifier after '${sourceToken.text} ->'`
    );
    this.expect('COLON', `Expected ':' after '${sourceToken.text} -> ${targetToken.text}'`);

    const symTok = this.peek();
    if (symTok.type === 'EPSILON') {
      this.advance();
      if (this.check('COMMA')) {
        throw this.errorAt(
          this.peek(),
          `Unexpected ',' — declare one transition symbol per line (e.g. '${sourceToken.text} -> ${targetToken.text}: ...').`
        );
      }
      return {
        sourceToken,
        targetToken,
        symbolToken: symTok,
        isEpsilon: true,
        symbolValue: '',
      };
    }

    if (symTok.type === 'STRING') {
      this.advance();
      if (this.check('COMMA')) {
        throw this.errorAt(
          this.peek(),
          `Unexpected ',' — declare one transition symbol per line (e.g. '${sourceToken.text} -> ${targetToken.text}: ...').`
        );
      }
      return {
        sourceToken,
        targetToken,
        symbolToken: symTok,
        isEpsilon: false,
        symbolValue: unescapeAshString(symTok.text),
      };
    }

    throw this.errorAt(
      symTok,
      `Expected quoted symbol (e.g. "0") or '\\e' after '${sourceToken.text} -> ${targetToken.text}:', found ${describeToken(symTok)}.`
    );
  }

  private parseIdList(errorContext: string): Token[] {
    const items: Token[] = [this.expect('ID', errorContext)];
    while (this.match('COMMA')) {
      items.push(this.expect('ID', `${errorContext} after ','`));
    }
    return items;
  }

  private parseStringList(): AstAlphabetSymbolItem[] {
    const first = this.expect('STRING', "Expected double-quoted symbol in 'alphabet:' list");
    const items: AstAlphabetSymbolItem[] = [
      { token: first, value: unescapeAshString(first.text) },
    ];
    while (this.match('COMMA')) {
      const next = this.expect(
        'STRING',
        "Expected double-quoted symbol after ',' in 'alphabet:' list"
      );
      items.push({ token: next, value: unescapeAshString(next.text) });
    }
    return items;
  }

  private parseRegexDeclaration(): AstRegexDeclaration {
    const keywordToken = this.advance(); // REGEX
    const nameToken = this.expect('ID', "Expected identifier after 'regex'");
    this.expect('ASSIGN', `Expected '=' after 'regex ${nameToken.text}'`);

    const exprStartToken = this.peek();
    const expr = this.parseRegexAlternation();
    const exprEndToken = this.tokens[Math.max(0, this.pos - 1)];

    const rawExpression = this.source.slice(exprStartToken.startOffset, exprEndToken.endOffset);

    return {
      kind: 'RegexDeclaration',
      keywordToken,
      nameToken,
      name: nameToken.text,
      expr,
      rawExpression,
      startOffset: keywordToken.startOffset,
      endOffset: exprEndToken.endOffset,
      startLine: keywordToken.line,
      endLine: exprEndToken.endLine,
    };
  }

  private canStartRegexPrimary(): boolean {
    const t = this.peek().type;
    return t === 'LPAREN' || t === 'STRING' || t === 'ID' || t === 'EPSILON';
  }

  private parseRegexAlternation(): AstRegexExpr {
    let left = this.parseRegexConcat();
    while (this.check('PIPE')) {
      const pipeTok = this.advance();
      const right = this.parseRegexConcat();
      left = { kind: 'Union', left, right, token: pipeTok };
    }
    return left;
  }

  private parseRegexConcat(): AstRegexExpr {
    let left = this.parseRegexPostfix();
    while (this.canStartRegexPrimary()) {
      const nextTok = this.peek();
      const right = this.parseRegexPostfix();
      left = { kind: 'Concat', left, right, token: nextTok };
    }
    return left;
  }

  private parseRegexPostfix(): AstRegexExpr {
    let expr = this.parseRegexPrimary();
    while (this.check('STAR') || this.check('PLUS') || this.check('QUESTION')) {
      const opTok = this.advance();
      const operator = opTok.text as '*' | '+' | '?';
      expr = { kind: 'Quantifier', operator, expr, token: opTok };
    }
    return expr;
  }

  private parseRegexPrimary(): AstRegexExpr {
    const tok = this.peek();
    if (tok.type === 'LPAREN') {
      this.advance();
      const inner = this.parseRegexAlternation();
      this.expect('RPAREN', `Expected closing ')' for '(' at line ${tok.line}:${tok.column}`);
      return { kind: 'Group', expr: inner, token: tok };
    }
    if (tok.type === 'STRING') {
      this.advance();
      return {
        kind: 'StringLiteral',
        value: unescapeAshString(tok.text),
        raw: tok.text,
        token: tok,
      };
    }
    if (tok.type === 'ID') {
      this.advance();
      return { kind: 'Identifier', name: tok.text, token: tok };
    }
    if (tok.type === 'EPSILON') {
      this.advance();
      return { kind: 'Epsilon', token: tok };
    }
    throw this.errorAt(
      tok,
      `Expected regex expression atom (quoted symbol, identifier, '\\e', or '('), found ${describeToken(tok)}.`
    );
  }
}

export function parseAshSource(source: string): ParseResult {
  const { tokens, diagnostics: lexDiagnostics } = tokenizeAsh(source, false);
  if (lexDiagnostics.length > 0) {
    // Still attempt parsing on valid tokens to catch obvious structural issues,
    // while preserving exact lexical errors first.
    const parser = new AshParser(source, tokens, lexDiagnostics);
    return parser.parseProgram();
  }
  const parser = new AshParser(source, tokens);
  return parser.parseProgram();
}
