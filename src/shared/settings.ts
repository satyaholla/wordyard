export const WORD_LISTS = { nwl: "NWL", collins: "Collins", enable: "ENABLE" } as const;
export type WordListId = keyof typeof WORD_LISTS;

export interface Settings {
  wordList: WordListId;
  clock: "total" | "move" | "both";
  totalMinutes: number;
  overtime: "loss" | "points";
  overtimePoints: number;
  overtimeCapMinutes: number;
  moveSeconds: number;
  extensionSeconds: number;
  challenge: "double" | "points" | "none";
  penaltyPoints: number;
  showTwoLetterWords: boolean;
  /** 2-player games: once the bag is empty, show the opponent's tiles, since they can be worked out. */
  showOpponentTiles: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  wordList: "nwl",
  clock: "total",
  totalMinutes: 25,
  overtime: "points",
  overtimePoints: 10,
  overtimeCapMinutes: 10,
  moveSeconds: 120,
  extensionSeconds: 60,
  challenge: "double",
  penaltyPoints: 5,
  showTwoLetterWords: false,
  showOpponentTiles: false,
};

export const BUILT_IN_RULESETS: { name: string; settings: Settings }[] = [
  { name: "Tournament", settings: DEFAULT_SETTINGS },
  { name: "Casual", settings: { ...DEFAULT_SETTINGS, challenge: "none", showTwoLetterWords: true, showOpponentTiles: true } },
  { name: "Quick", settings: { ...DEFAULT_SETTINGS, clock: "move", moveSeconds: 60, challenge: "none" } },
];

export const LIMITS = {
  totalMinutes: [1, 180],
  overtimePoints: [0, 100],
  overtimeCapMinutes: [1, 60],
  moveSeconds: [10, 3600],
  extensionSeconds: [5, 600],
  penaltyPoints: [0, 50],
} as const;

/** Validates untrusted input. Returns an error message as a string on failure. */
export function parseSettings(input: unknown): Settings | string {
  if (typeof input !== "object" || input === null) return "Settings are missing.";
  const s = input as Record<string, unknown>;
  const oneOf = (key: string, options: string[]) => options.includes(s[key] as string);
  if (!oneOf("wordList", Object.keys(WORD_LISTS))) return "Unknown word list.";
  if (!oneOf("clock", ["total", "move", "both"])) return "Unknown clock type.";
  if (!oneOf("overtime", ["loss", "points"])) return "Unknown overtime rule.";
  if (!oneOf("challenge", ["double", "points", "none"])) return "Unknown challenge mode.";
  if (typeof s.showTwoLetterWords !== "boolean") return "Invalid 2-letter word setting.";
  if (typeof s.showOpponentTiles !== "boolean") return "Invalid opponent tiles setting.";
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    const v = s[key];
    if (!Number.isInteger(v) || (v as number) < min || (v as number) > max)
      return `${key} must be a whole number from ${min} to ${max}.`;
  }
  // Copy known keys only, so nothing else gets stored.
  return Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((k) => [k, s[k]])) as unknown as Settings;
}

/** Fills in settings added since these were saved. */
export const upgradeSettings = (saved: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...saved });

/** Plain-language rules for this game's settings. */
export function describeSettings(s: Settings): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = [{ label: "Word list", text: WORD_LISTS[s.wordList] }];
  if (s.clock !== "move")
    out.push({
      label: "Total clock",
      text:
        `${s.totalMinutes} min each. ` +
        (s.overtime === "loss"
          ? "Running out loses the game."
          : `Each minute over, or part of one, costs ${s.overtimePoints} points. Reaching ${s.overtimeCapMinutes} min over loses the game.`),
    });
  if (s.clock !== "total")
    out.push({
      label: "Per-move clock",
      text: `${s.moveSeconds} sec per turn. Running out loses the turn. Opponents can add ${s.extensionSeconds} sec at a time.`,
    });
  out.push({
    label: "Challenges",
    text: {
      double: "Double challenge. If the challenge fails, the challenger loses their turn. Final plays are checked automatically.",
      points: `Point penalty. If the challenge fails, the challenger loses ${s.penaltyPoints} points and still takes their turn.`,
      none: "None. Invalid words are rejected and you can try again.",
    }[s.challenge],
  });
  out.push({ label: "2-letter words", text: s.showTwoLetterWords ? "List available during the game." : "List not shown." });
  out.push({
    label: "Opponent's tiles",
    text: s.showOpponentTiles ? "Shown in 2-player games once the bag is empty." : "Never shown during the game.",
  });
  return out;
}
