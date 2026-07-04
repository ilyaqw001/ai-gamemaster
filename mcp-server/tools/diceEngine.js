/**
 * diceEngine.js — Core dice mechanics for the AI Gamemaster RPG engine.
 *
 * All randomness in the game flows through this module so the "Lower System"
 * (code) owns the math while the LLM agents own the narrative.
 */

// ─── Helpers ────────────────────────────────────────────────────────

/**
 * Returns a cryptographically-naïve but uniform random integer in [1, sides].
 * Good enough for a tabletop RPG; swap for crypto.getRandomValues if needed.
 */
function randomInt(sides) {
  return Math.floor(Math.random() * sides) + 1;
}

/**
 * Parses standard dice notation strings like "1d6", "2d8", "3d10+2", "1d4-1".
 * Returns { count, sides, flatBonus } or null if the string is invalid.
 */
function parseDiceNotation(notation) {
  const match = String(notation).trim().match(/^(\d+)d(\d+)([+-]\d+)?$/i);
  if (!match) return null;
  return {
    count: parseInt(match[1], 10),
    sides: parseInt(match[2], 10),
    flatBonus: match[3] ? parseInt(match[3], 10) : 0,
  };
}

// ─── Public API ─────────────────────────────────────────────────────

/**
 * Roll a single d20.
 * @returns {number} 1–20
 */
export function rollD20() {
  return randomInt(20);
}

/**
 * Roll `count` dice each with `sides` faces.
 * @param {number} sides  — number of faces (e.g. 6 for a d6)
 * @param {number} [count=1] — how many dice to roll
 * @returns {{ total: number, rolls: number[] }}
 */
export function rollDice(sides, count = 1) {
  const rolls = [];
  for (let i = 0; i < count; i++) {
    rolls.push(randomInt(sides));
  }
  const total = rolls.reduce((sum, r) => sum + r, 0);
  return { total, rolls };
}

/**
 * Resolve a d20-based skill check (5e-style).
 *
 * @param {object}  opts
 * @param {number}  opts.dc         — difficulty class
 * @param {number}  [opts.modifier=0] — flat modifier added to the roll
 * @param {boolean} [opts.advantage=false] — roll 2d20, keep highest
 * @param {boolean} [opts.disadvantage=false] — roll 2d20, keep lowest
 * @returns {{
 *   roll: number,       // the d20 face that counted
 *   modifier: number,
 *   total: number,      // roll + modifier
 *   dc: number,
 *   success: boolean,
 *   critical: boolean,  // natural 20
 *   fumble: boolean,    // natural 1
 *   margin: number      // total − dc (positive = beat, negative = miss)
 * }}
 */
export function resolveSkillCheck({ dc, modifier = 0, advantage = false, disadvantage = false }) {
  let roll;

  if (advantage && !disadvantage) {
    // Roll two d20s, take the higher
    const a = rollD20();
    const b = rollD20();
    roll = Math.max(a, b);
  } else if (disadvantage && !advantage) {
    // Roll two d20s, take the lower
    const a = rollD20();
    const b = rollD20();
    roll = Math.min(a, b);
  } else {
    // Normal roll (or advantage + disadvantage cancel out)
    roll = rollD20();
  }

  const total = roll + modifier;
  const critical = roll === 20;
  const fumble = roll === 1;

  // A natural 20 always succeeds; a natural 1 always fails
  const success = critical ? true : fumble ? false : total >= dc;
  const margin = total - dc;

  return { roll, modifier, total, dc, success, critical, fumble, margin };
}

/**
 * Calculate damage from a weapon attack.
 *
 * @param {object}  opts
 * @param {number}  [opts.baseDamage=0]      — flat bonus damage (e.g. strength mod)
 * @param {string}  [opts.weaponDice="1d6"]  — dice notation for the weapon
 * @param {number}  [opts.armorReduction=0]  — flat damage absorbed by armor
 * @returns {{
 *   weaponRolls: number[],
 *   weaponTotal: number,
 *   baseDamage: number,
 *   armorReduction: number,
 *   rawDamage: number,
 *   finalDamage: number
 * }}
 */
export function calculateDamage({ baseDamage = 0, weaponDice = '1d6', armorReduction = 0 }) {
  const parsed = parseDiceNotation(weaponDice);
  if (!parsed) {
    throw new Error(`Invalid dice notation: "${weaponDice}". Expected format like "1d6", "2d8+3".`);
  }

  const { total: weaponTotal, rolls: weaponRolls } = rollDice(parsed.sides, parsed.count);
  const rawDamage = weaponTotal + parsed.flatBonus + baseDamage;
  const finalDamage = Math.max(0, rawDamage - armorReduction);

  return {
    weaponRolls,
    weaponTotal: weaponTotal + parsed.flatBonus,
    baseDamage,
    armorReduction,
    rawDamage,
    finalDamage,
  };
}
