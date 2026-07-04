/**
 * rulesEngine.js — Evaluates declarative game rules against world state.
 *
 * Rules live in worldState.active_rules[]. Each rule has:
 *   { id, trigger, effect, description }
 *
 * The `trigger` is a simple expression string evaluated SAFELY (no eval!).
 * Supported operators: ==, !=, >, <, >=, <=, &&, ||
 * Values can reference worldState fields via dot paths like "player.hp"
 * or be string/number literals ('Rain', 42, etc.)
 */

// ─── Safe Condition Tokenizer & Evaluator ───────────────────────────

/**
 * Token types emitted by the tokenizer.
 * @readonly
 * @enum {string}
 */
const TokenType = {
  VALUE: 'VALUE',       // a resolved literal or field reference
  AND: 'AND',           // &&
  OR: 'OR',             // ||
  COMPARE: 'COMPARE',   // ==, !=, >, <, >=, <=
};

/**
 * Tokenize a trigger expression into an array of typed tokens.
 * Handles: quoted strings, numbers, boolean literals, dot-path identifiers,
 * comparison operators, and logical connectives.
 */
function tokenize(expr) {
  const tokens = [];
  let i = 0;
  const src = expr.trim();

  while (i < src.length) {
    // Skip whitespace
    if (/\s/.test(src[i])) { i++; continue; }

    // Logical AND
    if (src[i] === '&' && src[i + 1] === '&') {
      tokens.push({ type: TokenType.AND }); i += 2; continue;
    }
    // Logical OR
    if (src[i] === '|' && src[i + 1] === '|') {
      tokens.push({ type: TokenType.OR }); i += 2; continue;
    }

    // Two-char comparison operators (==, !=, >=, <=)
    if ((src[i] === '=' || src[i] === '!' || src[i] === '>' || src[i] === '<') && src[i + 1] === '=') {
      tokens.push({ type: TokenType.COMPARE, op: src[i] + '=' }); i += 2; continue;
    }
    // Single-char comparison operators (>, <)
    if (src[i] === '>' || src[i] === '<') {
      tokens.push({ type: TokenType.COMPARE, op: src[i] }); i += 1; continue;
    }

    // Quoted string literal (single or double quotes)
    if (src[i] === "'" || src[i] === '"') {
      const quote = src[i];
      let val = '';
      i++; // skip opening quote
      while (i < src.length && src[i] !== quote) {
        val += src[i]; i++;
      }
      i++; // skip closing quote
      tokens.push({ type: TokenType.VALUE, value: val });
      continue;
    }

    // Number literal or identifier (dot-path like player.hp)
    if (/[a-zA-Z0-9_.]/.test(src[i])) {
      let word = '';
      while (i < src.length && /[a-zA-Z0-9_.]/.test(src[i])) {
        word += src[i]; i++;
      }

      // Boolean literals
      if (word === 'true') { tokens.push({ type: TokenType.VALUE, value: true }); continue; }
      if (word === 'false') { tokens.push({ type: TokenType.VALUE, value: false }); continue; }

      // Numeric literal
      if (/^\d+(\.\d+)?$/.test(word)) {
        tokens.push({ type: TokenType.VALUE, value: parseFloat(word) }); continue;
      }

      // Otherwise treat as a field reference (resolved later)
      tokens.push({ type: TokenType.VALUE, value: word, isField: true });
      continue;
    }

    // Unknown character — skip gracefully
    i++;
  }

  return tokens;
}

/**
 * Resolve a dot-path ("environment.weather") against a flat object.
 * Returns undefined if the path doesn't exist.
 */
function resolvePath(obj, dotPath) {
  const parts = dotPath.split('.');
  let current = obj;
  for (const part of parts) {
    if (current == null || typeof current !== 'object') return undefined;
    current = current[part];
  }
  return current;
}

/**
 * Evaluate a single comparison: leftVal <op> rightVal
 */
function evalComparison(left, op, right) {
  switch (op) {
    case '==': return left == right;   // loose equality is intentional (number/string coercion)
    case '!=': return left != right;
    case '>':  return left > right;
    case '<':  return left < right;
    case '>=': return left >= right;
    case '<=': return left <= right;
    default:   return false;
  }
}

/**
 * Evaluate a tokenized expression against a world state object.
 *
 * Grammar (informal):
 *   expr       = comparison ( (AND | OR) comparison )*
 *   comparison = value COMPARE value
 *   value      = literal | field_reference
 *
 * This is a simple left-to-right evaluation; && does NOT bind tighter than ||.
 * For game rules this is acceptable — keep triggers simple.
 */
function evaluateTokens(tokens, worldState) {
  if (tokens.length === 0) return false;

  let i = 0;

  /** Parse and evaluate a single comparison sub-expression. */
  function parseComparison() {
    if (i >= tokens.length) return false;

    const leftTok = tokens[i++];
    if (leftTok.type !== TokenType.VALUE) return false;

    if (i >= tokens.length) {
      // A bare value — truthy check
      const v = leftTok.isField ? resolvePath(worldState, leftTok.value) : leftTok.value;
      return Boolean(v);
    }

    const opTok = tokens[i];
    if (!opTok || opTok.type !== TokenType.COMPARE) {
      // Bare value, truthy check
      const v = leftTok.isField ? resolvePath(worldState, leftTok.value) : leftTok.value;
      return Boolean(v);
    }
    i++; // consume operator

    if (i >= tokens.length) return false;
    const rightTok = tokens[i++];
    if (rightTok.type !== TokenType.VALUE) return false;

    const left = leftTok.isField ? resolvePath(worldState, leftTok.value) : leftTok.value;
    const right = rightTok.isField ? resolvePath(worldState, rightTok.value) : rightTok.value;

    return evalComparison(left, opTok.op, right);
  }

  let result = parseComparison();

  // Chain with && / ||
  while (i < tokens.length) {
    const connective = tokens[i];
    if (connective.type === TokenType.AND) {
      i++;
      const next = parseComparison();
      result = result && next;
    } else if (connective.type === TokenType.OR) {
      i++;
      const next = parseComparison();
      result = result || next;
    } else {
      break; // unexpected token, stop
    }
  }

  return result;
}

/**
 * Safely evaluate a trigger expression string against the world state.
 * @param {string} triggerExpr — e.g. "environment.weather == 'Rain' && environment.time > '19:00'"
 * @param {object} worldState
 * @returns {boolean}
 */
function safeEvaluate(triggerExpr, worldState) {
  try {
    const tokens = tokenize(triggerExpr);
    return evaluateTokens(tokens, worldState);
  } catch (err) {
    console.error(`rulesEngine: failed to evaluate trigger "${triggerExpr}":`, err.message);
    return false;
  }
}

// ─── Public API ─────────────────────────────────────────────────────

/**
 * Iterate over all active_rules in the world state, evaluate their trigger
 * conditions, and return an array of rules whose triggers fired.
 *
 * @param {object} worldState — the full world state object
 * @returns {Array<{ id: string, description: string, effect: string }>}
 */
export function evaluateRules(worldState) {
  const rules = worldState?.active_rules;
  if (!Array.isArray(rules) || rules.length === 0) return [];

  const triggered = [];

  for (const rule of rules) {
    if (!rule.trigger) continue;

    if (safeEvaluate(rule.trigger, worldState)) {
      triggered.push({
        id: rule.id,
        description: rule.description || '',
        effect: rule.effect || '',
      });
    }
  }

  return triggered;
}

/**
 * Apply a simple effect string to the world state.
 *
 * Supported effect patterns:
 *   "deal_damage(N)"       — reduces player.hp by N (min 0)
 *   "heal(N)"              — increases player.hp by N (capped at max_hp)
 *   "set(path, value)"     — sets an arbitrary dot-path to a value
 *   "add_status(name)"     — pushes a status string into player.statuses
 *   "remove_status(name)"  — removes a status string from player.statuses
 *
 * @param {string} effect — the effect string from a rule
 * @param {object} worldState — mutated in place
 * @returns {{ applied: boolean, detail: string }}
 */
export function applyEffect(effect, worldState) {
  if (!effect || !worldState) {
    return { applied: false, detail: 'No effect or world state provided.' };
  }

  const trimmed = effect.trim();

  // ── deal_damage(N) ──────────────────────────────────────────────
  const dmgMatch = trimmed.match(/^deal_damage\((\d+)\)$/i);
  if (dmgMatch) {
    const amount = parseInt(dmgMatch[1], 10);
    if (worldState.player) {
      worldState.player.hp = Math.max(0, (worldState.player.hp || 0) - amount);
    }
    return { applied: true, detail: `Dealt ${amount} damage. HP now ${worldState.player?.hp}.` };
  }

  // ── heal(N) ─────────────────────────────────────────────────────
  const healMatch = trimmed.match(/^heal\((\d+)\)$/i);
  if (healMatch) {
    const amount = parseInt(healMatch[1], 10);
    if (worldState.player) {
      const maxHp = worldState.player.max_hp || 9999;
      worldState.player.hp = Math.min(maxHp, (worldState.player.hp || 0) + amount);
    }
    return { applied: true, detail: `Healed ${amount}. HP now ${worldState.player?.hp}.` };
  }

  // ── add_status(name) ────────────────────────────────────────────
  const addStatusMatch = trimmed.match(/^add_status\(["']?(.+?)["']?\)$/i);
  if (addStatusMatch) {
    const status = addStatusMatch[1];
    if (worldState.player) {
      if (!Array.isArray(worldState.player.statuses)) worldState.player.statuses = [];
      if (!worldState.player.statuses.includes(status)) {
        worldState.player.statuses.push(status);
      }
    }
    return { applied: true, detail: `Added status "${status}".` };
  }

  // ── remove_status(name) ─────────────────────────────────────────
  const removeStatusMatch = trimmed.match(/^remove_status\(["']?(.+?)["']?\)$/i);
  if (removeStatusMatch) {
    const status = removeStatusMatch[1];
    if (worldState.player && Array.isArray(worldState.player.statuses)) {
      worldState.player.statuses = worldState.player.statuses.filter(s => s !== status);
    }
    return { applied: true, detail: `Removed status "${status}".` };
  }

  // ── set(path, value) ────────────────────────────────────────────
  const setMatch = trimmed.match(/^set\(([a-zA-Z0-9_.]+)\s*,\s*["']?(.+?)["']?\)$/i);
  if (setMatch) {
    const dotPath = setMatch[1];
    let value = setMatch[2];
    // Attempt numeric coercion
    if (/^\d+(\.\d+)?$/.test(value)) value = parseFloat(value);
    if (value === 'true') value = true;
    if (value === 'false') value = false;

    const parts = dotPath.split('.');
    let obj = worldState;
    for (let i = 0; i < parts.length - 1; i++) {
      if (obj[parts[i]] == null || typeof obj[parts[i]] !== 'object') {
        obj[parts[i]] = {};
      }
      obj = obj[parts[i]];
    }
    obj[parts[parts.length - 1]] = value;
    return { applied: true, detail: `Set ${dotPath} = ${JSON.stringify(value)}.` };
  }

  return { applied: false, detail: `Unknown effect pattern: "${trimmed}".` };
}
